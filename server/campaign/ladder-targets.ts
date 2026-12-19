import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { oma, versions, sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { hash, inventory } from './manifest.ts'
import { byId, moduleContext } from '../official.ts'
import { soloFirst } from './solo-first.ts'
import { erdos } from './erdos358.ts'
import type { Target } from './assembly.ts'

// The three operator-approved catalogue declarations, in fixed order.
// Expand local notation only. A separate Lean rfl gate checks the exact type.
export const ids = [
  'Erdos399.erdos_399.variants.sum_two_squares',
  'RamseyNumbers.ramsey_number_three_three',
  'Erdos358.f_id',
]
export const limits = { calls: 6, tokens: 390000, seconds: 7200 }
export const ramsey = {
  key: 'ramsey-01',
  goal: 'SimpleGraph.classicalRamsey 3 3 = 6',
  total: { calls: 18, tokens: 1170000, seconds: 21600 },
} as const
type Rows = ReturnType<BudgetLedger['events']>
type Receipt = { manifest: string; ledger: string }

export function unoffered(rows: Rows, receipt: Receipt, target: Target, position = 1) {
  const first = rows[0],
    last = rows.at(-1)
  assert(
    first?.kind === 'decision' &&
      first.run === 'block' &&
      last?.kind === 'decision' &&
      last.detail.stop === 'halted',
  )
  assert.equal(last.digest, receipt.ledger)
  const plan = first.detail.plan as { targets: Target[] }
  assert.equal(first.detail.scope, receipt.manifest)
  assert.equal(hash(plan), receipt.manifest)
  assert.deepEqual(plan.targets[position], target)
  for (const row of rows.slice(1)) {
    const s = JSON.stringify(row)
    assert(
      !s.includes(target.id) && !s.includes(target.family) && !s.includes(target.goal),
      'Previously offered target',
    )
  }
  return first.digest
}
export function targets(key: string, previous?: { rows: Rows; receipt: Receipt }) {
  const pool = inventory()
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  if (key === soloFirst.key) {
    const t = soloFirst.target
    const x = pool.candidates.find((q) => q.id === t.id)
    const m = byId(t.id)?.official
    assert(
      x &&
        x.module === t.module &&
        x.cohort === 'Known' &&
        m &&
        !m.reference &&
        m.target === 'type_of% @' + t.decl,
    )
    assert.equal(catalog.find((q) => q.id === t.id)?.difficulty, t.difficulty)
    const panel = [{ ...t, family: x.family }]
    return checkHistory(pool, panel)
  }
  const panel = ids.map((id, i): Target => {
    const x = pool.candidates.find((v) => v.id === id),
      t = byId(id)
    assert(
      x &&
        t?.official &&
        !t.official.reference &&
        t.official.formalConjectures === versions.formalConjectures,
    )
    assert.equal(t.official.target, 'type_of% @' + id)
    const goals = [
      '∀ {n x y : ℕ}, 1 < x * y → Nat.factorial n = x ^ 2 + y ^ 2 → n = 6 ∧ (x = 12 ∧ y = 24 ∨ x = 24 ∧ y = 12)',
      ramsey.goal,
      erdos.goal,
    ]
    let context = ''
    if (i === 2) {
      const blocks = moduleContext(id)?.match(
        /^(?:noncomputable )?def (?:intervalRepresentations|f) [^\n]*(?:\n +[^\n]+)*/gm,
      )
      assert(blocks?.length === 2 && blocks.every((b) => !/(?:sorry|--|\/-|\bby\b|#)/.test(b)))
      context =
        'Definitions already present in Erdos358 (with Finset open inside that namespace). Use qualified names in your proof.\n' +
        blocks.join('\n')
    }
    const difficulty = catalog.find((q) => q.id === id)?.difficulty
    assert(typeof difficulty === 'number' && difficulty === [31, 42, 20][i])
    return { id, decl: id, module: x.module, goal: goals[i], context, family: x.family, difficulty }
  })
  assert.equal(new Set(panel.map((t) => t.family)).size, 3)
  const position = key === erdos.key ? 2 : key === ramsey.key ? 1 : undefined
  const targets = position !== undefined ? [panel[position]] : panel
  // Only the previous panel's selection event is metadata. Every dispatch,
  // result and other database still participates in the exposure check.
  let selection = ''
  if (position !== undefined) {
    assert(previous)
    selection = unoffered(previous.rows, previous.receipt, panel[position], position)
  }
  return checkHistory(pool, targets, selection, previous?.receipt)
}

export function checkHistory(
  pool: ReturnType<typeof inventory>,
  targets: Target[],
  selection = '',
  receipt?: Receipt,
  aliases: string[] = [],
  archivedRows: string[] = [],
) {
  const files = globSync('.data/**/*.sqlite').sort()
  for (const file of files) {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      if (
        !db
          .prepare('pragma table_info(events)')
          .all()
          .some((x) => x.name === 'body')
      )
        continue
      // Only the exact, independently authenticated parent records can be
      // discounted. Continue scanning the dashboard and every other ledger.
      const omit = file === '.data/forecast/dashboard.sqlite' ? archivedRows : []
      const filter = omit.length ? ' and hash not in (' + omit.map(() => '?').join(',') + ')' : ''
      if (aliases.length) {
        const find = db.prepare(
          'select campaign from events where instr(body,?)' + filter + ' limit 1',
        )
        for (const alias of new Set(aliases))
          assert(!find.get(alias, ...omit), 'Exposed sibling or import')
      }
      const skipSelection = selection && file === '.data/forecast/dashboard.sqlite'
      const query = db.prepare(
        'select campaign from events where (instr(body,?) or instr(body,?) or instr(body,?) or instr(body,?))' +
          (skipSelection ? " and not (campaign='lts-01' and hash=?)" : '') +
          filter +
          ' limit 1',
      )
      for (const t of targets)
        assert(
          !query.get(
            t.id,
            t.goal,
            t.family,
            pool.candidates.find((x) => x.id === t.id)!.statementHash,
            ...(skipSelection ? [selection] : []),
            ...omit,
          ),
          'Exposed family',
        )
    } finally {
      db.close()
    }
  }
  return { targets, history: sha(JSON.stringify([files, pool, receipt])) }
}
