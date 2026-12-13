import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { reviewDemo } from '../server/forecast/review.ts'
import { readJournal, openPlan, appendResult } from '../benchmarks/forecast/reviews.ts'

test('T15 pending reviews survive restart and reject late sealing, lost tips, tampering and duplicate outcomes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'forecast-reviews-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const [a, b] = reviewDemo().history
  assert.throws(() => openPlan(root, a.plan, 1), /before/)
  const first = openPlan(root, a.plan, 0)
  assert.equal(readJournal(root).tip, first.digest)
  assert.throws(() => openPlan(root, b.plan, 100), /pending/)
  assert.throws(() => appendResult(root, first.digest, a.result, 0), /future/)
  assert.throws(() => appendResult(root, '', a.result, 50), /tip/)
  const result = appendResult(root, first.digest, a.result, 50)
  assert.deepEqual(result, a)
  assert.throws(() => appendResult(root, first.digest, a.result, 50))
  assert.throws(() => readJournal(root, first.digest), /tip/)
  assert.deepEqual(readJournal(root, a.digest).history, [a])
  const next = openPlan(root, b.plan, 100)
  assert.equal(next.previous, a.digest)
  assert.equal(appendResult(root, next.digest, b.result, 160).decision, 'checkpoint')
  const file = join(root, '000001.result.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace('synthetic outcomes', 'rewritten'))
  assert.throws(() => readJournal(root), /digest/)
})
