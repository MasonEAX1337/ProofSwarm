import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'
import { byId } from '../../server/official.ts'
import { inspectOfficial } from '../../server/mathlib.ts'
import { direct, type Target } from '../../server/campaign/assembly.ts'
import { recoverCandidate } from '../../server/campaign/candidate-recovery.ts'
import { hyperperfectBody } from '../../server/campaign/hyperperfect-proof.ts'
import { query } from '../../server/campaign/ladder-lean.ts'
import type { Check } from '../../server/campaign/director-verify.ts'
import { hash, environment } from '../../server/campaign/manifest.ts'
import { retain, root } from '../../server/campaign/store.ts'
import type { PendingValidation } from '../../server/campaign/structure.ts'
import { study } from './structure-study.ts'

// Only this digest comes from the historical survey. Never read the earlier
// tuples, certificates, scripts, model turns or verification receipts.
const originalSurvey = '1e589824b903ee4c39168a2c95e7fb0d0bd77a3ac39ec3fd8d1f5f43d219ed58'
export function replayStudy(expected = originalSurvey, k = 7, allowance = 200_000_000) {
  const pending: PendingValidation[] = []
  const data = study(k, allowance, (row) => pending.push(row))
  assert.equal(hash(data), expected, 'Structural survey drift')
  assert.equal(data.primary.status, 'complete')
  assert.equal(data.control.status, 'complete')
  assert.deepEqual(data.primary.hits, data.control.hits)
  assert(data.steps <= allowance)
  for (const row of pending) {
    const window = data.survey.tests.find((x) => hash(x.request) === hash(row.request))
    assert(window && window.result.status === 'budget' && row.steps === window.result.steps)
  }
  return { data, pending }
}

const script = 'benchmarks/campaign/lucas.py'
export function propose(bases: string[]) {
  const out = execFileSync('.data/certificates-env/bin/python', ['-I', script], {
    input: JSON.stringify(bases),
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 256 * 1024,
    env: { PATH: process.env.PATH },
  })
  return JSON.parse(out)
}

export async function verifyRecovery(t: Target, code: string, archive: () => string, check: Check) {
  const workers = new Set<string>(),
    nonces = new Set<string>()
  const problem = {
    id: t.id,
    name: t.id,
    field: t.family,
    goal: t.goal,
    official: {
      ...versions,
      module: t.module,
      target: 'type_of% @' + t.decl,
      path: '',
    },
  }
  for (const stage of ['initial', 'repeat', 'replay', 'deletion']) {
    const deleted = stage === 'deletion'
    const source = deleted ? direct(t, 'skip') : archive()
    if (!deleted) assert.equal(sha(source), sha(code), 'Archived proof changed')
    const v = await check(query(t, source), stage !== 'initial')
    assert(v.worker && !workers.has(v.worker) && !v.memory, 'Worker failure or reuse')
    workers.add(v.worker)
    assert.equal(v.source, sha(source))
    assert.equal(v.ok, !deleted, v.log.slice(0, 900))
    if (deleted) {
      assert.match(v.log, /unsolved goals/)
      assert(!v.receipt)
      continue
    }
    const receipt = v.receipt as { verdict: unknown }
    const checked = inspectOfficial(problem, source, 0, receipt.verdict)
    assert(checked.ok && checked.receipt)
    assert.deepEqual(checked.receipt, receipt)
    const nonce = checked.receipt.verdict.log.match(/^OMA_AUDIT_[a-f0-9]{32}$/m)![0]
    assert(!nonces.has(nonce), 'Duplicate audit')
    nonces.add(nonce)
  }
  assert.equal(sha(archive()), sha(code), 'Archived proof changed')
}

export async function recoverStructural(check: Check) {
  const start = Date.now()
  const base = join(root, 'checks', 'structural-recovery')
  mkdirSync(base, { recursive: true, mode: 0o700 })
  const folder = mkdtempSync(join(base, 'run-'))
  const save = (file: string, value: unknown) => retain(join(folder, file), value)
  const id = 'HyperperfectNumber.two_hyperperfect_characterization'
  const checks: string[] = [],
    attempts: string[] = []
  let phase = 'setup',
    verifierMs = 0
  const finish = (status: string, details: object = {}) => {
    const report = {
      id,
      status,
      phase,
      folder,
      calls: 0,
      tokens: 0,
      attempts,
      checks,
      verifierMs,
      elapsedMs: Date.now() - start,
      ...details,
    }
    save('result.json', report)
    return report
  }
  try {
    assertPinned()
    const official = byId(id)
    assert(official?.official && !official.official.reference)
    assert.equal(official.official.target, 'type_of% @' + id)
    assert.equal(official.official.module, 'FormalConjectures.Wikipedia.HyperperfectNumber')
    const t: Target = {
      id,
      decl: id,
      module: official.official.module,
      goal: official.goal,
      context: '',
      family: 'hyperperfect',
      difficulty: 0,
    }
    const snapshot = () => {
      const { image, revision } = environment()
      assert.match(image, /^sha256:[a-f0-9]{64}$/)
      return {
        image,
        revision,
        versions,
        originalSurvey,
        t,
        inputs: [
          script,
          'benchmarks/campaign/structure-study.ts',
          'benchmarks/campaign/structure-control.ts',
          'server/campaign/structure.ts',
          'server/campaign/candidate-recovery.ts',
          'server/campaign/hyperperfect-proof.ts',
          'benchmarks/campaign/structural-recovery.ts',
          'benchmarks/campaign/director.ts',
          'server/campaign/assembly.ts',
          'server/campaign/ladder-lean.ts',
          'benchmarks/campaign/independent.ts',
          'server/mathlib.ts',
        ].map((path) => ({ path, sha: sha(readFileSync(path)) })),
      }
    }
    const pins = snapshot()
    save('pins.json', pins)
    phase = 'survey'
    const { data, pending } = replayStudy()
    save('survey.json', { data, pending, digest: hash(data), pendingDigest: hash(pending) })
    const survey = {
      windows: data.survey.tests.length,
      steps: data.steps,
      pending: pending.length,
      ms: Date.now() - start,
      digest: hash(data),
    }
    phase = 'certification'
    for (const row of pending) {
      const began = Date.now()
      const candidate = recoverCandidate(row, propose)
      const evidence = { row, candidate, ms: Date.now() - began }
      const digest = hash(evidence)
      save(digest + '.json', evidence)
      attempts.push(digest)
      if (candidate.status !== 'ready') continue
      phase = 'assembly'
      const source = direct(t, hyperperfectBody(candidate.factors, candidate.tree))
      const file = 'proof.lean'
      save(file, source)
      phase = 'verification'
      const load = () => readFileSync(join(folder, file), 'utf8')
      await verifyRecovery(t, source, load, async (q, fresh) => {
        assertPinned()
        assert.deepEqual(snapshot(), pins)
        const before = Date.now()
        try {
          const v = await check(q, fresh)
          const record = { digest, q, v, fresh, ms: Date.now() - before }
          const key = hash(record)
          save(key + '.json', record)
          checks.push(key)
          return v
        } finally {
          verifierMs += Date.now() - before
        }
      })
      assert.deepEqual(snapshot(), pins)
      return finish('verified', {
        survey,
        source: sha(source),
        certificateMs: evidence.ms,
        divisors: candidate.divisors,
        nodes: candidate.tree.length,
      })
    }
    return finish('no_verified_candidate', { survey })
  } catch (err) {
    finish('stopped', { reason: String(err).slice(0, 1200) })
    console.error('Recovery stopped. Private evidence in ' + folder)
    throw err
  }
}
