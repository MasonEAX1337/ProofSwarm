// No provider access or Lean calls. Exercise the complete journal reader in memory.
import assert from 'node:assert/strict'

import { crosscheck } from './crosscheck.mjs'
import { inputsFor } from './controls.mjs'
import { build, schedule, proposalInputs } from './protocol.mjs'
import { checkerKill, unexpectedEvent, remainingLimit } from './interruption.ts'
import { summarize } from './diagnostics.ts'
import { review, reviewSimulation, reviewCheckpoint, reviewInterrupted } from './report.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { studyRun } from '../../server/study.ts'

const settings = { model: 'fixture', effort: 'medium' }
for (const stage of process.argv.includes('--revision') ? ['revision'] : ['pilot', 'study']) {
  const amended = process.argv.includes('--amended') && stage === 'study'
  const { read, manifest, instructions, fingerprint, schema, writerHash } = proposalInputs(
    stage,
    amended,
  )
  if (amended) {
    const original = inputsFor(stage)
    for (const name of ['manifest.json', 'packets.json', 'schedule.csv', 'controls.jsonl'])
      assert.equal(read(name), original.read(name))
    assert.equal(writerHash, inputsFor('revision').manifest.writerSha256)
    assert.notEqual(writerHash, original.manifest.writerSha256)
    assert.ok(schema.properties.proof.pattern)
  }
  const packets = JSON.parse(read('packets.json'))
  const inputs = fingerprint()
  let prev = null
  const lines = []
  const append = (event) => {
    const line = JSON.stringify({ prev, ...event })
    lines.push(line)
    prev = sha(line)
  }
  const rows = schedule(stage)
  const faultAt =
    stage === 'study' && process.argv.includes('--oom')
      ? rows.findIndex((r, i) => i >= 3 && +r.agents === 3)
      : -1
  const discardAt =
    stage === 'study' && process.argv.includes('--discard')
      ? rows.findIndex((r, i) => i >= 6 && +r.agents === 1)
      : -1
  const faults = Number(discardAt >= 0) + Number(faultAt >= 0)
  const allowance = { spent: 0, limit: 500000, calls: 0, maxCalls: rows.length * 6 }
  append({
    type: 'start',
    stage,
    pins: manifest.pins,
    writer: writerHash,
    fixture: true,
    schema: sha(JSON.stringify(schema)),
    started: Date.now(),
    approval: {
      ...settings,
      tokenLimit: allowance.limit,
      ...(amended ? { revisionReview: sha('fixture') } : {}),
    },
    inputs,
  })
  for (const [i, row] of rows.entries()) {
    const r = build(row)
    append({ type: 'run', run: r.id, row, started: r.created })
    let sample = 0
    const malformed = [
      '   ',
      'x'.repeat(6001),
      Array(101).fill('x').join('\n'),
      Array(101).fill('x'.repeat(60)).join('\n'),
      'by skip',
    ]
    const outcome = await studyRun(r, packets[row.target], settings, allowance, {
      instructions,
      append,
      guard: () => {},
      propose: async () => {
        if (i === discardAt) throw Error(unexpectedEvent)
        return {
          metadata: { tokens: 21, cached: 10, output: 1 },
          response: JSON.stringify({
            proof: stage === 'revision' ? (malformed[sample++] ?? 'skip') : 'skip',
            note: '',
          }),
        }
      },
      check: async () => {
        if (i === faultAt && ++sample === 2) throw Error(checkerKill)
        return { ok: false, log: 'fixture' }
      },
    })
    if (i === faultAt) {
      assert.equal(outcome.fault, checkerKill)
      const prefix = lines.join('\n') + '\n'
      assert.throws(() => reviewCheckpoint(prefix, true))
      assert.throws(() => reviewSimulation(stage, prefix))
      const state = reviewInterrupted(prefix, true)
      assert.equal(state.completed, i + 1)
      assert.deepEqual(state.allowance, allowance)
      const evidence = ['create', 'attach', 'start', 'oom', 'die', 'destroy']
        .map(
          (e) =>
            state.details.checking +
            '000000 ' +
            e +
            ' proofswarm-00000000-aaaa-bbbb-cccc-123456789012 proofswarm-mathlib:4.33.1 ' +
            (e === 'die' ? '1' : '<no value>'),
        )
        .join('\n')
      append({
        type: 'adjudication',
        run: r.id,
        decision: 'retain-checker-oom',
        details: state.details,
        journal: state.journal,
        revision: 'a'.repeat(40),
        evidence,
        started: Date.now(),
      })
    } else if (i === discardAt) {
      assert.equal(outcome.fault, unexpectedEvent)
      const prefix = lines.join('\n') + '\n'
      const state = reviewInterrupted(prefix, true)
      assert.equal(state.missingUsage, 1)
      assert.equal(state.details.kind, 'discarded-event')
      assert.deepEqual(state.allowance, allowance)
      assert.throws(() => reviewCheckpoint(prefix, true))
      const remaining = 100000
      allowance.limit = remainingLimit(allowance.limit, allowance.spent, remaining)
      append({
        type: 'adjudication',
        run: r.id,
        decision: 'retain-unmetered-event',
        details: state.details,
        journal: state.journal,
        revision: 'b'.repeat(40),
        remaining,
        started: Date.now(),
      })
    } else assert.ok(!outcome.fault)
    if (stage === 'study' && (i === 2 || i === 8)) {
      append({ type: 'checkpoint', completed: i + 1, allowance, ended: Date.now() })
      const prefix = lines.join('\n') + '\n'
      const state = reviewCheckpoint(prefix, true)
      assert.equal(state.completed, i + 1)
      assert.deepEqual(state.allowance, allowance)
      assert.equal(state.readyForReview, false)
      assert.throws(() => reviewSimulation(stage, prefix))
      assert.throws(() => reviewCheckpoint(prefix.trimEnd(), true))
      append({ type: 'resume', checkpoint: state.journal, started: Date.now() })
    }
  }
  append({ type: 'end', allowance, ended: Date.now() })
  const data = lines.join('\n')
  const result = reviewSimulation(stage, data)
  if (stage === 'study') {
    crosscheck(result, manifest)
    const bad = structuredClone(result)
    bad.matchedAnalysis.interval95[1] = 1
    assert.throws(() => crosscheck(bad, manifest))
  }
  assert.equal(result.readyForReview, false)
  assert.throws(() => review(stage, data), /Synthetic journal/)
  assert.equal(result.calls, rows.length * 6 - (faultAt >= 0 ? 4 : 0) - (discardAt >= 0 ? 5 : 0))
  if (faultAt >= 0) {
    const fault = result.runs[faultAt]
    assert.deepEqual(
      [fault.fault, fault.attempts, fault.reserved, fault.unspent, fault.tokens],
      [true, 2, 3, 1, 42],
    )
    assert.equal(result.analysis.faults.length, faults)
    assert.equal(result.analysis.withoutFaultyBlocks.blocks, 24 - faults)
    assert.equal(result.matchedAnalysis.withoutFaultyBlocks.excluded, faults)
    assert.equal(result.interruptions.length, faults)
    const d = summarize(data).totals
    assert.equal(d.reasons.checkerFault.calls, 1)
    assert.equal(d.calls, result.calls)
    assert.equal(d.tokens, result.spent)
  }
  if (discardAt >= 0) {
    const r = result.runs[discardAt],
      g = result.totals.single
    assert.equal(result.spent, null)
    assert.equal(result.knownSpent, allowance.spent)
    assert.equal(result.missingUsage, 1)
    assert.equal(result.reportedCeiling, allowance.limit)
    assert.deepEqual(
      [r.tokens, r.attempts, r.fault, r.unspent, r.missingUsage],
      [null, 1, true, 0, 1],
    )
    assert.deepEqual([g.tokens, g.output, g.cached, g.tokensPerVerified], [null, null, null, null])
    const d = summarize(data)
    assert.equal(d.totals.knownTokens, allowance.spent)
    assert.equal(d.totals.tokens, null)
    assert.equal(d.totals.reasons.discardedEvent.tokens, null)
    assert.equal(d.byPolicy.single.knownTokens, g.knownTokens)
    assert.equal(d.byPolicy.single.reachedLean, g.attempts - 1)
  }
  if (stage === 'revision')
    assert.deepEqual(result.invalidBodies, {
      missingOrInvalidJSON: 0,
      empty: 3,
      overCharacters: 3,
      overLines: 3,
      overBoth: 3,
      other: 3,
    })
  else
    assert.equal(result.totals.single.duplicates, (5 * rows.length) / 3 - (discardAt >= 0 ? 5 : 0))
  assert.equal(result.totals.adaptive.tokensPerVerified, null)
  assert.throws(() => reviewSimulation(stage, lines.slice(0, -1).join('\n')))
  assert.throws(() => reviewSimulation(stage, data.replace('"history":[]', '"history":[123]')))
  // Rebuild the hash chain after each change so semantic checks are exercised.
  for (const mutate of [
    ...(discardAt >= 0
      ? [
          (e) => e.find((x) => x.decision === 'retain-unmetered-event').remaining++,
          (e) => (e.find((x) => x.decision === 'retain-unmetered-event').remaining = 1000000),
          (e) => (e.find((x) => x.slot?.log === unexpectedEvent).slot.tokens = 0),
          (e) => (e.find((x) => x.slot?.log === unexpectedEvent).slot.log = 'Other provider fault'),
        ]
      : []),
    ...(faultAt >= 0
      ? [
          (e) =>
            e.splice(
              e.findIndex((x) => x.type === 'adjudication'),
              1,
            ),
          (e) => (e.find((x) => x.type === 'adjudication').journal = sha('changed')),
          (e) => (e.find((x) => x.type === 'adjudication').evidence = 'missing'),
          (e) => (e.find((x) => x.slot?.result === 'unspent').slot.tokens = 1),
          (e) => (e.find((x) => x.slot?.result === 'fault').slot.log = 'Worker timed out'),
          (e) => (e.find((x) => x.type === 'outcome' && x.fault).fault = undefined),
        ]
      : []),
    ...(stage === 'study'
      ? [
          (e) => e.find((x) => x.type === 'checkpoint').completed--,
          (e) => e.find((x) => x.type === 'checkpoint').allowance.spent++,
          (e) => (e.find((x) => x.type === 'resume').checkpoint = sha('bad')),
        ]
      : []),
    (e) => e.at(-1).allowance.limit++,
    (e) => (e.find((x) => x.type === 'slot').slot.observedModel = 'other'),
    (e) => e.find((x) => x.type === 'reserve').slots[0].branch++,
    (e) => e.find((x) => x.type === 'proposal').slot.tokens++,
    (e) => e.find((x) => x.type === 'outcome').reserved--,
    (e) => (e[0].schema = 'f'.repeat(64)),
    (e) => (e[0].approval.revisionReview = amended ? undefined : sha('fixture')),
  ]) {
    const events = lines.map((line) => JSON.parse(line))
    mutate(events)
    let previous = null
    const changed = events
      .map((e) => {
        e.prev = previous
        const line = JSON.stringify(e)
        previous = sha(line)
        return line
      })
      .join('\n')
    assert.throws(() => reviewSimulation(stage, changed))
  }
  console.log(
    'Validated synthetic',
    amended ? 'amended study' : stage,
    'records:',
    result.calls,
    'slots',
  )
}
