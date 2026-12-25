import { inventory, hash, environment } from '../../server/campaign/manifest.ts'
import { byId, moduleContext, loadSnapshot } from '../../server/official.ts'
import { versions, assertPinned } from '../../verifier/official/pins.ts'
import { groups, features } from '../../server/forecast/targets.ts'
import { checkHistory } from '../../server/campaign/ladder-targets.ts'
import { read } from '../../server/campaign/store.ts'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { pythonImage } from '../../server/campaign/program.ts'
import type { Strategy } from '../../server/campaign/tool-search.ts'
import type { Plan } from '../../server/campaign/director.ts'
export const names = [
  ['Erdos939.erdos_939.variants.eight', 'Erdos939', ['Erdos939Sums'], 32],
  ['OeisA261876.conjecture_2', 'OeisA261876', ['isSquare', 'a', 'specialSet'], 42],
  ['Erdos889.erdos_889.variants.v0_gt_1', 'Erdos889', ['v', 'v₀'], 31],
] as const
export function pins() {
  assertPinned()
  const runtime = environment()
  assert.match(runtime.revision, /^[a-f0-9]{40}$/)
  assert.equal(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }), '')
  assert.match(runtime.image, /^sha256:[a-f0-9]{64}$/)
  const image = execFileSync('docker', ['image', 'inspect', pythonImage, '--format', '{{.Id}}'], {
    encoding: 'utf8',
  }).trim()
  assert.equal(image, pythonImage)
  return { runtime, image, versions }
}
export type Panel = readonly (readonly [string, string, readonly string[], number])[]
// Only definitions and namespaces from the pinned imports. Do not include
// neighbouring results, comments, witness values or reference solutions.
const imported: Record<string, string> = {
  Mathoverflow75792: `In namespace Mathoverflow75792:
inductive Reachable : ℕ → ℕ → Prop
  | one : Reachable 1 1
  | add {m n a b} : Reachable m a → Reachable n b → Reachable (m + n) (a + b)
  | mul {m n a b} : Reachable m a → Reachable n b → Reachable (m * n) (a + b)
`,
  Erdos1194: `open Filter
def IsPerfectDifferenceSet (D : Set ℕ) (n : ℕ) : Prop :=
  D.offDiag.BijOn (fun (a, b) => (a - b : ZMod n)) {x : ZMod n | x ≠ 0}
`,
  'WrittenOnTheWallII.GraphConjecture23': `In namespace SimpleGraph with the graph's vertex type α and its instances. Use qualified names.
noncomputable def largestInducedBipartiteSubgraphSize (G : SimpleGraph α) : ℕ :=
  sSup { n | ∃ s : Finset α, (G.induce s).IsBipartite ∧ s.card = n }
noncomputable def b (G : SimpleGraph α) : ℝ :=
  (largestInducedBipartiteSubgraphSize G : ℝ)
noncomputable def distAvgSet (G : SimpleGraph α) (S : Set α) : ℝ :=
  open scoped Classical in
  let pairs := (S.toFinset ×ˢ S.toFinset).filter (fun p => p.1 ≠ p.2)
  if pairs.Nonempty then
    (∑ p ∈ pairs, (G.dist p.1 p.2 : ℝ)) / (pairs.card : ℝ)
  else 0
`,
}
export function panel(archivedRows: string[] = [], selection: Panel = names) {
  const pool = inventory(),
    all = [...loadSnapshot().values()],
    fam = groups(all)
  const catalog = read('.data/mathlib/oma/data/catalog.json').problems
  const targets = selection.map(([id, ns, defs, difficulty]) => {
    const c = pool.candidates.find((x) => x.id === id)
    const item = byId(id)
    assert(c && c.cohort === 'Known' && item?.official && !item.official.reference)
    assert.equal(c.module, item.official.module)
    assert.equal(difficulty, catalog.find((x: { id: string }) => x.id === id).difficulty)
    const decl = item.official.target.slice('type_of% @'.length)
    assert.equal(decl.replaceAll(/[«»]/g, ''), id)
    let goal = c.statement.match(/^theorem\s+[^\s:]+\s*:\s*([\s\S]+)$/u)![1].trim()
    const blocks =
      moduleContext(id)!.match(/^(?:noncomputable )?(?:abbrev|def) [^\n]+(?:\n +[^\n]+)*/gm) ?? []
    if (ns === 'WrittenOnTheWallII.GraphConjecture23')
      goal = goal
        .replace('distAvgSet G', 'SimpleGraph.distAvgSet G')
        .replace('(b G', '(SimpleGraph.b G')
    if (ns === 'Erdos1195') goal = goal.replace('volume S', 'MeasureTheory.volume S')
    if (ns === 'Erdos413') goal = goal.replace('Ω', 'ArithmeticFunction.cardFactors')
    const selected = defs.map((name) => {
      const match = blocks.filter((x) => x.match(/(?:def|abbrev) ([^ (]+)/)?.[1] === name)
      assert.equal(match.length, 1)
      assert(!/sorry|admit|--|\/-|\bby\b|#|answer|theorem|lemma/.test(match[0]))
      goal = goal.replace(
        new RegExp('(?<![a-zA-Z0-9_₀])' + name + '(?![a-zA-Z0-9_₀])', 'gu'),
        ns + '.' + name,
      )
      return match[0]
    })
    const context =
      (imported[ns] ?? '') +
      (ns === 'Erdos470'
        ? 'def Nat.Weird (n : ℕ) : Prop := n.Abundant ∧ ¬n.Pseudoperfect\ndef Nat.Abundant (n : ℕ) : Prop := n < ∑ i ∈ n.properDivisors, i\ndef Nat.Pseudoperfect (n : ℕ) : Prop := 0 < n ∧ ∃ s ⊆ n.properDivisors, ∑ i ∈ s, i = n\n'
        : ns === 'Erdos939'
          ? 'def Nat.Full (k n : ℕ) : Prop := ∀ p ∈ n.primeFactors, p^k ∣ n\ndef Finset.Coprime (S : Finset ℕ) : Prop := S.gcd id = 1\n'
          : ns === 'Erdos889'
            ? 'open Finset Nat Filter Topology\n'
            : '') +
      (selected.length
        ? 'Definitions already imported in namespace ' +
          ns +
          '. Use qualified names in proofs. Use classical inside the tactic block when needed.\n' +
          selected.join('\n')
        : '')
    return { id, decl, module: c.module, goal, context, family: c.family, difficulty }
  })
  const families = new Set(targets.map((t) => t.family))
  assert.equal(families.size, selection.length)
  const aliases = all
    .filter((x) => families.has(fam.get(x.id)!))
    .flatMap((x) => [x.id, features(x).statementHash, x.official!.module])
  const { history } = checkHistory(pool, targets, '', undefined, aliases, archivedRows)
  return {
    targets,
    history,
    aliases: hash(aliases),
    pool: hash(pool),
    count: pool.candidates.length,
  }
}

type Arm = { id: string; tools: Strategy; key: string }
export function rotation(selection: Panel, lead: 'director' | 'selective', study: string) {
  const arms: Strategy[] = [lead, 'solo', 'parallel']
  return selection.flatMap(([id], i) =>
    arms.map((_, j) => {
      const tools = arms[(i + j) % arms.length]
      return { id, tools, key: study + '-' + (i + 1) + '-' + tools }
    }),
  )
}
export const order = rotation(names, 'director', 'tool-match-01')
export const limits = { calls: 8, tokens: 520000, seconds: 7200 }
export function assignments(
  targets: ReturnType<typeof panel>['targets'],
  pins: Record<string, unknown>,
  excludedThreads: string[],
  count: number,
  schedule: Arm[] = order,
): Plan[] {
  assert(count === 1 || count === 3 || (schedule[0].tools === 'selective' && count === 2))
  assert.deepEqual(
    targets.map((t) => t.id),
    schedule.filter((_, i) => i % 3 === 0).map((x) => x.id),
  )
  return schedule.slice(0, 3 * count).map(({ id, tools, key }) => ({
    key,
    tools,
    protocol: 'phase-aware-v1',
    limits,
    total: limits,
    pins,
    excludedThreads,
    cases: [{ target: targets.find((t) => t.id === id)!, cards: [] }],
  }))
}

export type Score = Pick<
  ReturnType<typeof import('../../server/campaign/director.ts').report>,
  | 'key'
  | 'closed'
  | 'results'
  | 'tokens'
  | 'cached'
  | 'reasoning'
  | 'elapsedMs'
  | 'verifierMs'
  | 'calls'
  | 'pending'
  | 'fault'
  | 'tools'
>
export function comparison(rows: Score[]) {
  return compare(rows, order, 'director')
}
export function compare<T extends 'director' | 'selective'>(
  rows: Score[],
  schedule: Arm[],
  lead: T,
) {
  assert(
    rows.length === 3 || (lead === 'selective' && rows.length === 6) || rows.length === 9,
    'Incomplete matched problems',
  )
  const empty = () => ({
    solved: 0,
    calls: 0,
    tokens: 0,
    cached: 0,
    reasoning: 0,
    elapsedMs: 0,
    verifierMs: 0,
    programs: 0,
    programMs: 0,
    cooperation: 0,
  })
  const totals = { [lead]: empty(), solo: empty(), parallel: empty() } as Record<
    T | 'solo' | 'parallel',
    ReturnType<typeof empty>
  >
  const assignments = rows.map((row, i) => {
    const { key, id, tools } = schedule[i]
    assert(tools === lead || tools === 'solo' || tools === 'parallel')
    assert(row.key === key && row.closed && !row.pending && !row.fault && row.tokens !== null)
    assert(row.results.length === 1 && row.results[0].id === id)
    const { reason, cooperation } = row.results[0]
    assert(['verified', 'reserve', 'solver_stop', 'director_stop'].includes(reason))
    assert(
      row.calls <= limits.calls &&
        row.tokens <= limits.tokens &&
        row.elapsedMs <= 1000 * limits.seconds,
    )
    const solved = reason === 'verified',
      t = totals[tools as T | 'solo' | 'parallel']
    t.solved += Number(solved)
    t.cooperation += Number(cooperation)
    t.tokens += row.tokens
    for (const k of ['calls', 'cached', 'reasoning', 'elapsedMs', 'verifierMs'] as const)
      t[k] += row[k]
    t.programs += row.tools?.executed ?? 0
    t.programMs += row.tools?.elapsedMs ?? 0
    return {
      id,
      method: tools,
      solved,
      reason,
      cooperation,
      calls: row.calls,
      tokens: row.tokens,
      elapsedMs: row.elapsedMs,
      verifierMs: row.verifierMs,
      tools: row.tools,
    }
  })
  const pairs = schedule
    .slice(0, rows.length)
    .filter((_, i) => i % 3 === 0)
    .map(({ id }) => {
      const get = (method: Strategy) => assignments.find((r) => r.id === id && r.method === method)!
      const d = get(lead),
        s = get('solo')
      return {
        id,
        outcome: d.solved
          ? s.solved
            ? 'both'
            : lead + '_only'
          : s.solved
            ? 'solo_only'
            : 'neither',
        parallel: get('parallel').solved,
        ...(d.solved && s.solved
          ? {
              [lead + 'MinusSoloMs']: d.elapsedMs - s.elapsedMs,
              [lead + 'MinusSoloTokens']: d.tokens - s.tokens,
            }
          : {}),
      }
    })
  return { assignments, totals, pairs }
}
