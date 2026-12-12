import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { inputsFor } from './controls.mjs'
import {
  schedule,
  build,
  approvedInputs,
  checkerHash,
  proposalInputs,
  limits,
} from './protocol.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { frozenPrompt, auditAccepted } from '../../server/study.ts'
import { generatedSource, repairParent } from '../../server/proofs.ts'
import { checkMeter, checkReservation, checkAllowance } from '../../server/studyAudit.ts'
import {
  checkOom,
  checkerKill,
  unexpectedEvent,
  checkDiscarded,
  remainingLimit,
} from './interruption.ts'
import { estimate } from './estimate.mjs'

const sum = (items, fn) => items.reduce((n, x) => n + fn(x), 0)
export function review(stage, raw) {
  return audit(stage, raw, false)
}

export function reviewSimulation(stage, raw) {
  return audit(stage, raw, true)
}

// A clean checkpoint can authorize the next assigned block, never a result.
// Recompute the entire prefix, including positive replays and usage, first.
export function reviewCheckpoint(raw, fixture = false) {
  return audit('study', raw, fixture, true)
}

export function reviewInterrupted(raw, fixture = false) {
  return audit('study', raw, fixture, false, true)
}

function audit(stage, raw, fixture, checkpoint = false, interrupted = false) {
  let previous = null
  const lines = raw.trimEnd().split('\n')
  const events = lines.map((line) => {
    const event = JSON.parse(line)
    assert.equal(event.prev, previous)
    previous = sha(line)
    return event
  })
  let cursor = 0
  function next(type, run) {
    const e = events[cursor++]
    assert.equal(e?.type, type, 'Missing or reordered ' + type)
    if (run) assert.equal(e.run, run)
    return e
  }
  const header = next('start')
  assert.equal(header.stage, stage)
  const { read, manifest, instructions, fingerprint, schema, writerHash } = proposalInputs(
    stage,
    !!header.approval.revisionReview,
  )
  const packets = JSON.parse(read('packets.json'))
  assert.deepEqual(header.pins, manifest.pins)
  assert.equal(header.writer, writerHash)
  assert.deepEqual(header.inputs, fingerprint())
  if (fixture) {
    assert.equal(header.fixture, true)
    assert.equal(header.approval.model, 'fixture')
  } else {
    assert.equal(header.fixture, undefined, 'Synthetic journal cannot authorize a live stage')
    assert.deepEqual(header.approval, approvedInputs(stage).approval)
    assert.match(header.revision, /^[a-f0-9]{40}$/)
    assert.equal(header.checker, checkerHash())
    assert.deepEqual(header.limits, limits)
    assert.match(header.docker, /^sha256:[a-f0-9]{64}$/)
    const controls = read('controls.jsonl')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    for (const t of manifest.targets)
      assert.ok(
        controls.some(
          (c) =>
            c.target === t.id &&
            c.image === header.docker &&
            c.manifest === header.approval.manifest &&
            c.pass &&
            !c.ok,
        ),
        'Missing matching import control',
      )
  }
  // Original pilot journals predate the separate schema field.
  if (stage !== 'pilot' || header.schema !== undefined)
    assert.equal(header.schema, sha(JSON.stringify(schema)))
  const rows = schedule(stage)
  let previousEnd = header.started
  assert.ok(Number.isSafeInteger(previousEnd))
  const runs = []
  const invalidBodies = {
    missingOrInvalidJSON: 0,
    empty: 0,
    overCharacters: 0,
    overLines: 0,
    overBoth: 0,
    other: 0,
  }
  const ids = new Set()
  let spent = 0,
    calls = 0
  let idleMs = 0
  let ceiling = header.approval.tokenLimit
  let missingUsage = 0
  let runnerRevision = header.revision
  const interruptions = []
  for (const row of rows) {
    if (events[cursor]?.type === 'checkpoint') {
      assert.equal(stage, 'study')
      const pause = next('checkpoint')
      assert.ok(
        runs.length > 0 && runs.length % 3 === 0 && rows[runs.length - 1].block !== row.block,
        'Checkpoint inside a block',
      )
      assert.equal(pause.completed, runs.length)
      assert.ok(Number.isSafeInteger(pause.ended) && pause.ended >= previousEnd)
      checkAllowance(pause.allowance, ceiling, rows.length * 6, spent, calls)
      const digest = sha(lines.slice(0, cursor).join('\n') + '\n')
      if (checkpoint && cursor === events.length) {
        assert.equal(sha(raw), digest, 'Checkpoint must end with a full journal line')
        return {
          stage,
          readyForReview: false,
          completed: runs.length,
          allowance: pause.allowance,
          ...(missingUsage ? { missingUsage } : {}),
          journal: digest,
          revision: runnerRevision,
          docker: header.docker,
        }
      }
      const resume = next('resume')
      assert.equal(resume.checkpoint, digest)
      if (!fixture) assert.match(resume.revision, /^[a-f0-9]{40}$/)
      assert.ok(Number.isSafeInteger(resume.started) && resume.started >= pause.ended)
      idleMs += resume.started - pause.ended
      previousEnd = resume.started
    }
    const start = next('run')
    assert.deepEqual(start.row, row)
    assert.ok(Number.isSafeInteger(start.started) && start.started >= previousEnd)
    const id = start.run
    assert.ok(id && !ids.has(id))
    ids.add(id)
    const r = build(row)
    let wave = 0,
      matched = false,
      solved = false
    const slots = []
    let stopped
    let end = start.started
    while (events[cursor]?.type === 'reserve') {
      assert.ok(!solved && !stopped && slots.length < 6)
      const reservation = next('reserve', id)
      assert.equal(reservation.wave, ++wave)
      assert.equal(reservation.slots.length, r.agents)
      const waveStart = end
      const batch = []
      for (const [branch, original] of reservation.slots.entries()) {
        const proposal = events[cursor]?.type === 'proposal' ? next('proposal', id) : null
        const event = next('slot', id)
        const a = event.slot
        for (const entry of [reservation, proposal, event].filter(Boolean)) {
          assert.equal(entry.wave, wave)
          assert.equal(entry.model, header.approval.model)
          assert.equal(entry.effort, header.approval.effort)
        }
        assert.ok(
          Number.isSafeInteger(a.started) &&
            a.started >= waveStart &&
            Number.isSafeInteger(a.ended),
        )
        assert.ok(a.ended - start.started <= 3600000)
        assert.equal(a.index, slots.length + 1)
        assert.equal(a.branch, branch)
        assert.equal(a.stage, 'goal')
        assert.equal(a.revisionOf, repairParent(r, a)?.index)
        assert.deepEqual(
          a.history,
          r.attempts
            .filter((x) => row.policy === 'adaptive' || x.branch === branch)
            .map((x) => x.index),
        )
        assert.equal(a.inputHash, sha(frozenPrompt(r, a, packets[row.target], instructions)))
        assert.equal(original.inputHash, a.inputHash)
        if (stopped) {
          assert.equal(proposal, null)
          assert.ok(a.ended >= end && a.started <= a.ended)
          assert.equal(original.state, 'active')
          assert.deepEqual(a, { ...original, state: 'error', result: 'unspent', ended: a.ended })
          assert.deepEqual(
            Object.keys(original).sort(),
            [
              'index',
              'branch',
              'stage',
              'state',
              'started',
              'history',
              'inputHash',
              ...(a.revisionOf === undefined ? [] : ['revisionOf']),
            ].sort(),
          )
          end = a.ended
          slots.push(a)
          continue
        }
        assert.ok(spent < ceiling)
        if (a.result === 'fault' && a.log === unexpectedEvent) {
          assert.equal(stage, 'study')
          assert.equal(proposal, null)
          checkDiscarded(original, a)
          assert.ok(
            Number.isSafeInteger(a.modelStarted) &&
              a.modelStarted >= a.started &&
              a.modelStarted >= end &&
              a.ended >= a.modelStarted,
          )
          calls++
          missingUsage++
          stopped = a
          end = a.ended
          slots.push(a)
          continue
        }
        checkReservation(original, a, proposal?.slot)
        checkMeter(header.approval, a)
        assert.ok(a.started <= a.modelStarted)
        assert.ok(
          a.modelStarted >= end && a.modelStarted <= a.modelEnded && a.modelEnded <= a.ended,
        )
        assert.match(a.outputHash, /^[a-f0-9]{64}$/)
        spent += a.tokens
        calls++
        if (a.result === 'malformed') {
          assert.ok(!a.code && !proposal && a.state === 'pruned')
          if (stage === 'revision') {
            if (a.invalidBody === null) invalidBodies.missingOrInvalidJSON++
            else {
              const { characters, lines } = a.invalidBody
              assert.deepEqual(a.invalidBody, { characters, lines })
              assert.ok(
                Number.isSafeInteger(characters) &&
                  Number.isSafeInteger(lines) &&
                  characters >= lines &&
                  lines >= 0 &&
                  (lines === 0) === (characters === 0),
              )
              if (!characters) invalidBodies.empty++
              else if (characters > 6000 && lines > 100) invalidBodies.overBoth++
              else if (characters > 6000) invalidBodies.overCharacters++
              else if (lines > 100) invalidBodies.overLines++
              else invalidBodies.other++
            }
          }
        } else {
          assert.equal(a.invalidBody, undefined)
          assert.equal(a.code, generatedSource(r, a))
          assert.equal(a.sourceHash, sha(a.code))
          assert.equal(proposal?.slot.code, a.code)
          assert.ok(a.checking >= a.modelEnded && a.ended >= a.checking)
          if (a.result === 'accepted') {
            assert.equal(a.state, 'verified')
            auditAccepted(r, a.code, a.receipt)
            solved = true
          } else if (a.result === 'fault') {
            assert.equal(stage, 'study')
            assert.equal(a.state, 'error')
            assert.equal(a.log, checkerKill)
            assert.equal(a.receipt, undefined)
            stopped = a
          } else assert.ok(a.result === 'rejected' && a.state === 'pruned' && a.log)
        }
        end = a.ended
        batch.push(a)
        slots.push(a)
      }
      r.attempts.push(...batch)
      if (solved && !stopped && sum(slots, (a) => a.tokens) <= 50000) matched = true
    }
    const outcome = next('outcome', id)
    assert.equal(outcome.accepted, solved)
    assert.equal(outcome.reserved, slots.length)
    assert.ok(outcome.ended >= end)
    previousEnd = outcome.ended
    assert.equal(outcome.fault, stopped?.log)
    assert.ok(stopped || solved || slots.length === 6)
    for (const a of slots.filter((a) => a.result === 'accepted')) {
      const replay = next('replay', id)
      assert.ok(replay.ok && replay.index === a.index)
      auditAccepted(r, a.code, replay.receipt)
      assert.ok(replay.ended >= previousEnd)
      previousEnd = replay.ended
    }
    if (stopped) {
      const journal = sha(lines.slice(0, cursor).join('\n') + '\n')
      const details = {
        row: row.row,
        slot: stopped.index,
        ...(stopped.log === unexpectedEvent
          ? {
              kind: 'discarded-event',
              input: stopped.inputHash,
              modelStarted: stopped.modelStarted,
            }
          : { source: stopped.sourceHash, checking: stopped.checking }),
        ended: stopped.ended,
      }
      if (interrupted && cursor === events.length) {
        assert.equal(sha(raw), journal)
        return {
          stage,
          readyForReview: false,
          completed: runs.length + 1,
          allowance: { limit: ceiling, maxCalls: rows.length * 6, spent, calls },
          journal,
          revision: runnerRevision,
          docker: header.docker,
          details,
          ...(missingUsage ? { missingUsage } : {}),
        }
      }
      const decision = next('adjudication', id)
      assert.equal(decision.journal, journal)
      assert.match(decision.revision, /^[a-f0-9]{40}$/)
      assert.deepEqual(decision.details, details)
      if (details.kind === 'discarded-event') {
        assert.equal(decision.decision, 'retain-unmetered-event')
        assert.equal(decision.evidence, undefined)
        ceiling = remainingLimit(ceiling, spent, decision.remaining)
      } else {
        assert.equal(decision.decision, 'retain-checker-oom')
        assert.equal(decision.remaining, undefined)
        checkOom(decision.evidence, stopped)
      }
      assert.ok(Number.isSafeInteger(decision.started) && decision.started >= previousEnd)
      idleMs += decision.started - previousEnd
      previousEnd = decision.started
      runnerRevision = decision.revision
      interruptions.push({
        ...details,
        journal,
        revision: runnerRevision,
        ...(decision.evidence
          ? { evidence: sha(decision.evidence) }
          : { knownAtStop: spent, remaining: decision.remaining }),
      })
    }
    const charged = slots.filter((a) => a.result !== 'unspent')
    const metered = charged.filter((a) => a.tokens !== undefined)
    const completeUsage = charged.length === metered.length
    const sources = charged.map((a) => a.sourceHash).filter(Boolean)
    runs.push({
      target: row.target,
      repetition: +row.repetition,
      policy: row.policy,
      verified: solved,
      fault: !!stopped,
      matched,
      attempts: charged.length,
      ...(stage === 'study'
        ? { reserved: slots.length, unspent: slots.length - charged.length }
        : {}),
      duplicates: sources.length - new Set(sources).size,
      malformed: slots.filter((a) => a.result === 'malformed').length,
      rejected: slots.filter((a) => a.result === 'rejected').length,
      ...(completeUsage
        ? {}
        : {
            missingUsage: charged.length - metered.length,
            knownTokens: sum(metered, (a) => a.tokens),
          }),
      tokens: completeUsage ? sum(metered, (a) => a.tokens) : null,
      cached: completeUsage ? sum(metered, (a) => a.cached) : null,
      output: completeUsage ? sum(metered, (a) => a.output) : null,
      modelMs: sum(charged, (a) => (a.modelEnded ?? a.ended) - a.modelStarted),
      checkerMs: sum(slots, (a) => (a.checking ? a.ended - a.checking : 0)),
      wallMs: outcome.ended - start.started,
    })
  }
  assert.ok(!checkpoint && !interrupted, 'Study already complete')
  const finish = next('end')
  assert.equal(cursor, events.length)
  assert.ok(finish.ended >= previousEnd)
  checkAllowance(finish.allowance, ceiling, rows.length * 6, spent, calls)
  const totals = {}
  for (const policy of ['single', 'independent', 'adaptive']) {
    const group = runs.filter((r) => r.policy === policy)
    const total = Object.fromEntries(
      [
        'verified',
        'matched',
        'attempts',
        ...(stage === 'study' ? ['reserved', 'unspent', 'fault'] : []),
        'duplicates',
        'malformed',
        'rejected',
        'tokens',
        'cached',
        'output',
        'modelMs',
        'checkerMs',
        'wallMs',
      ].map((key) => [key, sum(group, (r) => Number(r[key]))]),
    )
    const unknown = sum(group, (r) => r.missingUsage ?? 0)
    if (unknown) {
      total.knownTokens = sum(group, (r) => r.knownTokens ?? r.tokens)
      total.missingUsage = unknown
      total.tokens = total.output = total.cached = null
    }
    totals[policy] = {
      ...total,
      runs: group.length,
      tokensPerVerified: !unknown && total.verified ? total.tokens / total.verified : null,
    }
  }
  return {
    stage,
    journal: sha(raw),
    readyForReview: !fixture,
    ...(header.approval.revisionReview
      ? {
          revisionReview: header.approval.revisionReview,
          writer: header.writer,
          schema: header.schema,
        }
      : {}),
    invalidBodies: stage === 'revision' ? invalidBodies : undefined,
    calls,
    ...(missingUsage
      ? { missingUsage, knownSpent: spent, spent: null, reportedCeiling: ceiling }
      : { spent }),
    elapsedMs: finish.ended - header.started,
    ...(idleMs ? { idleMs } : {}),
    ...(interruptions.length ? { interruptions } : {}),
    totals,
    runs,
    analysis: stage === 'study' ? estimate(runs) : undefined,
    matchedAnalysis:
      stage === 'study' ? estimate(runs.map((r) => ({ ...r, verified: r.matched }))) : undefined,
  }
}
if (import.meta.main) {
  const stage = process.argv[2]
  const { read, path } = inputsFor(stage)
  if (process.argv[3] === '--interrupted') {
    assert.equal(stage, 'study')
    console.log(reviewInterrupted(read('study.jsonl')))
    process.exit(0)
  }
  if (process.argv[3] === '--checkpoint') {
    assert.equal(stage, 'study')
    console.log(reviewCheckpoint(read('study.jsonl')))
    process.exit(0)
  }
  const report = review(stage, read(stage + '.jsonl'))
  const body = JSON.stringify(report, null, 2) + '\n'
  writeFileSync(path(stage + '.report.json'), body, { flag: 'wx', mode: 0o600 })
  console.log(report.totals, sha(body))
}
