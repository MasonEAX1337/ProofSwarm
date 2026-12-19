// Deliberately no writer or database. The caller supplies exact archived bytes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hindman, signatureSource, signatureText } from '../../server/campaign/hindman.ts'
import { helperWorker } from '../../server/mathlib.ts'
import { byId } from '../../server/official.ts'
import { sha } from '../../verifier/official/pins.ts'
import { runCheck } from '../../server/campaign/ladder-lean.ts'
assert(!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY)
const query = JSON.parse(readFileSync(0, 'utf8'))
const mode = process.argv.at(2)
assert(mode === undefined || mode === 'diagnostic' || mode === 'extended' || mode === 'adaptive')
if (query.kind === 'signatures' && query.id === hindman.id) {
  const m = byId(hindman.id)?.official
  assert(mode === 'adaptive' && m && !m.reference && query.code === signatureSource(m.module))
  const raw = await helperWorker(m.module, query.code, 360000)
  console.log(
    JSON.stringify({
      worker: raw.worker,
      source: sha(query.code),
      ok: true,
      log: signatureText(raw.code, raw.out),
    }),
  )
} else console.log(JSON.stringify(await runCheck(query, mode, process.argv.at(3) === 'bounded')))
