import assert from 'node:assert/strict'
import type { Target } from '../../server/campaign/assembly.ts'
import type { Plan } from '../../server/campaign/director.ts'
import { lanesFor, peerSystem, type Method } from '../../server/campaign/swarm.ts'
import type { Score, Panel } from './tool-panel.ts'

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
function schedule(study: string, names: Panel, orders: Method[][]) {
  assert.equal(names.length, orders.length)
  const order = names.flatMap(([id], i) =>
    orders[i].map((peers) => ({ id, peers, key: study + '-' + (i + 1) + '-' + peers })),
  )
  return { study, names, order, assignments, compare }
  function assignments(
    targets: Target[],
    pins: Record<string, unknown>,
    excludedThreads: string[],
    count: number,
  ): Plan[] {
    assert.equal(count, names.length)
    assert.deepEqual(
      targets.map((t) => t.id),
      names.map(([id]) => id),
    )
    return order.map(({ id, peers, key }) => ({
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
  function compare(rows: (Score & { directors: number; unknown: number })[]) {
    assert.equal(rows.length, order.length)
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
      const { key, id, peers: method } = order[i]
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
    const pairs = names.map(([id]) => {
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
}
export const pilot = schedule(swarmStudy, swarmNames, [methods, methods.toReversed()])
export const { order: swarmOrder, assignments: swarmAssignments, compare: swarmComparison } = pilot

// Every method appears in each position twice. The pilot is never pooled.
export const replication = schedule(
  'swarm-v3-02',
  [
    ['Mathoverflow75792.complexity_three_pow', 'Mathoverflow75792', ['complexity'], 42],
    ['Erdos1142.erdos_1142.variants.mientka_weitzenkamp', 'Erdos1142', ['Erdos1142Prop'], 32],
    [
      'Erdos867.erdos_867.variants.coppersmith_phillips_lower_bound',
      'Erdos867',
      ['ConsecutiveSumFree'],
      31,
    ],
    [
      'WrittenOnTheWallII.GraphConjecture23.conjecture23',
      'WrittenOnTheWallII.GraphConjecture23',
      [],
      43,
    ],
    [
      'Erdos1194.erdos_1194.variants.limsup_eq_top',
      'Erdos1194',
      ['IsPerfectDifferenceSetInt', 'IsLargerElement', 'HasLargeElement'],
      32,
    ],
    ['Erdos1195.erdos_1195.variants.exists_set', 'Erdos1195', ['IntegerRatioFree'], 32],
  ],
  [
    ['swarm', 'solo', 'independent'],
    ['independent', 'swarm', 'solo'],
    ['solo', 'independent', 'swarm'],
    ['swarm', 'independent', 'solo'],
    ['solo', 'swarm', 'independent'],
    ['independent', 'solo', 'swarm'],
  ],
)
