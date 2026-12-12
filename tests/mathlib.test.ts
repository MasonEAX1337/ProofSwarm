import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availableEngines, finiteStep, type Attempt, type Config } from '../shared.ts'
import { directTarget, official, replayCode } from '../server/official.ts'
import { createRun, drive, resolveTarget } from '../server/runner.ts'
import { proofPacket, generatedSource, repair } from '../server/proofs.ts'
import { checkerMounts, inspectOfficial } from '../server/mathlib.ts'
import { matchRecord, reference } from '../server/evidence.ts'
import { sha, versions } from '../verifier/official/pins.ts'

const config: Config = {
  problem: finiteStep,
  engine: 'repair',
  policy: 'adaptive',
  budget: 4,
  agents: 3,
  minutes: 5,
}
const attempt: Attempt = { branch: 0, index: 1, started: 0, stage: 'goal', state: 'active' }
const target = official.find((t) => t.id === finiteStep)!
const code = replayCode(finiteStep)
const verdict = {
  verdict: 'accepted',
  reason: 'kernel accepted',
  errors: [],
  ok: true,
  theorem: 'OMA.solution',
  problem: finiteStep,
  imports: target.official!.module,
  target: target.official!.target,
  file: 'proofs/' + finiteStep + '.lean',
  log:
    'OMA guard: ok\nOMA_AUDIT_' +
    '1'.repeat(32) +
    "\n'OMA.solution' depends on axioms: [propext, Classical.choice, Quot.sound]",
}

test('Docker Desktop workers only mount read-only Linux volume subpaths and check the pins', () => {
  const args = checkerMounts({ volume: 'proofswarm-test' })
  assert.deepEqual(
    args.filter((arg) => arg.startsWith('type=')),
    [
      'type=volume,src=proofswarm-test,volume-subpath=lean,dst=/opt/lean,readonly,volume-nocopy',
      'type=volume,src=proofswarm-test,volume-subpath=fc,dst=/template,readonly,volume-nocopy',
      'type=volume,src=proofswarm-test,volume-subpath=oma,dst=/pinned,readonly,volume-nocopy',
    ],
  )
  assert.ok(args.includes('PROOFSWARM_FC=' + versions.formalConjectures))
  assert.ok(args.includes('PROOFSWARM_MATHLIB=' + versions.mathlib))
  assert.ok(
    args.some((arg) => arg.startsWith('PROOFSWARM_CHECKSUMS=') && arg.includes('tools/check.sh')),
  )
})

test('Linux CI keeps the existing read-only prefix, project and source bind mounts', () => {
  const mounts = checkerMounts({ prefix: '/linux/lean' }).filter((arg) => arg.startsWith('type='))
  assert.equal(mounts[0], 'type=bind,src=/linux/lean,dst=/opt/lean,readonly')
  assert.ok(mounts.every((arg) => arg.startsWith('type=bind,') && arg.endsWith(',readonly')))
  assert.deepEqual(
    mounts.slice(1).map((arg) => arg.split('dst=')[1].split(',')[0]),
    ['/template', '/pinned/tools', '/pinned/data', '/pinned/reductions'],
  )
})

test('only direct pinned theorems get generated templates', () => {
  const p = {
    id: 'A.x',
    module: 'FormalConjectures.OEIS.«123»',
    decl: 'A.x',
    file: 'FormalConjectures/OEIS/123.lean',
    lean: 'theorem x : True',
    kind: 'open',
    title: 'Test',
    source: 'OEIS',
    fields: [],
  }
  const t = directTarget(p, {})!
  assert.equal(t.official?.target, 'type_of% @A.x')
  assert.deepEqual(Object.keys(availableEngines(t)), ['proof'])
  assert.equal(directTarget({ ...p, erdosState: 'solved in 2026' }, {})?.field, 'Known')
  assert.equal(directTarget({ ...p, id: 'A.variants.x', erdosState: 'solved' }, {})?.field, 'Open')
  assert.equal(directTarget(p, { 'A.x': ['A.answer'] }), undefined)
  for (const invalid of [
    { module: 'Mathlib' },
    { module: 'FormalConjectures.Foo\nimport Other' },
    { id: '../file' },
    { decl: 'A.x := by trivial' },
    { lean: '' },
  ])
    assert.equal(directTarget({ ...p, ...invalid }, {}), undefined)
})

test('official runs cannot use host tactics or replay a reference as a search policy', () => {
  for (const engine of ['local', 'codex', 'reference'] as const)
    assert.equal(resolveTarget({ ...config, engine }), undefined)
  assert.equal(
    resolveTarget({
      ...config,
      engine: 'reference',
      problem: 'PS105',
      budget: 1,
      policy: 'single',
    }),
    undefined,
  )
  assert.equal(resolveTarget({ ...config, problem: 'OeisA158110.a_0' }), undefined)
  assert.throws(() => replayCode('other'))
})

test('the generated Mathlib proof and the model prompt share a fixed target', () => {
  const run = createRun({ ...config, engine: 'proof' })
  const a = { ...attempt, tactic: 'intro n lo hi\nomega' }
  const packet = proofPacket(run, a)
  assert.equal(packet.lean, '4.33.1')
  assert.deepEqual(packet.imports, [target.official!.module])
  assert.equal(packet.statement, target.goal)
  const text = generatedSource(run, a)
  assert.ok(text.startsWith('import ' + packet.imports[0] + '\n'))
  assert.ok(text.includes('theorem ' + packet.theorem + ' := by\n  intro n lo hi\n  omega'))
  assert.ok(!text.includes('#print') && !text.includes('PrimeNat'))
  assert.throws(() => generatedSource(run, { ...a, tactic: 'sorry' }))
})

test('adaptive witnesses skip equivalent bounds and regenerate the reviewed Mathlib proof', () => {
  const run = createRun(config)
  const reserved = new Set<string>()
  const batch = [0, 1, 2].map((branch) => repair(run, { ...attempt, branch }, reserved))
  assert.deepEqual(
    batch.map((x) => x.notes),
    [1, 2, 4].map((k) => 'Search exponents 1 through ' + k),
  )
  assert.equal(generatedSource(run, { ...attempt, ...batch[2] }), code)
  assert.equal(code.match(/by norm_num/g)?.length, 18)
})

test('checker acceptance requires matching metadata, the guard, a clean audit and exit zero', () => {
  const accepted = inspectOfficial(target, code, 0, verdict)
  assert.equal(accepted.receipt?.sha256, sha(code))
  assert.throws(() => inspectOfficial(target, code, 0, null))
  assert.throws(() => inspectOfficial(target, code, 0, {}))
  for (const bad of [
    { target: 'True' },
    { imports: 'Other' },
    { problem: 'Other' },
    { verdict: 'fault' },
    { ok: false },
    { errors: ['invalid'] },
    { theorem: 'other' },
    { file: 'proofs/wrong.lean' },
    { log: '' },
    { log: verdict.log.replace('propext', 'sorryAx') },
    { log: verdict.log.replace('OMA guard: ok', '') },
  ])
    assert.throws(() => inspectOfficial(target, code, 0, { ...verdict, ...bad }))
  assert.throws(() => inspectOfficial(target, code, 1, verdict))
  assert.throws(() => inspectOfficial(target, code, 2, { ...verdict, verdict: 'fault' }))
  const rejected = inspectOfficial(target, code, 1, { ...verdict, verdict: 'rejected', ok: false })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.receipt, undefined)
})

test('recorded CI results are invalidated by any change to the source or pins', () => {
  const receipt = { ...versions, sha256: sha(code), verdict }
  const data = { run: '123', commit: '1'.repeat(40), receipts: [receipt] }
  assert.equal(matchRecord(target, code, data)?.sha256, sha(code))
  assert.equal(matchRecord(target, code + ' ', data), undefined)
  assert.equal(matchRecord(official[1], code, data), undefined)
  for (const k of Object.keys(versions))
    assert.equal(
      matchRecord(target, code, { ...data, receipts: [{ ...receipt, [k]: 'wrong' }] }),
      undefined,
    )
})

test('a paused run cannot silently resume against a different revision', async () => {
  const r = structuredClone(createRun(config))
  r.target.official!.checker = 'stale'
  await drive(r, () => {})
  assert.equal(r.status, 'Paused')
  assert.match(r.reason!, /changed/)
  assert.equal(r.attempts.length, 0)
})

test('both committed reference files match the recorded CI verdicts', () => {
  for (const t of official) {
    const { code, evidence } = reference(t)
    assert.ok(evidence?.run, t.id)
    assert.equal(evidence.sha256, sha(code))
    assert.equal(evidence.verdict.problem, t.id)
  }
})
