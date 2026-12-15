import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { prepare, service } from '../../server/campaign/service.ts'
import { id } from '../../server/campaign/manifest.ts'
import { folder, manifestPath, read, retain } from '../../server/campaign/store.ts'
import { outcome } from '../../server/campaign/audit.ts'
import { rehearse } from './rehearse.ts'

const [command, ...args] = process.argv.slice(2)
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
async function run(ledger: BudgetLedger) {
  const api = service(ledger)
  if (command === 'rehearse' || command === 'preview') {
    assert.deepEqual(args, ['--preset', id])
    if (command === 'preview') {
      const { plan, path } = prepare()
      print({
        plan,
        calls: 0,
        forecast: 'insufficient_evidence',
        metering: 'Post-call. Final wave can exceed token limit.',
        opening:
          'One direct plus two typed helpers when feasible. Reserve one synthesis and two full checks.',
      })
      console.log('MANIFEST=' + path)
    } else {
      execFileSync(process.execPath, ['--test', 'tests/campaign.test.ts'], { stdio: 'inherit' })
      print(await api.lock.run('rehearsal', rehearse))
    }
    return
  }
  if (command === 'start') {
    assert.deepEqual(args, ['--manifest', args[1], '--live', '--accept-reported-metering'])
    const plan = read(args[1])
    assert.equal(resolve(args[1]), resolve(manifestPath(plan.digest)))
    const consent = { key: id, digest: plan.digest, live: true, acceptReportedMetering: true }
    const result = await api.advance({ consent, plan })
    console.log('ID=' + id)
    return print(result)
  }
  assert.deepEqual(args, command === 'replay' ? [id, '--fresh'] : [id])
  switch (command) {
    case 'status':
      return print(api.read())
    case 'resume':
      return print(await api.advance())
    case 'pause':
    case 'stop':
      return print(await api.control(command))
    case 'replay':
      return print(await api.replay())
    case 'audit': {
      const r = api.audit()
      return print({
        id,
        digest: r.digest,
        audited: true,
        calls: r.calls,
        tokens: r.tokens,
        ...outcome(r),
      })
    }
    case 'export': {
      api.audit()
      const path = folder + '/review.json'
      retain(path, api.read())
      return print({ path, localOnly: true })
    }
    default:
      throw Error('Unsupported campaign command')
  }
}
process.umask(0o077)
mkdirSync('.data/forecast', { recursive: true, mode: 0o700 })
const ledger = new BudgetLedger('.data/forecast/dashboard.sqlite')
try {
  await run(ledger)
} finally {
  ledger.close()
}
