import {
  branchKey,
  familyKey,
  exactKey,
  narrowKey,
  continuationKey,
  structuralKey,
  symbolicKey,
} from './campaign/director-continuation.ts'
import { report as directorReport, recoveryKey } from './campaign/director.ts'
import { recoveredProof } from './campaign/recover.ts'
import { summary as transferSummary } from './campaign/transfer-evidence.ts'
import { service, prepare } from './campaign/service.ts'
import { saved } from './campaign/store.ts'
import { authorization } from './campaign/access.ts'
import { Searches } from './workspace/jobs.ts'
import { workspaceService } from './workspace/service.ts'
import { buildQueue, queueOrder } from './forecast/queue.ts'
import { Guard, control, guardInput, launchAssessment } from './forecast/guard.ts'
import { forecastAt } from './forecast/profile.ts'
import { BudgetLedger } from './forecast/ledger.ts'
import { studyStatus } from './study-status.ts'
import { reference } from './evidence.ts'
import { mathlibReady } from './mathlib.ts'
import { browse, official, refreshSnapshot, snapshotSize } from './official.ts'
import { verifierReady } from './container.ts'
import { usesCodex, generates, engines } from '../shared.ts'
import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { createRun, drive, recover, resolveTarget } from './runner.ts'
import { model, version, signedIn, authIssue, resetAuthIssue } from './adapters.ts'
import { problems } from './problems.ts'
import { catalog } from './catalog.ts'
import type { Run, Config } from '../shared.ts'

mkdirSync('.data', { recursive: true })
mkdirSync('.data/forecast', { recursive: true, mode: 0o700 })
const ledger = new BudgetLedger('.data/forecast/dashboard.sqlite')
const db = new DatabaseSync('.data/research.sqlite')
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, snapshot TEXT, saved INTEGER)',
)
const write = db.prepare('INSERT OR REPLACE INTO runs VALUES (?,?,?)')
const save = (r: Run) => {
  write.run(r.id, JSON.stringify(r), Date.now())
}
const runs: Run[] = db
  .prepare('SELECT * FROM runs')
  .all()
  .map((row) => {
    const r: Run = JSON.parse(String(row.snapshot))
    recover(r, Number(row.saved))
    save(r)
    return r
  })
  .sort((a, b) => b.created - a.created)
const traces = JSON.parse(readFileSync('benchmarks/local.json', 'utf8')).runs
const repairTraces = JSON.parse(readFileSync('benchmarks/repair.json', 'utf8')).runs
let [lean, codex, docker, mathlib] = await Promise.all([
  version(),
  signedIn(),
  verifierReady(),
  mathlibReady(),
])
const campaign = service(ledger)
let busy = false
function claimRunner() {
  campaign.lock.acquire('dashboard')
  busy = true
}
function releaseRunner() {
  campaign.lock.release()
  busy = false
}
async function runAll(selected: Run[]) {
  claimRunner()
  try {
    let pending = selected.filter((r) => r.status !== 'Stopped')
    while (pending.length) {
      let r = pending[0]
      if (r.queue && r.control) {
        const finished = runs.filter((x) => x.cohort === r.cohort && !pending.includes(x))
        const order = queueOrder(pending, ledger, finished)
        ledger.record(r.control.campaign, 'campaign', { order })
        const next = order.actual.find((x) => x.eligible)
        if (!next) {
          for (const item of pending) {
            item.status = 'Exhausted'
            item.reason = order.actual.find((x) => x.id === item.id)?.reason
            save(item)
          }
          break
        }
        r = pending.find((x) => x.id === next.id)!
      }
      pending = pending.filter((x) => x !== r)
      if (r.status === 'Stopped') continue
      r.status = 'Running'
      delete r.reason
      save(r)
      await drive(
        r,
        save,
        undefined,
        undefined,
        r.control
          ? new Guard(
              r,
              ledger,
              r.queue
                ? pending.filter(
                    (x) =>
                      !Object.values(r.queue!.quotas).some(Boolean) ||
                      x.target.field === r.target.field,
                  )
                : [],
            )
          : undefined,
      )
      if (['Paused', 'Stopped'].includes(r.status)) break
    }
  } catch (error) {
    for (const r of selected)
      if (r.status === 'Running' || r.status === 'Paused') {
        r.status = 'Paused'
        r.reason = error instanceof Error ? error.message : 'Campaign interrupted'
        save(r)
      }
  } finally {
    releaseRunner()
  }
}
const enginesKeys = Object.keys(engines) as (keyof typeof engines)[]
const config = z.object({
  problem: z.string(),
  engine: z.enum(enginesKeys),
  policy: z.enum(['single', 'independent', 'adaptive']),
  agents: z.number().int().min(1).max(5),
  minutes: z.number().int().min(1).max(120),
  budget: z.number().int().min(1).max(30),
  paired: z.boolean().optional(),
  guard: guardInput.optional(),
})
const app = express()
app.disable('x-powered-by')
app.use('/api/workspace/jobs', express.json({ limit: '480kb' }))
app.use('/api/workspace', express.json({ limit: '40kb' }))
app.use(express.json({ limit: '8kb' }))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (
    req.method !== 'GET' &&
    (!req.is('application/json') ||
      req.header('X-ProofSwarm') !== '1' ||
      req.header('sec-fetch-site') === 'cross-site')
  )
    return res.sendStatus(403)
  next()
})
app.use('/api/campaigns', (req, res, next) => {
  const origin = req.header('origin')
  if (
    req.method !== 'GET' &&
    ((origin && origin !== req.protocol + '://' + req.get('host')) ||
      (req.header('sec-fetch-site') &&
        !['same-origin', 'none'].includes(req.header('sec-fetch-site')!)))
  )
    return res.sendStatus(403)
  next()
})
const failure = 'Campaign evidence unavailable or invalid. Inspect the local ledger.'
app.get('/api/campaigns', (_req, res) => {
  try {
    res.json({
      run: campaign.read(),
      director: directorReport(ledger, recoveryKey),
      narrow: directorReport(ledger, narrowKey),
      exact: directorReport(ledger, exactKey),
      families: directorReport(ledger, familyKey),
      branches: directorReport(ledger, branchKey),
      symbolic: directorReport(ledger, symbolicKey),
      structural: directorReport(ledger, structuralKey),
      continuation: directorReport(ledger, continuationKey),
      transfer: transferSummary(ledger),
      recovered: recoveredProof(),
      owner: campaign.lock.owner() ?? null,
    })
  } catch {
    res.status(409).json({ error: failure })
  }
})
app.post('/api/campaigns/preview', (req, res) => {
  if (
    !z
      .object({ preset: z.literal('first') })
      .strict()
      .safeParse(req.body).success
  )
    return res.sendStatus(400)
  try {
    res.json(prepare().plan)
  } catch {
    res.status(409).json({
      error: 'Install the pinned catalogue and reconcile the exposure register before preview.',
    })
  }
})
app.post('/api/campaigns', async (req, res) => {
  try {
    if (campaign.lock.owner() || campaign.read() || !mathlib || !codex) throw Error()
    const plan = saved(req.body.digest)
    const consent = authorization(req.body, plan)
    await campaign.advance({ consent, plan }, () => res.status(202).json({ id: 'first' }))
  } catch {
    if (!res.headersSent)
      res.status(409).json({
        error: 'Cannot start. Check the runner, login, one-time allowance and sealed preview.',
      })
  }
})
app.get('/api/campaigns/first/export', (_req, res) => {
  try {
    campaign.audit()
    res.json(campaign.read())
  } catch {
    res.status(409).json({ error: failure })
  }
})
app.post('/api/campaigns/first/:action', async (req, res) => {
  if (!z.object({}).strict().safeParse(req.body).success) return res.sendStatus(400)
  try {
    const action = req.params.action
    if (action === 'pause' || action === 'stop') return res.json(await campaign.control(action))
    if (action === 'resume') {
      if (!campaign.read() || campaign.read()?.ended) throw Error()
      await campaign.advance(undefined, () => res.status(202).json({ id: 'first' }))
      return
    }
    if (action === 'replay') return res.json(await campaign.replay())
    return res.sendStatus(404)
  } catch {
    if (!res.headersSent)
      res.status(409).json({ error: 'Action unavailable. Check the latest state and local audit.' })
  }
})
app.use('/api', (req, res, next) => {
  const owner = campaign.lock.owner()
  if (req.method !== 'GET' && owner && owner !== 'dashboard')
    return res.status(409).json({ error: 'The campaign has exclusive use of the runner.' })
  next()
})
const workspace = workspaceService()
let workspaceStage: string | undefined
for (const mode of ['repair', 'writer'] as const) {
  app.post('/api/workspace/' + mode, async (req, res) => {
    if (busy)
      return res.status(409).json({ error: 'Another run is active. Wait for it to finish.' })
    claimRunner()
    try {
      const result = await workspace(mode, req.body, (message) => {
        workspaceStage = message
      })
      res.json(result)
    } finally {
      releaseRunner()
      workspaceStage = undefined
    }
  })
}
mkdirSync('.data/workspace', { recursive: true, mode: 0o700 })
const searches = new Searches(new BudgetLedger('.data/workspace/allowances.sqlite'))
function launchSearch(id: string) {
  if (busy || searches.read(id).job.state !== 'paused') throw Error('Cannot start search.')
  claimRunner()
  void searches
    .drive(id, (message) => {
      workspaceStage = message
    })
    .catch(() => {
      console.error('Workspace search halted. Check the local allowance database.')
    })
    .finally(() => {
      releaseRunner()
      workspaceStage = undefined
    })
}
app.post('/api/workspace/jobs', (req, res) => {
  if (busy || !mathlib)
    return res.status(409).json({ error: 'The runner is busy or Mathlib is unavailable.' })
  try {
    const id = searches.create(req.body)
    launchSearch(id)
    res.json(searches.read(id))
  } catch (error) {
    res.status(400).json({
      error:
        error instanceof z.ZodError
          ? 'Invalid search plan. Check your drafts and allowances.'
          : (error as Error).message,
    })
  }
})
app.get('/api/workspace/jobs/:id', (req, res) => {
  try {
    res.json(searches.read(req.params.id))
  } catch {
    res
      .status(404)
      .json({ error: 'Local search unavailable. Check the runner and allowance database.' })
  }
})
app.post('/api/workspace/jobs/:id/:action', (req, res) => {
  const { id, action } = req.params
  try {
    if (action === 'resume' && mathlib) launchSearch(id)
    else if (action === 'pause' || action === 'stop') searches.control(id, action)
    else throw Error()
    res.json(searches.read(id))
  } catch {
    res
      .status(409)
      .json({ error: 'This action is unavailable. Check the job status and local runner.' })
  }
})
app.get('/api/state', (_req, res) =>
  res.json({
    runs,
    lean,
    codex,
    model,
    problems: [...problems, ...official],
    busy: busy || !!campaign.lock.owner(),
    workspaceStage,
    docker,
    mathlib,
    mathlibTargets: snapshotSize(),
    authIssue,
  }),
)
app.get('/api/studies', (_req, res) => {
  try {
    res.json(studyStatus())
  } catch {
    res.status(503).json({ error: 'Study journal unavailable' })
  }
})
app.get('/api/benchmark', (_req, res) => res.json(traces))
app.get('/api/benchmark/repair', (_req, res) => res.json(repairTraces))
app.post('/api/check', async (_req, res) => {
  ;[lean, codex, docker, mathlib] = await Promise.all([
    version(),
    signedIn(),
    verifierReady(),
    mathlibReady(),
  ])
  resetAuthIssue()
  refreshSnapshot()
  res.json({ lean, codex, docker, mathlib })
})
app.get('/api/mathlib/reference/:id', (req, res) => {
  const t = official.find((p) => p.id === req.params.id)
  if (!t) return res.status(404).json({ error: 'Reference unavailable.' })
  res.json(reference(t))
})
app.get('/api/mathlib', (req, res) => {
  const page = Number(req.query.page || 0)
  if (!Number.isSafeInteger(page) || page < 0 || page > 1000)
    return res.status(400).json({ error: 'Invalid page.' })
  res.json(
    browse(String(req.query.q || '').slice(0, 200), String(req.query.kind || 'Reference'), page),
  )
})
app.get('/api/catalog', async (req, res) => {
  try {
    res.json(await catalog(String(req.query.id || req.query.q || '').slice(0, 200), !!req.query.id))
  } catch {
    res.status(502).json({ error: 'Left to Solve is unavailable. Retry in a moment.' })
  }
})
function unavailable(c: Config) {
  const engine = c.engine
  const target = resolveTarget(c)
  if (!target) return 'Unsupported engine or problem.'
  if (target.official && !mathlib)
    return 'Mathlib worker unavailable. Run npm run mathlib:setup and npm run mathlib:build, then refresh Settings.'
  if (usesCodex(engine) && (!codex || authIssue)) return authIssue || 'ChatGPT login required.'
  if (target.official) return
  if (generates(engine))
    return !docker
      ? 'Docker verifier missing. Run npm run verifier:build, then refresh Settings.'
      : undefined
  return !lean ? 'Lean 4.19.0 is required.' : undefined
}
app.post('/api/forecast', (req, res) => {
  const parsed = config.safeParse(req.body)
  if (!parsed.success || !resolveTarget(parsed.data))
    return res.status(400).json({ error: 'Invalid target or settings' })
  const { guard, paired, ...c } = parsed.data
  const r = createRun(c)
  const obstacle = unavailable(c)
  try {
    const settings = control(r, guard)
    const assessment = launchAssessment(
      r,
      settings,
      r.target.official ? mathlib : generates(c.engine) ? docker : !!lean,
    )
    res.json({
      assessment,
      obstacle:
        obstacle ??
        (assessment.status === 'defer'
          ? 'The first wave exceeds the available reserve.'
          : undefined),
      forecast: forecastAt(r.target, settings, [], 0, 0),
      slot: settings.slot,
      caps: settings.runCaps,
      paired: !!paired,
    })
  } catch {
    return res.status(400).json({ error: 'Cannot enforce the requested limits' })
  }
})
app.get('/api/forecast/:id', (req, res) => {
  const run = runs.find((r) => r.id === req.params.id)
  if (!run?.control) return res.status(404).json({ error: 'No forecast ledger for this run' })
  try {
    res.json(ledger.events(run.control.campaign))
  } catch {
    res.status(409).json({ error: 'Cannot reconcile campaign' })
  }
})
app.post('/api/queue/:action', (req, res) => {
  const { action } = req.params
  if (!['preview', 'start'].includes(action)) return res.sendStatus(404)
  if (busy && action === 'start') return res.status(409).json({ error: 'A run is already active.' })
  try {
    const campaign = randomUUID()
    const selected = buildQueue(req.body, campaign)
    const order = queueOrder(selected, ledger)
    const reason = selected.map(unavailable).find(Boolean)
    const preview = {
      campaign,
      order,
      reason,
      forecasts: selected.map((r) => ({
        problem: r.problem,
        name: r.target.name,
        forecast: forecastAt(r.target, r.control!, [], 0, 0),
      })),
    }
    if (action === 'preview') return res.json(preview)
    if (reason || !order.actual.some((r) => r.eligible))
      return res.status(409).json({ error: reason ?? 'Budget cannot cover a complete attempt.' })
    ledger.record(campaign, 'campaign', { assignment: req.body, order })
    for (const r of selected) {
      r.status = 'Paused'
      r.reason = 'Queued'
      runs.unshift(r)
      save(r)
    }
    void runAll(selected)
    res.json(preview)
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid queue' })
  }
})
app.post('/api/runs', (req, res) => {
  if (busy) return res.status(409).json({ error: 'Another run is active.' })
  const parsed = config.safeParse(req.body)
  if (
    !parsed.success ||
    !resolveTarget(parsed.data) ||
    (parsed.data.paired && parsed.data.engine === 'reference')
  )
    return res.status(400).json({ error: 'Invalid run configuration.' })
  const { paired, guard, ...c } = parsed.data
  const reason = unavailable(c)
  if (reason) return res.status(409).json({ error: reason })
  const cohort = randomUUID()
  const selected = paired
    ? [
        createRun({ ...c, policy: 'independent' }, cohort),
        createRun({ ...c, policy: 'adaptive' }, cohort),
      ]
    : [createRun(c)]
  if (c.engine !== 'reference') {
    try {
      const first = control(selected[0], guard)
      const ready = launchAssessment(selected[0], first, true)
      if (ready.status !== 'eligible')
        return res.status(409).json({ error: ready.reasons.join(', ') })
      const caps = {
        calls: c.budget * selected.length,
        seconds: c.minutes * 60 * selected.length,
        tokens: first.runCaps.tokens * selected.length,
      }
      for (const r of selected) r.control = control(r, guard, cohort, caps)
    } catch {
      return res.status(400).json({ error: 'Cannot enforce the requested limits' })
    }
  }
  for (const r of selected) {
    r.status = 'Paused'
    r.reason = 'Waiting for paired run'
    runs.unshift(r)
    save(r)
  }
  void runAll(selected)
  res.json(selected[0])
})
app.post('/api/runs/:id/:action', (req, res) => {
  const r = runs.find((r) => r.id === req.params.id)
  if (!r) return res.sendStatus(404)
  const action = req.params.action
  if (action === 'baseline' && r.control && !busy && r.status === 'Paused') {
    for (const member of runs.filter(
      (x) => x.control?.campaign === r.control!.campaign && x.status === 'Paused',
    )) {
      ledger.record(r.control.campaign, member.id, {
        override: 'baseline',
        at: member.attempts.length,
      })
      member.control!.mode = 'baseline'
      save(member)
    }
  } else if (
    action === 'resume' &&
    !busy &&
    r.status === 'Paused' &&
    r.budget > r.attempts.length
  ) {
    if (!r.control && usesCodex(r.engine))
      return res.status(409).json({
        error: 'A legacy run has no metered reservation history. Start a new bounded run.',
      })
    if (r.forecast?.problem)
      return res
        .status(409)
        .json({ error: 'Usage or time limit unresolved. No new calls permitted.' })
    const reason = unavailable(r)
    if (reason) return res.status(409).json({ error: reason })
    const group = r.queue ? runs.filter((x) => x.cohort === r.cohort && x.status === 'Paused') : [r]
    if (group.some((x) => x.forecast?.problem || unavailable(x)))
      return res.status(409).json({ error: 'A queue item requires review.' })
    void runAll(group)
  } else if (action === 'pause' && r.status === 'Running') {
    r.status = 'Paused'
    r.reason = 'Paused by user'
    save(r)
  } else if (action === 'stop' && ['Running', 'Paused'].includes(r.status)) {
    for (const x of r.queue ? runs.filter((x) => x.cohort === r.cohort) : [r]) {
      if (['Running', 'Paused'].includes(x.status)) {
        x.status = 'Stopped'
        x.reason = 'Stopped by user'
        save(x)
      }
    }
  } else return res.status(409).json({ error: 'Run state changed or another run is active.' })
  res.json(r)
})
app.use(express.static('dist'))
app.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () =>
  console.log(
    'ProofSwarm ready',
    lean || 'Lean missing',
    codex ? 'ChatGPT login detected' : 'Local tactics only',
  ),
)
