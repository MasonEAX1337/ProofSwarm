import assert from 'node:assert/strict'
import { sha, versions } from '../../verifier/official/pins.ts'
import { splitGoal, type Graph } from '../../server/decomposition.ts'
import { byId } from '../../server/official.ts'

type Candidate = {
  item: { id: string; module: string; label: string; domain: string }
  packet: { statement: string; definitions: string }
}

const seed = 'ProofSwarm-specialists-01'
const draw = (pool: Candidate[], stratum: string) =>
  [...pool].sort((a, b) => {
    const key = (c: Candidate) => sha(seed + '|' + stratum + '|' + c.item.id)
    return key(a).localeCompare(key(b))
  })
const family = (c: Candidate) => c.item.id.split('.')[0]
const statement = (c: Candidate) =>
  c.packet.statement.replace(/^theorem\s+\S+\s*/, '').replace(/\s+/g, '')
const splittable = (c: Candidate) => {
  try {
    const target = byId(c.item.id)
    return !!target && !!splitGoal(target, 5, c.packet.definitions)
  } catch {
    return false
  }
}
export function shortlist(pool: Candidate[]) {
  const eligible = pool.filter(
    (c) =>
      c.item.label === 'Known' &&
      !c.item.module.includes('WrittenOnTheWallII') &&
      c.packet.statement.length <= 450 &&
      c.packet.definitions.length <= 2500,
  )
  const usedModules = new Set<string>(),
    usedFamilies = new Set<string>(),
    usedStatements = new Set<string>()
  const available = (c: Candidate) =>
    !usedModules.has(c.item.module) &&
    !usedFamilies.has(family(c)) &&
    !usedStatements.has(statement(c))
  function take(c: Candidate) {
    usedModules.add(c.item.module)
    usedFamilies.add(family(c))
    usedStatements.add(statement(c))
    return c
  }
  const scheduling = [],
    memory = []
  const counts: Record<string, number> = {}
  for (const domain of ['Number Theory', 'Combinatorics']) {
    const candidates = eligible.filter((c) => c.item.domain === domain)
    counts[domain] = candidates.length
    const ranked = draw(candidates, 'graph')
    // Include simple decompositions as a check that the frontier can be exercised.
    const slots = domain === 'Number Theory' ? 3 : 2
    const simple = ranked.filter(splittable)
    for (let i = 0; i < slots; i++) {
      const pick = (i < 2 ? simple.find(available) : undefined) ?? ranked.find(available)
      assert.ok(pick, 'Insufficient scheduling candidates')
      scheduling.push({ ...take(pick), simpleSplit: splittable(pick) })
    }
  }
  for (const domain of Object.keys(counts)) {
    const candidates = eligible.filter((c) => c.item.domain === domain)
    const training = draw(candidates, 'train')
    const evaluation = draw(candidates, 'evaluation')
    let pairs = 0
    for (const a of training) {
      if (!available(a)) continue
      const b = evaluation.find(
        (b) =>
          available(b) &&
          a.item.module === b.item.module &&
          statement(a) !== statement(b) &&
          family(a) === family(b),
      )
      if (!b) continue
      memory.push({ training: take(a), evaluation: take(b) })
      if (++pairs === 2) break
    }
    assert.equal(pairs, 2, 'Insufficient memory pairs')
  }
  assert.equal(usedModules.size, 9)
  assert.equal(usedFamilies.size, 9)
  assert.equal(usedStatements.size, 13)
  return { seed, pins: versions, counts, scheduling, memory }
}

// Re-use the original seed and draw order on a depleted pool. Withhold the
// scheduling draws again, so the second memory sample follows the same rule.
export function followUp(pool: Candidate[]) {
  const first = shortlist(pool)
  const used = [
    ...first.scheduling,
    ...first.memory.flatMap(({ training, evaluation }) => [training, evaluation]),
  ]
  return shortlist(
    pool.filter(
      (c) =>
        !used.some(
          (a) =>
            a.item.module === c.item.module ||
            family(a) === family(c) ||
            statement(a) === statement(c),
        ),
    ),
  )
}

// The statement guard must run. A build or type error is never a useful
// negative control, even if Lean prints another open goal before stopping.
export function validControl(
  entry: { ok: boolean; log: string; graph?: Graph; fault?: string } | undefined,
  graph?: Graph,
) {
  return (
    !!entry &&
    !entry.fault &&
    entry.ok === false &&
    typeof entry.log === 'string' &&
    JSON.stringify(entry.graph) === JSON.stringify(graph) &&
    /^OMA guard: ok$/m.test(entry.log) &&
    (entry.log.match(/: error:/g) ?? []).length === 1 &&
    /: error: unsolved goals$/m.test(entry.log) &&
    (entry.log.match(/^⊢ /gm) ?? []).length === (graph ? 2 : 1)
  )
}
