import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { root, read } from '../../server/campaign/store.ts'
import { replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { inventory, hash } from '../../server/campaign/manifest.ts'
import { panel, study, completion } from '../../server/campaign/final-evaluation.ts'
import { loadSnapshot, byId, moduleContext } from '../../server/official.ts'
import { features, groups } from '../../server/forecast/targets.ts'
import { oma, versions, sha } from '../../verifier/official/pins.ts'
import { checkHistory } from '../../server/campaign/ladder-targets.ts'
import type { Target } from '../../server/campaign/assembly.ts'

export function finalTargets(parent?: { targets: Target[]; rows: string[] }) {
  const pool = inventory(),
    snap = [...loadSnapshot().values()],
    families = groups(snap)
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const original = panel.map(([id, defs, difficulty]): Target => {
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
  if (parent) assert.deepEqual(original, parent.targets)
  const targets = parent ? original.slice(panel.length - completion.panel.length) : original
  const selected = new Set(targets.map((t) => t.family))
  assert.equal(selected.size, targets.length)
  const aliases = snap
    .filter((x) => selected.has(families.get(x.id)!))
    .flatMap((x) => [x.id, features(x).statementHash, x.official!.module])
  return checkHistory(pool, targets, '', undefined, aliases, parent?.rows)
}

export async function checkedParent(db: BudgetLedger, names: readonly string[]) {
  const { manifest, ledger, replay } = completion.parent
  const r = await replayLedger(db, study.key, names)
  const rows = db.events(study.key)
  const dir = join(root, study.key)
  assert.equal(r.manifest, manifest)
  assert.equal(r.ledger, ledger)
  assert.equal(r.status, 'halted')
  assert.equal(r.reason, 'unknown_usage')
  assert.equal(r.unknown, 1)
  assert.equal(r.runs.length, 12)
  assert.deepEqual(read(join(dir, 'report.json')), JSON.parse(JSON.stringify(r)))
  assert.deepEqual(read(join(dir, 'events.json')), rows)
  const sources = join(dir, 'sources')
  const files = readdirSync(sources)
    .sort()
    .map((f) => [f, sha(readFileSync(join(sources, f)))])
  assert.deepEqual(read(join(root, 'receipts', study.key + '.json')), { manifest, ledger, files })
  const audit = read(join(root, 'checks', study.key + '-replay-' + replay + '.json'))
  assert(
    hash(audit) === replay &&
      audit.ledger === ledger &&
      audit.results.length === 71 &&
      audit.calls === 0,
  )
  const first = rows[0],
    last = rows.at(-2)
  assert(first.kind === 'decision' && last?.kind === 'settle')
  const plan = first.detail.plan as Plan & { versions: typeof versions }
  assert.equal(hash(plan), manifest)
  assert.equal(last.run, completion.panel[0][0] + '/independent')
  assert.deepEqual(
    last.charges.map((c) => c.tokens),
    [11954, null],
  )
  return { plan, rows: rows.map((r) => r.digest) }
}
