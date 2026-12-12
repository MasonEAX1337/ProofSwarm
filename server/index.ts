import express from 'express'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { createRun, drive, recover } from './runner.ts'
import { model, version, signedIn } from './adapters.ts'
import { problems } from './problems.ts'
import { catalog } from './catalog.ts'
import type { Run } from '../shared.ts'

mkdirSync('.data', { recursive: true })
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
let lean = await version(),
  codex = await signedIn()
let busy = false
async function runAll(selected: Run[]) {
  busy = true
  try {
    for (const r of selected) {
      if (r.status === 'Stopped') continue
      r.status = 'Running'
      delete r.reason
      save(r)
      await drive(r, save)
      if (['Paused', 'Stopped'].includes(r.status)) break
    }
  } finally {
    busy = false
  }
}
const config = z.object({
  problem: z.string(),
  engine: z.enum(['codex', 'local']),
  policy: z.enum(['single', 'independent', 'adaptive']),
  agents: z.number().int().min(1).max(5),
  minutes: z.number().int().min(1).max(120),
  budget: z.number().int().min(1).max(30),
  paired: z.boolean().optional(),
})
const app = express()
app.disable('x-powered-by')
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
app.get('/api/state', (_req, res) => res.json({ runs, lean, codex, model, problems, busy }))
app.get('/api/benchmark', (_req, res) => res.json(traces))
app.post('/api/check', async (_req, res) => {
  ;[lean, codex] = await Promise.all([version(), signedIn()])
  res.json({ lean, codex })
})
app.get('/api/catalog', async (req, res) => {
  try {
    res.json(await catalog(String(req.query.id || req.query.q || '').slice(0, 200), !!req.query.id))
  } catch {
    res.status(502).json({ error: 'Left to Solve is unavailable. Retry in a moment.' })
  }
})
app.post('/api/runs', (req, res) => {
  if (busy) return res.status(409).json({ error: 'Another run is active.' })
  const parsed = config.safeParse(req.body)
  if (!parsed.success || !problems.some((p) => p.id === parsed.data.problem))
    return res.status(400).json({ error: 'Invalid run configuration.' })
  const { paired, ...c } = parsed.data
  if (!lean || (c.engine === 'codex' && !codex))
    return res.status(409).json({ error: 'Check the runner in Settings.' })
  const cohort = randomUUID()
  const selected = paired
    ? [
        createRun({ ...c, policy: 'independent' }, cohort),
        createRun({ ...c, policy: 'adaptive' }, cohort),
      ]
    : [createRun(c)]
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
  if (action === 'resume' && !busy && r.status === 'Paused' && r.budget > r.attempts.length) {
    void runAll([r])
  } else if (action === 'pause' && r.status === 'Running') {
    r.status = 'Paused'
    r.reason = 'Paused by user'
    save(r)
  } else if (action === 'stop' && ['Running', 'Paused'].includes(r.status)) {
    r.status = 'Stopped'
    r.reason = 'Stopped by user'
    save(r)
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
