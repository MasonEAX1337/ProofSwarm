import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { oma, sha, versions } from '../../verifier/official/pins.ts'
import { byId, loadSnapshot } from '../../server/official.ts'
import { features, groups } from '../../server/forecast/targets.ts'
import { checkHistory } from '../../server/campaign/ladder-targets.ts'
import { inventory, hash } from '../../server/campaign/manifest.ts'
import { direct, importLine, originalType, type Target } from '../../server/campaign/assembly.ts'
import { query, type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import { recoverStructure } from '../../server/campaign/descent.ts'
import { qualifyFacts } from '../../server/campaign/paired-gaps.ts'
import { pivot, propose, observe, decide } from '../../server/campaign/pivot.ts'

export function pivotTargets() {
  const pool = inventory()
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const panel = pivot.ids.map((id, i) => {
    const x = pool.candidates.find((y) => y.id === id)
    const m = byId(id)?.official
    const difficulty = catalog.find((y) => y.id === id)?.difficulty
    assert(
      x &&
        x.cohort === 'Known' &&
        m &&
        !m.reference &&
        m.target === 'type_of% @' + id &&
        m.formalConjectures === versions.formalConjectures &&
        x.module === m.module &&
        difficulty === [31, 32][i],
    )
    const goal = x.statement.match(/^theorem\s+[^\s:]+\s*:\s*([\s\S]+)$/u)?.[1].trim()
    assert(goal)
    return {
      id,
      decl: id,
      module: x.module,
      difficulty,
      family: x.family,
      context: 'Use classical inside the tactic body if a classical instance is needed.',
      goal,
    }
  })
  const snapshot = [...loadSnapshot().values()]
  const families = groups(snapshot)
  assert(panel[0].family !== panel[1].family)
  const aliases = panel.flatMap((t) => {
    const siblings = snapshot.filter((x) => families.get(x.id) === t.family)
    assert(siblings.some((p) => p.id === t.id))
    return siblings.flatMap((p) => [p.id, features(p).statementHash, p.official!.module])
  })
  return checkHistory(pool, panel, '', undefined, aliases)
}

type Check = (q: Query) => Promise<Checked>
// Bind every positive and negative control to the regenerated query. Reuse
// this function without IO before dispatch and during independent audit.
export async function pivotControls(targets: Target[], check: Check) {
  const workers = new Set<string>()
  async function verify(q: Query) {
    const v = await check(q)
    assert.equal(v.source, sha(q.code))
    for (const worker of [v.worker, ...(v.probe ? [v.probe.worker] : [])]) {
      assert(worker && !workers.has(worker), 'Control worker reused')
      workers.add(worker)
    }
    return v
  }
  const checks = [],
    reductions = []
  for (const t of targets) {
    const identity = await verify(
      query(
        t,
        importLine(t) +
          'open scoped Classical\n\ntheorem psIdentity : (' +
          t.goal +
          ') = (' +
          originalType(t) +
          ') := by rfl\n#print axioms psIdentity\n',
        'helper',
      ),
    )
    assert(identity.ok, identity.log)
    const original = (proof: string) => verify(query(t, direct(t, proof)))
    const blank = await original('skip')
    assert(!blank.ok && blank.log.includes('unsolved goals'))
    const first = 'first | rfl | simp | omega'
    const second = 'classical\nintros\nfirst | assumption | contradiction | omega'
    const simple = await original(first)
    assert(!simple.ok, 'Routine automation solved the original')
    const introduced = await original(second)
    assert(!introduced.ok, 'Automation after introductions solved the original')
    checks.push({ id: t.id, identity, blank, simple, introduced })
    const attempts = [observe(t, first, simple), observe(t, second, introduced)]
    const decision = decide(attempts, false)
    const results: Checked[] = []
    const collect = async (q: Query) => {
      const v = await verify(q)
      results.push(v)
      return v
    }
    const specialized = propose(t)
    if (specialized) {
      assert(await qualifyFacts(t, specialized, collect, false, true), results.at(-1)?.log)
      reductions.push({
        id: t.id,
        attempts,
        decision,
        split: specialized,
        method: specialized.facts.length === 2 ? 'parity' : 'partition',
        base: null,
        results,
      })
    } else {
      const recovery = await recoverStructure(t, attempts, collect)
      assert(recovery, 'No checked alternative available')
      reductions.push({ id: t.id, attempts, decision, ...recovery, results })
    }
  }
  return { calls: 0, checks, path: { reductions } }
}

export async function validatePivot(
  targets: Target[],
  e: Awaited<ReturnType<typeof pivotControls>>,
) {
  const receipts = e.checks.flatMap(({ identity, blank, simple, introduced }, i) => [
    identity,
    blank,
    simple,
    introduced,
    ...e.path.reductions[i].results,
  ])
  const restored = await pivotControls(targets, async () => {
    const v = receipts.shift()
    assert(v)
    return v
  })
  assert(!receipts.length && hash(e) === hash(restored), 'Control evidence drift')
}
