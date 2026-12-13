import { normalizedDiagnostic } from '../../server/forecast/policy.ts'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { breakdown } from '../team/breakdown.ts'
import { audit, design, type TrainingRow } from '../team/panel.ts'
import { localName } from '../team/memory.ts'
import { trainingDesign, trainingEvidence, reconcile } from '../team/training.ts'
import {
  empty,
  hash,
  lines,
  replay,
  settle,
  type Observation,
  type HistoryInput,
} from './history-ledger.ts'
import { copyDatabase } from './history-dashboard.ts'

type Row = ReturnType<typeof design>['rows'][number] | TrainingRow
type Reader = (file: string) => string

function trialRun(
  read: Reader,
  row: Row,
  source: string,
  protocol: string,
  raw?: string,
): HistoryInput {
  const c = row.config
  const assignment = {
    id: hash([protocol, c.name]),
    source,
    protocol,
    problem: c.problem,
    definitions: c.definitions,
    arm: row.condition,
    model: c.model,
    effort: c.effort,
    agents: c.arm === 'single' ? 1 : 3,
    hardware: null,
    budget: c.budget,
    minutes: c.minutes,
    tokenLimit: c.tokenLimit,
    parents: [protocol],
    audited: false,
  }
  if (!raw)
    return {
      ...assignment,
      worker: null,
      started: null,
      ended: null,
      events: [],
      exclusion: 'unstarted',
    }
  const journal = lines(raw)
  const [meta, start] = journal
  const end = journal.at(-1)
  assert.ok(start.run && start.problem === c.problem)
  const trials = journal.filter((e) => e.type === 'trial').map((e) => e.trial)
  const reservations = journal.filter((e) => e.type === 'reserve')
  const events = reservations.map((r): Observation => {
    const t = trials.find((t) => t.slot === r.slot)
    const usage = journal.find((e) => e.type === 'usage' && e.slot === r.slot)
    const fault = journal.find((e) => e.type === 'fault' && e.slot === r.slot)
    const meter = usage?.metadata ?? fault?.meter
    let proof
    let outcome: Observation['outcome'] = t?.outcome
    if (!t) outcome = fault || usage ? 'fault' : 'pending'
    else if (t.outcome === 'newLemma') outcome = 'helper'
    else if (t.outcome === 'failed') outcome = 'rejected'
    else if (t.outcome === 'goal') {
      try {
        const { code, receipt } = t.final
        proof = replay(c.problem, code, receipt, read('../review/' + sha(code) + '.recheck.json'))
        outcome = 'accepted'
      } catch {
        outcome = 'unconfirmed'
      }
    }
    return {
      index: r.slot,
      wave: r.slot,
      branch: r.branch,
      input: r.input,
      specialist: r.role,
      role: r.key === 'plan' ? 'plan' : r.key === 'goal' ? 'goal' : 'helper',
      checked: t?.proof !== undefined,
      started: r.started,
      ended: t?.ended ?? fault?.ended ?? usage?.ended ?? null,
      modelMs: usage ? usage.ended - r.started : null,
      checkerMs: null,
      script: t?.proof ? hash([r.key, r.deps, t.proof]) : undefined,
      diagnostic: t?.log ? sha(normalizedDiagnostic(t.log)) : undefined,
      tokens: meter?.tokens ?? null,
      cached: meter?.cached ?? null,
      output: meter?.output ?? null,
      outcome,
      proof,
      fault: fault ? (usage ? 'worker_fault' : 'provider_fault') : undefined,
    }
  })
  const limits = {
    ...assignment,
    started: start.started,
    ended: end.type === 'end' ? end.ended : null,
  }
  const result = settle(limits, events)
  const parts = breakdown([trials]).groups
  assert.equal(parts.final.checked, result.finalChecks)
  assert.equal(parts.helper.successes, result.helpers)
  return {
    ...limits,
    id: sha(start.run),
    events,
    parents: [protocol, sha(raw), meta.config],
    worker: {
      revision: meta.revision,
      cli: meta.cli,
      docker: meta.docker,
      prompt: start.promptVersion ?? 'legacy',
      pins: hash(meta.pins),
      memory: meta.snapshot ?? null,
    },
    restorationMs:
      journal[2]?.type === 'restored' && journal[2].ended !== undefined
        ? journal[2].ended - start.started
        : undefined,
  }
}

// Use only the bytes consumed by the existing panel and training auditors.
// Never run the execution branch of the live driver or open a source database.
export function team(root: string, tmp: string, filename: string) {
  const data = empty()
  const dir = join(root, 'team')
  const files = new Map<string, string>()
  const has = (file: string) => existsSync(join(dir, file))
  const read: Reader = (file) => {
    if (!files.has(file)) files.set(file, readFileSync(join(dir, file), 'utf8'))
    return files.get(file)!
  }
  const id = localName.parse(filename.split('.')[0])
  const input = JSON.parse(read(filename))
  const protocol = sha(read(filename))
  const training = filename.endsWith('.design.json')
  const source = training ? 'team-training' : input.snapshot ? 'team-memory' : 'team-panel'
  const train = training
    ? trainingDesign(
        input,
        read(has(id + '.candidates.json') ? id + '.candidates.json' : 'candidates.json'),
      )
    : null
  const plan = training ? null : design(input)
  const rows = train?.rows ?? plan!.rows
  for (const row of rows) {
    const file = row.config.name + '.jsonl'
    try {
      const record = trialRun(read, row, source, protocol, has(file) ? read(file) : undefined)
      data.entries.push(record)
    } catch {
      data.invalid++
      data.reasons.push(source + '_invalid_run')
      data.entries.push({ ...trialRun(read, row, source, protocol), exclusion: 'invalid_run' })
    }
  }
  const n = data.entries.filter((r) => r.started !== null).length
  try {
    assert.equal(data.invalid, 0)
    assert.ok(data.entries.every((r) => !r.events.some((e) => e.outcome === 'unconfirmed')))
    assert.ok(data.entries.slice(0, n).every((r) => r.ended !== null))
    let report
    let results
    if (train) {
      const evidence = trainingEvidence(train.rows, read)
      reconcile(
        copyDatabase(join(dir, train.memory + '.sqlite'), tmp, protocol + '.sqlite'),
        evidence.helpers,
        evidence.applications,
      )
      results = evidence.results
      report = JSON.parse(read(id + '.training.json'))
      assert.deepEqual(report, {
        design: protocol,
        journals: evidence.journals,
        results,
        facts: evidence.helpers.length,
        applications: evidence.applications.length,
      })
    } else if (plan) {
      assert.equal(input.name, id)
      assert.equal(read(id + '.order.json'), JSON.stringify(plan, null, 2) + '\n')
      const snapshot = plan.rows.find((r) => r.config.snapshot)?.config.snapshot
      if (snapshot) {
        const file = snapshot.name + '.frozen.sqlite'
        assert.ok(!has(file + '-wal') && !has(file + '-journal'))
        const bytes = readFileSync(join(dir, file))
        assert.equal(sha(bytes), snapshot.sha256)
        if (!existsSync(join(tmp, file)))
          writeFileSync(join(tmp, file), bytes, { mode: 0o600, flag: 'wx' })
      }
      results = audit(plan.rows.slice(0, n), read, tmp)
      if (n === rows.length) {
        report = JSON.parse(read(id + '.analysis.json'))
        assert.equal(report.protocol, plan.protocol)
      } else {
        report = JSON.parse(read(id + '.partial.json'))
        assert.equal(report.scheduled, rows.length)
        assert.equal(report.completed, n)
        assert.equal(report.unstarted, rows.length - n)
        assert.deepEqual(
          report.journalDigests,
          plan.rows.slice(0, n).map((r) => sha(read(r.config.name + '.jsonl'))),
        )
        data.reasons.push(source + '_partial_panel')
      }
      assert.deepEqual(report.results, results)
    }
    assert.ok(results)
    for (const [i, r] of results.entries()) {
      const entry = data.entries[i]
      const totals = settle({ ...entry, started: entry.started! }, entry.events)
      assert.equal(totals.calls, r.calls)
      assert.equal(totals.tokens, r.tokens)
      assert.equal(totals.verified, r.solved)
      assert.equal(totals.knownModelSeconds, r.modelMs / 1000)
      assert.equal(totals.wallSeconds, r.wallMs / 1000)
    }
    for (const entry of data.entries.slice(0, n)) {
      entry.audited = true
      entry.parents.push(hash(report))
    }
  } catch {
    if (!data.invalid) data.invalid++
    data.reasons.push(source + '_audit_incomplete_or_changed')
    for (const entry of data.entries) entry.exclusion ??= 'not_audited'
  }
  data.parents = [...files.values()].map(sha)
  return data
}
