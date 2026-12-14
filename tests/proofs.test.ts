import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import {
  decodeProof,
  generatedSource,
  proofBody,
  proofPacket,
  repair,
  InvalidProof,
} from '../server/proofs.ts'
import { inspectLean, verifierReady, isolated } from '../server/container.ts'
import { cliFailure, resetAuthIssue } from '../server/adapters.ts'
import { createRun, drive } from '../server/runner.ts'
import { summary, type Config, type Attempt, type Run } from '../shared.ts'

const config: Config = {
  problem: 'PS105',
  engine: 'proof',
  budget: 2,
  policy: 'single',
  agents: 1,
  minutes: 2,
}
const initial: Attempt = { index: 1, branch: 0, stage: 'goal', state: 'active', started: 0 }

test('proof writer accepts multiline tactics and fixes the target and audit', () => {
  const r = createRun(config)
  const valid = decodeProof(
    JSON.stringify({ proof: 'simp [Nat.mul_add, Nat.add_mul]\nomega', note: 'expand' }),
  )
  const src = generatedSource(r, { ...initial, ...valid })
  assert.ok(
    src.includes(
      'theorem candidate ' +
        r.target.goal +
        ' := by\n  simp [Nat.mul_add, Nat.add_mul]\n  omega\n#print axioms candidate\n',
    ),
  )
  for (const text of [
    '',
    'by simp',
    'admit',
    'exact sorryAx _ true',
    'sorry',
    'native_decide',
    'rfl\n#eval 1',
    'simp\ntheorem other : True := by trivial',
    'run_tac pure ()',
    'set_option maxHeartbeats 0 in simp',
    'exact h --',
    'simp\u202erfl',
    'simp\r#exit',
    'simpa using Lean.ofReduceBool',
    'x'.repeat(6001),
  ])
    assert.throws(() => proofBody(text), InvalidProof)
})

test('only the final named Lean diagnostic from the expected audit line counts', () => {
  const msg = {
    severity: 'information',
    pos: { column: 0, line: 8 },
    data: "'candidate' does not depend on any axioms",
  }
  const check = (m: typeof msg) => inspectLean(JSON.stringify(m), 0, 'candidate', 8).ok
  assert.equal(check(msg), true)
  assert.equal(check({ ...msg, pos: { line: 3, column: 0 } }), false)
  assert.equal(check({ ...msg, data: "'candidate' depends on axioms: [sorryAx]" }), false)
  assert.equal(check({ ...msg, severity: 'error' }), false)
  assert.equal(inspectLean(JSON.stringify(msg), 1, 'candidate', 8).ok, false)
  assert.throws(() => inspectLean('', 125, 'candidate', 8))
})

test('illegal proposals consume attempts and never reach host Lean', async () => {
  const r = createRun(config)
  let called = false
  await drive(
    r,
    () => {},
    async () => {
      called = true
      return { ok: true, log: '' }
    },
    async () => ({ tactic: 'admit', notes: '' }),
  )
  assert.equal(called, false)
  assert.equal(r.status, 'Exhausted')
  assert.equal(r.attempts[1].revisionOf, 1)
  assert.ok(r.attempts.every((a) => !a.code && a.state === 'pruned'))
})
test('auth rejection is distinct from usage exhaustion and hides raw provider output', () => {
  const reason = cliFailure('401 Unauthorized request for private-user')
  assert.match(reason, /codex login/)
  assert.doesNotMatch(reason, /private-user/)
  resetAuthIssue()
  assert.match(cliFailure('HTTP 429'), /usage limit/)
})
test('independent workers never see peer repairs and adaptive reservations avoid collisions', () => {
  const r = createRun({ ...config, policy: 'independent', agents: 3 })
  r.attempts = [{ ...initial, state: 'pruned', log: 'error: unsolved goals', tactic: 'rfl' }]
  const second = { ...initial, index: 2, branch: 1 }
  assert.equal(proofPacket(r, second).previous, undefined)
  r.policy = 'adaptive'
  assert.equal(proofPacket(r, second).previous?.proof, 'rfl')
  const reserved = new Set<string>()
  const choices = [0, 1, 2].map(
    (branch) => repair(r, { ...second, branch, sharedFrom: 0 }, reserved).tactic,
  )
  assert.equal(new Set(choices).size, 3)
})
const ready = await verifierReady()
test('CI has the pinned verifier', () => {
  if (process.env.REQUIRE_VERIFIER === '1') assert.ok(ready, 'Build the verifier before running CI')
})
test(
  'Docker rejects holes and verifies a generated script with no host fallback',
  { skip: !ready },
  async () => {
    assert.equal(
      (
        await isolated(
          'import Std\ntheorem candidate : False := by sorry\n#print axioms candidate\n',
        )
      ).ok,
      false,
    )
    const r = createRun({ ...config, engine: 'repair' })
    await drive(r, () => {})
    assert.equal(r.status, 'Verified')
    assert.equal(r.attempts[0].state, 'pruned')
    assert.match(r.attempts[0].log!, /Try this:/)
    assert.equal(r.attempts[1].revisionOf, 1)
    assert.match(r.attempts[1].tactic!, /simp only/)
    assert.ok(r.attempts.every((a) => a.verifier === 'docker'))
  },
)

// The fixture must receive Lean's actual failure before it will emit a repair.
// PATH is overridden for this subprocess only, keeping the user's CLI untouched.
test(
  'offline Codex CLI fixture receives real Docker diagnostics and repairs a proof',
  { skip: !ready },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'swarm-writer-'))
    try {
      await writeFile(
        join(dir, 'codex'),
        `#!/usr/bin/env node
const fs=require('node:fs')
if(process.argv[2]==='login'){console.log('Logged in using ChatGPT');process.exit(0)}
const prompt=fs.readFileSync(0,'utf8')
const schema=JSON.parse(fs.readFileSync('schema.json','utf8'))
if(!prompt.startsWith('Submit a concrete Lean tactic proof')||!prompt.includes('Never leave proof empty')||new RegExp(schema.properties.proof.pattern).test('   '))process.exit(10)
const req=JSON.parse(prompt.trim().split('\\n').at(-1))
if(!req.theorem.includes('candidate')||req.menu)process.exit(11)
if(req.attempt===2&&(!req.previous?.diagnostic.includes('unsolved goals')||req.previous.proof!=='simp [Nat.mul_add, Nat.add_mul]'))process.exit(12)
const proof=req.attempt===1?'simp [Nat.mul_add, Nat.add_mul]':'simp [Nat.add_mul, Nat.mul_add]\\nomega'
console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:110,output_tokens:35}}))
fs.writeFileSync('answer.json',JSON.stringify({proof,note:'fixture'}))
`,
        { mode: 0o700 },
      )
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
 import {createRun,drive} from './server/runner.ts'
 const r=createRun(${JSON.stringify(config)})
 await drive(r,()=>{})
 console.log(JSON.stringify(r))
 `,
        ],
        { env: { ...process.env, PATH: dir + ':' + process.env.PATH } },
      )
      const r: Run = JSON.parse(stdout)
      assert.equal(r.status, 'Verified', r.reason)
      assert.equal(summary([r]).tokens, 290)
      assert.equal(r.attempts[1].revisionOf, 1)
      assert.equal(r.attempts[1].verifier, 'docker')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)

test('the two policy totals are reproducible from generated sources and their recorded audits', async () => {
  const traces: Run[] = JSON.parse(await readFile('benchmarks/repair.json', 'utf8')).runs
  assert.equal(traces.length, 16)
  for (const r of traces) {
    assert.equal(r.engine, 'repair')
    assert.ok(r.attempts.length <= r.budget)
    const final = r.attempts.find((a) => a.stage === 'goal' && a.state === 'verified')!
    assert.ok(final)
    assert.match(final.log!, /'candidate' (depends on axioms|does not depend)/)
    assert.doesNotMatch(final.log!, /sorryAx/)
    for (const a of r.attempts) {
      assert.equal(a.verifier, 'docker')
      assert.equal(generatedSource(r, a), a.code)
    }
  }
  for (const [policy, attempts, duplicates] of [
    ['adaptive', 33, 0],
    ['independent', 36, 10],
  ] as const) {
    const s = summary(traces.filter((r) => r.policy === policy))
    assert.equal(s.verified, 8)
    assert.equal(s.attempts, attempts)
    assert.equal(s.duplicates, duplicates)
  }
})
