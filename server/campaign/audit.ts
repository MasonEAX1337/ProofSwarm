import assert from 'node:assert/strict'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { packageAccepted } from '../evaluation.ts'
import { closure, type Lemma } from '../lemmas.ts'
import { byId } from '../official.ts'
import { category, decide, graphFor } from './decide.ts'
import { sha } from '../../verifier/official/pins.ts'
import { generate, leanFailure } from './official.ts'
import { id, hash, reserve } from './manifest.ts'
import { reconstruct, snapshot, type Report, type Check } from './controller.ts'

const equal: typeof assert.deepStrictEqual = assert.deepStrictEqual
export function audit(ledger: BudgetLedger, report: Report) {
  const r = reconstruct(ledger)
  equal(r, report, 'Report differs from recorded history')
  const events = ledger.events(id)
  const { plan } = r
  const complete = ['verified_in_budget', 'stopped_with_evidence'].includes(r.status)
  const deadline = r.started + plan.caps.seconds * 1000
  const fixture = plan.environment.cli === 'fixture'
  let selection = false,
    ticket = '',
    last = 0
  const workers = new Set<string>()
  const tasks = new Map<number, Omit<Report['attempts'][number], 'started' | 'ended' | 'tokens'>>()
  const answers = new Map<number, Report['attempts'][number]>()
  for (const [i, row] of events.entries()) {
    assert(last <= row.time)
    last = row.time
    if (i === 0) continue
    const before = snapshot(events.slice(0, i), row.time)
    if (row.kind === 'reserve') {
      const q = row.request
      assert(
        selection &&
          !ticket &&
          !before.requested &&
          before.tokens !== null &&
          !before.checks.some((c) => c.key === 'goal' && c.ok),
      )
      const prev = before.decisions.at(-1)!
      const choice = decide({ ...before, remaining: prev.remaining })
      const expected = choice.tasks.map(({ prompt, ...task }) => ({
        ...task,
        promptHash: sha(prompt),
      }))
      equal(q.context, {
        keys: choice.tasks.map((t) => id + '/' + t.wave + '/' + t.slot),
        tasks: expected,
        visible: hash(before.checks),
        protectedCalls: choice.protectedCalls,
      })
      equal(
        [q.campaign, q.run, q.scope, q.at, q.width, q.perCallTokens, q.minSeconds],
        [id, id, plan.digest, before.calls, expected.length, reserve, choice.minSeconds],
      )
      equal(q.caps, plan.caps)
      equal(q.runCaps, plan.caps)
      assert(q.width >= 1 && q.width <= plan.writers && before.remaining.seconds >= q.minSeconds)
      assert(
        before.remaining.calls >= q.width + choice.protectedCalls &&
          before.remaining.tokens! >= (q.width + choice.protectedCalls) * reserve,
      )
      for (const t of expected) {
        assert(!tasks.has(t.slot))
        tasks.set(t.slot, t)
      }
      ticket = row.digest
    } else if (row.kind === 'settle') {
      assert(ticket && row.ticket === ticket)
      equal(row.charges.length, before.calls - before.attempts.length)
      for (const [idx, c] of row.charges.entries()) {
        const slot = before.attempts.length + idx + 1
        const a = answers.get(slot)!
        equal(c, { tokens: a.tokens, evidence: { attempt: a } })
        if (complete)
          assert(
            a.tokens !== null &&
              a.tokens > 0 &&
              (!a.error || a.error === 'format') &&
              (!a.observedEffort || a.observedEffort === plan.effort) &&
              (!a.observedModel || a.observedModel === plan.environment.model),
          )
      }
      ticket = ''
    } else {
      const d = row.detail
      if (d.probe) {
        const p = d.probe as Report['probes'][number]
        if (!fixture) assert(p.controls && hash(p.controls) === p.evidence)
        assert(
          !selection &&
            p.id === plan.candidates[before.probes.length].id &&
            p.ended <= row.time &&
            p.started >= r.started &&
            p.evidence,
        )
      }
      if (d.selected) {
        const p =
          before.probes.find((x) => x.eligible && x.graph) ?? before.probes.find((x) => x.eligible)
        assert(!selection && p)
        equal(d.selected, { ...plan.candidates.find((c) => c.id === p.id), definitions: '' })
        equal(d.definitionsHash, sha(''))
        equal(d.graph, p.graph)
        selection = true
      }
      if (d.decision) {
        assert(selection && !ticket)
        const decision = d.decision as Report['decisions'][number]
        equal(
          decision.visible,
          before.checks.map((c) => c.sourceHash),
        )
        equal(decision.remaining.calls, before.remaining.calls)
        equal(decision.remaining.tokens, before.remaining.tokens)
        assert(
          decision.at <= row.time &&
            decision.remaining.seconds >= before.remaining.seconds &&
            decision.remaining.seconds <= (deadline - events[i - 1].time) / 1000,
        )
        if (decision.reason === 'Only the decisive replay fits.') {
          const pending = before.attempts.find(
            (a) => a.proof && !before.checks.some((c) => c.slot === a.slot),
          )
          assert(
            pending &&
              decision.remaining.seconds < (pending.key === 'goal' ? 360 : 300) &&
              !decision.slots.length,
          )
        } else {
          const choice = decide({ ...before, remaining: decision.remaining })
          equal(
            [
              decision.reason,
              decision.alternative,
              decision.slots,
              decision.protectedCalls,
              decision.minSeconds,
            ],
            [
              choice.reason,
              choice.alternative,
              choice.tasks.map((t) => t.slot),
              choice.protectedCalls,
              choice.minSeconds,
            ],
          )
        }
      }
      if (d.answer) {
        const a = d.answer as Report['attempts'][number]
        const t = tasks.get(a.slot)
        assert(
          ticket &&
            t &&
            !answers.has(a.slot) &&
            a.started >= events.find((e) => e.digest === ticket)!.time &&
            a.ended >= a.started &&
            a.ended <= row.time,
        )
        for (const k of Object.keys(t)) equal(a[k as keyof typeof a], t[k as keyof typeof t])
        answers.set(a.slot, a)
      }
      if (d.check) {
        const c = d.check as Check
        assert(
          !ticket &&
            selection &&
            !workers.has(c.worker) &&
            c.worker &&
            c.started >= events[i - 1].time &&
            c.ended >= c.started &&
            c.ended <= row.time,
        )
        workers.add(c.worker)
        equal(sha(c.code), c.sourceHash)
        const previous = before.checks.findLast((x) => x.key === 'goal')
        const producer =
          c.role === 'compose'
            ? decide({ ...before, remaining: before.decisions.at(-1)!.remaining }).compose
            : c.role === 'replay'
              ? previous
              : before.attempts.find((a) => a.slot === c.slot)
        assert(producer)
        equal(
          [c.statement, c.proof, c.dependencies, c.key, c.slot],
          [producer.statement, producer.proof, producer.dependencies, producer.key, producer.slot],
        )
        if (c.role === 'replay') {
          assert(previous && previous.role !== 'replay')
          equal([c.code, c.ok], [previous.code, previous.ok])
          if (!c.ok) equal(category(c.log), category(previous.log))
        } else {
          equal(c.role, producer.role)
          assert(!before.checks.some((x) => x.slot === c.slot))
        }
        const deps = c.dependencies.map((k) => before.checks.find((x) => x.key === k && x.ok)!)
        assert(deps.every(Boolean))
        if (!fixture) {
          equal(c.code, generate(r.target!, c, deps))
          if (c.key === 'goal') {
            if (c.ok) packageAccepted(r.target!.id, c.code, c.receipt)
            else assert(leanFailure(c.log))
          } else if (c.ok) {
            const lemma = c.receipt as Lemma
            equal(lemma.receipt.sha256, c.sourceHash)
            closure(byId(r.target!.id)!, [lemma], [lemma.id])
          }
        }
      }
    }
  }
  if (complete) {
    if (!fixture) {
      const unique = new Set<string>()
      for (const a of r.attempts) {
        assert(
          a.thread &&
            a.turn &&
            a.observedModel === plan.environment.model &&
            a.observedEffort === plan.effort,
        )
        assert(!unique.has(a.thread) && !unique.has(a.turn))
        unique.add(a.thread)
        unique.add(a.turn)
      }
    }
    assert(
      selection &&
        !ticket &&
        r.calls === answers.size &&
        r.calls === r.attempts.length &&
        r.calls > 0 &&
        r.calls <= plan.caps.calls &&
        r.ended! <= deadline &&
        r.tokens !== null &&
        r.tokens <= plan.caps.tokens,
    )
    const final = r.checks.at(-1)!
    assert(final.role === 'replay' && final.key === 'goal' && final.ok === !!r.solved)
    if (!r.solved) {
      assert(
        !r.checks.some((c) => c.key === 'goal' && c.ok) &&
          r.checks.some((c) => c.key === 'goal' && c.slot > 0 && c.role !== 'replay'),
      )
      const stop = r.decisions.at(-1)!
      assert(!stop.slots.length && stop.reason === r.reason)
    }
  }
  return r
}

export function outcome(r: Report) {
  const last = r.checks.at(-1)
  const final = last?.role === 'replay' ? last : undefined
  const goal = r.checks.findLast((x) => x.key === 'goal' && x.role !== 'replay')
  const helpers = r.checks.filter((c) => c.key !== 'goal' && c.ok)
  const transfers = r.attempts
    .filter((a) => a.parents.length)
    .map((a) => ({ from: a.parents, to: a.slot, action: a.role, checked: a.dependencies }))
  return {
    execution: r.status,
    mathematics:
      final?.ok && goal?.ok
        ? 'accepted twice'
        : goal?.ok
          ? 'accepted once'
          : goal
            ? 'rejected'
            : 'unchecked',
    compliance:
      r.pending || r.tokens === null
        ? 'unknown'
        : r.tokens > r.plan.caps.tokens ||
            r.calls > r.plan.caps.calls ||
            (r.ended ?? Date.now()) > r.started + 1000 * r.plan.caps.seconds
          ? 'overrun'
          : 'within allowance',
    exposure: 'development · prior recorded families excluded',
    novelty: 'unreviewed',
    solved: r.solved,
    graph: r.graph ? graphFor(r.target!)?.graph : null,
    helpers: helpers.map((c) => c.key),
    transfers,
    composition: r.checks.some((c) => c.role === 'compose'),
    diagnostic: goal && !goal.ok ? category(goal.log) : null,
    next: r.solved
      ? 'Inspect helper necessity before attributing a contribution.'
      : goal
        ? 'Require a different approach to the last diagnostic before another attempt.'
        : 'Resolve missing evidence before any new authorization.',
  }
}
