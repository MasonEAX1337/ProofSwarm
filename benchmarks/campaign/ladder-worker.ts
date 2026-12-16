// Deliberately no writer or database. The caller supplies exact archived bytes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runCheck } from '../../server/campaign/ladder-lean.ts'
assert(!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY)
const query = JSON.parse(readFileSync(0, 'utf8'))
const diagnostic = process.argv[2] === 'diagnostic'
if (diagnostic) assert(query.kind === 'helper')
console.log(JSON.stringify(await runCheck(query, diagnostic ? 'diagnostic' : undefined)))
