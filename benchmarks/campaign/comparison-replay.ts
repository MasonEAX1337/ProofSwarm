// An independent process gets archived bytes and the pinned Lean environment.
// There is no writer or access to the caller's login.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { inspect } from '../minif2f/verify.ts'
import { check } from '../../server/campaign/capability-lean.ts'
import { termUse } from '../../server/campaign/handoff-lean.ts'
import { read } from '../../server/campaign/store.ts'
import { hash } from '../../server/campaign/manifest.ts'
import type { ReviewInput, TrialIO } from '../../server/campaign/comparison.ts'

async function replay(file: string): ReturnType<TrialIO['review']> {
  const x = read(file) as ReviewInput
  assert(file.endsWith('/review-' + hash(x) + '.json') && /^putnam_\d{4}_[ab][1-6]$/.test(x.id))
  const bytes = (code: string) => {
    const source = readFileSync(join(dirname(file), 'sources', sha(code) + '.lean'), 'utf8')
    assert.equal(source, code)
    return source
  }
  const checks = []
  for (const v of x.checked) checks.push(await check(bytes(v.code)))
  if (!x.winner) return { checks }
  const blank = await check(bytes(x.blank!))
  const code = bytes(x.upstream!)
  const raw = await contestWorker(code, 180000)
  const result = inspect(code, x.id, raw)
  assert(result.ok)
  const upstream = { source: sha(code), worker: raw.worker, audit: result.receipt.audit }
  if (!x.without) return { checks, blank, upstream }
  const term = await termUse(bytes(x.winner))
  const deletion = await check(bytes(x.without))
  return { checks, blank, upstream, term, deletion }
}
if (import.meta.main) {
  assert(process.argv.length === 3 && !process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY)
  console.log(JSON.stringify(await replay(process.argv[2])))
}
