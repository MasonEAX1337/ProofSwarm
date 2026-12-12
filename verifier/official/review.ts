// CI uses only the known reference produced by helpers.ts. No private study inputs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { packageAccepted } from '../../server/evaluation.ts'
import { pack } from '../../benchmarks/review/batch.ts'
import { root, sha } from './pins.ts'

const { target, final } = JSON.parse(readFileSync(resolve(root, 'results/helpers.json'), 'utf8'))
assert.equal(target, 'OeisA158110.a_0')
const item = packageAccepted(target, final.code, final.receipt)
const data = pack([item])
const digest = sha(data)
const file = resolve(mkdtempSync(resolve(root, 'review-')), 'reference.json')
writeFileSync(file, data, { flag: 'wx', mode: 0o600 })
execFileSync(process.execPath, ['benchmarks/review/batch.ts', 'recheck', file, digest], {
  stdio: 'inherit',
})
const replay = JSON.parse(
  readFileSync(
    resolve('.data/review', 'rechecks-' + digest, item.sha256 + '.recheck.json'),
    'utf8',
  ),
)
assert.deepEqual(packageAccepted(target, item.code, replay.receipt), item)
assert.equal(replay.certificate, sha(JSON.stringify(item, null, 2) + '\n'))
console.log('Reconciled a blinded replay with the exact reference proof.')
