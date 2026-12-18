import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  eligibleStatement,
  reviewedContext,
  definitionControl,
  validateSelectionControls,
} from '../server/campaign/selection-target.ts'
import { sha } from '../verifier/official/pins.ts'
import { direct, type Target } from '../server/campaign/assembly.ts'
import { selectGap, enoughForGap, selection } from '../server/campaign/selection.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type Plan, type IO } from '../server/campaign/ladder.ts'
import { hash } from '../server/campaign/manifest.ts'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'

const t: Target = {
  id: 'Demo.demo',
  decl: 'Demo.demo',
  module: 'FormalConjectures.Demo',
  family: 'fixture',
  difficulty: 34,
  context: '',
  goal: 'Set.Infinite {n : ℕ | n.factorial ∣ 2 ^ n}',
}
const fact = '∀ a : ℕ, ∃ b : ℕ, a < b ∧ Nat.Prime b'
const script = (s: string) =>
  'classical\nhave piece : ' +
  s +
  ' := by\n  exact broken\napply Set.infinite_of_forall_exists_gt\nintro i\nobtain ⟨b,h,p⟩ := piece i\nexact ⟨b,combine p,h⟩'
const log = (n: number, line = 7) =>
  'does not compile\n' +
  Array(n)
    .fill('OMASubmission_0.lean:' + line + ':4: error: unknown constant')
    .join('\n')
function screen(s: string) {
  const code = direct(t, script(s))
  return selectGap(t, code, { source: sha(code), worker: 'fixture', ok: false, log: log(1) })
}
test('a change of origin in the index does not turn the same predicate into a new task', () => {
  const original = {
    ...t,
    goal: 'Set.Infinite {index : ℕ | Nat.factorial (index + 1) ∣ 3 ^ index}',
  }
  const code = direct(original, script('∀ b : ℕ, ∃ m : ℕ, b ≤ m ∧ Nat.factorial m ∣ 3 ^ (m - 1)'))
  assert.equal(
    selectGap(original, code, { source: sha(code), worker: 'fixture', ok: false, log: log(1) })
      .reason,
    'same_predicate',
  )
})
test('selection requires an independent task and a nontrivial continuation', () => {
  assert.deepEqual(screen(fact).split?.facts, [fact])
  for (const g of [
    '∀ u : ℕ, ∃ v : ℕ, u < v ∧ Nat.factorial v ∣ 2 ^ v',
    'Set.Infinite {k : ℕ | k.factorial ∣ 2 ^ k}',
    'False',
    'True',
    '∀ k : ℕ, k = k',
  ])
    assert(!screen(g).split, g)
  const code = direct(t, 'classical\nhave x : ' + fact + ' := by\n  exact broken\nexact x')
  assert(!selectGap(t, code, { source: sha(code), worker: 'w', ok: false, log: log(1) }).split)
  assert(!selectGap(t, code, { source: 'stale', worker: 'w', ok: false, log: log(1) }).split)
  const min = { calls: 1, tokens: 65000, seconds: 6860 }
  assert(enoughForGap(min))
  for (const x of [{ calls: 0 }, { seconds: 6859 }, { tokens: 64999 }])
    assert(!enoughForGap({ ...min, ...x }))
})

async function run(mode: string) {
  let now = 1
  const db = new BudgetLedger(':memory:', () => now)
  const names = ['Nat.add_comm']
  const p: Plan = {
    study: selection.key,
    excludedThreads: [sha('prior')],
    targets: [t],
    feedback: 'selection-v1',
    index: hash(names),
    policy: 'frozen',
    controls: 'gate',
    environment: { model, image: 'fixture', revision: 'test', cli: 'cli' },
  }
  const roles: string[] = [],
    prompts: string[] = []
  let workers = 0,
    helpers = 0
  const io: IO = {
    async write(session, prompt, reset) {
      const role = session.split('/').at(-1)!
      assert.equal(reset, !roles.includes(role))
      roles.push(role)
      prompts.push(prompt)
      if (mode === 'time') now += 4100000
      const n = roles.length
      const specialist = role === 'specialist'
      if (specialist) helpers++
      const proof = specialist
        ? helpers === 3 && mode !== 'fail'
          ? 'exact closed'
          : 'exact wrong' + helpers
        : mode === 'direct'
          ? 'exact done'
          : mode === 'no_gap' || mode === 'stalled' || (mode === 'late' && n < 5)
            ? 'exact rejected' + n
            : script(fact)
      const tok = mode === 'overshoot' ? 521000 : 20000
      return {
        thread: mode === 'old' ? 'prior' : mode === 'reuse' ? 'reuse' : role,
        turn: String(n),
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        proof,
        usage:
          mode === 'unknown'
            ? undefined
            : {
                totalTokens: tok,
                inputTokens: tok - 1000,
                cachedInputTokens: 0,
                outputTokens: 1000,
                reasoningOutputTokens: 400,
              },
      }
    },
    async check(q) {
      const { code } = q
      const check = (ok: boolean, log: string, extra = {}) => ({
        source: sha(code),
        worker: String(++workers),
        ok,
        log,
        ...extra,
      })
      if (
        mode === 'bad-delete' &&
        q.kind === 'full' &&
        code.includes('psFact1') &&
        !code.includes('theorem psFact1')
      )
        return check(false, 'unrelated failure')
      if (code.includes('  skip\n')) return check(false, 'unsolved goals')
      if (
        code.includes('psFact1') &&
        !code.includes('(psFact1 :') &&
        !code.includes('theorem psFact1 :')
      )
        return check(false, 'Unknown identifier `psFact1`')
      if (q.kind === 'term') return check(true, 'compiled', { used: mode !== 'unused' })
      if (code.includes('exact wrong'))
        return check(false, 'error', { errors: 4 - helpers, feedback: 'Lean failed' })
      if (code.includes('exact broken')) return check(false, log(1))
      if (code.includes('exact rejected'))
        return check(false, log(mode === 'stalled' ? 3 : 7 - roles.length, 5))
      return check(true, 'ok')
    },
  }
  try {
    const r = await ladder(db, p, io, names)
    assert.deepEqual(await replayLedger(db, selection.key, names), r)
    await assert.rejects(ladder(db, p, io, names))
    for (const row of db.events(selection.key))
      if (row.kind === 'reserve') {
        assert.deepEqual(row.request.caps, { calls: 8, tokens: 520000, seconds: 10800 })
        assert.deepEqual(row.request.runCaps, row.request.caps)
        assert.equal(row.request.width, 1)
        assert.equal(row.request.perCallTokens, 65000)
        const jobs = row.request.context.jobs
        assert(Array.isArray(jobs) && jobs.length === 1)
        assert.equal(row.request.minSeconds, jobs[0].session.endsWith('/specialist') ? 5340 : 3900)
      }
    return { r, roles, prompts }
  } finally {
    db.close()
  }
}
test('a fifth direct attempt can unlock three private specialist calls, with automatic assembly and replay', async () => {
  const { r, roles, prompts } = await run('late')
  assert.deepEqual(roles, [...Array(5).fill('planner'), ...Array(3).fill('specialist')])
  assert(r.runs[0].solved && r.runs[0].assembly)
  assert(
    prompts[5].includes(fact) && !prompts[5].includes(t.goal) && !prompts[5].includes('broken'),
  )
  assert(prompts[6].includes('Lean failed'))
  assert.equal(r.tokens, 160000)
})
test('early delegation never extends the specialist allowance and a verified direct proof stops immediately', async () => {
  const fail = await run('fail')
  assert.equal(fail.r.calls, 4)
  assert(!fail.r.runs[0].solved)
  const direct = await run('direct')
  assert.equal(direct.r.calls, 1)
  assert(direct.r.runs[0].solved && !direct.r.runs[0].assembly)
  assert.equal(direct.r.reason, 'verified_direct')
  const noGap = await run('no_gap')
  assert.equal(noGap.r.calls, 5)
  assert.equal(noGap.r.runs[0].reason, 'no_qualified_gap')
  assert.equal((await run('stalled')).r.calls, 3)
  for (const mode of ['unused', 'time']) assert(!(await run(mode)).roles.includes('specialist'))
  for (const mode of ['reuse', 'overshoot']) assert.equal((await run(mode)).r.status, 'halted')
})

test('shortlist known catalogue goals of comparable difficulty and reject unsupported notation', () => {
  const c = { statement: 'theorem fixture : ' + t.goal, cohort: 'Known' }
  assert.equal(eligibleStatement(c, 34), t.goal)
  assert(!eligibleStatement(c, 29))
  assert(!eligibleStatement(c, 54))
  assert(!eligibleStatement({ ...c, cohort: 'Open' }, 34))
  for (const statement of [
    'theorem fixture : False',
    'theorem fixture : ∀ n : ℕ, LocalProp n',
    'theorem fixture : ' + t.goal + ' := by sorry',
    'theorem fixture (n : ℕ) : ' + t.goal,
  ])
    assert(!eligibleStatement({ ...c, statement }, 34))
})
test('an unresolved local symbol cannot silently become a writer goal', () => {
  assert.throws(() => reviewedContext('unknown', '∀ d : ℕ, h 2 d ≤ d', 'def h := sorry'))
  assert.throws(() =>
    reviewedContext('Erdos934.erdos_934.variants.h_two', '∀ d : ℕ, h 2 d ≤ d', 'def h := sorry'),
  )
})
test('unknown usage, a previous identity and unrelated deletion failures cannot earn credit', async () => {
  const { r } = await run('unknown')
  assert.equal(r.tokens, null)
  assert.equal(r.calls, 1)
  assert.equal((await run('old')).r.reason, 'session_integrity')
  assert.equal((await run('bad-delete')).r.reason, 'deletion_failed')
})
test('a rehearsal requires independent controls on the exact definitions and both synthetic deletions', () => {
  let n = 0
  const checked = (ok = true, log = 'checked') => ({
    ok,
    log,
    worker: String(++n),
    source: 'a'.repeat(64),
  })
  const evidence = {
    calls: 0,
    checks: [
      {
        id: t.id,
        identity: checked(),
        blank: checked(false, 'unsolved goals'),
        simple: checked(false),
      },
    ],
    path: {
      synthetic: true,
      reduction: checked(),
      example: checked(),
      dep: { ...checked(), used: true },
      deletions: [1, 2].map((i) => checked(false, 'Unknown identifier `psFact' + i + '`')),
      definitions: { ...checked(), source: sha(definitionControl(t.module)) },
    },
  }
  validateSelectionControls(t, evidence)
  for (const bad of [
    { deletions: [] },
    { dep: { ...evidence.path.dep, used: false } },
    { definitions: checked() },
    { example: evidence.path.reduction },
  ]) {
    assert.throws(() =>
      validateSelectionControls(t, { ...evidence, path: { ...evidence.path, ...bad } }),
    )
  }
})
