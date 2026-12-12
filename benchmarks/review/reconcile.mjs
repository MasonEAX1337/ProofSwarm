// Read-only owner check. Does not execute proofs, start inference or send data.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { inputsFor } from '../study/controls.mjs'
import { review } from '../study/report.mjs'
import { coverage } from './coverage.ts'

const [stage, receipts, ...extra] = process.argv.slice(2)
assert.ok(
  receipts && !extra.length && statSync(receipts).isDirectory(),
  'Supply a stage and local replay directory',
)
const { read } = inputsFor(stage)
const raw = read(stage + '.jsonl')
const report = review(stage, raw)
assert.equal(
  read(stage + '.report.json'),
  JSON.stringify(report, null, 2) + '\n',
  'Changed stage report',
)
const root = resolve('.data/review', stage + '-' + report.journal)
const dir = resolve(root, 'proofs')
const summary = coverage(raw, report, {
  index: readFileSync(resolve(root, 'private-index.json'), 'utf8'),
  names: readdirSync(dir),
  proof: (name) => readFileSync(resolve(dir, name), 'utf8'),
  receipt: (name) => {
    const file = resolve(receipts, name)
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined
  },
})
console.log(JSON.stringify(summary, null, 2))
if (summary.missing.length) process.exitCode = 2
