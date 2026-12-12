// No provider access or Lean calls. Exercise the complete journal reader in memory.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { file, manifest } from './controls.mjs'
import { build, schedule } from './execute.mjs'
import { review } from './report.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { studyRun } from '../../server/study.ts'

const settings = { model: 'fixture', effort: 'medium' }
const read = (name) => readFileSync(file(name), 'utf8')
const packets = JSON.parse(read('packets.json'))
const inputs = Object.fromEntries(
  ['manifest.json', 'schedule.csv', 'packets.json', 'controls.jsonl'].map((f) => [f, sha(read(f))]),
)
for (const stage of ['pilot', 'study']) {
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
    writer: manifest.writerSha256,
    started: Date.now(),
    approval: { ...settings, tokenLimit: allowance.limit },
    inputs,
  })
  for (const row of rows) {
    const r = build(row)
    append({ type: 'run', run: r.id, row, started: r.created })
    const outcome = await studyRun(r, packets[row.target], settings, allowance, {
      append,
      guard: () => {},
      propose: async () => ({
        metadata: { tokens: 21, cached: 10, output: 1 },
        response: JSON.stringify({ proof: 'skip', note: '' }),
      }),
      check: async () => ({ ok: false, log: 'fixture' }),
    })
    assert.ok(!outcome.fault)
  }
  append({ type: 'end', allowance, ended: Date.now() })
  const data = lines.join('\n')
  const result = review(stage, data)
  assert.equal(result.calls, rows.length * 6)
  assert.equal(result.totals.single.duplicates, (5 * rows.length) / 3)
  assert.equal(result.totals.adaptive.tokensPerVerified, null)
  assert.throws(() => review(stage, lines.slice(0, -1).join('\n')))
  assert.throws(() => review(stage, data.replace('"history":[]', '"history":[123]')))
  console.log('Validated synthetic', stage, 'records:', result.calls, 'slots')
}
