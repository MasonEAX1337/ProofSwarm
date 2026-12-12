import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverage } from '../benchmarks/review/coverage.ts'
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
  const summary = { ...report, stage: 'pilot' }
  const format = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
  const index = {
    stage: 'pilot',
    journal: summary.journal,
    report: sha(format(summary)),
    runs: 1,
    verifiedRuns: 1,
    acceptedSlots: 2,
    distinctSources: 1,
    records: set.records,
  }
  const replay = {
    revision: 'a'.repeat(40),
    docker: 'sha256:' + 'b'.repeat(64),
    started: 10,
    ended: 20,
    certificate: sha(format(item)),
    problem: r.problem,
    sha256: item.sha256,
    receipt,
  }
  const files = {
    index: format(index),
    names: [item.sha256 + '.json'],
    proof: () => format(item),
    receipt: () => format(replay),
  }
  const result = coverage(raw, summary, files)
  assert.equal(result.receiptCoverage, 'complete')
  assert.deepEqual(
    [result.runsWithReplay, result.slotsWithReplay, result.checked.length],
    [1, 2, 1],
  )
  const partial = coverage(raw, summary, { ...files, receipt: () => undefined })
  assert.equal(partial.receiptCoverage, 'incomplete')
  assert.deepEqual(partial.missing, [item.sha256])
  assert.equal(partial.runsWithReplay, 0)
  for (const change of [
    { certificate: 'wrong' },
    { ended: 9 },
    { docker: 'different' },
    { problem: 'other' },
    { receipt: { ...receipt, sha256: 'wrong' } },
  ])
    assert.throws(() =>
      coverage(raw, summary, { ...files, receipt: () => format({ ...replay, ...change }) }),
    )
  assert.throws(() =>
    coverage(raw, summary, { ...files, index: format({ ...index, verifiedRuns: 2 }) }),
  )
  assert.throws(() => coverage(raw, summary, { ...files, names: [] }))
  assert.throws(() => coverage(raw, summary, { ...files, proof: () => format(item) + ' ' }))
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
