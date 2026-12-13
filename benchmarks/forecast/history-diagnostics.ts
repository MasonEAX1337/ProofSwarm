import { normalizedDiagnostic } from '../../server/forecast/policy.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { empty, hash, lines, replay, settle, type Observation } from './history-ledger.ts'

type Stage = 'pilot' | 'revision' | 'study'
export function diagnostics(root: string, stage: Stage) {
  const data = empty()
  const source = 'diagnostics-' + stage
  const dir = join(root, 'v0.4', stage === 'revision' ? 'revision' : '')
  const filename = join(dir, stage + '.jsonl')
  if (!existsSync(filename)) {
    data.reasons.push(source + '_missing')
    return data
  }
  const raw = readFileSync(filename, 'utf8')
  const events = lines(raw)
  const header = events[0]
  const packets = existsSync(join(dir, 'packets.json'))
    ? readFileSync(join(dir, 'packets.json'), 'utf8')
    : '{}'
  data.parents = [sha(raw), sha(packets)]
  function audit() {
    const reportBytes = readFileSync(join(dir, stage + '.report.json'), 'utf8')
    data.parents.push(sha(reportBytes))
    const report = JSON.parse(reportBytes)
    assert.equal(report.journal, sha(raw))
    assert.equal(header.inputs['packets.json'], sha(packets))
    const digest = execFileSync(
      process.execPath,
      [join(import.meta.dirname, 'history-review.mjs'), stage],
      {
        input: raw,
        timeout: 20000,
        stdio: ['pipe', 'pipe', 'pipe'],
        encoding: 'utf8',
      },
    ).slice(-64)
    assert.equal(sha(reportBytes), digest)
    return report
  }
  let report:
    | {
        runs: {
          tokens: number | null
          knownTokens?: number
          attempts: number
          missingUsage?: number
          wallMs: number
          checkerMs: number
          modelMs: number
          verified: boolean
        }[]
      }
    | undefined
  try {
    report = audit()
  } catch {
    data.invalid++
    data.reasons.push(source + '_audit_incomplete_or_changed')
  }
  const packetsByTarget = JSON.parse(packets)
  let revision = header.revision
  const records = events.filter((e) => e.type === 'run')
  if (report) assert.equal(records.length, report.runs.length)
  for (const [i, record] of records.entries()) {
    const { row, run, started } = record
    const { target: problem } = row
    const runEvents = events.filter((e) => e.run === run)
    const outcome = runEvents.find((e) => e.type === 'outcome')
    const recorded = report?.runs[i]
    let exclusion: string | undefined = report ? undefined : 'not_audited'
    const slots: Observation[] = runEvents
      .filter((e) => e.type === 'slot')
      .map(({ slot: a, wave }) => {
        let proof
        if (a.result === 'accepted') {
          try {
            const body = readFileSync(join(root, 'review', sha(a.code) + '.recheck.json'), 'utf8')
            proof = replay(problem, a.code, a.receipt, body)
          } catch {
            exclusion = 'missing_or_invalid_replay'
            data.invalid++
          }
        }
        return {
          index: a.index,
          wave,
          role: 'goal',
          branch: a.branch,
          input: a.inputHash,
          checked: a.checking !== undefined,
          outcome:
            a.result === 'malformed'
              ? 'invalid'
              : a.result === 'accepted' && !proof
                ? 'unconfirmed'
                : a.result,
          started: a.modelStarted ?? a.started,
          ended: a.ended,
          modelMs: a.modelStarted ? (a.modelEnded ?? a.ended) - a.modelStarted : null,
          checkerMs: a.checking ? a.ended - a.checking : null,
          tokens: a.tokens ?? null,
          cached: a.cached ?? null,
          output: a.output ?? null,
          script: a.sourceHash,
          diagnostic: a.log ? sha(normalizedDiagnostic(a.log)) : undefined,
          proof,
          fault:
            a.result === 'fault' ? (a.checking ? 'checker_kill' : 'provider_fault') : undefined,
        }
      })
    // An incomplete reservation is neither a completed failure nor free work.
    // Proposals contain the meter even if the checker never returned a slot.
    if (!outcome) {
      const reservations = runEvents.filter((e) => e.type === 'reserve')
      for (const { wave, slots: reserved } of reservations) {
        for (const a of reserved) {
          if (slots.some((e) => e.index === a.index)) continue
          const proposal = runEvents.find(
            (e) => e.type === 'proposal' && e.slot.index === a.index,
          )?.slot
          slots.push({
            index: a.index,
            wave,
            role: 'goal',
            branch: a.branch,
            input: a.inputHash,
            checked: false,
            outcome: proposal ? 'fault' : 'pending',
            started: proposal?.modelStarted ?? a.started,
            ended: proposal?.modelEnded ?? null,
            tokens: proposal?.tokens ?? null,
            cached: proposal?.cached ?? null,
            output: proposal?.output ?? null,
            modelMs: proposal ? proposal.modelEnded - proposal.modelStarted : null,
            checkerMs: null,
            fault: 'unresolved_reservation',
          })
        }
      }
    }
    const limits = {
      started,
      ended: outcome?.ended ?? null,
      budget: +row.budget,
      minutes: +row.minutes,
      tokenLimit: null,
    }
    const totals = settle(limits, slots)
    if (recorded) {
      assert.equal(totals.knownTokens, recorded.tokens ?? recorded.knownTokens)
      assert.equal(totals.calls, recorded.attempts)
      assert.equal(totals.missingUsage, recorded.missingUsage ?? 0)
      assert.equal(totals.wallSeconds, recorded.wallMs / 1000)
      assert.equal(totals.knownCheckerSeconds, recorded.checkerMs / 1000)
      assert.equal(totals.knownModelSeconds, recorded.modelMs / 1000)
      if (!exclusion) assert.equal(totals.verified, recorded.verified)
      else data.reasons.push(source + '_' + exclusion)
    }
    data.entries.push({
      id: sha(run),
      source,
      protocol: header.approval.manifest,
      problem,
      definitions: packetsByTarget[problem]?.definitions ?? '',
      arm: row.policy,
      agents: +row.agents,
      model: header.approval.model,
      effort: header.approval.effort,
      worker: {
        revision,
        cli: header.approval.cli,
        docker: header.docker,
        prompt: header.writer,
        pins: hash(header.pins),
        memory: null,
      },
      hardware: null,
      ...limits,
      events: slots,
      parents: data.parents,
      audited: !exclusion,
      exclusion,
    })
    // Preserve the original worker on this row. Only a restart can change the next worker.
    const last = events.indexOf(records[i + 1])
    for (const event of events.slice(events.indexOf(record), last === -1 ? undefined : last)) {
      if (event.type === 'resume' || event.type === 'adjudication') revision = event.revision
    }
  }
  return data
}
