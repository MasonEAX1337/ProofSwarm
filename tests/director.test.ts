import assert from 'node:assert/strict'
import test from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { model, formatSchema, SessionFault } from '../benchmarks/minif2f/threads.ts'
import { sha } from '../verifier/official/pins.ts'
import {
  conduct,
  audit,
  report,
  type Plan,
  type IO,
  type Card,
} from '../server/campaign/director.ts'
import { hints } from '../server/campaign/director-evidence.ts'
const target = {
  id: 'test',
  module: 'Fixture',
  decl: 'Fixture.test',
  family: 'test',
  difficulty: 1,
  goal: 'True ∧ True',
  context: 'exact definitions',
}
const prior: Card[] = [
  {
    id: 'a1',
    mode: 'repair',
    sources: [],
    proof: 'exact broken',
    feedback: 'Unknown identifier broken',
    status: 'rejected',
  },
  { id: 'a2', mode: 'repair', sources: [], status: 'invalid', feedback: 'command' },
]
const limits = { calls: 5, tokens: 325000, seconds: 7200 }
const make = (cards = prior): Plan => ({
  key: 'fixture',
  cases: [{ target, cards }],
  limits,
  total: limits,
  pins: {},
})
const job = (mode = 'repair', sources = ['a1'], obligation = '') => ({
  mode,
  sources,
  obligation,
  brief: 'Try another approach',
})
const direct = (...jobs: ReturnType<typeof job>[]) => ({
  reason: 'Mathematical decision',
  lastCall: 'none',
  jobs,
})
const response = (proof: string, facts: string[] = []) => ({ proof, facts, finding: '' })
function fixture(
  replies: unknown[],
  ok = (code: string) => code.includes('exact ⟨trivial, trivial⟩'),
) {
  const db = new BudgetLedger(':memory:', () => 10000)
  const prompts: string[] = []
  let workers = 0
  const io: IO = {
    async ask(format, prompt) {
      const n = prompts.push(prompt),
        reply = replies.shift()
      if (reply === null) throw Error('failed')
      const usage = {
        inputTokens: 80,
        cachedInputTokens: 10,
        outputTokens: 20,
        reasoningOutputTokens: 12,
        totalTokens: 100,
      }
      return {
        model,
        effort: 'xhigh',
        schema: sha(JSON.stringify(formatSchema(format))),
        thread: sha('s' + n),
        turn: sha('t' + n),
        usage,
        cumulative: usage,
        response: JSON.stringify(reply),
      }
    },
    async check(q) {
      const success = ok(q.code)
      return {
        source: sha(q.code),
        worker: 'isolated' + ++workers,
        ok: success,
        log: success
          ? 'checked'
          : q.code.includes('psFact')
            ? 'Unknown identifier `psFact1`'
            : 'unsolved goals',
        ...(q.kind === 'term' ? { used: true } : {}),
      }
    },
  }
  return { db, io, prompts }
}
test('director can retry after invalid output and a duplicate, isolate a new branch and return to the original', async () => {
  const { db, io, prompts } = fixture([
    direct(job(), job('explore', [])),
    response('exact broken'),
    response('exact wrong'),
    direct(job('repair', ['a1', 'w2'])),
    response('exact ⟨trivial, trivial⟩'),
  ])
  const p = make()
  await conduct(db, p, io)
  assert.match(prompts[1], /exact definitions/)
  assert.match(prompts[1], /Unknown identifier broken/)
  assert.doesNotMatch(prompts[2], /broken/)
  assert.match(prompts[3], /duplicate/)
  assert.match(prompts[4], /exact wrong/)
  const r = report(db, p.key)
  assert.equal(r.calls, 5)
  assert.equal(r.tokens, 500)
  assert.equal(r.results[0].reason, 'verified')
  assert.equal(r.results[0].cooperation, false)
  await audit(db, p, io.check)
  await assert.rejects(conduct(db, p, io))
  await assert.rejects(audit(db, make([]), io.check))
})
test('a conditional proof is not a solution, a checked and used contribution requires assembly and deletion', async () => {
  const { db, io } = fixture(
    [
      direct(job('decompose')),
      response('exact ⟨psFact1, trivial⟩', ['1 = (1 : Nat) → True']),
      direct(job('lemma', ['w1'], 'w1.1')),
      response('intro; trivial'),
    ],
    (code) => code.includes('psConditional') || code.includes('theorem psFact1'),
  )
  const p = make()
  await conduct(db, p, io)
  const r = report(db, p.key)
  assert.equal(r.results[0].cooperation, true)
  assert.equal(r.results[0].reason, 'verified')
  await audit(db, p, io.check)
  await assert.rejects(audit(db, p, async (q) => ({ ...(await io.check(q, true)), ok: false })))
})
test('voluntary stop costs a director call, unseen sources never dispatch, missing usage blocks the whole study', async () => {
  for (const [answer, reason] of [
    [direct(), 'director_stop'],
    [direct(job('repair', ['future'])), 'invalid_direction'],
  ] as const) {
    const { db, io } = fixture([answer])
    await conduct(db, make(), io)
    assert.equal(report(db, 'fixture').results[0].reason, reason)
    assert.equal(report(db, 'fixture').calls, 1)
  }
  const { db, io } = fixture([direct(job(), job()), null, response('trivial')])
  await assert.rejects(conduct(db, make(), io))
  assert.equal(report(db, 'fixture').tokens, null)
  assert.equal(report(db, 'fixture').calls, 3)
})
test('reference hints preserve projections, arithmetic challenges are bounded', () => {
  assert.match(
    hints(target, '', 'Unknown constant `Set.eq_empty_iff_forall_not_mem.mpr`', [
      'Set.eq_empty_iff_forall_notMem',
    ]).join(' '),
    /notMem.mpr/,
  )
})

test('fresh problems start with two isolated writers, then the director sees both failures', async () => {
  const { db, io, prompts } = fixture([
    response('exact firstAttempt'),
    response('exact secondAttempt'),
    direct(),
  ])
  const p = make([])
  await conduct(db, p, io)
  assert.doesNotMatch(prompts[1], /firstAttempt/)
  assert.match(prompts[2], /firstAttempt/)
  assert.match(prompts[2], /secondAttempt/)
  assert.equal(report(db, p.key).directors, 1)
  await audit(db, p)
})
test('a unique canonical reference fix goes through the full checker and controls', async () => {
  const { db, io } = fixture([direct(job()), response('exact Set.wrong_name.mpr')], (code) =>
    code.includes('Set.wrongName.mpr'),
  )
  const check = io.check
  io.names = ['Set.wrongName']
  io.check = async (q, fresh) => {
    const v = await check(q, fresh)
    if (q.code.includes('wrong_name'))
      v.log =
        'does not compile\nOMASubmission_17.lean:5:8: error: Unknown constant `Set.wrong_name.mpr`'
    return v
  }
  const p = make()
  await conduct(db, p, io)
  assert.equal(report(db, p.key).results[0].reason, 'verified')
  assert.equal(report(db, p.key).calls, 2)
  await audit(db, p, io.check, io.names)
})
test('an advisory challenge cannot certify a proof or leak into a blind branch', async () => {
  const { db, io, prompts } = fixture([
    direct(job('challenge')),
    { proof: '', facts: [], finding: 'proven already' },
    direct(job('explore', [])),
    response('skip'),
  ])
  await conduct(db, make(), io)
  assert.match(prompts[2], /proven already/)
  assert.doesNotMatch(prompts[3], /proven already/)
  assert.equal(report(db, 'fixture').results[0].reason, 'reserve')
})
test('a known overrun charges all parallel replies and blocks later cases', async () => {
  const { db, io } = fixture([
    direct(job(), job()),
    response('exact wrong'),
    response('exact other'),
  ])
  const ask = io.ask
  io.ask = async (...args) => {
    const t = await ask(...args)
    if (args[0] === 'researcher')
      Object.assign(t.usage, { totalTokens: 170000, inputTokens: 169980 })
    return t
  }
  const p = make()
  p.cases.push({ target: { ...target, id: 'unopened' }, cards: prior })
  await assert.rejects(conduct(db, p, io), /token_overrun/)
  assert.equal(report(db, p.key).tokens, 340100)
  assert.equal(report(db, p.key).calls, 3)
})
test('insufficient replay reserve, infeasible references and malformed outputs fail closed', async () => {
  const { db, io } = fixture([])
  const p = make()
  p.limits = { ...limits, seconds: 600 }
  await conduct(db, p, io)
  assert.equal(report(db, p.key).calls, 0)
  for (const j of [job('explore', ['a2']), job('lemma', [], 'a1.1')]) {
    const f = fixture([direct(j)])
    await conduct(f.db, make(), f.io)
    assert.equal(report(f.db, p.key).results[0].reason, 'invalid_direction')
  }
})
test('a worker cannot be reused for positive confirmation', async () => {
  const { db, io } = fixture([direct(job()), response('exact ⟨trivial, trivial⟩')])
  const check = io.check
  io.check = async (q) => ({ ...(await check(q)), worker: 'same' })
  await assert.rejects(conduct(db, make(), io), /Worker reused/)
  assert.equal(report(db, 'fixture').results.length, 0)
})
test('realistic elapsed time and simultaneous charges reconstruct from stamped events', async () => {
  const { db, io } = fixture([
    direct(job(), job('explore', [])),
    response('exact wrong'),
    response('exact wrong2'),
    direct(),
  ])
  let time = 300
  db.now = () => (time += 31)
  const r = await conduct(db, make(), io)
  assert.equal(r.assignments.length, 1)
  assert.equal(r.assignments[0].tokens, 400)
  assert.equal(r.assignments[0].verifierMs, 62)
  await audit(db, make(), io.check)
})

test('bounded witness checks distinguish failure from membership in the proposed family', () => {
  const t = {
    ...target,
    context:
      'def IsHyperperfect (k n : ℕ) : Prop :=\n  0 < k ∧ 1 < n ∧ n = 1 + k * ((∑ d ∈ n.properDivisors, d) - 1)',
    goal: 'HyperperfectNumber.IsHyperperfect 2 n → ∃ m ≥ 1, (3 ^ (m + 1) - 2).Prime ∧ n = 3 ^ m * (3 ^ (m + 1) - 2)',
  }
  const note = (body: string) => hints(t, body, '', []).join(' ')
  assert.match(note('have h : HyperperfectNumber.IsHyperperfect 2 2133 := by'), /family.*m=3/)
  assert.match(note('have h : (3 * 13 * 109 * 368089).properDivisors ='), /fails equality/)
  assert.match(note('refine ⟨3 ^ 6 * 13 * 109 * 368089, ?_⟩'), /239343089423/)
  assert.equal(note('refine ⟨10 ^ 60, ?_⟩'), '')
  assert.equal(note('refine ⟨2 - 2, ?_⟩'), '')
})
test('stop requested during a wave settles all usage without starting a new director', async () => {
  const { db, io } = fixture([
    direct(job(), job()),
    response('exact wrong'),
    response('exact other'),
  ])
  io.stopping = () => db.events('fixture').filter((r) => r.kind === 'settle').length === 2
  const r = await conduct(db, make(), io)
  assert.equal(r.calls, 3)
  assert.equal(r.results[0].reason, 'operator_stop')
  await audit(db, make())
})

test('director can allocate the final odd call to a named branch with its Lean feedback', async () => {
  const { db, io, prompts } = fixture([
    { ...direct(job(), job('explore', []), job()), lastCall: 'repair2' },
    response('exact one'),
    response('exact two'),
    response('exact three'),
    response('exact ⟨trivial, trivial⟩'),
  ])
  const r = await conduct(db, make(), io)
  assert.equal(r.calls, 5)
  assert.equal(r.directors, 1)
  assert.equal(r.results[0].reason, 'verified')
  assert.match(prompts[4], /exact two/)
  assert.match(prompts[4], /unsolved goals/)
  assert.doesNotMatch(prompts[4], /exact one|exact three/)
  await audit(db, make())
})

test('a session from the sealed history is blocked and charged even with a valid output', async () => {
  const { db, io } = fixture([direct()])
  const p = make()
  p.excludedThreads = [sha(sha('s1'))]
  await assert.rejects(conduct(db, p, io), /Session integrity/)
  const r = report(db, p.key)
  assert.equal(r.tokens, 100)
  assert(!r.closed)
})
test('wrong model and mismatched accounting stop before a writer can launch', async () => {
  for (const mode of ['model', 'meter']) {
    const { db, io } = fixture([direct(job())])
    const ask = io.ask
    io.ask = async (...args) => {
      const t = await ask(...args)
      if (mode === 'model') t.model = 'unexpected'
      else t.cumulative = { ...t.usage, totalTokens: 5 }
      return t
    }
    await assert.rejects(conduct(db, make(), io))
    const r = report(db, 'fixture')
    assert.equal(r.calls, 1)
    assert.equal(r.tokens, mode === 'model' ? 100 : null)
  }
})

test('independent interruption review reconstructs metered phase faults without closing or resuming the campaign', async () => {
  const p = make()
  const { db, io } = fixture([
    direct(job()),
    response('exact wrong'),
    direct(job()),
    response('trivial'),
  ])
  const ask = io.ask
  let calls = 0
  io.ask = async (...args) => {
    const turn = await ask(...args)
    if (++calls === 4) throw new SessionFault('turn-integrity', turn.usage, 'unexpected_phase')
    return turn
  }
  await assert.rejects(conduct(db, p, io), /Session integrity/)
  const before = report(db, p.key)
  assert.equal(before.tokens, 400)
  assert.equal(before.closed, false)
  await assert.rejects(audit(db, p), /Incomplete/)
  const review = await audit(db, p, io.check, [], 'interrupted')
  assert.equal(review.interruption, 'unexpected_phase')
  assert.equal(review.receipts.length, 1)
  assert.equal(review.ledger, before.ledger)
  assert.deepEqual(report(db, p.key), before)
  await assert.rejects(audit(db, make([]), undefined, [], 'interrupted'))
  await assert.rejects(conduct(db, p, io))
})
test('interruption review rejects unknown spend and completed runs', async () => {
  for (const first of [null, direct()]) {
    const { db, io } = fixture([first])
    if (first) await conduct(db, make(), io)
    else await assert.rejects(conduct(db, make(), io))
    await assert.rejects(audit(db, make(), undefined, [], 'interrupted'))
  }
})

test('structural study delivers a writer experiment and its rationale to a fresh decision without proof credit', async () => {
  const first = { ...job('challenge'), brief: 'Develop a structure and test it.' }
  const trial =
    'experiment {"kind":"shape","three":[2,4],"powers":[1,1],"width":50,"steps":5000}\nCheck two-prime obstruction'
  const { db, io, prompts } = fixture([
    direct(first),
    { ...response(''), finding: trial },
    direct(),
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    experiments: { requests: 8, work: 200000000 },
  }
  const result = await conduct(db, p, io)
  assert.match(prompts[0], /structural investigation/)
  assert.match(prompts[1], /powers/)
  assert.match(prompts[2], /Check two-prime obstruction/)
  assert.match(prompts[2], /excluded/)
  assert.equal(result.experiments.completed, 1)
  assert.equal(result.verifierMs, 0)
  assert.equal(result.results[0].reason, 'director_stop')
  await audit(db, p)
  db.close()
})
test('structural investigation refuses proof assignments before spending a writer call', async () => {
  const { db, io } = fixture([direct(job())])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    experiments: { requests: 8, work: 200000000 },
  }
  const result = await conduct(db, p, io)
  assert.equal(result.calls, 1)
  assert.equal(result.results[0].reason, 'invalid_direction')
  await audit(db, p)
  db.close()
})

test('an incomplete shape window cannot count as a completed experiment', async () => {
  const { db, io } = fixture([
    direct(job('challenge')),
    {
      ...response(''),
      finding: 'experiment {"kind":"shape","three":[8,9],"powers":[1,1,1],"width":4,"steps":50000}',
    },
    direct(),
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    experiments: { requests: 8, work: 200000000 },
  }
  const result = await conduct(db, p, io)
  assert.equal(result.experiments.completed, 0)
  assert.equal(result.experiments.incomplete, 1)
  await audit(db, p)
  db.close()
})

test('derive and verify a symbolic writer restriction before the next decision, replay without proof credit', async () => {
  const finding = 'derive {"numerator":"y^2+x^2+1","denominator":"x*y+1","residues":[6,2,3]}'
  const { db, io, prompts } = fixture([
    direct(job('challenge')),
    { ...response(''), finding },
    direct(),
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 1,
    experiments: { requests: 1, work: 10 },
  }
  let calls = 0
  io.check = async (q, fresh) => {
    calls++
    assert.equal(fresh, calls > 1)
    return {
      worker: 'isolated' + calls,
      source: sha(q.code),
      ok: calls < 3,
      log: calls === 3 ? 'unsolved goals' : 'checked',
    }
  }
  const result = await conduct(db, p, io)
  assert.equal(calls, 3)
  assert.equal(result.symbolic.verified, 1)
  assert.equal(result.results[0].reason, 'director_stop')
  assert.match(prompts[2], /"status":"symbolic_checked"/)
  assert.match(prompts[2], /x\*y \+ y \+ 1 ≤ x\^3 \+ x/)
  assert.equal(result.results[0].cooperation, false)
  await audit(db, p)
  db.close()
})
test('symbolic attempts are capped and neither invalid algebra nor failed Lean becomes checked', async () => {
  const ask = (s: string) => ({ ...response(''), finding: 'derive ' + s })
  const ok = ask('{"numerator":"y^2+x","denominator":"2*y+x"}')
  const { db, io, prompts } = fixture(
    [
      direct(job('challenge'), job('challenge'), job('challenge')),
      ask('{"proof":"sorry"}'),
      ok,
      ok,
      direct(),
    ],
    () => false,
  )
  const caps = { ...limits, calls: 6 }
  const p: Plan = {
    ...make(),
    limits: caps,
    total: caps,
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 2,
    experiments: { requests: 1, work: 10 },
  }
  const r = await conduct(db, p, io)
  assert.deepEqual(r.symbolic, { verified: 0, rejected: 1, unsupported: 1, denied: 1 })
  assert.doesNotMatch(prompts.at(-1)!, /"status":"symbolic_checked"/)
  await audit(db, p)
  db.close()
})

test('a checked symbolic condition can be selected by one writer without leaking to its sibling', async () => {
  const finding = 'derive {"numerator":"y^2+x","denominator":"2*y+x"}'
  const challenge = job('challenge')
  const { db, io, prompts } = fixture([
    direct(challenge),
    { ...response(''), finding },
    direct(job('challenge', ['w1']), challenge),
    { ...response(''), finding: 'test' },
    { ...response(''), finding: 'independent' },
  ])
  let workers = 0
  io.check = async (q) => ({
    source: sha(q.code),
    worker: 'w' + ++workers,
    ok: q.code.includes('linear_combination'),
    log: q.code.includes('linear_combination') ? 'ok' : 'unsolved goals',
  })
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 1,
    experiments: { requests: 1, work: 10 },
  }
  const r = await conduct(db, p, io)
  assert.equal(r.symbolic.verified, 1)
  assert.match(prompts[0], /one writer per round/)
  assert.match(prompts[3], /x\^2 \+ 4\*x/)
  assert.doesNotMatch(prompts[4], /x\^2 \+ 4\*x/)
  await audit(db, p)
  db.close()
})

test('directors and writers see repaired requests or explicit diagnostics and the replay agrees', async () => {
  const large =
    'experiment {"kind":"counterexample","vars":["d"],"premises":[["eq","d",3]],"goal":["eq",["mod",400000000003,"d"],0],"steps":50}'
  const invalid =
    'experiment {"kind":"counterexample","vars":["d"],"premises":[],"goal":["prime",9007199254740992],"steps":10}'
  for (const [brief, finding] of [
    [large, invalid],
    [invalid, large],
  ]) {
    const { db, io, prompts } = fixture([
      direct({ ...job('challenge'), brief: brief + '\nTest this' }),
      { ...response(''), finding: finding + '\nRetain the explanation' },
      direct(),
    ])
    const p: Plan = {
      ...make(),
      protocol: 'phase-aware-v1',
      structural: true,
      experiments: { requests: 2, work: 100, policy: 'adaptive-v1' },
    }
    const result = await conduct(db, p, io)
    assert.match(prompts[1], brief === large ? /found/ : /safe integer/)
    assert.match(prompts[2], /safe integer/)
    assert.match(prompts[2], /found/)
    assert.match(prompts[2], /Retain the explanation/)
    assert.equal(result.experiments.completed, 1)
    assert.equal(result.experiments.incomplete, 1)
    assert.equal(result.results[0].cooperation, false)
    await audit(db, p)
    db.close()
  }
})

test('an adaptive shape result reaches the next decision with its cost and incomplete coverage', async () => {
  const { db, io, prompts } = fixture([
    direct(job('challenge')),
    {
      ...response(''),
      finding:
        'experiment {"kind":"shape","three":[5,5],"powers":[1,1,1],"width":128,"steps":50000}',
    },
    direct(),
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    experiments: { requests: 1, work: 50000, policy: 'adaptive-v1' },
  }
  const result = await conduct(db, p, io)
  assert.match(prompts[2], /residueSteps/)
  assert.equal(result.experiments.incomplete, 1)
  assert.equal(result.experiments.comparisons, 1)
  assert.equal(result.experiments.residue, 1)
  assert.equal(result.results[0].cooperation, false)
  await audit(db, p)
  db.close()
})

test('a branch campaign supplies the unresolved scope and refuses unrelated shapes on both request paths', async () => {
  const allowed =
    'experiment {"kind":"shape","three":[2,2],"powers":[4,1,1],"width":128,"steps":100000}'
  const unrelated =
    'experiment {"kind":"shape","three":[5,5],"powers":[1,1,1],"width":128,"steps":100000}'
  const { db, io, prompts } = fixture([
    direct({ ...job('challenge'), brief: unrelated }),
    { ...response(''), finding: allowed },
    direct({ ...job('challenge'), brief: allowed }),
    { ...response(''), finding: unrelated },
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 2,
    experiments: { policy: 'adaptive-v1', scope: 'branches', requests: 8, work: 200000000 },
  }
  const r = await conduct(db, p, io)
  assert.match(prompts[0], /1311, 3111, 411/)
  assert.match(prompts[1], /outside the branch scope/)
  assert.match(prompts[2], /covered/)
  assert.equal(r.experiments.unsupported, 2)
  assert.equal(r.experiments.incomplete, 4)
  assert.equal(r.results[0].cooperation, false)
  await audit(db, p)
  db.close()
})

test('family investigation preserves a full unbounded argument for adversarial review without awarding proof credit', async () => {
  const finding = 'Quantified argument. '.repeat(190) + 'Check the exceptional primes.'
  const { db, io, prompts } = fixture([
    direct(job('challenge')),
    { ...response(''), finding },
    direct({ ...job('challenge'), sources: ['w1'] }),
    { ...response(''), finding: 'Gap in the last inference.' },
  ])
  const p: Plan = {
    ...make(),
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 2,
    families: true,
    experiments: { policy: 'adaptive-v1', scope: 'branches', requests: 8, work: 200000000 },
  }
  const result = await conduct(db, p, io)
  for (const prompt of prompts) {
    assert.match(prompt, /unbounded/)
    assert.doesNotMatch(prompt, /Seek an exception|full numerical resolution|All 60 cases/)
  }
  assert(prompts[3].includes(finding))
  assert.equal(result.results[0].cooperation, false)
  assert.equal(result.symbolic.verified, 0)
  assert.equal(result.verifierMs, 0)
  await audit(db, p)
  db.close()
})

test('extended arguments remain scoped to families and cannot carry unchecked Lean', async () => {
  for (const [families, proof, size] of [
    [false, '', 1201],
    [true, '', 8001],
    [true, 'exact True.intro', 10],
  ] as const) {
    const { db, io } = fixture([
      direct(job('challenge')),
      { proof, facts: [], finding: 'x'.repeat(size) },
      direct(),
    ])
    const p: Plan = {
      ...make(),
      protocol: 'phase-aware-v1',
      structural: true,
      symbolic: 2,
      ...(families ? { families: true as const } : {}),
      experiments: { policy: 'adaptive-v1', scope: 'branches', requests: 8, work: 200000000 },
    }
    const r = await conduct(db, p, io)
    assert.deepEqual(r.rejections, ['invalid_challenge'])
    assert.equal(r.symbolic.verified, 0)
    await audit(db, p)
    db.close()
  }
})

test('exact divisor investigation leaves room to review an unbounded claim and preserves its full text', async () => {
  const grant = { calls: 8, tokens: 520000, seconds: 7200 }
  const hypothesis = {
    id: 'b1',
    sources: [],
    mode: 'challenge' as const,
    status: 'symbolic_checked' as const,
    feedback: 'pinned prior restriction',
  }
  const finding = 'A long deduction. '.repeat(470) + 'End of proposed proof.'
  const note = (finding: string) => ({ ...response(''), finding })
  const { db, io, prompts } = fixture([
    direct(job('challenge', ['b1']), job('challenge', [])),
    note(finding),
    note('Second strategy.'),
    direct(job('challenge', ['w1']), job('challenge', ['w2'])),
    note('The lower bound is strict.'),
    note('A missing case.'),
    direct(job('challenge', ['w3', 'w4'])),
    note('Gap remains.'),
  ])
  const p: Plan = {
    ...make([hypothesis]),
    limits: grant,
    total: grant,
    protocol: 'phase-aware-v1',
    structural: true,
    symbolic: 2,
    families: true,
    exact: true,
    experiments: { scope: 'branches', policy: 'adaptive-v1', requests: 8, work: 200000000 },
  }
  const r = await conduct(db, p, io)
  assert.equal(r.calls, 8)
  assert.equal(r.directors, 3)
  for (const prompt of prompts) assert.match(prompt, /variable modulus/)
  assert.match(prompts[0], /at most 2 jobs/)
  assert.match(prompts[6], /at most 1 jobs?/)
  assert.match(prompts[1], /pinned prior restriction/)
  assert.doesNotMatch(prompts[2], /pinned prior restriction/)
  assert(prompts[4].includes(finding))
  assert(!prompts[5].includes(finding))
  assert.match(prompts[7], /A missing case/)
  assert.equal(r.results[0].cooperation, false)
  assert.equal(r.symbolic.verified, 0)
  assert.deepEqual(r.rejections, [])
  await audit(db, p)
  db.close()
})

test('the director sees only authenticated helper statements with replay and deletion evidence', async () => {
  const { verifiedStatement } = await import('../benchmarks/campaign/divisor-history.ts')
  const code =
    'import Fixture\n\nset_option maxHeartbeats 4000000 in\ntheorem psFact1 : ∀ x : ℕ, x = x := by\n  intro x\n  rfl\n#print axioms psFact1\n'
  const record = (worker: string, fresh: boolean, ok = true) => {
    const source = ok ? code : code.replace('intro x\n  rfl', 'skip')
    return {
      q: { id: target.id, kind: 'helper' as const, code: source },
      v: { source: sha(source), ok, worker, log: ok ? 'checked' : 'unsolved goals' },
      fresh,
    }
  }
  const rows = [record('one', false), record('two', true), record('three', true, false)]
  const pins = { source: sha(code), checks: rows.map((r) => sha(JSON.stringify(r))) }
  const result = verifiedStatement(target, pins, rows)
  assert.equal(result, '∀ x : ℕ, x = x')
  assert.throws(() => verifiedStatement(target, pins, [rows[0], rows[0], rows[2]]))
  const changed = structuredClone(rows)
  changed[2].q.code = changed[2].q.code.replace('x = x', 'True')
  changed[2].v.source = sha(changed[2].q.code)
  assert.throws(() =>
    verifiedStatement(
      target,
      { ...pins, checks: changed.map((r) => sha(JSON.stringify(r))) },
      changed,
    ),
  )
  assert.throws(() => verifiedStatement({ ...target, id: 'other' }, pins, rows))
})

test('narrow continuation gives both writers the sealed scope, then reviews their work once', async () => {
  const grant = { calls: 5, tokens: 325000, seconds: 5400 }
  const note = (finding: string) => ({ ...response(''), finding })
  const cards: Card[] = Array.from({ length: 5 }, (_, i) => ({
    id: 'b' + (i + 1),
    mode: 'challenge',
    sources: [],
    status: 'symbolic_checked',
    feedback: 'replayed fact ' + (i + 1),
  }))
  const { db, io, prompts } = fixture([
    direct(job('challenge', []), job('challenge', [])),
    note('first proposal'),
    note('second proposal'),
    direct(job('challenge', ['w1', 'w2'])),
    note('independent review'),
  ])
  const p: Plan = {
    ...make(cards),
    protocol: 'phase-aware-v1',
    structural: true,
    narrow: 'private boundary fixture',
    limits: grant,
    total: grant,
  }
  const r = await conduct(db, p, io)
  assert.equal(r.calls, 5)
  assert.equal(r.directors, 2)
  assert.equal(r.closed, true)
  assert.equal(r.unknown, 0)
  assert.equal(r.results[0].cooperation, false)
  for (const prompt of prompts) {
    assert.match(prompt, /private boundary fixture/)
    assert.match(prompt, /replayed fact 5/)
    assert.doesNotMatch(prompt, /1311|3111|kind="shape"/)
  }
  assert.match(prompts[0], /at most 2 jobs/)
  assert.doesNotMatch(prompts[2], /first proposal/)
  assert.match(prompts[3], /at most 1 job/)
  assert.match(prompts[4], /first proposal/)
  assert.match(prompts[4], /second proposal/)
  await audit(db, p)
  await assert.rejects(audit(db, { ...p, narrow: 'changed scope' }))
  db.close()
})
