import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { preflight, prepareTransfer, type Packet } from '../../server/campaign/transfer-input.ts'
import {
  archive,
  auditTransfer,
  replayTransfer,
  summary,
  verify,
} from '../../server/campaign/transfer-evidence.ts'
import { consent, key, limits, runTransfer } from '../../server/campaign/transfer.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { runner } from '../../server/campaign/service.ts'

const [command, ...args] = process.argv.slice(2)
const print = (x: unknown) => console.log(JSON.stringify(x, null, 2))
const path = (packet: Packet) => join(root, 'previews', key + '-' + hash(packet) + '.json')
async function run(db: BudgetLedger) {
  const lock = runner(db)
  if (command === 'preview' || command === 'rehearse') {
    assert.deepEqual(args, ['--screen', args[1]])
    const p = prepareTransfer(db, args[1])
    mkdirSync(join(root, 'previews'), { recursive: true, mode: 0o700 })
    retain(path(p), p)
    print({
      key,
      limits,
      model: p.environment.model,
      effort: 'medium',
      format: p.format,
      calls: 0,
      goal: p.qualified,
      helper: p.helper,
      context: p.context,
      policy:
        'One checked helper, one consumer, fresh replay and deletion. Metering after each turn may overshoot. No retries or substitutions.',
      digest: hash(p),
    })
    if (command === 'rehearse') {
      const result = await lock.run('transfer-preflight', () => preflight(p, 270000))
      print(result)
      assert(result.ok)
    }
    console.log('MANIFEST=' + path(p))
    return
  }
  if (command === 'start') {
    assert.deepEqual(args, ['--manifest', args[1], '--live', '--accept-reported-metering'])
    assert(!process.env.CI)
    return lock.run(key, async () => {
      assert(!db.events(key).length, 'Transfer already bound')
      const packet = read(args[1]) as Packet
      assert.equal(path(packet), args[1])
      assert(await signedIn(), 'ChatGPT sign-in required')
      const p = prepareTransfer(db, packet.screen)
      assert.deepEqual(p, packet, 'Transfer preview changed')
      consent({ key, digest: hash(packet), live: true, acceptReportedMetering: true }, p)
      const { write } = await import('../../server/campaign/live.ts')
      const result = await runTransfer(db, p, { preflight, write, verify })
      archive(db, result)
      print(summary(db))
    })
  }
  assert.deepEqual(args, [])
  switch (command) {
    case 'status':
      return print(summary(db))
    case 'audit':
      auditTransfer(db)
      return print(summary(db))
    case 'replay':
      return print(await lock.run('transfer-replay', () => replayTransfer(db)))
    default:
      throw Error('Expected preview, rehearse, start, status, audit or replay')
  }
}
process.umask(0o077)
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
try {
  await run(db)
} finally {
  db.close()
}
