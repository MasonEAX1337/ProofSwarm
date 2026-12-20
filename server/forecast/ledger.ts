import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { limits, type Limits } from './policy.ts'

const key = z.string().min(1).max(160)
const reservation = z
  .object({
    campaign: key,
    run: key,
    scope: key,
    at: z.number().int().nonnegative(),
    caps: limits,
    runCaps: limits,
    width: z.number().int().positive(),
    perCallTokens: z.number().int().nonnegative(),
    minSeconds: z.number().nonnegative(),
    strictTokens: z.boolean().optional(),
    context: z.record(z.string(), z.unknown()),
  })
  .strict()
export type Reservation = z.infer<typeof reservation>
const measured = z
  .object({
    tokens: z.number().int().nonnegative().nullable(),
    evidence: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
type Meter = z.infer<typeof measured>
type Event =
  | { kind: 'reserve'; request: Reservation }
  | { kind: 'settle'; ticket: string; run: string; charges: Meter[]; halt?: string }
  | { kind: 'decision'; run: string; detail: Record<string, unknown> }
type Entry = Event & { time: number; digest: string }
type Ticket = {
  digest: string
  campaign: string
  remaining: Limits
  deadline: number
  start: number
}
function equal(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}
function usage(rows: Entry[], caps: Limits, now: number) {
  let calls = 0,
    knownTokens = 0,
    missing = false
  for (const row of rows) {
    if (row.kind === 'reserve') calls += row.request.width
    if (row.kind === 'settle')
      for (const c of row.charges) {
        if (c.tokens === null) missing = true
        else knownTokens += c.tokens
      }
  }
  const deadline = (rows[0]?.time ?? now) + caps.seconds * 1000
  const remaining = {
    calls: caps.calls - calls,
    tokens: missing ? null : caps.tokens - knownTokens,
    seconds: (deadline - now) / 1000,
  }
  const reason = missing
    ? 'unknown_usage'
    : knownTokens > caps.tokens
      ? 'token_overrun'
      : now > deadline
        ? 'time_overrun'
        : null
  return { remaining, knownTokens, calls, deadline, reason }
}
function forRun(rows: Entry[], run: string) {
  return rows.filter((r) => (r.kind === 'reserve' ? r.request.run : r.run) === run)
}
function firstRequest(rows: Entry[]) {
  return rows.find((x) => x.kind === 'reserve')?.request
}
// One outstanding wave per campaign. A crashed reservation stays charged and
// blocks replay until there is a matching settlement. Never refund on restart.
export class BudgetLedger {
  db: DatabaseSync
  now: () => number
  constructor(file: string, clock: () => number = Date.now) {
    this.now = clock
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY,campaign TEXT NOT NULL,body TEXT NOT NULL,hash TEXT UNIQUE NOT NULL);
    CREATE INDEX IF NOT EXISTS event_order ON events(campaign,seq);
    CREATE TRIGGER IF NOT EXISTS immutable_event BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'immutable'); END;
    CREATE TRIGGER IF NOT EXISTS keep_event BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'immutable'); END;`)
  }
  close() {
    this.db.close()
  }
  events(campaign: string): Entry[] {
    let previous = ''
    return this.db
      .prepare('SELECT body, hash FROM events WHERE campaign=? ORDER BY seq')
      .all(campaign)
      .map((row) => {
        const body = String(row.body)
        previous = sha(campaign + '|' + previous + '|' + body)
        if (previous !== row.hash) throw Error('Invalid ledger digest')
        return { ...JSON.parse(body), digest: previous }
      })
  }
  private append<T>(
    campaign: string,
    build: (rows: Entry[], time: number) => { event: Event; output: (digest: string) => T },
  ) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const time = this.now()
      const rows = this.events(campaign)
      if ((rows.at(-1)?.time ?? time) > time) throw Error('Clock moved backwards')
      const { event, output } = build(rows, time)
      const body = JSON.stringify({ version: 1, time, ...event })
      const digest = sha(campaign + '|' + (rows.at(-1)?.digest ?? '') + '|' + body)
      this.db
        .prepare('INSERT INTO events(campaign,body,hash) VALUES(?,?,?)')
        .run(campaign, body, digest)
      const result = output(digest)
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  record(campaign: string, run: string, detail: Record<string, unknown>) {
    return this.append(campaign, () => ({
      event: { kind: 'decision', run, detail },
      output: (digest) => digest,
    }))
  }
  available(campaign: string, run: string, caps: Limits, runCaps: Limits, atLastEvent = false) {
    const rows = this.events(campaign),
      now = atLastEvent && rows.length ? rows.at(-1)!.time : this.now()
    const global = usage(rows, caps, now),
      local = usage(forRun(rows, run), runCaps, now)
    return {
      calls: Math.min(global.remaining.calls, local.remaining.calls),
      seconds: Math.min(global.remaining.seconds, local.remaining.seconds),
      tokens: Math.min(global.remaining.tokens ?? 0, local.remaining.tokens ?? 0),
    }
  }
  reserve(input: Reservation): Ticket {
    const req = reservation.parse(input)
    if (req.strictTokens && req.perCallTokens)
      throw Error('Cannot enforce strict token ceilings with post-call metering')
    return this.append(req.campaign, (rows, time) => {
      const prior = rows.findLast((e) => e.kind !== 'decision')
      if (prior?.kind === 'reserve') throw Error('unsettled reservation')
      if (prior?.kind === 'settle' && prior.halt) throw Error(prior.halt)
      const all = firstRequest(rows),
        localRows = forRun(rows, req.run),
        local = firstRequest(localRows)
      if (
        (all && !equal(all.caps, req.caps)) ||
        (local && (local.scope !== req.scope || !equal(local.runCaps, req.runCaps)))
      )
        throw Error('Changed campaign or run scope')
      const global = usage(rows, req.caps, time),
        run = usage(localRows, req.runCaps, time)
      if (global.reason || run.reason) throw Error(global.reason ?? run.reason!)
      if (run.calls !== req.at) throw Error('Stale reservation position')
      const remaining = {
        calls: Math.min(global.remaining.calls, run.remaining.calls) - req.width,
        tokens:
          Math.min(global.remaining.tokens!, run.remaining.tokens!) - req.width * req.perCallTokens,
        seconds: Math.min(global.remaining.seconds, run.remaining.seconds),
      }
      if (
        remaining.calls < 0 ||
        remaining.tokens < 0 ||
        remaining.seconds < req.minSeconds ||
        !remaining.seconds
      )
        throw Error('Insufficient reserve')
      return {
        event: { kind: 'reserve', request: req },
        output: (digest) => ({
          digest,
          campaign: req.campaign,
          remaining,
          start: time,
          deadline: Math.min(global.deadline, run.deadline),
        }),
      }
    })
  }
  settle(ticket: Ticket, meters: Meter[]) {
    const charges = z.array(measured).parse(meters)
    return this.append(ticket.campaign, (rows, time) => {
      const prior = rows.findLast((e) => e.kind !== 'decision')
      if (
        !prior ||
        prior.kind !== 'reserve' ||
        prior.digest !== ticket.digest ||
        prior.request.width !== charges.length
      )
        throw Error('Reservation already settled or unmatched')
      const { run, caps, runCaps } = prior.request
      const event: Event = { kind: 'settle', run, ticket: ticket.digest, charges }
      const complete = [...rows, { ...event, time, digest: '' }]
      const global = usage(complete, caps, time),
        local = usage(forRun(complete, run), runCaps, time)
      const reason = global.reason ?? local.reason
      if (reason) event.halt = reason
      return {
        event,
        output: (digest) => ({ ...global, digest, local, reason }),
      }
    })
  }
}
