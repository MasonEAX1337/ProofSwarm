import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn, requestJSON } from '../../server/adapters.ts'
import { proofSchema } from '../../server/proofs.ts'
import { hash } from './panel.ts'
import { assignment, machine } from './phase2.ts'
import { opening, independent, review, totals } from './blocks.ts'
import { config, development } from './comparison.ts'
import { verify } from './verify.ts'
import { missingRange, uncertainty } from './intervals.ts'

const dir = resolve('.data/phase2/matched')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
const save = (name: string, data: unknown) =>
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(2)
  assert(!extra.length && ['seal', 'audit', 'analyze', '--live', 'inspect'].includes(cmd))
  const tasks = development()
  const plan = read('plan'),
    original = hash(plan),
    amendment = read('amendment')
  assert.equal(read('started').digest, original)
  assert.equal(read('continued').digest, hash(amendment))
  assert.deepEqual(assignment(), plan.assignment)
  const db = new BudgetLedger(resolve(dir, 'ledger.sqlite'))
  const events = () => db.events(config.campaign)
  try {
    if ((cmd === 'seal' || cmd === 'inspect') && !arg) {
      const rows = events()
      const complete = await opening(tasks, rows, original, amendment)
      const seen = new Set(
        rows.filter((x) => x.kind === 'reserve').map((x) => x.request.context.target),
      )
      const rest = tasks.filter((t) => !seen.has(t.statementHash))
      assert.equal(rest.length, 13)
      assert.deepEqual(rest, tasks.slice(complete.length + 1))
      const bill = totals(rows)
      const from = rows.at(-1)!.digest
      if (cmd === 'inspect')
        return { completed: complete.length, from, bill, remaining: rest.length }
      const current = machine()
      assert.deepEqual({ ...current, git: plan.machine.git }, plan.machine)
      const block = {
        original,
        from,
        bill,
        machine: current,
        targets: rest.map((t) => t.statementHash),
        clockOrigin: rows[0].time,
      }
      save('block', block)
      return { digest: hash(block), bill, remaining: rest.length }
    }
    const block = read('block'),
      digest = hash(block)
    assert.equal(block.original, original)
    assert.deepEqual(
      block.targets,
      tasks.slice(10).map((t) => t.statementHash),
    )
    const check = () => review(tasks, events(), original, amendment, digest, block.from)
    if ((cmd === 'audit' || cmd === 'analyze') && !arg) {
      assert.equal(read('block-start').digest, digest)
      const entries = events()
      const cut = entries.findIndex((e) => e.digest === block.from) + 1
      assert(cut > 0 && entries[0].time === block.clockOrigin)
      assert.deepEqual(totals(entries.slice(0, cut)), block.bill)
      const data = await check()
      assert.deepEqual(data, read('block-report'))
      if (cmd === 'analyze') {
        const blank = () => ({ calls: 0, tokens: 0, ms: 0 })
        const charged = { retry: blank(), handoff: blank(), staged: blank() }
        for (const [index, item] of entries.entries()) {
          if (item.kind !== 'settle') continue
          const held = entries[index - 1]
          assert(held.kind === 'reserve' && held.digest === item.ticket)
          const role = held.request.context.role
          const accounts =
            role === 'probe' || role === 'fallback'
              ? [charged.retry, charged.handoff]
              : role === 'retry'
                ? [charged.retry]
                : role === 'handoff'
                  ? [charged.handoff]
                  : [charged.staged]
          for (const account of accounts) {
            account.calls++
            account.tokens += item.charges[0].tokens!
            account.ms += item.time - held.time
          }
        }
        return {
          exploratory: true,
          advance: false,
          offered: data.offered,
          unresolved: data.unresolved.length,
          complete: data.completePairs,
          charged,
          physical: data.physical,
          possibleGainOnOffered: missingRange(data.offered, data.completePairs),
          exchangeableFamilySensitivity: uncertainty(data.completePairs),
          independentBlock: data.independentBlock,
          tip: data.tip,
        }
      }
      return data
    }
    assert(cmd === '--live' && arg === digest)
    const before = () => {
      assert.deepEqual(machine(), block.machine)
      assert.equal(hash(read('block')), digest)
      assert.equal(hash(read('plan')), original)
    }
    before()
    const prior = events()
    assert.deepEqual(totals(prior), block.bill)
    assert.equal(block.clockOrigin, prior[0].time)
    assert.equal(prior.at(-1)!.digest, block.from)
    await opening(tasks, prior, original, amendment)
    assert(await signedIn(), 'ChatGPT login required')
    save('block-start', { digest, at: Date.now() })
    await independent(tasks.slice(10), db, digest, block.from, {
      before,
      generate: (text, ms) => requestJSON(text, proofSchema, config.model, ms, config.effort),
      check: (task, sub, ms) => verify(task, sub, ms, true),
    })
    const report = await check()
    save('block-report', report)
    return report
  } finally {
    db.close()
  }
}
if (import.meta.main) {
  try {
    console.log(JSON.stringify(await main(), null, 2))
  } catch (e) {
    console.error(e instanceof Error ? e.message.split('\n')[0] : 'Experiment unavailable')
    process.exitCode = 1
  }
}
