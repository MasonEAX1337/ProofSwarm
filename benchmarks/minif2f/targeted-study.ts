import assert from 'node:assert/strict'
import type { BudgetLedger, Reservation } from '../../server/forecast/ledger.ts'
import { pairedInterval } from '../../server/forecast/statistics.ts'
import { classifySubmission, InvalidProof, submissionIssue } from '../../server/proofs.ts'
import { sha } from '../../verifier/official/pins.ts'
import {
  type Slot,
  type Charge,
  type Environment,
  type Receipt,
  add,
  cost,
  observations,
  dispatch,
  study,
} from './budget-study.ts'
import { type Case } from './targeted-panel.ts'
import { splice } from './targeted.ts'
import { hash } from './panel.ts'
import { submissionText, schemaHash, checkSubmission } from './submissions.ts'
import { serialVerifier } from './difficulty-parallel.ts'
import { three } from './priority-workers.ts'

export const protocol = {
  id: 'targeted-repair-1',
  model: study.model,
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  pairs: 36,
  armTokens: 660000,
  seconds: 3600,
  block: 6,
  reserveSeconds: 1200,
  minimum: 12,
  gain: 0.1,
  alpha: 0.05,
  writers: 3,
  format: 'attempt',
  effort: 'medium',
} as const
const arms = ['targeted', 'whole'] as const
type Arm = (typeof arms)[number]
const paired = <T>(f: (a: Arm) => T) => ({ targeted: f('targeted'), whole: f('whole') })
const { level, id, block } = protocol

export function insert(c: Case, fragment: string) {
  try {
    return { proof: splice(c.task, c.proof, c.gap, fragment) }
  } catch (err) {
    if (!(err instanceof InvalidProof) || !('reason' in err)) throw err
    return { issue: submissionIssue.parse(err.reason) }
  }
}
export function promptFor(c: Case, arm: Arm, diagnosticOnly = false) {
  const { gap, task } = c
  const evidence: Receipt = {
    proof: c.proof,
    note: '',
    usage: null,
    generationMs: 0,
    checkMs: 0,
    checks: [{ ok: false, log: c.log, target: task.statementHash, panel: '', source: c.source }],
  }
  return [
    submissionText(task, evidence, true),
    diagnosticOnly
      ? 'The compiler message suggests the following location. The proposition may be false and the rest of the argument has not been validated.'
      : 'Lean checked that the rest of this argument works if the following local proposition is supplied. The proposition itself might be false.',
    JSON.stringify({
      name: gap.name,
      proposition: gap.goal,
      firstLine: gap.start + 1,
      lastLine: gap.stop,
    }),
    arm === 'targeted'
      ? 'Return ONLY tactics proving that local proposition at that point in the script. The harness inserts them after the named have and := by. Do not repeat the have, prefix, or suffix. The entire assembled theorem must check.'
      : 'Return tactics proving the FULL original theorem from the start. You may reuse the entire previous argument with a single local correction, or replace as much as necessary. The entire theorem must check.',
  ].join('\n')
}
export function assign(cases: Case[]) {
  assert(cases.length >= 2 && cases.length <= protocol.pairs)
  assert(new Set(cases.map((c) => c.task.family)).size === cases.length)
  assert(new Set(cases.map((c) => c.task.statementHash)).size === cases.length)
  const rank = (c: Case) => sha(id + '|' + c.task.statementHash)
  return [...cases]
    .sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
    .map((c, i) => {
      const order: Arm[] = [...arms]
      if ((parseInt(sha(id + '|order|' + Math.floor(i / 2))[0], 16) + i) % 2) order.reverse()
      return { c, order, prompts: paired((a) => sha(promptFor(c, a))) }
    })
}
type Cost = ReturnType<typeof cost>
type RecordArm = { status: string; issue: string | null; cost: Cost }
export type Pair = {
  index: number
  family: string
  target: string
  phase: number
  first: Arm
  results: Record<Arm, RecordArm>
}
const win = (x: RecordArm) => Number(x.status === 'verified')
export function path<A extends string>(
  rows: { results: Record<A, RecordArm> }[],
  arm: A,
  screenMs: number,
  tokens = Infinity,
  ms = Infinity,
) {
  const used = cost()
  used.checkerMs = used.activeMs = screenMs
  let verified = 0
  for (const r of rows) {
    const x = r.results[arm]
    if (used.tokens + x.cost.tokens > tokens || used.activeMs + x.cost.activeMs > ms) break
    for (const key of Object.keys(used) as (keyof Cost)[]) used[key] += x.cost[key]
    verified += win(x)
  }
  return { verified, used }
}
function contrast(rows: Pair[]) {
  const delta = rows.map((x) => win(x.results.targeted) - win(x.results.whole))
  const w = delta.filter((x) => x === 1).length,
    l = delta.filter((x) => x === -1).length
  return { delta, w, l }
}
export function tail(w: number, l: number) {
  const n = w + l
  assert(Number.isInteger(w) && Number.isInteger(l) && w >= 0 && l >= 0 && n <= protocol.pairs)
  let t = 1,
    ways = 1
  for (let k = 1; k <= l; k++) {
    t = (t * (n - k + 1)) / k
    ways += t
  }
  return ways / 2 ** n
}
export function stopping(rows: Pair[], total: number) {
  if (rows.length === total) return 'complete'
  if (rows.length < protocol.minimum) return null
  const { w, l } = contrast(rows)
  const best = w + total - rows.length
  return tail(best, l) > protocol.alpha || best - l < total * protocol.gain ? 'unreachable' : null
}
export function compare(rows: Pair[], screenMs: number, stop: string) {
  assert(rows.length && new Set(rows.map((x) => x.family)).size === rows.length)
  const { w, l, delta } = contrast(rows)
  const both = rows.filter((r) => win(r.results.targeted) && win(r.results.whole)).length
  const totals = paired((a) => path(rows, a, screenMs))
  const ms = Math.min(totals.targeted.used.activeMs, totals.whole.used.activeMs)
  const tokens = Math.min(totals.targeted.used.tokens, totals.whole.used.tokens)
  const joint = paired((a) => path(rows, a, screenMs, tokens, ms))
  const interval = pairedInterval(delta)
  const gain = (w - l) / rows.length
  const p = stop === 'complete' ? tail(w, l) : null
  const replicate =
    p !== null &&
    rows.length >= protocol.minimum &&
    gain >= protocol.gain &&
    p <= protocol.alpha &&
    (interval?.[0] ?? 0) > 0 &&
    joint.targeted.verified > joint.whole.verified
  return {
    n: rows.length,
    w,
    l,
    both,
    neither: rows.length - both - l - w,
    gain,
    p,
    interval,
    totals,
    joint: { tokens, ms, ...joint },
    replicate,
    enabled: false,
  }
}

export function auditRepair(
  observe: ReturnType<typeof observations>,
  slot: Slot,
  c: Case | Pick<Case, 'task'>,
  a: Arm,
  charge: Charge,
  begin: number,
  end: number,
  windows: NonNullable<Receipt['verifierSlot']>[],
  physical: Cost,
) {
  const { item, e } = observe(slot, c.task, charge)
  const issue = checkSubmission(e)
  assert.equal(!!issue, item.status === 'invalid')
  if (a === 'targeted' && e.proof) {
    assert('gap' in c, 'Targeted response without a bound edit')
    const raw = classifySubmission(JSON.stringify({ proof: e.fragment, note: e.note }), true)
    assert(
      raw.ok && raw.tactic === e.fragment && splice(c.task, c.proof, c.gap, raw.tactic) === e.proof,
    )
  } else assert.equal(e.fragment, undefined)
  assert(
    Number.isSafeInteger(e.generationMs) &&
      Number.isSafeInteger(e.checkMs) &&
      e.generationMs + e.checkMs <= end - begin,
  )
  if (e.proof) {
    const v = e.verifierSlot
    assert(
      v &&
        Object.values(v).every(Number.isSafeInteger) &&
        begin + e.generationMs <= v.queued &&
        v.queued <= v.start &&
        v.start <= v.end &&
        v.end <= end &&
        v.end - v.start === e.checkMs,
    )
    windows.push(v)
  } else assert(!e.verifierSlot && e.checkMs === 0)
  const used = cost()
  add(used, e)
  add(physical, e)
  return { status: item.status, issue, cost: used }
}

export async function runPairs(
  db: BudgetLedger,
  cases: Case[],
  scope: string,
  panel: string,
  screenMs: number,
  io?: Environment,
  secondary?: { cases: Case[]; ms: number },
) {
  const assignment = assign(cases)
  if (secondary) {
    assert(
      cases.length < protocol.minimum &&
        secondary.cases.length >= 12 &&
        secondary.cases.length <= 18,
    )
    assign([...cases, ...secondary.cases]) // Enforce uniqueness across cohorts.
    assignment.push(...assign(secondary.cases))
  }
  const observe = observations(panel)
  const acquireVerifier = serialVerifier()
  const physical = cost()
  const pairs: Pair[] = []
  const windows: NonNullable<Receipt['verifierSlot']>[] = []
  const expected: string[] = []
  const launches: string[] = []
  let cursor = 0
  if (io) assert(!db.db.prepare('select 1 from events limit 1').get(), 'Already started')
  function mark(run: string, detail: Record<string, unknown>) {
    if (io) db.record(id, run, detail)
    const e = db.events(id)[cursor++]
    assert(e?.kind === 'decision' && e.run === run)
    assert.deepEqual(e.detail, detail)
    expected.push(e.digest)
    return e
  }
  const start = mark('start', {
    scope,
    panel,
    protocol,
    screenMs,
    natural: cases.length,
    additionalMs: secondary?.ms ?? 0,
    assignment: assignment.map(({ c, order, prompts }) => ({ source: c.source, order, prompts })),
  })
  const deadline = start.time + 1000 * protocol.seconds
  let stop: string | null = null
  while (!stop) {
    const off = pairs.length
    const group = assignment.slice(
      off,
      off < cases.length ? Math.min(cases.length, off + block) : off + block,
    )
    const opening = mark('reserve-block', { off, spent: { ...physical } })
    if (
      opening.time + 1000 * protocol.reserveSeconds > deadline ||
      arms.some(
        (a) => path(pairs, a, 0).used.tokens + group.length * level.tokens > protocol.armTokens,
      )
    ) {
      stop = 'reserve'
      break
    }
    const plan = group.flatMap(({ order }, i) => order.map((a) => ({ index: i + off, a })))
    const journals = plan.map(({ index, a }) => id + '-' + index + '-' + a)
    launches.push(...journals)
    const budget = { tokens: level.tokens, calls: 1, seconds: protocol.reserveSeconds }
    const jobs = plan.map(({ index, a }, k) => {
      const { c, prompts } = assignment[index]
      const slot: Slot = {
        role: 'relay',
        effort: protocol.effort,
        format: protocol.format,
        text: promptFor(c, a),
      }
      const request: Reservation = {
        campaign: journals[k],
        scope,
        run: c.task.statementHash,
        at: 0,
        width: 1,
        caps: budget,
        runCaps: budget,
        minSeconds: protocol.reserveSeconds,
        perCallTokens: level.tokens,
        context: {
          index,
          arm: a,
          source: c.source,
          prompt: prompts[a],
          schema: schemaHash(protocol.format),
        },
      }
      return { index, a, c, request, slot }
    })
    if (io)
      await three(jobs, async ({ a, c, request, slot }) => {
        assert(db.now() + 1000 * protocol.reserveSeconds <= deadline, 'Live deadline')
        const env = {
          ...io,
          acquireVerifier,
          assemble: a === 'targeted' ? (fragment: string) => insert(c, fragment) : undefined,
        }
        await dispatch(db, env, new Map(), c.task, [slot], request, panel)
      })
    const tips: string[] = []
    let latest = opening.time
    const records = jobs.map(({ c, a, request, slot }) => {
      const events = db.events(request.campaign)
      const [r, s] = events
      assert(
        events.length === 2 &&
          r.kind === 'reserve' &&
          s.kind === 'settle' &&
          !s.halt &&
          s.ticket === r.digest &&
          s.run === r.request.run &&
          s.charges.length === 1,
      )
      assert.deepEqual(r.request, request)
      assert(
        r.time >= opening.time &&
          r.time + 1000 * protocol.reserveSeconds <= deadline &&
          s.time >= r.time &&
          s.time <= r.time + budget.seconds * 1000,
      )
      latest = Math.max(latest, s.time)
      expected.push(r.digest, s.digest)
      tips.push(s.digest)
      return auditRepair(
        observe,
        slot,
        c,
        a,
        s.charges[0] as Charge,
        r.time,
        s.time,
        windows,
        physical,
      )
    })
    for (const [k, { c, order }] of group.entries())
      pairs.push({
        index: off + k,
        target: c.task.statementHash,
        family: sha(c.task.family),
        phase: c.phase,
        first: order[0],
        results: paired((a) => records[2 * k + order.indexOf(a)]),
      })
    const settled = mark('settled', { off, tips, spent: { ...physical }, digest: hash(pairs) })
    assert(settled.time >= latest && settled.time <= deadline)
    stop = secondary
      ? pairs.length <= cases.length
        ? null
        : stopping(pairs.slice(cases.length), secondary.cases.length)
      : stopping(pairs, assignment.length)
    io?.progress?.({
      pairs: pairs.length,
      total: assignment.length,
      physical,
      wallMs: settled.time - start.time,
      stop,
    })
  }
  const end = mark('end', { stop, physical, completed: pairs.length })
  assert(end.time <= deadline)
  const ids = new Set(expected),
    busy = new Set<string>()
  let peak = 0,
    time = 0
  for (const row of db.db.prepare('select campaign,body,hash from events order by seq').all()) {
    assert(ids.delete(String(row.hash)))
    const key = String(row.campaign),
      e = JSON.parse(String(row.body))
    assert(Number.isSafeInteger(e.time) && e.time >= time && e.version === 1)
    time = e.time
    if (key === id) assert(!busy.size)
    else if (e.kind === 'reserve') {
      assert.equal(launches.shift(), key)
      busy.add(key)
      peak = Math.max(peak, busy.size)
    } else assert(e.kind === 'settle' && busy.delete(key))
  }
  assert(
    !ids.size &&
      !busy.size &&
      !launches.length &&
      peak <= protocol.writers &&
      physical.calls === 2 * pairs.length,
  )
  windows.sort((a, b) => a.start - b.start || a.end - b.end)
  windows.forEach((v, i) => assert(i === 0 || windows[i - 1].end <= v.start))
  return {
    tip: end.digest,
    scope,
    panel,
    stop,
    peak,
    physical,
    wallMs: end.time - start.time,
    pairs,
    comparison: compare(
      pairs.slice(0, cases.length),
      screenMs,
      pairs.length >= cases.length ? 'complete' : stop,
    ),
    controlled:
      secondary && pairs.length > cases.length
        ? { ...compare(pairs.slice(cases.length), secondary.ms, stop), replicate: false }
        : null,
  }
}
