import assert from 'node:assert/strict'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { researcherPrompt, directorPrompt } from '../../server/campaign/director-prompts.ts'
import { repairCandidate } from '../../server/campaign/solo-first.ts'
import { candidate, screen } from '../../server/campaign/director-verify.ts'
import { balance, completion, study, panel } from '../../server/campaign/final-evaluation.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import {
  conditional,
  direct,
  helper,
  splitPlan,
  type Target,
} from '../../server/campaign/assembly.ts'
import { feedback, hints, obligation, type Card } from '../../server/campaign/director-evidence.ts'
import type { Checked, Query } from '../../server/campaign/ladder-lean.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'

const sealed = {
  [study.key]: completion.parent,
  [completion.key]: balance.parent,
  [balance.key]: {
    ledger: '3155e6f8b46a641c3a02ebdea6243127b1b06a7ecb05fc9c23601808cb24e71f',
    replay: 'd2072b7c82e800c8138ddbd277c8ac7b8b7bfab6fa76a528a21f90fe8b1ff14e',
  },
}
const cuts = [
  [12, 1],
  [9, 3],
  [10, 3],
  [5, 6],
] as const
type Answer = { proof?: string; facts?: string[]; issue?: string }
type Evidence = { check: Query; data: Checked; fresh: boolean }
export function archive(db: BudgetLedger, names: readonly string[]) {
  const controls: Evidence[] = []
  const cases = cuts.map(([index, count]) => {
    const id = panel[index][0]
    const key = index === 5 ? completion.key : balance.key
    const pin = sealed[key]
    const all = db.events(key)
    assert.equal(all.at(-1)?.digest, pin.ledger)
    const replay = read(join(root, 'checks', key + '-replay-' + pin.replay + '.json'))
    assert(hash(replay) === pin.replay && replay.ledger === pin.ledger)
    const first = all[0]
    assert(first.kind === 'decision')
    const target = (first.detail.plan as { targets: Target[] }).targets.find((t) => t.id === id)!
    assert(target)
    const rows = all.filter(
      (r) => (r.kind === 'reserve' ? r.request.run : r.run) === id + '/cooperative',
    )
    const cards: Card[] = []
    let roles: string[] = []
    for (const [k, row] of rows.entries()) {
      if (cards.length === count) break
      if (row.kind === 'reserve')
        roles = (row.request.context.jobs as { session: string }[]).map((j) =>
          j.session.split('/').at(-1)!,
        )
      if (row.kind !== 'settle') continue
      const checks: Evidence[] = []
      for (const next of rows.slice(k + 1)) {
        if (next.kind === 'reserve') break
        if (next.kind === 'decision' && next.detail.check) checks.push(next.detail as Evidence)
      }
      for (const [slot, charge] of row.charges.entries()) {
        const a = charge.evidence!.answer as Answer
        const role = roles[slot]
        const c: Card = {
          id: 'a' + (cards.length + 1),
          sources: [],
          mode: 'repair',
          status: 'rejected',
          cost: charge.tokens!,
        }
        if (!a.proof) {
          assert(a.issue)
          cards.push({ ...c, status: 'invalid', feedback: a.issue })
          continue
        }
        c.proof = a.proof
        let code: string
        if (a.facts?.length) {
          c.mode = 'decompose'
          c.facts = a.facts
          code = conditional(target, splitPlan(target, a.proof, c.facts)!)
        } else if (/^lemma[01]$/.test(role)) {
          c.mode = 'lemma'
          const parent = cards.find((x) => x.status === 'conditional')!
          c.sources = [parent.id]
          c.obligation = parent.id + '.' + (Number(role.at(-1)) + 1)
          const { split, index } = obligation(cards, c.obligation, target)
          code = helper(target, split, index, a.proof)
        } else code = direct(target, a.proof)
        const observations = checks.filter(
          (x) => x.check.code === code && x.check.id === id && x.data.source === sha(code),
        )
        const old = cards.find((x) => x.proof === a.proof && x.obligation === c.obligation)
        if (!observations.length && old) {
          cards.push({
            ...c,
            status: 'duplicate',
            feedback: 'Repeated ' + old.id + ' ' + old.feedback,
          })
          continue
        }
        assert(observations.length && observations[0].fresh === false, id)
        const v = observations[0].data
        if (v.ok) {
          if (c.mode === 'decompose') c.status = 'conditional'
          else {
            assert(
              c.mode === 'lemma' &&
                observations[1].fresh &&
                observations[1].data.ok &&
                observations[1].data.worker !== v.worker,
            )
            c.status = 'checked'
          }
        } else {
          c.feedback = feedback(v)
          c.hints = hints(target, a.proof, c.feedback, names)
        }
        controls.push(...observations)
        cards.push(c)
      }
    }
    assert.equal(cards.length, count)
    return { target, cards }
  })
  const excludedThreads = Object.keys(sealed).flatMap((k) =>
    db.events(k).flatMap((r) =>
      r.kind === 'settle'
        ? r.charges.flatMap((c) => {
            const a = c.evidence?.answer as { thread?: string } | undefined
            return a?.thread ? [sha(a.thread)] : []
          })
        : [],
    ),
  )
  return { cases, controls, sealed, excludedThreads: [...new Set(excludedThreads)] }
}

// This regression uses outcomes as controls only. It never feeds a winning
// draft to a recovery case. No writer, new verifier verdict or live ledger.
export function regression(db: BudgetLedger, names: readonly string[]) {
  const outcomes = []
  for (const [index, [id]] of panel.entries()) {
    const key = index < 4 ? study.key : index < 8 ? completion.key : balance.key
    const all = db.events(key)
    assert.equal(all.at(-1)?.digest, sealed[key].ledger)
    const first = all[0]
    assert(first.kind === 'decision')
    const target = (first.detail.plan as { targets: Target[] }).targets.find((t) => t.id === id)!
    const events = (arm: string) =>
      all.filter((r) => (r.kind === 'reserve' ? r.request.run : r.run) === id + '/' + arm)
    const team = events('cooperative')
    const initial = team.find((r) => r.kind === 'settle')
    assert(initial?.kind === 'settle')
    const proof = (initial.charges[0].evidence!.answer as Answer).proof!
    const row = team.find((r) => r.kind === 'decision' && r.detail.check)
    assert(row?.kind === 'decision')
    const { check, data } = row.detail as Evidence
    assert(
      !data.ok &&
        data.source === sha(direct(target, proof)) &&
        check.code === direct(target, proof),
    )
    const diagnostic = feedback(data)
    const cards: Card[] = [
      {
        id: 'w1',
        mode: 'explore',
        status: data.memory ? 'memory' : 'rejected',
        sources: [],
        proof,
        feedback: diagnostic,
        hints: hints(target, proof, diagnostic, names),
      },
    ]
    const job = { mode: 'repair' as const, brief: 'Repair', sources: ['w1'], obligation: '' }
    const encoded = JSON.stringify(cards)
    const prompt = researcherPrompt(target, cards, job)
    assert(
      prompt.endsWith(encoded) && prompt.includes(target.context) && prompt.includes(target.goal),
    )
    assert(
      directorPrompt(target, cards, { calls: 3, tokens: 210000, seconds: 6000 }, 2, []).endsWith(
        encoded,
      ),
    )
    const blind = researcherPrompt(target, cards, { ...job, mode: 'explore', sources: [] })
    assert.equal(blind, researcherPrompt(target, [], { ...job, mode: 'explore', sources: [] }))
    assert(researcherPrompt(target, cards, job, true).endsWith(encoded))
    const fresh = { ...job, mode: 'explore' as const, sources: [] }
    assert.equal(
      researcherPrompt(target, cards, fresh, true),
      researcherPrompt(target, [], fresh, true),
    )
    const result = team.find((r) => r.kind === 'decision' && r.detail.result)
    assert(result?.kind === 'decision')
    const independent = events('independent')
    const wins = new Set<string>()
    for (const r of independent) {
      if (r.kind !== 'decision' || !r.detail.check || r.detail.fresh) continue
      const { check: q, data: v } = r.detail as Evidence
      if (q.kind !== 'full' || !v.ok) continue
      assert(sha(q.code) === v.source)
      let body = independent
        .flatMap((e) =>
          e.kind === 'settle' ? e.charges.map((c) => (c.evidence!.answer as Answer).proof) : [],
        )
        .find((x) => x && direct(target, x) === q.code)
      if (!body) {
        for (const parent of independent) {
          if (parent.kind !== 'decision' || !parent.detail.check) continue
          const { check, data } = parent.detail as Evidence
          if (check.kind !== 'full' || data.ok) continue
          const patch = repairCandidate(target, check.code, data.log, names)
          if (patch?.code === q.code)
            body = q.code
              .split(' := by\n  ')
              .slice(1)
              .join(' := by\n  ')
              .trimEnd()
              .replaceAll('\n  ', '\n')
        }
      }
      assert(body, id)
      const parsed = candidate(target, job, JSON.stringify({ proof: body, facts: [], finding: '' }))
      assert(parsed && direct(target, parsed.proof) === q.code)
      for (const proof of [body, 'by\n  ' + body.replaceAll('\n', '\n  ')]) {
        const { data } = screen(target, job, JSON.stringify({ proof, facts: [], finding: '' }))
        assert(
          data && direct(target, data.proof) === q.code,
          'Revised parser changed the accepted bytes',
        )
      }
      wins.add(v.source)
    }
    outcomes.push({
      id,
      oldReason: (result.detail.result as { reason: string }).reason,
      first: cards[0].status,
      acceptedControls: wins.size,
    })
  }
  return {
    outcomes,
    failures: outcomes.filter((x) => x.oldReason !== 'verified').length,
    acceptedControls: outcomes.reduce((s, x) => s + x.acceptedControls, 0),
    calls: 0,
  }
}
