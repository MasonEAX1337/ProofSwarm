import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runner } from '../../server/campaign/service.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { recover, replayRecovery } from '../../server/campaign/recover.ts'
import { hash } from '../../server/campaign/manifest.ts'

process.umask(0o077)
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const dir = join(root, 'recovery-02')
const report = join(dir, 'report.json'),
  source = join(dir, 'proof.lean')
const receipt = join(root, 'receipts', 'recovery-02.json')
try {
  const [cmd, ...args] = process.argv.slice(2)
  assert(!args.length)
  await runner(db).run('offline-recovery', async () => {
    if (cmd === 'run') {
      assert(!existsSync(report) && !existsSync(receipt))
      const r = await recover()
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      mkdirSync(join(root, 'receipts'), { recursive: true, mode: 0o700 })
      retain(report, r)
      if (r.winner) retain(source, r.winner.code)
      retain(receipt, { hash: hash(r), source: r.winner?.source ?? null })
      console.log({
        target: r.id,
        priorTokens: r.priorTokens,
        newCalls: r.newCalls,
        parents: r.attempts.length,
        trials: r.attempts.map((a) => a.trials.map((x) => x.ok)),
        verified: !!r.winner,
      })
    } else if (cmd === 'replay') {
      const r = read(report)
      assert.deepEqual(read(receipt), { hash: hash(r), source: r.winner?.source ?? null })
      const v = await replayRecovery(r, readFileSync(source, 'utf8'))
      retain(join(dir, 'replay-' + v.accepted.worker + '.json'), v)
      console.log({
        calls: 0,
        verified: v.accepted.ok,
        removed: v.rejected.ok,
        source: v.accepted.source,
      })
    } else throw Error('Expected run or replay')
  })
} finally {
  db.close()
}
