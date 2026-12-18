// Unfunded, offline generalization test. There is deliberately no writer path.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { oma, sha, versions } from '../../verifier/official/pins.ts'
import { inventory, hash } from '../../server/campaign/manifest.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { runner } from '../../server/campaign/service.ts'
import { byId, loadSnapshot, moduleContext } from '../../server/official.ts'
import { groups, features } from '../../server/forecast/targets.ts'
import { checkHistory } from '../../server/campaign/ladder-targets.ts'
import { type Target } from '../../server/campaign/assembly.ts'
import { runCheck, type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import { pivotControls, validatePivot } from './pivot.ts'
import { redirect, propose } from '../../server/campaign/pivot.ts'
import { generalize } from '../../server/campaign/descent.ts'
import { retain, root } from '../../server/campaign/store.ts'

export function screen(known: Target[]) {
  let specialized = 0,
    additional = 0,
    first: Target | undefined
  for (const t of known) {
    if (propose(t)) specialized++
    else if (generalize(t, 'descent', false)) {
      additional++
      if (t.difficulty >= 30) first ??= t
    }
  }
  return { eligible: known.length, specialized, additional, first }
}
function select() {
  const pool = inventory()
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const scores = new Map(catalog.map((t) => [t.id, t.difficulty]))
  const { first, ...counts } = screen(
    pool.candidates
      .filter((c) => c.cohort === 'Known')
      .map((c) => ({
        id: c.id,
        decl: c.id,
        family: c.family,
        module: c.module,
        goal: c.statement.replace(/^theorem\s+[^\s:]+\s*:\s*/u, '').trim(),
        context: '',
        difficulty: scores.get(c.id)!,
      })),
  )
  assert(
    first?.id === 'Arxiv.2606.03696.bondy_conjecture.variants.large_explicit' &&
      first.difficulty === 33,
    'Selection changed',
  )
  const m = byId(first.id)?.official
  assert(
    m &&
      !m.reference &&
      m.module === first.module &&
      m.formalConjectures === versions.formalConjectures,
  )
  const decl = m.target.match(/^type_of% @(.+)$/u)?.[1]
  assert(decl && decl.replace(/[«»]/gu, '') === first.id)
  // Expand only the local notation and namespace. The original identity must
  // hold by reflexivity. Never supply these edits as a mathematical hint.
  assert(
    moduleContext(first.id)?.includes(
      'def offWalk {a b : V} {G : SimpleGraph V} (w : G.Walk a b) : Set V :=\n  {v | v ∉ w.support}',
    ),
  )
  const goal = first.goal
    .replaceAll('offWalk C', '({v | v ∉ C.support} : Set V)')
    .replace('IsKConnected G', 'SimpleGraph.IsKConnected G')
  const t = { ...first, decl, goal }
  const snap = [...loadSnapshot().values()],
    family = groups(snap)
  const siblings = snap.filter((p) => family.get(p.id) === first.family)
  assert(siblings.some((p) => p.id === first.id))
  const history = checkHistory(pool, [first], '', undefined, [
    goal,
    ...siblings.flatMap((p) => [p.id, features(p).statementHash, p.official!.module]),
  ]).history
  return { t, counts, history }
}

async function run() {
  const { t, counts, history } = select()
  console.error({ id: t.id, counts })
  const begin = Date.now()
  const checks: { q: Query; v: Checked }[] = []
  const receipt = { t, counts, history, versions, checks }
  const folder = join(root, 'checks')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const evidence = await pivotControls([t], async (q) => {
    const v = await runCheck(q, 'adaptive')
    checks.push({ q, v })
    console.error(q.kind, v.ok ? 'accepted' : 'rejected', v.log.slice(0, 320))
    return v
  }).catch((e) => {
    retain(join(folder, 'descent-incomplete-' + hash(receipt) + '.json'), receipt)
    throw e
  })
  await validatePivot([t], evidence)
  const [r] = evidence.path.reductions
  const prompt = redirect(t, r.attempts, r.decision.reason, r.split)
  const summary = {
    id: t.id,
    counts,
    calls: 0,
    decision: r.decision,
    method: r.method,
    base: r.base,
    open: r.split.facts.length,
    offered: prompt.includes(r.split.proof),
    checks: checks.length,
    ms: Date.now() - begin,
  }
  const data = { summary, ...receipt, structure: r.split, prompt: sha(prompt) }
  const digest = hash(data)
  retain(join(root, 'checks', 'descent-' + digest + '.json'), data)
  return { ...summary, digest }
}
if (import.meta.main) {
  process.umask(0o077)
  assert.equal(process.argv.length, 2)
  const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
  try {
    console.log(JSON.stringify(await runner(db).run('descent-offline', run), null, 2))
  } finally {
    db.close()
  }
}
