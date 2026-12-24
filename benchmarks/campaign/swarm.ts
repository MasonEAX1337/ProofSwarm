import assert from 'node:assert/strict'
import type { Target } from '../../server/campaign/assembly.ts'
import type { Plan } from '../../server/campaign/director.ts'
import { lanesFor, peerSystem, type Method } from '../../server/campaign/swarm.ts'
import type { Score } from './tool-panel.ts'

export const swarmStudy = 'swarm-v3-01'
export const swarmNames = [
  [
    'ClaudesCycles.cube_hamiltonian_arc_decomposition_impossible_m2',
    'ClaudesCycles',
    ['Vertex', 'bumpAt', 'cubeAdj', 'IsDirectedHamiltonianCycle', 'HasHamiltonianArcDecomposition'],
    43,
  ],
  ['Erdos470.erdos_470.variants.odd_weird_prime_div', 'Erdos470', [], 37],
] as const
export const swarmLimits = { calls: 40, tokens: 1000000, seconds: 21600 }
const methods: Method[] = ['swarm', 'solo', 'independent']
export const systems = methods.map((method) => ({
  method,
  lanes: lanesFor(method).map((lane) => ({ lane, ...peerSystem(method, lane) })),
}))
export const swarmOrder = swarmNames.flatMap(([id], i) =>
  (i ? methods.toReversed() : methods).map((peers) => ({
    id,
    peers,
    key: swarmStudy + '-' + (i + 1) + '-' + peers,
  })),
)
export function swarmAssignments(
  targets: Target[],
  pins: Record<string, unknown>,
  excludedThreads: string[],
  count: number,
): Plan[] {
  assert.equal(count, 2)
  assert.deepEqual(
    targets.map((t) => t.id),
    swarmNames.map(([id]) => id),
  )
  return swarmOrder.map(({ id, peers, key }) => ({
    protocol: 'phase-aware-v1',
    key,
    peers,
    pins,
    excludedThreads,
    limits: swarmLimits,
    total: swarmLimits,
    cases: [{ target: targets.find((t) => t.id === id)!, cards: [] }],
  }))
}
export function swarmComparison(rows: (Score & { directors: number; unknown: number })[]) {
  assert.equal(rows.length, swarmOrder.length)
  const empty = () => ({
    solved: 0,
    cooperation: 0,
    calls: 0,
    tokens: 0,
    cached: 0,
    reasoning: 0,
    elapsedMs: 0,
    verifierMs: 0,
    programs: 0,
    programMs: 0,
  })
  const totals = { swarm: empty(), solo: empty(), independent: empty() }
  const assignments = rows.map((r, i) => {
    const { key, id, peers: method } = swarmOrder[i]
    assert(r.key === key && r.closed && !r.pending && !r.unknown && !r.fault && !r.directors)
    assert(r.results.length === 1 && r.results[0].id === id)
    const { reason, cooperation } = r.results[0]
    assert(['verified', 'solver_stop', 'reserve'].includes(reason))
    const solved = reason === 'verified'
    assert(!cooperation || (solved && method === 'swarm'))
    assert(
      r.tokens !== null &&
        r.tokens <= swarmLimits.tokens &&
        r.elapsedMs <= 1000 * swarmLimits.seconds &&
        r.calls <= swarmLimits.calls,
    )
    const t = totals[method]
    t.tokens += r.tokens
    t.solved += Number(solved)
    t.cooperation += Number(cooperation)
    for (const k of ['cached', 'reasoning', 'elapsedMs', 'verifierMs', 'calls'] as const)
      t[k] += r[k]
    t.programs += r.tools?.executed ?? 0
    t.programMs += r.tools?.elapsedMs ?? 0
    return {
      id,
      method,
      reason,
      solved,
      cooperation,
      calls: r.calls,
      tokens: r.tokens,
      elapsedMs: r.elapsedMs,
      verifierMs: r.verifierMs,
    }
  })
  const pairs = swarmNames.map(([id]) => {
    const get = (m: Method) => assignments.find((a) => a.id === id && a.method === m)!
    const team = get('swarm')
    return {
      id,
      solvedBy: methods.filter((m) => get(m).solved),
      matchedWins: methods
        .filter((m) => m !== 'swarm' && team.solved && get(m).solved)
        .map((m) => ({
          baseline: m,
          swarmMinusMs: team.elapsedMs - get(m).elapsedMs,
          swarmMinusTokens: team.tokens - get(m).tokens,
        })),
    }
  })
  return { assignments, totals, pairs }
}
