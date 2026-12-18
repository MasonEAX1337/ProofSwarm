// A separate, operator-assisted fork of a closed result. Never mutate a study
// or award a writer a solution for a local proof.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'
import {
  assemble,
  direct,
  helper,
  name,
  type Target,
  type Split,
} from '../../server/campaign/assembly.ts'
import { query, term, type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import { partialUpper, partialSubmission } from '../../server/campaign/partial-upper.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'

export function checkLocalAssembly(
  t: Target,
  s: Split,
  proof: string,
  saved: { proof: string; source: string },
  check: (q: Query) => Checked,
) {
  const parsed = partialSubmission(JSON.stringify({ proof, note: '' }))
  assert(parsed.ok && parsed.tactic === proof)
  const construction = helper(t, s, 1, saved.proof)
  assert.equal(sha(construction), saved.source)
  const built = assemble(t, s, [proof, saved.proof])
  const workers = new Set<string>()
  function run(q: Query) {
    const v = check(q)
    assert.equal(sha(q.code), v.source)
    for (const id of v.probe ? [v.worker, v.probe.worker] : [v.worker]) {
      assert(id && !workers.has(id))
      workers.add(id)
    }
    if (q.kind === 'full' && v.ok) {
      const receipt = v.receipt as Record<string, unknown> & { verdict: { verdict: string } }
      assert.equal(receipt.sha256, v.source)
      assert.equal(receipt.verdict.verdict, 'accepted')
      for (const [k, val] of Object.entries(versions)) assert.equal(receipt[k], val)
    }
    return v
  }
  function repeated(q: Query) {
    const a = run(q)
    if (!a.ok) return false
    for (let i = 0; i < 2; i++) {
      const b = run(q)
      if (!b.ok || b.log !== a.log) return false
    }
    return true
  }
  const stop = (reason: string) => ({ verified: false as const, reason })
  const upper = helper(t, s, 0, proof)
  if (!repeated(query(t, upper, 'helper'))) return stop('helper')
  const blank = run(query(t, helper(t, s, 0, 'skip'), 'helper'))
  if (blank.ok || !blank.log.includes('unsolved goals')) return stop('helper_blank')
  if (!run(query(t, construction, 'helper')).ok) return stop('construction')
  if (!repeated(query(t, built.code))) return stop('original')
  const empty = run(query(t, direct(t, 'skip')))
  if (empty.ok || !empty.log.includes('unsolved goals')) return stop('blank')
  const dep = run(term(t, built.code, 2))
  if (!dep.ok || !dep.used) return stop('unused')
  for (const [i, code] of built.without.entries()) {
    const cut = run(query(t, code))
    if (cut.ok || !cut.log.includes('Unknown identifier `' + name(i) + '`')) return stop('deletion')
  }
  return { verified: true as const, upper: sha(upper), original: sha(built.code) }
}

// Only allow a digest-selected private tactic body. Reconstruct the helper
// and original from the audited parent rather than accepting arbitrary Lean files.
export function localFork(
  digest: string,
  ledger: string,
  manifest: string,
  verify: (q: Query) => Checked,
) {
  assertPinned()
  assert.match(digest, /^[0-9a-f]{64}$/)
  const key = partialUpper.key
  const rows = read(join(root, key, 'events.json'))
  assert(rows.at(-1).digest === ledger && rows.at(-1).detail.stop === 'futility')
  const plan = rows[0].detail.plan
  assert.equal(hash(plan), manifest)
  const env = environment()
  assert.equal(plan.environment.image, env.image)
  assert.deepEqual(plan.versions, versions)
  const folder = join(root, 'checks', 'local')
  const proof = readFileSync(join(folder, digest + '.txt'), 'utf8')
  assert.equal(sha(proof), digest)
  const archive = join(folder, 'sources')
  mkdirSync(archive, { recursive: true, mode: 0o700 })
  const checks: { q: Omit<Query, 'code'>; v: Checked; ms: number }[] = []
  const attribution = {
    calls: 0,
    scored: false,
    autonomous: false,
    origin: 'offline_fork',
    ledger,
    manifest,
    digest,
  }
  const result = checkLocalAssembly(
    plan.targets[0],
    plan.handoff.split,
    proof,
    plan.savedConstruction,
    (q) => {
      const { code, ...request } = q
      const file = join(archive, sha(code) + '.lean')
      retain(file, code)
      const bytes = readFileSync(file, 'utf8')
      assert.equal(bytes, code)
      const now = Date.now()
      const v = verify({ ...request, code: bytes })
      checks.push({ q: request, v, ms: Date.now() - now })
      console.error('Isolated check', checks.length, q.kind, v.ok, Date.now() - now)
      return v
    },
  )
  const data = { ...attribution, env, checks, result }
  const receipt = hash(data)
  retain(join(folder, receipt + '.json'), data)
  return {
    ...attribution,
    ...result,
    receipt,
    checks: checks.length,
    ms: checks.reduce((n, c) => c.ms + n, 0),
  }
}
