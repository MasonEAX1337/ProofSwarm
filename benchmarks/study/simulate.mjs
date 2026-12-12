// No provider access or Lean calls. Exercise the complete journal reader in memory.
import assert from 'node:assert/strict'

import { inputsFor } from './controls.mjs'
import { build, schedule, proposalInputs } from './protocol.mjs'
import { review, reviewSimulation, reviewCheckpoint } from './report.mjs'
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
      propose: async () => ({
        metadata: { tokens: 21, cached: 10, output: 1 },
        response: JSON.stringify({
          proof: stage === 'revision' ? (malformed[sample++] ?? 'skip') : 'skip',
          note: '',
        }),
      }),
      check: async () => ({ ok: false, log: 'fixture' }),
    })
    assert.ok(!outcome.fault)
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
  assert.equal(result.readyForReview, false)
  assert.throws(() => review(stage, data), /Synthetic journal/)
  assert.equal(result.calls, rows.length * 6)
  if (stage === 'revision')
    assert.deepEqual(result.invalidBodies, {
      missingOrInvalidJSON: 0,
      empty: 3,
      overCharacters: 3,
      overLines: 3,
      overBoth: 3,
      other: 3,
    })
  else assert.equal(result.totals.single.duplicates, (5 * rows.length) / 3)
  assert.equal(result.totals.adaptive.tokensPerVerified, null)
  assert.throws(() => reviewSimulation(stage, lines.slice(0, -1).join('\n')))
  assert.throws(() => reviewSimulation(stage, data.replace('"history":[]', '"history":[123]')))
  // Rebuild the hash chain after each change so semantic checks are exercised.
  for (const mutate of [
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
