import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRun } from '../server/runner.ts'
import { generatedSource } from '../server/proofs.ts'
import { inspectOfficial } from '../server/mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { readCertificate, packageAccepted, certificateSet } from '../server/evaluation.ts'

test('review files omit arm metadata, require a matching receipt and rebuild the exact wrapper', () => {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    agents: 1,
    policy: 'single',
    engine: 'proof',
    budget: 1,
    minutes: 1,
  })
  const code = generatedSource(r, {
    index: 1,
    branch: 0,
    stage: 'goal',
    state: 'active',
    started: 0,
    tactic: 'simp',
  })
  const verdict = {
    verdict: 'accepted',
    reason: 'fixture',
    log:
      'OMA guard: ok\nOMA_AUDIT_' +
      'a'.repeat(32) +
      "\n'OMA.solution' depends on axioms: [propext]",
    problem: r.problem,
    file: 'proofs/' + r.problem + '.lean',
    ok: true,
    errors: [],
    theorem: 'OMA.solution',
    imports: r.target.official!.module,
    target: r.target.official!.target,
  }
  const { receipt } = inspectOfficial(r.target, code, 0, verdict)
  const item = packageAccepted(r.problem, code, receipt)
  const row = { target: r.problem, policy: 'adaptive', repetition: 1 }
  const start = { type: 'run', run: 'fixture', row }
  const win = (index: number) => ({
    type: 'slot',
    run: 'fixture',
    slot: { result: 'accepted', index, code, receipt },
  })
  const encode = (...events: object[]) => events.map((e) => JSON.stringify(e)).join('\n')
  const raw = encode(start, win(1), win(2))
  const report = { journal: sha(raw), readyForReview: true, runs: [{ ...row, verified: true }] }
  const set = certificateSet(raw, report)
  assert.deepEqual(set.proofs, [item])
  assert.deepEqual(
    set.records.map((r) => r.slot),
    [1, 2],
  )
  assert.throws(() => certificateSet(raw, { ...report, readyForReview: false }))
  assert.throws(() => certificateSet(raw + ' ', report))
  for (const altered of [
    encode(start),
    encode(start, win(1), win(1)),
    encode(start, { ...win(1), run: 'other' }),
  ])
    assert.throws(() => certificateSet(altered, { ...report, journal: sha(altered) }))
  assert.deepEqual(Object.keys(item).sort(), ['code', 'pins', 'problem', 'sha256'])
  assert.equal(readCertificate(item).target.id, r.problem)
  assert.throws(() => packageAccepted(r.problem, code, { ...receipt, sha256: 'a'.repeat(64) }))
  for (const altered of [
    code.replace('simp', 'sorry'),
    code.replace('OMA.solution', 'other'),
    code + '#print axioms OMA.solution\n',
    code.replace('simp', '  simp'),
  ])
    assert.throws(() => readCertificate({ ...item, code: altered, sha256: sha(altered) }))
  assert.throws(() => readCertificate({ ...item, pins: { ...versions, mathlib: 'old' } }))
  assert.throws(() => readCertificate({ ...item, arm: 'independent' }))
})
