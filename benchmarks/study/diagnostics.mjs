// Private, descriptive diagnostics only. No execution or changes to study inputs.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { inputsFor } from './controls.mjs'
import { review } from './report.mjs'
import { summarize } from './diagnostics.ts'

const stage = process.argv[2]
const { read, path } = inputsFor(stage)
const raw = read(stage + '.jsonl')
const report = review(stage, raw)
const format = (item) => JSON.stringify(item, null, 2) + '\n'
assert.equal(read(stage + '.report.json'), format(report), 'Report differs from verified journal')
const data = summarize(raw)
assert.equal(data.totals.calls, report.calls)
assert.equal(data.totals.tokens, report.spent)
assert.equal(data.totals.knownTokens, report.knownSpent ?? report.spent)
assert.equal(data.totals.missingUsage, report.missingUsage ?? 0)
for (const [policy, total] of Object.entries(report.totals)) {
  const row = data.byPolicy[policy]
  assert.equal(row.calls, total.attempts)
  assert.equal(row.tokens, total.tokens)
  assert.equal(row.knownTokens, total.knownTokens ?? total.tokens)
  assert.equal(row.missingUsage, total.missingUsage ?? 0)
  assert.equal(row.reachedLean, total.attempts - total.malformed - row.missingUsage)
  assert.equal(
    Object.values(row.repeats).reduce((a, b) => a + b, 0),
    total.duplicates,
  )
}
writeFileSync(
  path(stage + '.diagnostics.json'),
  format({ stage, journal: report.journal, ...data }),
  { flag: 'wx', mode: 0o600 },
)
console.log(data.totals)
