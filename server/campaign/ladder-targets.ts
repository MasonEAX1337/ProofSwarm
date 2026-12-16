import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { oma, versions, sha } from '../../verifier/official/pins.ts'
import { inventory } from './manifest.ts'
import { byId, moduleContext } from '../official.ts'
import type { Target } from './assembly.ts'

// The three operator-approved catalogue declarations, in fixed order.
// Expand local notation only. A separate Lean rfl gate checks the exact type.
export const ids = [
  'Erdos399.erdos_399.variants.sum_two_squares',
  'RamseyNumbers.ramsey_number_three_three',
  'Erdos358.f_id',
]
export function targets(key: string) {
  const pool = inventory()
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const targets = ids.map((id, i): Target => {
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
      'SimpleGraph.classicalRamsey 3 3 = 6',
      'Erdos358.f id = fun n : ℕ => (n.divisors.filter (fun d => Odd d)).card',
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
  assert.equal(new Set(targets.map((t) => t.family)).size, 3)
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
      const query = db.prepare(
        'select campaign from events where campaign<>? and (instr(body,?) or instr(body,?) or instr(body,?)) limit 1',
      )
      for (const t of targets)
        assert(
          !query.get(
            key,
            t.id,
            t.family,
            pool.candidates.find((x) => x.id === t.id)!.statementHash,
          ),
          'Exposed family',
        )
    } finally {
      db.close()
    }
  }
  return { targets, history: sha(JSON.stringify([files, pool])) }
}
