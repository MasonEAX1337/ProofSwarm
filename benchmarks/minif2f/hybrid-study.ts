import assert from 'node:assert/strict'
import type { BudgetLedger, Reservation } from '../../server/forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import {
  cost,
  dispatch,
  observations,
  study,
  type Charge,
  type Environment,
  type Receipt,
} from './budget-study.ts'
import { serialVerifier } from './difficulty-parallel.ts'
import { firstAttempt, planRepair, repairJob, type Policy, type Repair } from './hybrid-repair.ts'
import { hash, type Task } from './panel.ts'
import { three } from './priority-workers.ts'
import { schemaHash } from './submissions.ts'
import { auditRepair } from './targeted-study.ts'

export const settings = {
  id: 'hybrid-repair-1',
  model: study.model,
  format: 'attempt',
  effort: 'medium',
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  size: 18,
  workers: 3,
  prior: 72,
  arm: { calls: 36, tokens: 500000 },
  physical: { calls: 54, tokens: 700000 },
  seconds: 3600,
  reserve: 1200,
  perRepair: 15000,
  minChanges: 6,
  minSaving: 0.15,
} as const
const { id, workers, level } = settings
const policies = ['hybrid', 'whole'] as const
type Stage = 'probe' | 'shared' | Policy
const both = <T>(f: (a: Policy) => T) => ({ hybrid: f('hybrid'), whole: f('whole') })
type Cost = ReturnType<typeof cost>
export type RecordTurn = ReturnType<typeof auditRepair> & {
  index: number
  stage: Stage
  elapsed: number
}
const credit = (row: RecordTurn) => Number(row.status === 'verified')
function accumulate(sum: Cost, c: Cost) {
  for (const k of Object.keys(c) as (keyof Cost)[]) sum[k] += c[k]
}
const covers = (s: Stage, a: Policy) => s === 'probe' || s === 'shared' || s === a
const zero = () => 0

export function compare(
  paths: Record<Policy, RecordTurn[]>,
  wall: Record<Policy, number>,
  routeMs: number,
  changes: number,
  eligible: number,
  stop: string,
) {
  const deadline = eligible * settings.perRepair
  const arm = both((a) => {
    const probe = paths[a].filter((x) => x.stage === 'probe')
    const repairs = paths[a].filter((x) => x.stage !== 'probe')
    const used = cost(),
      work = cost()
    work.activeMs = a === 'hybrid' ? routeMs : 0
    const seen = new Set<number>()
    for (const r of repairs) {
      assert(
        !seen.has(r.index) && probe.some((x) => x.index === r.index && x.status === 'rejected'),
      )
      seen.add(r.index)
      accumulate(work, r.cost)
    }
    accumulate(used, work)
    for (const r of probe) accumulate(used, r.cost)
    const wins = probe.reduce((n, r) => n + credit(r), 0)
    const inTime = repairs.filter((r) => r.elapsed <= deadline)
    return {
      used,
      repair: work,
      firstWins: wins,
      repairWall: wall[a],
      verified: wins + repairs.reduce((n, r) => n + credit(r), 0),
      settled: inTime.length,
      byDeadline: wins + inTime.reduce((n, r) => n + credit(r), 0),
    }
  })
  const { hybrid: h, whole: w } = arm
  const tokens = Math.min(h.used.tokens, w.used.tokens),
    ms = Math.min(h.used.activeMs, w.used.activeMs)
  const joint = both((a) => {
    const used = cost()
    let verified = 0,
      routed = false
    for (const row of paths[a]) {
      const overhead = row.stage !== 'probe' && !routed && a === 'hybrid' ? routeMs : 0
      if (
        used.tokens + row.cost.tokens > tokens ||
        used.activeMs + row.cost.activeMs + overhead > ms
      )
        break
      if (row.stage !== 'probe') routed = true
      used.activeMs += overhead
      accumulate(used, row.cost)
      verified += credit(row)
    }
    return { used, verified }
  })
  const winSet = (a: Policy) => new Set(paths[a].filter(credit).map((x) => x.index))
  const shared = [...winSet('hybrid')].filter((i) => winSet('whole').has(i)).length
  const saving = w.repair.activeMs ? 1 - h.repair.activeMs / w.repair.activeMs : null
  const signal =
    stop === 'complete' &&
    changes >= settings.minChanges &&
    h.byDeadline > w.byDeadline &&
    h.verified >= w.verified &&
    saving !== null &&
    saving >= settings.minSaving &&
    h.used.tokens <= w.used.tokens
  return {
    changes,
    eligible,
    deadline,
    arm,
    shared,
    only: both((a) => arm[a].verified - shared),
    saving,
    joint: { tokens, ms, ...joint },
    signal,
    enabled: false,
  }
}

export function order(k: number): Policy[] {
  const flip = (parseInt(sha(id + '|order')[0], 16) + k) % 2
  return flip ? ['whole', 'hybrid'] : ['hybrid', 'whole']
}

export async function run(
  db: BudgetLedger,
  tasks: Task[],
  scope: string,
  panel: string,
  io?: Environment,
) {
  assert(
    tasks.length === settings.size &&
      new Set(tasks.map((t) => t.family)).size === tasks.length &&
      new Set(tasks.map((t) => t.statementHash)).size === tasks.length,
  )
  const observe = observations(panel)
  const acquireVerifier = serialVerifier()
  const physical = cost(),
    charged = both(cost)
  const windows: NonNullable<Receipt['verifierSlot']>[] = []
  const paths = both(() => [] as RecordTurn[])
  const wall = both(zero)
  const expected: string[] = [],
    launches: string[] = []
  const parents = new Map<number, Receipt>()
  const decisions = new Map<number, Repair>()
  let cursor = 0
  if (io) assert(!db.db.prepare('select 1 from events limit 1').get(), 'Already started')
  function mark(name: string, detail: Record<string, unknown>) {
    if (io) db.record(id, name, detail)
    const e = db.events(id)[cursor++]
    assert(e?.kind === 'decision' && e.run === name)
    assert.deepEqual(e.detail, detail)
    expected.push(e.digest)
    return e.time
  }
  const start = mark('start', { scope, panel, settings })
  const until = start + 1000 * settings.seconds
  const budget = { calls: 1, tokens: level.tokens, seconds: settings.reserve }
  function canOpen(stages: Stage[], indices: number[]) {
    const time = mark('reserve', {
      stages,
      indices,
      spent: { ...physical },
      charged: both((a) => ({ ...charged[a] })),
    })
    const fits = (cap: { calls: number; tokens: number }, spent: Cost, n: number) =>
      spent.calls + n <= cap.calls && spent.tokens + n * level.tokens <= cap.tokens
    return (
      time + stages.length * 1000 * settings.reserve <= until &&
      fits(settings.physical, physical, indices.length * stages.length) &&
      policies.every((a) => fits(settings.arm, charged[a], indices.length))
    )
  }
  async function wave(stage: Stage, indices: number[]) {
    const opened = mark('open', { stage, indices })
    assert(opened + 1000 * settings.reserve <= until)
    const jobs = indices.map((i) => {
      const t = tasks[i]
      const plan = decisions.get(i)
      const job =
        stage === 'probe'
          ? { slot: firstAttempt(t), edit: undefined, assemble: undefined }
          : repairJob(plan!, stage === 'shared' ? 'whole' : stage)
      if (stage !== 'probe') assert(plan && (stage === 'shared') === (plan.kind === 'whole'))
      const request: Reservation = {
        campaign: id + '-' + stage + '-' + i,
        scope,
        run: t.statementHash,
        at: 0,
        width: 1,
        caps: budget,
        runCaps: budget,
        minSeconds: settings.reserve,
        perCallTokens: level.tokens,
        context: {
          index: i,
          stage,
          prompt: sha(job.slot.text),
          schema: schemaHash(settings.format),
          parent: stage === 'probe' ? null : parents.get(i)!.checks[0].source,
        },
      }
      launches.push(request.campaign)
      return { i, t, request, ...job }
    })
    if (io)
      await three(jobs, async ({ t, request, slot, assemble }) => {
        const env = {
          ...io,
          assemble,
          acquireVerifier,
          before: () => {
            io.before()
            assert(db.now() + 1000 * settings.reserve <= until, 'Live deadline')
          },
        }
        await dispatch(db, env, new Map(), t, [slot], request, panel)
      })
    const tips = []
    let latest = opened
    for (const { i, request, slot, edit } of jobs) {
      const events = db.events(request.campaign)
      const [r, s] = events
      assert(
        events.length === 2 &&
          r.kind === 'reserve' &&
          s.kind === 'settle' &&
          !s.halt &&
          s.ticket === r.digest &&
          s.run === request.run &&
          s.charges.length === 1,
      )
      assert(
        r.time >= opened &&
          r.time + 1000 * settings.reserve <= until &&
          s.time >= r.time &&
          s.time <= r.time + 1000 * settings.reserve,
      )
      assert.deepEqual(r.request, request)
      const charge = s.charges[0] as Charge
      const record = auditRepair(
        observe,
        slot,
        edit ?? { task: tasks[i] },
        edit ? 'targeted' : 'whole',
        charge,
        r.time,
        s.time,
        windows,
        physical,
      )
      if (stage === 'probe') parents.set(i, charge.evidence)
      for (const a of policies) {
        if (!covers(stage, a)) continue
        accumulate(charged[a], record.cost)
        paths[a].push({
          ...record,
          index: i,
          stage,
          elapsed: stage === 'probe' ? s.time - start : wall[a] + s.time - opened,
        })
      }
      latest = Math.max(latest, s.time)
      expected.push(r.digest, s.digest)
      tips.push(s.digest)
    }
    const close = mark('close', { stage, indices, tips, spent: { ...physical } })
    assert(close >= latest && close <= until)
    if (stage !== 'probe') for (const a of policies) if (covers(stage, a)) wall[a] += close - opened
    io?.progress?.({ stage, calls: physical.calls, tokens: physical.tokens, ms: close - start })
  }
  let stop = 'complete'
  for (let j = 0; j < tasks.length; j += workers) {
    const batch = tasks.slice(j, j + workers).map((_, k) => j + k)
    if (!canOpen(['probe'], batch)) {
      stop = 'reserve'
      break
    }
    await wave('probe', batch)
  }
  const routing = mark('routing', { first: parents.size })
  const switches: number[] = [],
    common: number[] = []
  const routes = Array.from(parents, ([index, parent]) => {
    const plan = planRepair(tasks[index], panel, parent)
    if (!plan) return { index, kind: 'skip' }
    decisions.set(index, plan)
    if (plan.kind === 'targeted') switches.push(index)
    else common.push(index)
    return {
      index,
      kind: plan.kind,
      reason: plan.reason,
      parent: parent.checks[0].source,
      gap: plan.kind === 'targeted' ? plan.edit.gap : null,
      prompts: both((a) => sha(repairJob(plan, a).slot.text)),
    }
  })
  const routed = mark('routes', { routes })
  const routeMs = routed - routing
  assert(routeMs >= 0)
  wall.hybrid = routeMs
  if (stop === 'complete' && !switches.length) stop = 'no_switches'
  for (const list of [switches, common]) {
    for (let j = 0; j < list.length && stop === 'complete'; j += workers) {
      const batch = list.slice(j, j + workers)
      const stages: Stage[] = list === common ? ['shared'] : order(j / workers)
      if (!canOpen(stages, batch)) {
        stop = 'reserve'
        break
      }
      for (const stage of stages) await wave(stage, batch)
    }
  }
  const comparison = compare(paths, wall, routeMs, switches.length, decisions.size, stop)
  for (const a of policies) {
    assert.deepEqual(
      {
        ...comparison.arm[a].used,
        activeMs: comparison.arm[a].used.activeMs - (a === 'hybrid' ? routeMs : 0),
      },
      charged[a],
    )
    if (stop === 'complete') assert.equal(charged[a].calls, tasks.length + decisions.size)
  }
  const end = mark('end', { stop, physical, digest: hash({ paths, comparison }) })
  assert(end <= until)
  const ids = new Set(expected),
    busy = new Set<string>()
  let peak = 0,
    last = 0,
    tip = ''
  for (const row of db.db.prepare('SELECT campaign,body,hash FROM events ORDER BY seq').all()) {
    tip = String(row.hash)
    assert(ids.delete(tip))
    const key = String(row.campaign),
      e = JSON.parse(String(row.body))
    assert(e.version === 1 && Number.isSafeInteger(e.time) && e.time >= last)
    last = e.time
    if (key === id) assert(!busy.size)
    else if (e.kind === 'reserve') {
      assert.equal(launches.shift(), key)
      busy.add(key)
      peak = Math.max(peak, busy.size)
    } else assert(e.kind === 'settle' && busy.delete(key))
  }
  assert(
    !ids.size &&
      !launches.length &&
      !busy.size &&
      peak <= workers &&
      physical.tokens <= settings.physical.tokens,
  )
  windows.sort((a, b) => a.start - b.start || a.end - b.end)
  windows.forEach((v, i) => assert(!i || windows[i - 1].end <= v.start))
  return {
    scope,
    panel,
    tip,
    stop,
    routeMs,
    peak,
    physical,
    wallMs: end - start,
    routes,
    paths,
    comparison,
  }
}
