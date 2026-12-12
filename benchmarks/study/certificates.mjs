// Local only. Review the entire stage before preparing any accepted proof.
// The index belongs to the owner. Only files under proofs/ omit arm labels.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inputsFor } from './controls.mjs'
import { review } from './report.mjs'
import { certificateSet } from '../../server/evaluation.ts'
import { sha } from '../../verifier/official/pins.ts'

const stage = process.argv[2]
const { read } = inputsFor(stage)
const raw = read(stage + '.jsonl')
const report = review(stage, raw)
const format = (value) => JSON.stringify(value, null, 2) + '\n'
assert.equal(read(stage + '.report.json'), format(report), 'Report differs from verified journal')
const { records, proofs } = certificateSet(raw, report)
const base = resolve('.data/review', stage + '-' + report.journal)
mkdirSync(resolve('.data/review'), { recursive: true, mode: 0o700 })
mkdirSync(base, { mode: 0o700 })
const dir = resolve(base, 'proofs')
mkdirSync(dir, { mode: 0o700 })
const save = (file, body) => writeFileSync(file, format(body), { flag: 'wx', mode: 0o600 })
for (const proof of proofs) save(resolve(dir, proof.sha256 + '.json'), proof)
save(resolve(base, 'private-index.json'), {
  stage,
  journal: report.journal,
  report: sha(format(report)),
  runs: report.runs.length,
  verifiedRuns: report.runs.filter((r) => r.verified).length,
  acceptedSlots: records.length,
  distinctSources: proofs.length,
  records,
})
console.log('Private review directory', base)
console.log('Accepted slots', records.length, 'Distinct proofs', proofs.length)
