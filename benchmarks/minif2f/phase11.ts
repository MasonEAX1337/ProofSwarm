// Only previously exposed, initial rejections are sent to the diagnostic
// worker. The offline audit never launches a writer or remeasures a time.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { sha, versions } from '../../verifier/official/pins.ts'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'
import { adaptive, policies, type Batch } from './adaptive.ts'
import { auditChoice } from './phase10.ts'
import { proofnet } from './proofnet.ts'
import { candidate } from './verify.ts'
import { instrument, parseStates, preflight } from './progress-probe.ts'
import { compareProgress, type Measurement } from './progress-choice.ts'

const dir = '.data/phase11/'
const read = (path: string) => readFileSync(path, 'utf8')
const save = (name: string, value: unknown) =>
  writeFileSync(dir + name + '.json', JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
const load = (name: string) => JSON.parse(read(dir + name + '.json'))
const cap = 600000
const timeout = 60000
function sources() {
  const prior = auditChoice()
  assert.equal(JSON.stringify(prior, null, 2) + '\n', read('.data/phase10/result.json'))
  const record = read('.data/phase9/result.json')
  const data = JSON.parse(record)
  assert(prior.trial === null && data.tip === prior.studies.at(-1)!.tip)
  const blocks: Batch[] = data.blocks
  const tasks = proofnet().tasks.slice(0, 72)
  const rows = blocks.flatMap((b) => b.rows)
  const selected = rows.filter((r) => r.index % 18 < 12 && r.first.status === 'rejected')
  assert(rows.length === 72 && selected.length === 27)
  const required = new Map(selected.map((r) => [r.target, r]))
  const packets = new Map<
    number,
    { index: number; target: string; source: string; probe: string; code: string }
  >()
  const pending = new Map<string, string>()
  const tips = new Map<string, string>()
  const db = new DatabaseSync('.data/phase9/comparison/ledger.sqlite', { readOnly: true })
  try {
    for (const entry of db.prepare('select campaign,body,hash from events order by seq').all()) {
      const campaign = String(entry.campaign),
        body = String(entry.body)
      const hash = sha(campaign + '|' + (tips.get(campaign) ?? '') + '|' + body)
      assert.equal(hash, entry.hash)
      tips.set(campaign, hash)
      const e = JSON.parse(body)
      if (e.kind === 'reserve' && e.request.at === 0 && required.has(e.request.run)) {
        assert(e.request.context.role === 'probe' && e.request.context.effort === 'medium')
        pending.set(hash, e.request.run)
      }
      if (e.kind !== 'settle' || !pending.has(e.ticket)) continue
      const target = pending.get(e.ticket)!
      pending.delete(e.ticket)
      const { index } = required.get(target)!
      const t = tasks[index]
      assert(target === e.run && target === t.statementHash && !packets.has(index))
      assert.equal(campaign, adaptive.campaign + '-' + index)
      assert(!e.halt && e.charges.length === 1)
      const ev = e.charges[0].evidence
      const [check] = ev.checks
      const source = sha(candidate(t, { kind: 'direct', proof: ev.proof }))
      assert(
        ev.checks.length === 1 &&
          check.ok === false &&
          check.target === target &&
          check.source === source &&
          check.panel === data.panel,
      )
      const code = instrument(t, ev.proof)
      packets.set(index, { index, target, source, probe: sha(code), code })
    }
  } finally {
    db.close()
  }
  assert.equal(tips.get(adaptive.campaign), data.tip)
  assert(!pending.size && packets.size === selected.length)
  const entries = selected.map((x) => packets.get(x.index)!)
  const transfer = prior.detail.map((d) => d.choices.find((c) => c.method === 'transfer')!)
  const registration = read(dir + 'registration.md')
  const spec = read('docs/proof-progress.md')
  assert(registration.endsWith(spec))
  const seal = {
    registration: sha(registration),
    history: sha(record),
    previous: sha(read('.data/phase10/result.json')),
    worker: contestWorkerHash,
    versions,
    timeout,
    cap,
    files: [
      'progress.lean',
      'progress-probe.ts',
      'progress-choice.ts',
      'phase11.ts',
      'adaptive.ts',
    ].map((f) => [f, sha(read('benchmarks/minif2f/' + f))]),
    entries: entries.map(({ index, target, source, probe }) => ({ index, target, source, probe })),
  }
  return { seal, entries, transfer, blocks, prior }
}
async function measure(run: ReturnType<typeof sources>) {
  assert.deepEqual(load('seal'), run.seal)
  const controls = await preflight()
  save('started', { seal: sha(read(dir + 'seal.json')), controls })
  let elapsed = 0
  let tip = sha(read(dir + 'started.json'))
  for (const [i, { code, index, probe }] of run.entries.entries()) {
    assert(elapsed < cap, 'Probe budget exhausted')
    const start = performance.now()
    const request = Math.min(timeout, cap - elapsed)
    let output
    try {
      output = await contestWorker(code, request, true)
    } catch (error) {
      save('interruption', { index, tip, elapsed, ms: Math.ceil(performance.now() - start) })
      throw error
    }
    const ms = Math.ceil(performance.now() - start)
    const name = 'probe-' + index
    save(name, { tip, probe, index, ms, output })
    tip = sha(read(dir + name + '.json'))
    elapsed += ms
    assert(elapsed <= cap && ms <= timeout, 'Probe budget exceeded')
    parseStates(code, output)
    console.error(i + 1, 'of', run.entries.length, 'measured, cumulative milliseconds', elapsed)
  }
  save('complete', { tip, elapsed })
}
function audit(run: ReturnType<typeof sources>) {
  assert.deepEqual(load('seal'), run.seal)
  const seal = sha(read(dir + 'seal.json'))
  assert.deepEqual(load('started'), { seal, controls: 10 })
  let tip = sha(read(dir + 'started.json'))
  const observed = new Map<number, Measurement>()
  for (const { index, code, probe } of run.entries) {
    const name = 'probe-' + index
    const entry = load(name)
    assert(
      entry.tip === tip && entry.probe === probe && entry.index === index && entry.ms <= timeout,
    )
    const [state] = parseStates(code, entry.output)
    observed.set(index, { ms: entry.ms, state })
    tip = sha(read(dir + name + '.json'))
  }
  const result = compareProgress(run.blocks, observed, run.transfer)
  assert.deepEqual(load('complete'), { tip, elapsed: result.ms })
  assert(result.ms <= cap)
  for (const a of [...policies, 'transfer'] as const)
    assert.deepEqual(result.totals[a], run.prior.totals[a])
  return {
    seal,
    tip,
    observations: [...observed].map(([index, item]) => ({ index, ...item })),
    ...result,
  }
}
if (import.meta.main) {
  const mode = process.argv[2]
  assert(process.argv.length === 3 && ['seal', 'measure', 'audit'].includes(mode))
  const run = sources()
  if (mode === 'seal') save('seal', run.seal)
  else if (mode === 'measure') await measure(run)
  else console.log(JSON.stringify(audit(run), null, 2))
}
