// Deliberately no writer or database. The caller supplies exact archived bytes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runCheck } from '../../server/campaign/ladder-lean.ts'
assert(!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY)
const query = JSON.parse(readFileSync(0, 'utf8'))
const mode = process.argv.at(2)
assert(mode === undefined || mode === 'diagnostic' || mode === 'extended' || mode === 'adaptive')
console.log(JSON.stringify(await runCheck(query, mode)))
