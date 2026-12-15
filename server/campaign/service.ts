import assert from 'node:assert/strict'
import { signedIn } from '../adapters.ts'
import { type BudgetLedger } from '../forecast/ledger.ts'
import { Campaign, reconstruct, terminal, type IO } from './controller.ts'
import { authorization } from './access.ts'
import { check, probe, fresh } from './official.ts'
import { category } from './decide.ts'
import { inventory, environment, seal, preview, id, type Manifest } from './manifest.ts'
import { readPool, inspect, savePreview, saved, sealResult, verifyStored } from './store.ts'

// Serialize ordinary dashboard jobs and campaign work across server and CLI processes.
export function runner(ledger: BudgetLedger) {
  const db = ledger.db
  db.exec(
    'CREATE TABLE IF NOT EXISTS local_runner (slot INTEGER PRIMARY KEY CHECK(slot=1),pid INTEGER NOT NULL,kind TEXT NOT NULL)',
  )
  const owner = () => {
    const row = db.prepare('SELECT pid,kind FROM local_runner WHERE slot=1').get()
    if (!row) return
    try {
      process.kill(Number(row.pid), 0)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') {
        db.prepare('DELETE FROM local_runner WHERE slot=1 AND pid=?').run(row.pid)
        return
      }
    }
    return row.kind as string
  }
  const acquire = (kind: string) => {
    if (
      owner() ||
      !db.prepare('INSERT OR IGNORE INTO local_runner VALUES(1,?,?)').run(process.pid, kind).changes
    )
      throw Error('Runner busy')
  }
  const release = () => db.prepare('DELETE FROM local_runner WHERE pid=?').run(process.pid)
  async function run<T>(kind: string, job: () => Promise<T>) {
    acquire(kind)
    try {
      return await job()
    } finally {
      release()
    }
  }
  return { owner, acquire, release, run }
}

export function prepare() {
  const pool = inventory()
  const plan = seal(pool, environment())
  return { plan, path: savePreview(plan, pool) }
}
function offline(): IO {
  return {
    probe,
    check,
    write: async () => {
      throw Error('Inference unavailable')
    },
  }
}

export function service(ledger: BudgetLedger) {
  const lock = runner(ledger)
  const read = () => inspect(ledger)
  function launch(input: unknown, plan: Manifest) {
    authorization(input, plan)
    assert(
      !process.env.CI &&
        plan.candidates.length &&
        plan.environment.cli.startsWith('codex-cli ') &&
        plan.environment.image.startsWith('sha256:') &&
        /^[a-f0-9]{40}$/.test(plan.environment.revision),
    )
    assert.deepEqual(saved(plan.digest), plan)
    assert.deepEqual(preview(), plan, 'Preview changed')
    new Campaign(ledger, offline()).create(plan)
  }
  async function advance(input?: { consent: unknown; plan: Manifest }, onBound?: () => void) {
    return lock.run('campaign', async () => {
      if (input) {
        assert(await signedIn(), 'ChatGPT login required')
        launch(input.consent, input.plan)
      }
      const r = reconstruct(ledger)
      if (terminal(r.status)) {
        sealResult(ledger, r)
        return read()
      }
      const io = offline()
      if (r.requested !== 'stop') {
        assert(!process.env.CI && (await signedIn()), 'ChatGPT login required')
        assert.deepEqual(saved(r.plan.digest), r.plan)
        assert.deepEqual(
          seal(readPool(r.plan.inventoryHash), r.plan.environment),
          r.plan,
          'Implementation or frozen offer set changed',
        )
        assert.deepEqual(environment(), r.plan.environment, 'Environment changed')
        io.write = (await import('./live.ts')).write
      }
      onBound?.()
      const done = await new Campaign(ledger, io).drive()
      if (terminal(done.status)) sealResult(ledger, done)
      return read()
    })
  }
  function control(command: 'pause' | 'stop') {
    new Campaign(ledger, offline()).control(command)
    if (!lock.owner() && command === 'stop') return advance()
    return read()
  }
  async function replay() {
    return lock.run('replay', async () => {
      const r = verifyStored(ledger)
      const last = r.checks.at(-1)
      assert(
        last?.role === 'replay' && r.target && r.plan.environment.image === environment().image,
      )
      const result = await fresh(r.target.id, last.code, 180000)
      assert(result.worker !== last.worker && result.ok === last.ok)
      if (!result.ok) assert.equal(category(last.log), category(result.log))
      return {
        id,
        calls: 0,
        ledger: r.digest,
        source: last.sourceHash,
        worker: result.worker,
        result: result.ok ? 'accepted' : 'rejected',
        matched: true,
      }
    })
  }
  return { read, lock, advance, control, replay, audit: () => verifyStored(ledger) }
}
