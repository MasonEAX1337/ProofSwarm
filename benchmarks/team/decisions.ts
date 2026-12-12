// Offline consistency check. Rebuild each allocation from the preceding trials only.
// Accepted goals still need a separate fresh checker receipt in the panel audit.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { reward, creditReuse } from '../../server/allocation.ts'
import {
  decision,
  promptVersion,
  checkPlan,
  matchedSteps,
  type TeamConfig,
  type Trial,
} from '../../server/team.ts'
import { closure, compose, deletionEvidence, type Lemma } from '../../server/lemmas.ts'
import { proofBody } from '../../server/proofs.ts'
import type { Graph } from '../../server/decomposition.ts'
import type { Run } from '../../shared.ts'

export function replayDecisions(
  run: Run,
  options: TeamConfig,
  events: Record<string, any>[],
  panel?: string[],
) {
  let cursor = 1
  const next = (type: string) => {
    const e = events[cursor++]
    assert.equal(e?.type, type, 'Unexpected journal event, expected ' + type)
    return e
  }
  const version = next('start').promptVersion
  assert.ok(version === undefined || version === promptVersion, 'Unknown team prompt version')
  const library: Lemma[] = panel ? [...next('restored').library] : []
  const restored = library.map((l) => l.id)
  assert.ok(restored.length <= 4 && library.every((l) => !panel?.includes(l.origin)))
  assert.deepEqual(closure(run.target, library, restored), library)
  const history: Trial[] = []
  const seen = new Set<string>()
  const authors = new Map<string, number>()
  let graph: Graph | undefined
  let transferred = 0
  const required = new Set<string>()
  const branches = Array.from({ length: run.agents }, () => 0)
  let changes = 0
  while (events[cursor]?.type === 'reserve') {
    const d = decision(run, options, history, graph, library, version ?? 'legacy')
    const reserve = next('reserve')
    const usage = next('usage')
    const input = sha(d.prompt)
    assert.deepEqual(reserve, {
      type: 'reserve',
      slot: d.slot,
      branch: d.branch,
      role: d.role,
      key: d.key,
      input,
      started: reserve.started,
      history: d.visible,
      deps: d.deps,
    })
    const proposedPlan = events[cursor]?.type === 'plan' ? next('plan') : undefined
    const proposal = events[cursor]?.type === 'proposal' ? next('proposal') : undefined
    const t: Trial = next('trial').trial
    assert.equal(t.input, input)
    assert.equal(t.started, reserve.started)
    assert.ok(usage.ended >= t.started && usage.ended <= t.ended!)
    assert.equal(t.key, d.key)
    assert.equal(t.role, d.role)
    assert.equal(t.branch, d.branch)
    assert.equal(t.slot, d.slot)
    assert.ok(Number.isSafeInteger(t.score))
    assert.equal(t.score, reward(t.outcome))
    assert.equal(!!t.lemma, t.outcome === 'newLemma')
    assert.equal(!!t.final, !!proposal && d.key === 'goal')
    assert.equal(!!proposal, t.proof !== undefined)
    assert.equal(!!proposedPlan, t.outcome === 'planned')
    branches[t.branch]++
    if (d.branch !== history.length % run.agents) changes++
    if (proposedPlan) {
      assert.ok(d.planner && !proposal)
      graph = checkPlan(proposedPlan.graph, run, d.remaining, library)
      assert.deepEqual(graph, proposedPlan.graph)
    } else if (!proposal) {
      assert.equal(t.outcome, 'invalid')
    } else {
      assert.ok(!d.planner && t.proof && proofBody(t.proof) === t.proof)
      const hash = sha(JSON.stringify([d.key, d.deps, t.proof]))
      assert.deepEqual(proposal, {
        type: 'proposal',
        slot: d.slot,
        proof: t.proof,
        deps: d.deps,
        hash,
      })
      const rejected = seen.has(hash) ? 'duplicate' : 'failed'
      seen.add(hash)
      if (d.step) {
        if (t.lemma) {
          const l = t.lemma
          assert.equal(l.origin, run.problem)
          assert.equal(l.statement, d.step.statement)
          assert.equal(l.proof, t.proof)
          assert.deepEqual(l.dependencies, d.deps)
          assert.equal(t.log, l.receipt.audit)
          authors.set(l.id, history.length)
          library.push(l)
          closure(run.target, library, [l.id])
        } else assert.equal(t.outcome, rejected)
      } else {
        const f = t.final!
        assert.equal(typeof f.ok, 'boolean')
        assert.equal(t.log, f.log)
        assert.equal(t.outcome, f.ok ? 'goal' : rejected)
        assert.equal(f.code, compose(run, library, d.deps, t.proof))
        const ordered = closure(run.target, library, d.deps)
        assert.equal(f.ablations.length, f.ok ? ordered.length : 0)
        for (const [i, a] of f.ablations.entries()) {
          assert.equal(typeof a.ok, 'boolean')
          const id = ordered[i].id
          const reduced = compose(run, library, d.deps, t.proof, id)
          assert.deepEqual(a, deletionEvidence(ordered, id, reduced, a))
          if (a.required) required.add(id)
        }
        transferred = restored.filter((id) => required.has(id)).length
      }
    }
    history.push(t)
  }
  // Post-success credit must never be used to justify a prior branch selection.
  const credits = history.map(({ branch, score }) => ({ branch, score }))
  creditReuse(credits, authors, required)
  assert.deepEqual(
    next('end').credits,
    credits.map((c) => c.score),
  )
  assert.equal(cursor, events.length)
  const checked = matchedSteps(graph, library)
  const blocked =
    graph?.steps.filter((n) => !checked.has(n.key) && n.needs.some((k) => !checked.has(k)))
      .length ?? 0
  return {
    branches,
    changes,
    credits: credits.map((c) => c.score),
    plannedSteps: graph?.steps.length ?? 0,
    invalidPlan: history[0]?.role === 'Planner' && !graph,
    blocked,
    restored: restored.length,
    transferred,
  }
}
