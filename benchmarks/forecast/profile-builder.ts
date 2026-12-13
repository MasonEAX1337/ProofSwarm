// Offline only. No solver calls, checker invocation, profile activation or edits to source stores.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import type { Problem, Run } from '../../shared.ts'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'
import { loadSnapshot } from '../../server/official.ts'
import { problems } from '../../server/problems.ts'
import { generatedSource } from '../../server/proofs.ts'
import { allocate } from '../../server/search.ts'
import { packageAccepted, type Certificate } from '../../server/evaluation.ts'
import { control } from '../../server/forecast/guard.ts'
import { choose, type Feedback } from '../../server/forecast/policy.ts'
import { features, groups } from '../../server/forecast/targets.ts'
import { forecastAt, scopeFor, reachable } from '../../server/forecast/profile.ts'
import { forecastRowSchema, reportForecasts } from '../../server/forecast/models.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { inventory } from './history.ts'
import { copyDatabase } from './history-dashboard.ts'
import { hash, replay } from './history-ledger.ts'
import { pack } from '../review/batch.ts'

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const time = z.int().positive()
const names = z.array(z.string().min(1))
const spec = z
  .object({
    development: names.min(1),
    holdout: names.min(1),
    prior: names.default([]),
    expires: time,
  })
  .strict()
const sealed = z
  .object({
    schema: z.literal(1),
    created: time,
    spec,
    pins: digest,
    history: digest,
    seen: names,
    assignments: z.array(
      z
        .object({
          id: z.string(),
          target: digest,
          family: digest,
          split: z.enum(['development', 'holdout']),
        })
        .strict(),
    ),
  })
  .strict()
const profile = z
  .object({
    schema: z.literal(1),
    provenance: z.literal('reviewed'),
    expires: time,
    rows: z.array(forecastRowSchema),
  })
  .strict()
const format = (x: unknown) => JSON.stringify(x, null, 2) + '\n'
const save = (file: string, body: string) =>
  writeFileSync(file, body, { mode: 0o600, flag: 'wx', flush: true })
const dir = (root: string) => join(root, 'forecast', 'profiles')

// Prospective assignments only. Group over the whole pinned catalogue, including bridging aliases.
export function sealSplit(
  input: unknown,
  catalog: Problem[],
  exposed: string[],
  created: number,
  history = hash(exposed),
) {
  const config = spec.parse(input)
  assert.ok(config.expires > created, 'expired_split')
  const all = new Map(catalog.map((p) => [p.id, p]))
  const family = groups(catalog)
  const seen = [...new Set([...exposed, ...config.prior])].sort()
  const previous = new Set(
    seen.map((id) => {
      assert.ok(family.has(id), 'unresolved_prior_target')
      return family.get(id)
    }),
  )
  const assigned = new Set<string>()
  const splits = new Map<string, string>()
  const assignments = (['development', 'holdout'] as const).flatMap((split) =>
    config[split].map((id) => {
      const p = all.get(id)
      assert.ok(p?.official && !p.official.reference && !p.lemma, 'not_direct_mathlib')
      assert.ok(!assigned.has(id), 'duplicate_target')
      assigned.add(id)
      const key = family.get(id)!
      assert.ok(!previous.has(key), 'previously_exposed_family')
      assert.ok(!splits.has(key) || splits.get(key) === split, 'family_crosses_split')
      splits.set(key, split)
      return { id, target: hash(p), family: key, split }
    }),
  )
  return sealed.parse({
    schema: 1,
    created,
    spec: config,
    pins: hash(versions),
    history,
    seen,
    assignments,
  })
}
export function saveSeal(root: string, seal: z.infer<typeof sealed>) {
  const body = format(sealed.parse(seal))
  const digest = sha(body)
  mkdirSync(dir(root), { recursive: true, mode: 0o700 })
  const file = join(dir(root), digest + '.split.json')
  save(file, body)
  return { digest, file }
}
export function readSeal(root: string, key: string, now: number) {
  const bytes = readFileSync(join(dir(root), digest.parse(key) + '.split.json'))
  assert.equal(sha(bytes), key, 'changed_split')
  const seal = sealed.parse(JSON.parse(bytes.toString()))
  assert.ok(seal.created <= now && now < seal.spec.expires, 'expired_split')
  return seal
}

type Events = ReturnType<BudgetLedger['events']>
type Input = {
  requirePinned?: boolean
  run: Run
  target: Problem
  family: string
  split: 'development' | 'holdout'
  sealed: number
  now: number
  events: Events
  replay: (item: Certificate) => string
}
const before = z.object({
  remaining: z.object({ calls: z.int(), tokens: z.int(), seconds: z.number() }),
  forecast: z.object({ asOf: z.int(), features: z.array(z.number()), profile: digest.nullable() }),
  at: z.int(),
  visible: digest,
  decision: z.unknown(),
  context: z.unknown(),
  detail: z.unknown(),
})

// A snapshot supplies the script and diagnostics but never decides the outcome.
// Re-execute the ledger arithmetic and bind every observed wave to the immutable receipt.
export function reviewedRun(input: Input) {
  const { run: r, target: p, events, now } = input
  const c = r.control
  assert.ok(
    c && r.engine === 'proof' && !r.cohort && p.official && !p.official.reference && !p.lemma,
    'unsupported_run',
  )
  assert.ok(r.model && r.model !== 'Codex default', 'implicit_model')
  if (input.requirePinned)
    assert.ok(
      c.context.collection && c.context.environment.revision !== 'unversioned',
      'unbound_worker',
    )
  assert.ok(r.status === 'Verified' || r.status === 'Exhausted', 'incomplete_run')
  assert.equal(r.problem, p.id, 'target_changed')
  assert.deepEqual(r.target, p, 'target_changed')
  const current = control(
    r,
    {
      mode: c.mode,
      tokenLimit: c.runCaps.tokens,
      reserveSeconds: c.slot.seconds,
      reserveTokens: c.slot.tokens,
    },
    c.campaign,
  )
  assert.deepEqual(c, { ...current, profile: c.profile }, 'scope_mismatch')
  assert.ok(['guarded', 'baseline', 'shadow'].includes(c.mode))
  const first = events[0]
  assert.ok(
    first?.kind === 'reserve' && first.time > input.sealed,
    'missing_or_preseal_reservation',
  )
  let clock = first.time
  const audit = new BudgetLedger(':memory:', () => clock)
  const feedback: Feedback[] = []
  const settled: { calls: number; time: number; tokens: number; solved: boolean }[] = []
  const prefixes: { at: number; timestamp: number; tokens: number; features: number[] }[] = []
  const receipts: string[] = []
  let solved = false,
    pending = false,
    cursor = 0,
    tokens = 0,
    final = 0
  try {
    while (cursor < events.length) {
      const a = events[cursor++],
        b = events[cursor++]
      assert.ok(
        a.kind === 'reserve' && b?.kind === 'settle' && b.ticket === a.digest,
        'stopped_or_incomplete_wave',
      )
      assert.ok(!solved && a.time >= clock && b.time >= a.time && b.time <= now, 'invalid_timeline')
      const req = a.request
      const ctx = before.parse(req.context)
      const at = feedback.length
      const width = Math.min(r.agents, r.budget - at)
      const prior = { ...r, attempts: r.attempts.slice(0, at) }
      const branches = allocate(prior, width)
      assert.deepEqual(ctx.context, c.context, 'ledger_context_mismatch')
      assert.deepEqual(ctx.detail, { branches }, 'changed_assignment')
      assert.equal(ctx.visible, hash(feedback), 'changed_feedback')
      assert.equal(ctx.at, at)
      assert.equal(ctx.forecast.asOf, at)
      assert.equal(ctx.forecast.profile, c.profile)
      const elapsed: number = c.runCaps.seconds - ctx.remaining.seconds
      const timestamp: number = first.time + Math.round(1000 * elapsed)
      assert.ok(
        (!at && elapsed === 0) || (at && timestamp >= clock && timestamp <= a.time),
        'changed_boundary',
      )
      clock = timestamp
      assert.deepEqual(
        ctx.remaining,
        audit.available(c.campaign, r.id, c.caps, c.runCaps),
        'changed_limits',
      )
      const decision = choose({
        remaining: ctx.remaining,
        slot: c.slot,
        mode: c.mode,
        width,
        auxiliary: false,
        feedback,
      })
      assert.deepEqual(ctx.decision, decision, 'changed_decision')
      assert.ok(['probe', 'continue'].includes(decision.actual), 'policy_stop')
      const f = forecastAt(p, { ...c, profile: null }, feedback, elapsed, tokens)
      assert.deepEqual(f.features, ctx.forecast.features, 'changed_features')
      assert.deepEqual(
        req,
        {
          campaign: c.campaign,
          run: r.id,
          at,
          caps: c.caps,
          runCaps: c.runCaps,
          scope: hash(c.context),
          perCallTokens: c.slot.tokens,
          minSeconds: c.slot.seconds,
          width,
          context: req.context,
        },
        'changed_request',
      )
      clock = a.time
      const ticket = audit.reserve(req)
      assert.equal(ticket.digest, a.digest, 'bad_reservation_digest')
      assert.equal(b.run, r.id)
      const batch = r.attempts.slice(at, at + width)
      assert.equal(batch.length, width, 'incomplete_batch')
      const start = Math.min(...batch.map((t) => t.started))
      assert.ok(
        start > input.sealed && start <= a.time && (!at || start >= final),
        'changed_start_time',
      )
      prefixes.push({ at, timestamp: at ? timestamp : start, tokens, features: f.features })
      for (const [i, t] of batch.entries()) {
        assert.ok(
          t.stage === 'goal' && t.index === at + i + 1 && t.branch === branches[i],
          'changed_slot',
        )
        assert.ok(t.state === 'verified' || t.state === 'pruned', 'worker_fault')
        assert.ok(
          t.verifier === 'mathlib' && t.code && t.tactic && t.log && t.checking && t.ended,
          'missing_check',
        )
        assert.ok(
          t.started <= a.time && a.time <= t.checking && t.checking <= t.ended && t.ended <= b.time,
          'changed_timing',
        )
        assert.equal(generatedSource(prior, t), t.code, 'changed_script')
        const n = time.parse(t.tokens)
        assert.ok(
          z.int().nonnegative().parse(t.cached) + z.int().nonnegative().parse(t.output) <= n,
          'invalid_usage',
        )
        assert.deepEqual(
          b.charges[i],
          {
            tokens: n,
            evidence: JSON.parse(
              JSON.stringify({
                index: t.index,
                role: t.stage,
                state: t.state,
                started: t.started,
                ended: t.ended,
                checking: t.checking,
                code: sha(t.code),
                diagnostic: sha(t.log),
                receipt: t.receipt && hash(t.receipt),
                cached: t.cached,
                output: t.output,
              }),
            ),
          },
          'changed_evidence',
        )
        const good = t.state === 'verified'
        if (good) {
          const item = packageAccepted(r.problem, t.code, t.receipt)
          const raw = input.replay(item)
          if (!raw) pending = true
          else {
            const checked = replay(r.problem, t.code, t.receipt, raw)
            const v = JSON.parse(raw)
            assert.ok(v.started >= b.time && v.ended <= now, 'stale_replay')
            receipts.push(checked.replay)
          }
          solved = true
        } else assert.ok(!t.receipt && !/killed|timeout:/i.test(t.log), 'uncertain_rejection')
        feedback.push({ key: t.stage, script: t.tactic, diagnostic: t.log, success: good })
        tokens += n
      }
      final = clock = b.time
      settled.push({ calls: feedback.length, time: final, tokens, solved })
      const result = audit.settle(ticket, b.charges)
      assert.equal(result.digest, b.digest, 'bad_settlement_digest')
      assert.ok(!result.reason, 'incomplete_or_over_budget')
      if (solved) {
        const end = events[cursor++]
        assert.ok(
          end?.kind === 'decision' &&
            end.run === r.id &&
            end.detail.receipt === result.digest &&
            end.detail.withinBudget === true,
          'missing_completion',
        )
        assert.ok(end.time >= clock && end.time <= now)
        clock = end.time
        assert.equal(
          audit.record(c.campaign, r.id, end.detail),
          end.digest,
          'bad_completion_digest',
        )
      }
    }
  } finally {
    audit.close()
  }
  assert.ok(!pending, 'missing_replay')
  assert.equal(feedback.length, r.attempts.length, 'extra_attempt')
  assert.ok(
    solved ? r.status === 'Verified' : feedback.length === r.budget && r.status === 'Exhausted',
    'censored_outcome',
  )
  const x = features(p)
  const rows = prefixes.flatMap((b) =>
    reachable(r.budget, r.agents, b.at).map((horizon) => {
      const end = settled.find((e) => e.calls === horizon || (e.solved && e.calls <= horizon))
      assert.ok(end, 'missing_horizon')
      return forecastRowSchema.parse({
        id: sha(r.id),
        scope: scopeFor(c),
        family: input.family,
        split: input.split,
        target: x.statementHash,
        cohort: p.field,
        horizon,
        boundary: b.at,
        features: b.features,
        difficulty: null,
        costStratum: x.statementChars < 150 ? 'short' : 'long',
        solved: end.solved,
        seconds: (end.time - b.timestamp) / 1000,
        tokens: end.tokens - b.tokens,
        calls: end.calls - b.at,
      })
    }),
  )
  return { rows, receipts }
}

// Open only byte-stable private copies. Reading a live WAL file directly can modify its sidecars.
function sources(root: string) {
  const tmp = mkdtempSync(join(tmpdir(), 'proofswarm-profile-'))
  const campaigns = new Map<string, Events>()
  const snapshots = new Map<string, string>()
  try {
    const file = join(root, 'forecast', 'dashboard.sqlite')
    if (existsSync(file)) {
      const db = new BudgetLedger(copyDatabase(file, tmp, 'ledger.sqlite'))
      try {
        for (const row of db.db
          .prepare('SELECT campaign FROM events GROUP BY campaign ORDER BY MIN(seq)')
          .all()) {
          const id = String(row.campaign)
          campaigns.set(id, db.events(id))
        }
      } finally {
        db.close()
      }
    }
    const research = join(root, 'research.sqlite')
    if (existsSync(research)) {
      const db = new DatabaseSync(copyDatabase(research, tmp, 'runs.sqlite'), { readOnly: true })
      try {
        for (const row of db.prepare('SELECT id,snapshot FROM runs ORDER BY id').all())
          snapshots.set(String(row.id), String(row.snapshot))
      } finally {
        db.close()
      }
    }
    return { campaigns, snapshots }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
// Include refused launches and every attempted member of a multi-run campaign as prior exposure.
function exposures(campaigns: Map<string, Events>) {
  const index = new Map<string, Map<string, Events>>()
  for (const [id, events] of campaigns) {
    for (const event of events) {
      const context =
        event.kind === 'reserve'
          ? event.request.context.context
          : event.kind === 'decision'
            ? event.detail.context
            : undefined
      if (context === undefined && event.kind !== 'reserve') continue
      const target = z.object({ target: digest }).parse(context).target
      if (!index.has(target)) index.set(target, new Map())
      index.get(target)!.set(id, events)
    }
  }
  return index
}
function prepare(root: string, input: unknown, catalog: Problem[]) {
  const report = inventory(root)
  assert.equal(report.totals.invalid, 0, 'invalid_historical_record')
  const declarations = new Map(catalog.map((t) => [hash(t.id), t.id]))
  const known = new Set<string>()
  for (const r of report.ledger) {
    const id = declarations.get(r.declaration)
    assert.ok(id, 'unresolved_prior_target')
    known.add(id)
  }
  const direct = new Map(catalog.map((t) => [hash(t), t.id]))
  const { campaigns } = sources(root)
  for (const target of exposures(campaigns).keys()) {
    const id = direct.get(target)
    assert.ok(id, 'unresolved_prior_ledger')
    known.add(id)
  }
  return saveSeal(root, sealSplit(input, catalog, [...known], Date.now(), report.digest))
}
function reason(error: unknown) {
  const label = error instanceof Error ? error.message.split('\n')[0] : ''
  return /^[a-z_]{3,64}$/.test(label) ? label : 'invalid_or_inconsistent_evidence'
}

// No writes. The CLI supplies the pinned catalogue. The pure audit path also works with fixtures.
export function buildReviewedProfile(
  root: string,
  seal: z.infer<typeof sealed>,
  catalog: Problem[],
  now: number,
  requirePinned = true,
) {
  assert.deepEqual(
    seal,
    sealSplit(seal.spec, catalog, seal.seen, seal.created, seal.history),
    'changed_split',
  )
  assert.ok(seal.created <= now && now < seal.spec.expires, 'expired_split')
  const { campaigns, snapshots } = sources(root)
  const targets = new Map(catalog.map((p) => [p.id, p]))
  const attempts = exposures(campaigns)
  const reviewDir = join(root, 'review')
  const batches = existsSync(reviewDir)
    ? readdirSync(reviewDir)
        .filter((s) => /^rechecks-[a-f0-9]{64}$/.test(s))
        .sort()
    : []
  const pending = new Map<string, Certificate>()
  const rows: z.infer<typeof forecastRowSchema>[] = []
  const decisions = []
  for (const unit of seal.assignments) {
    const assignment = { target: unit.target, family: unit.family, split: unit.split }
    // Keep the first exposure, including a failed or skipped one. Never substitute a successful retry.
    const eligible = [...(attempts.get(unit.target) ?? [])]
    if (!eligible.length) {
      decisions.push({ ...assignment, reason: 'no_reservation' })
      continue
    }
    const [campaign, events] = eligible[0]
    const attempt = events.find((e) => e.kind === 'reserve')
    if (!attempt) {
      decisions.push({ ...assignment, reason: 'skipped_launch', ledger: events.at(-1)!.digest })
      continue
    }
    const raw = snapshots.get(attempt.request.run)
    const source = {
      ...assignment,
      campaign: sha(campaign),
      ledger: events.at(-1)!.digest,
      snapshot: raw ? sha(raw) : null,
      additionalCampaigns: eligible.length - 1,
    }
    try {
      assert.ok(raw, 'missing_snapshot')
      const r: Run = JSON.parse(raw)
      assert.ok(r.id === attempt.request.run && r.control?.campaign === campaign, 'wrong_run')
      const result = reviewedRun({
        requirePinned,
        run: r,
        target: targets.get(unit.id)!,
        family: unit.family,
        split: unit.split,
        events,
        now,
        sealed: seal.created,
        replay: (item) => {
          const file = item.sha256 + '.recheck.json'
          for (const folder of ['', ...batches]) {
            const path = join(reviewDir, folder, file)
            if (!existsSync(path)) continue
            const raw = readFileSync(path, 'utf8')
            const review = JSON.parse(raw)
            if (review.started >= events[0].time && review.ended <= now) return raw
          }
          pending.set(item.sha256, item)
          return ''
        },
      })
      rows.push(...result.rows)
      decisions.push({
        ...source,
        receipts: result.receipts,
        windows: result.rows.length,
        reason: null,
      })
    } catch (e) {
      decisions.push({ ...source, reason: reason(e) })
    }
  }
  const artifact = profile.parse({
    schema: 1,
    provenance: 'reviewed',
    expires: seal.spec.expires,
    rows,
  })
  reportForecasts(artifact.rows) // Recheck duplicate IDs, split isolation and consistent feature dimensions.
  const manifest = {
    schema: 1,
    created: now,
    createdUtc: new Date(now).toISOString(),
    split: sha(format(seal)),
    pins: versions,
    profile: sha(format(artifact)),
    decisions,
    timing:
      'First attempt start through final settlement. Replay, prior queue and external setup excluded.',
  }
  return { artifact, manifest, pending: [...pending.values()] }
}

function build(root: string, key: string, catalog: Problem[]) {
  const now = Date.now()
  const seal = readSeal(root, key, now)
  const { artifact, manifest, pending } = buildReviewedProfile(root, seal, catalog, now)
  const persist = (name: string, body: string) => {
    const path = join(dir(root), name)
    if (existsSync(path)) assert.equal(readFileSync(path, 'utf8'), body, 'changed_artifact')
    else save(path, body)
    return path
  }
  const review = pending.length ? pack(pending) : null
  const batch = review
    ? { file: persist(sha(review) + '.review.json', review), digest: sha(review) }
    : null
  const record = format({ ...manifest, batch: batch?.digest ?? null })
  const file = persist(sha(record) + '.manifest.json', record)
  // Never publish a selected subset of the prespecified holdout after an operational failure.
  const complete = manifest.decisions.every((d) => !d.reason)
  if (complete) persist(manifest.profile + '.json', format(artifact))
  return {
    manifest: file,
    profile: complete ? manifest.profile : null,
    batch,
    windows: artifact.rows.length,
    skipped: manifest.decisions.filter((d) => d.reason).map((d) => d.reason),
  }
}

if (import.meta.main) {
  try {
    const [mode, arg, ...extra] = process.argv.slice(2)
    assert.ok(
      !extra.length && arg && ['seal', 'build'].includes(mode),
      'expected_seal_path_or_build_digest',
    )
    assertPinned()
    const catalog = [...loadSnapshot().values(), ...problems]
    const root = resolve('.data')
    const output =
      mode === 'seal'
        ? prepare(root, JSON.parse(readFileSync(arg, 'utf8')), catalog)
        : build(root, arg, catalog)
    console.log(format(output))
  } catch (error) {
    console.error('Profile builder stopped — ' + reason(error))
    process.exitCode = 1
  }
}
