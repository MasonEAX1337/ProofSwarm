// Reproduce the draw, inspect the actual scheduler, and lint wrappers only.
// Failure histories are fixtures. No Codex request or Lean execution is made.
import './plan.mjs'
import { readFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createRun } from '../../server/runner.ts'
import { plan, allocate } from '../../server/search.ts'
import { generatedSource, proofPacket } from '../../server/proofs.ts'
import { assertPinned, sha, oma } from '../../verifier/official/pins.ts'
const get = (name) => readFileSync(resolve(import.meta.dirname, '../../.data/v0.4', name), 'utf8')
const manifest = JSON.parse(get('manifest.json'))
const packets = JSON.parse(get('packets.json'))
assert.equal(manifest.executionEnabled, false)
assert.equal(manifest.targets.length, 13)
assert.equal(new Set(manifest.targets.map((t) => t.module)).size, 13)
const [head, ...raw] = get('schedule.csv').trim().split('\n')
const columns = head.split(',')
const rows = raw.map((line) => Object.fromEntries(line.split(',').map((v, i) => [columns[i], v])))
assert.equal(rows.length, 75)
assert.equal(rows.filter((r) => r.stage === 'study').length, 72)
const root = mkdtempSync(resolve(tmpdir(), 'proofswarm-lint-'))
mkdirSync(resolve(root, 'proofs'))
assertPinned()
let count = 0
try {
  for (const t of manifest.targets) {
    const group = rows.filter((r) => r.target === t.id)
    assert.equal(group.length, t.stage === 'pilot' ? 3 : 6)
    assert.equal(t.packetSha256, sha(JSON.stringify(packets[t.id])))
    for (const row of group) {
      assert.equal(row.stage, t.stage)
      assert.equal(row.engine, 'proof')
      assert.equal(+row.budget, 6)
      assert.equal(+row.minutes, 60)
      const run = createRun({
        problem: t.id,
        engine: 'proof',
        budget: +row.budget,
        minutes: +row.minutes,
        policy: row.policy,
        agents: +row.agents,
      })
      assert.ok(run.target.official && !run.target.official.reference && !run.target.lemma)
      assert.equal(run.agents, row.policy === 'single' ? 1 : 3)
      for (let n = 0; n < 6; n += run.agents) {
        const branches = allocate(run, run.agents)
        assert.deepEqual(branches, run.agents === 1 ? [0] : [0, 1, 2])
        const wave = branches.map((branch, i) => ({
          index: n + i + 1,
          branch,
          ...plan(run, branch),
          started: 0,
          state: 'active',
        }))
        run.attempts.push(...wave)
        for (const a of wave) {
          assert.equal(a.stage, 'goal')
          const packet = proofPacket(run, a)
          assert.equal(packet.statement, packets[t.id].statement)
          assert.equal(packet.theorem, packets[t.id].theorem)
          assert.deepEqual(packet.imports, packets[t.id].imports)
          const seen = [packet.previous, ...packet.otherAttempts]
            .filter(Boolean)
            .map((x) => x.diagnostic)
            .sort()
          const expected = run.attempts
            .filter(
              (b) => b.state === 'pruned' && (row.policy === 'adaptive' || b.branch === a.branch),
            )
            .map((b) => b.log)
            .sort()
          assert.deepEqual(seen, expected)
          count++
        }
        for (const a of wave)
          Object.assign(a, { state: 'pruned', tactic: 'skip', log: 'fixture ' + a.index })
      }
    }
    const run = createRun({
      problem: t.id,
      engine: 'proof',
      policy: 'single',
      budget: 1,
      minutes: 5,
      agents: 1,
    })
    const code = generatedSource(run, {
      index: 1,
      branch: 0,
      stage: 'goal',
      started: 0,
      state: 'active',
      tactic: 'skip',
    })
    const filename = 'proofs/' + t.id + '.lean'
    writeFileSync(resolve(root, filename), code)
    const lint = JSON.parse(
      execFileSync(
        'python3',
        ['-I', resolve(oma, 'tools/lint.py'), filename, resolve(oma, 'data/catalog.json')],
        { cwd: root, encoding: 'utf8' },
      ),
    )
    assert.equal(lint.ok, true)
    assert.equal(lint.problem, t.id)
    assert.equal(lint.imports, t.module)
    assert.equal(lint.target, run.target.official.target)
    console.log('Template lint OK', t.id)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
assert.equal(count, 450)
const arms = ['adaptive', 'independent', 'single']
for (const id of new Set(rows.map((r) => r.block))) {
  const group = rows.filter((r) => r.block === id)
  assert.deepEqual(group.map((r) => r.policy).sort(), arms)
  assert.equal(new Set(group.map((r) => r.target)).size, 1)
  assert.equal(new Set(group.map((r) => r.repetition)).size, 1)
}
for (const cell of new Set(rows.map((r) => r.cell))) {
  const study = rows.filter((r) => r.cell === cell && r.stage === 'study')
  const blocks = [...new Set(study.map((r) => r.block))]
  assert.equal(
    new Set(
      blocks.map((b) =>
        study
          .filter((r) => r.block === b)
          .map((r) => r.policy)
          .join(','),
      ),
    ).size,
    6,
  )
}
console.log(
  'PASS: 13 lint-only templates, 25 matched blocks, 75 planned runs, 450 simulated slots. Zero model calls and zero submitted proofs.',
)

import { estimate } from './estimate.mjs'
// Artificial binary outcomes only. No synthetic result is saved as evidence.
const fixture = rows
  .filter((r) => r.stage === 'study')
  .map((r) => ({
    target: r.target,
    policy: r.policy,
    repetition: Number(r.repetition),
    verified: false,
    fault: false,
  }))
const tied = estimate(fixture)
assert.equal(tied.adaptiveMinusIndependent, 0)
assert.deepEqual(tied.interval95, [0, 0])
assert.equal(tied.bootstrapResamples, 531441)
const allWins = estimate(fixture.map((r) => ({ ...r, verified: r.policy === 'adaptive' })))
assert.equal(allWins.wins, 24)
assert.equal(allWins.passesNumericalThreshold, true)
assert.deepEqual(allWins.interval95, [1, 1])
const one = structuredClone(fixture)
one.find((r) => r.policy === 'independent').verified = true
one.find((r) => r.policy === 'single').fault = true
const result = estimate(one)
assert.equal(result.losses, 1)
assert.equal(result.adaptiveMinusIndependent, -1 / 24)
assert.equal(result.faults.length, 1)
assert.deepEqual(result.withoutFaultyBlocks, {
  blocks: 23,
  excluded: 1,
  adaptiveMinusIndependent: 0,
})
assert.equal(
  estimate(fixture.map((r) => ({ ...r, fault: true }))).withoutFaultyBlocks
    .adaptiveMinusIndependent,
  null,
)
assert.equal(result.passesNumericalThreshold, false)
assert.deepEqual(result.interval95, [-3 / 24, 0])
assert.throws(() => estimate(fixture.slice(1)))
assert.throws(() => estimate([...fixture, fixture[0]]))
assert.throws(() =>
  estimate([
    ...fixture,
    { ...fixture[0], target: manifest.targets.find((t) => t.stage === 'pilot').id },
  ]),
)
console.log(
  'PASS: synthetic ties, all wins, a one-run loss, fault tracking, paired uncertainty, missing, duplicate and pilot rejection.',
)
