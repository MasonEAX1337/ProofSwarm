// Offline intervention on the frozen specialist failures. No provider or new allowance.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../../server/campaign/ladder.ts'
import { type Checked, type Query } from '../../server/campaign/ladder-lean.ts'
import { specialist } from '../../server/campaign/late-handoff.ts'
import { diagnose, probe } from '../../server/campaign/counterexamples.ts'
import { soloFirst } from '../../server/campaign/solo-first.ts'
import { declaration, importLine, type Target } from '../../server/campaign/assembly.ts'
import { root, retain } from '../../server/campaign/store.ts'
import { hash } from '../../server/campaign/manifest.ts'

type Check = { q: Query; v: Checked; ms: number }
type Rows = ReturnType<BudgetLedger['events']>

// Measure only the first changed prompt. Both archived answers are fixed
// inputs, never predictions of what a redirected writer would have submitted.
async function shadow(rows: Rows, plan: Plan, checks: Check[], message: string) {
  const key = specialist.key
  const charges = rows.flatMap((r) => (r.kind === 'settle' ? r.charges : []))
  const historical = rows.flatMap((r) =>
    r.kind === 'decision' && r.detail.check
      ? [
          {
            q: r.detail.check as Query,
            v: r.detail.data as Checked,
            ms: Number(r.detail.ms),
          },
        ]
      : [],
  )
  assert.equal(historical.length, 6)
  const queue = [...historical.slice(0, 5), ...checks, historical[5]]
  const prompts: string[] = []
  let clock = rows[0].time
  const db = new BudgetLedger(':memory:', () => clock)
  const io: IO = {
    async write(session, prompt, reset) {
      assert(session.endsWith('/specialist') && reset === (prompts.length === 0))
      const { start, end, answer } = charges[prompts.length].evidence!
      clock += Number(end) - Number(start)
      prompts.push(prompt)
      return answer as Awaited<ReturnType<IO['write']>>
    },
    async check(q) {
      const c = queue.shift()!
      assert.deepEqual(c.q, q)
      clock += c.ms
      return c.v
    },
  }
  try {
    const result = await ladder(db, { ...plan, feedback: 'counterexamples-v1' }, io)
    assert.equal(queue.length, 0)
    assert.equal(prompts.length, 2)
    const before = rows.flatMap((e) =>
      e.kind === 'reserve'
        ? (e.request.context.jobs as { prompt: string }[]).map((j) => j.prompt)
        : [],
    )
    assert.equal(sha(prompts[0]), before[0])
    assert.notEqual(sha(prompts[1]), before[1])
    assert(prompts[1].endsWith(message) && message.includes('Change strategy'))
    assert.deepEqual(await replayLedger(db, key), result)
    assert.equal(result.calls, 2)
    assert.equal(result.runs[0].helpers, 0)
    assert(!result.runs[0].solved)
    return {
      firstUnchanged: true,
      redirectedTurn: 2,
      secondPrompt: sha(prompts[1]),
      replayed: true,
    }
  } finally {
    db.close()
  }
}

export async function benchmarkCounterexamples(
  db: BudgetLedger,
  image: string,
  independent: (q: Query) => Checked,
) {
  const rows = db.events(specialist.key)
  const first = rows[0]
  assert(first.kind === 'decision')
  const plan = first.detail.plan as Plan
  assert.equal(plan.feedback, 'adaptive-v2')
  assert.equal(plan.environment.image, image)
  const t = plan.targets[0]
  const archived = rows.flatMap((e) => {
    if (e.kind !== 'decision' || !e.detail.check) return []
    const q = e.detail.check as Query,
      v = e.detail.data as Checked
    return q.kind === 'helper' &&
      q.code.includes('theorem psFact1 :') &&
      !q.code.includes('  skip\n')
      ? [{ q, v }]
      : []
  })
  assert.equal(archived.length, 2)
  const workers = new Set(
    rows.flatMap((e) =>
      e.kind === 'decision' && e.detail.data ? [(e.detail.data as Checked).worker] : [],
    ),
  )
  const start = Date.now()
  const { checks, check } = recorder(independent, workers)
  const results = []
  let intervention
  for (const { q, v } of archived) {
    const snapshot = probe(t, q.code, v)
    assert(snapshot, 'Expected located arithmetic errors')
    const before = checks.length
    const result = await diagnose(t, snapshot, check)
    assert.equal(result.action, 'redirect')
    assert.equal(result.searches.length, 2)
    assert(result.searches.every((s) => s.status === 'found'))
    const trial = checks.slice(before)
    assert.equal(trial.length, 3)
    if (!results.length) intervention = await shadow(rows, plan, trial, result.feedback)
    const blank = await check({
      ...trial[1].q,
      code: trial[1].q.code.replace('\n  decide\n', '\n  skip\n'),
    })
    assert(!blank.ok && blank.log.includes('unsolved goals'))
    results.push({
      parent: v.source,
      ...result,
      ms: trial.reduce((n, c) => n + c.ms, 0),
      deleted: blank.source,
    })
  }
  const negative = await negativeControls(t, check)
  assert.deepEqual(db.events(specialist.key), rows)
  const summary = {
    calls: 0,
    tokens: 0,
    scored: false,
    ledger: rows.at(-1)!.digest,
    attempts: results.length,
    confirmedBranches: results.flatMap((r) => r.searches).length,
    rejectedDeletions: results.length,
    negativeControls: 4,
    falseRedirects: 0,
    intervention,
    diagnosisMs: results.map((r) => r.ms),
    workers: checks.length,
    workerMs: checks.reduce((s, c) => s + c.ms, 0),
    elapsedMs: Date.now() - start,
  }
  const data = { summary, image, results, negative, checks: checks.map(hash) }
  retain(join(root, 'checks', 'counterexamples-' + hash(data) + '.json'), data)
  return { ...summary, receipt: hash(data) }
}

async function negativeControls(t: Target, check: (q: Query) => Promise<Checked>) {
  // A true implication, inconsistent premises, a witness outside the search
  // box, and an unsupported predicate. None should redirect.
  const controls: Query = {
    id: t.id,
    kind: 'helper',
    code:
      importLine(t) +
      [
        'Nat.Prime u → 2 ≤ u',
        'Nat.Prime u → u = 1 → False',
        'Nat.Prime u → 200 < u → 500 ≤ u',
        'Nat.Coprime u 0 → 0 < u',
      ]
        .map((s, i) =>
          declaration(
            t,
            'psControl' + i,
            '∀ u : ℕ, ' + s,
            'intro u h' + (i === 1 || i === 2 ? ' k' : '') + '\nomega',
          ),
        )
        .join('') +
      '#print axioms psControl3\n',
  }
  const raw = await check(controls)
  const controlProbe = probe(t, controls.code, raw)
  assert(controlProbe)
  const negative = await diagnose(t, controlProbe, check)
  assert.equal(negative.action, 'abstain')
  const sites = controls.code
    .split('\n')
    .flatMap((line, i) => (line.trim() === 'omega' ? [i + 1] : []))
  assert.equal(sites.length, 4)
  assert.equal(controlProbe.code.split('ps_snapshot; omega').length - 1, 4)
  assert.deepEqual(
    negative.searches.map((s) => s.line),
    sites.slice(0, 3),
  )
  assert(negative.searches.every((s) => s.status === 'no_witness'))
  return negative
}

function recorder(independent: (q: Query) => Checked, workers = new Set<string>()) {
  const checks: Check[] = []
  mkdirSync(join(root, 'checks'), { recursive: true, mode: 0o700 })
  const check = async (q: Query) => {
    const begin = Date.now()
    const v = independent(q)
    assert(v.worker && !workers.has(v.worker) && v.source === sha(q.code))
    workers.add(v.worker)
    const c = { q, v, ms: Date.now() - begin }
    checks.push(c)
    retain(join(root, 'checks', 'counterexample-' + hash(c) + '.json'), c)
    return v
  }
  return { checks, check }
}

// A public, unrelated example to exercise extraction and confirmation without
// access to private research histories. No model, database reads or proof credit.
export async function counterexampleControls(independent: (q: Query) => Checked) {
  const t: Target = { ...soloFirst.target, family: 'control' }
  const { checks, check } = recorder(independent)
  const code =
    importLine(t) +
    declaration(
      t,
      'psExample',
      '∀ a b : ℕ, a < b → b ≤ 3 * a → a % 2 = 1 → b ≤ a + 1',
      'intro a b h₁ h₂ h₃\nomega',
    ) +
    '#print axioms psExample\n'
  const rejected = await check({ id: t.id, kind: 'helper', code })
  const q = probe(t, code, rejected)
  assert(q)
  const result = await diagnose(t, q, check)
  assert.equal(result.action, 'redirect')
  assert.match(result.feedback, /a=1, b=3/)
  await negativeControls(t, check)
  return {
    calls: 0,
    tokens: 0,
    scored: false,
    positive: result.feedback,
    negativeControls: 4,
    falseRedirects: 0,
    workers: checks.length,
    workerMs: checks.reduce((s, c) => s + c.ms, 0),
  }
}
