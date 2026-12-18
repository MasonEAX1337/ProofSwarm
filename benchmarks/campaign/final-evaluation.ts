import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inventory } from '../../server/campaign/manifest.ts'
import { panel } from '../../server/campaign/final-evaluation.ts'
import { loadSnapshot, byId, moduleContext } from '../../server/official.ts'
import { features, groups } from '../../server/forecast/targets.ts'
import { oma, versions } from '../../verifier/official/pins.ts'
import { checkHistory } from '../../server/campaign/ladder-targets.ts'
import type { Target } from '../../server/campaign/assembly.ts'

export function finalTargets() {
  const pool = inventory(),
    snap = [...loadSnapshot().values()],
    families = groups(snap)
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const targets = panel.map(([id, defs, difficulty]): Target => {
    const x = pool.candidates.find((c) => c.id === id),
      m = byId(id)?.official
    assert(
      x &&
        x.cohort === 'Known' &&
        m &&
        !m.reference &&
        m.module === x.module &&
        m.target === 'type_of% @' + id &&
        m.formalConjectures === versions.formalConjectures,
    )
    assert.equal(catalog.find((t) => t.id === id)?.difficulty, difficulty)
    const ns = id.split('.')[0]
    let goal = x.statement.match(/^theorem\s+[^\s:]+\s*:\s*([\s\S]+)$/u)![1].trim()
    const blocks =
      moduleContext(id)?.match(
        /^(?:noncomputable )?(?:abbrev|def|class) [^\n]+(?:\n +[^\n]+)*/gm,
      ) ?? []
    const items = defs
      ? defs.split(' ').map((name) => {
          const block = blocks.filter(
            (line) => line.match(/(?:abbrev|def|class) (\w+)/)?.[1] === name,
          )
          assert(
            block.length === 1 &&
              !/(?:sorry|admit|--|\/-|\bby\b|#|answer|theorem|lemma)/.test(block[0]),
          )
          goal = goal.replace(new RegExp('\\b' + name + '\\b', 'g'), ns + '.' + name)
          return block[0]
        })
      : []
    if (ns === 'Green3')
      goal = goal.replace('Icc', 'Set.Icc').replace('volume', 'MeasureTheory.volume')
    return {
      id,
      decl: id,
      family: x.family,
      module: m.module,
      difficulty,
      goal,
      context: [
        'Use classical inside the tactic body if needed.',
        items.length ? 'Imported definitions in namespace ' + ns + '. Use qualified names.' : '',
        ns === 'EquationalTheories_677_255' ? 'The local notation ◇ denotes Magma.op.' : '',
        ...items,
      ]
        .filter(Boolean)
        .join('\n'),
    }
  })
  const selected = new Set(targets.map((t) => t.family))
  assert.equal(selected.size, panel.length)
  const aliases = snap
    .filter((x) => selected.has(families.get(x.id)!))
    .flatMap((x) => [x.id, features(x).statementHash, x.official!.module])
  return checkHistory(pool, targets, '', undefined, aliases)
}
