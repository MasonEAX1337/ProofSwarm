// This entry point accepts certificate bytes via stdin. No live adapter or campaign commands.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { certify } from '../../server/campaign/official.ts'
const ms = Number(process.argv[2])
assert(Number.isInteger(ms) && ms > 0 && ms <= 180000)
console.log(JSON.stringify(await certify(JSON.parse(readFileSync(0, 'utf8')), ms)))
