// Diagnostic pairs drawn only from a completed development study. No task
// exposed here may be offered to the later prospective comparison.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { sha } from '../../verifier/official/pins.ts'
import { escalationPanel, checker } from './escalation-panel.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { prompt } from './comparison.ts'
import { hash, type Task } from './panel.ts'
import { dispatch, observations, add, cost, study, type Slot, type Charge } from './budget-study.ts'
import { submissionText, checkSubmission, schemaHash, openSession } from './submissions.ts'
import { verdict, verified, type Result } from './third-evidence.ts'
import type { Row } from './escalation-evidence.ts'

type Format = 'original' | 'attempt'

const base = resolve('.data/phase6'),
  dir = resolve(base, 'qualification')
const get = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
const save = (name: string, data: unknown) =>
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
const campaign = 'submission-qualification-1'
const caps = { calls: 32, tokens: 510000, seconds: 3600 },
  runCaps = { calls: 2, tokens: 60000, seconds: 1050 }
type Probe = Slot & { format: Format }
type Entry = Result & { outputMinusReasoning: number }
function slots(t: Task, i: number): Probe[] {
  const order: Format[] = i % 2 ? ['attempt', 'original'] : ['original', 'attempt']
  return order.map((format) => ({
    effort: 'medium',
    role: 'relay',
    format,
    text: format === 'original' ? prompt({ task: t, role: 'probe' }) : submissionText(t),
  }))
}
function design() {
  const { tasks, digest } = escalationPanel()
  const prior: { tip: string; rows: Row[] } = JSON.parse(
    execFileSync(process.execPath, ['benchmarks/minif2f/phase5.ts', 'audit'], { encoding: 'utf8' }),
  )
  assert.deepEqual(
    prior.rows.map((r) => r.target),
    tasks.map((t) => t.statementHash),
  )
  const old = new BudgetLedger('.data/phase5/comparison/ledger.sqlite')
  const events = old.events('putnam-medium-first-1')
  old.close()
  assert.equal(events.at(-1)?.digest, prior.tip)
  const sort = (a: Task, b: Task) =>
    sha(campaign + a.statementHash).localeCompare(sha(campaign + b.statementHash), 'en')
  const need = { short: 8, other: 4, verified: 2, rejected: 2 }
  const group: Record<keyof typeof need, Task[]> = {
    short: [],
    other: [],
    verified: [],
    rejected: [],
  }
  for (const [i, t] of tasks.entries()) {
    const first = prior.rows[i].probe
    if (
      first === 'expired' ||
      first === 'memory' ||
      first === 'output_limit' ||
      first === 'declaration_limit' ||
      first === 'checker_unknown'
    )
      continue
    const j = events.findIndex(
      (x) => x.kind === 'reserve' && x.request.run === t.statementHash && x.request.at === 0,
    )
    const next = events[j + 1]
    assert(j > 0 && next.kind === 'settle')
    const usage = (next.charges[0] as Charge).evidence.turn!.usage
    group[
      first === 'invalid'
        ? usage.outputTokens - usage.reasoningOutputTokens <= 64
          ? 'short'
          : 'other'
        : first
    ].push(t)
  }
  const selected = (Object.keys(need) as (keyof typeof need)[])
    .flatMap((k) => group[k].sort(sort).slice(0, need[k]))
    .sort(sort)
  assert.equal(new Set(selected.map((t) => t.family)).size, 16)
  const jobs = selected.map((t, index) => ({
    index,
    target: t.statementHash,
    slots: slots(t, index).map((s) => ({
      format: s.format,
      schema: schemaHash(s.format),
      prompt: sha(s.text),
    })),
  }))
  const spec = {
    campaign,
    caps,
    runCaps,
    digest,
    jobs,
    tip: prior.tip,
    level: study.levels.medium,
    model: study.model,
    plan: sha(readFileSync(resolve(base, 'qualification.md'))),
    script: sha(readFileSync(import.meta.filename)),
  }
  return { selected, spec, exposed: hash(tasks.map((t) => t.statementHash)) }
}
export async function qualification(cmd: string, arg?: string) {
  const { selected, spec, exposed } = design()
  const { digest, jobs } = spec
  if (cmd === 'seal' && !arg) {
    const environment = machine()
    assert(await signedIn())
    const checked = await controls()
    assert.deepEqual(checked, { accepted: 2, rejected: 2 })
    const plan = { spec, environment, checked, created: Date.now() }
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { scope: hash(plan) }
  }
  const plan = get('plan'),
    scope = hash(plan)
  const live = cmd === '--live' && arg === scope
  assert(live || (cmd === 'audit' && !arg), 'Use seal, --live <digest> or audit')
  // A previous qualification ran before this port. On replay only, verify
  // the archived source as inert bytes. Never execute private code.
  if (!live && plan.spec.script !== spec.script)
    spec.script = sha(readFileSync(resolve(base, 'qualification.mjs')))
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.checked, { accepted: 2, rejected: 2 })
  function before() {
    assert.equal(hash(get('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  if (live) {
    before()
    assert(await signedIn())
    save('started', { scope, at: Date.now() })
  }
  assert.equal(get('started').scope, scope)
  const db = new BudgetLedger(resolve(dir, 'ledger.sqlite'))
  try {
    const io = { before, writer: openSession, check: checker() }
    if (live) {
      assert.equal(db.events(campaign).length, 0)
      db.record(campaign, 'start', { scope })
    }
    const events = db.events(campaign)
    assert(events[0]?.kind === 'decision' && events[0].run === 'start')
    assert.deepEqual(events[0].detail, { scope })
    const start = events[0].time
    const rows: ({ target: string } & Record<Format, Entry>)[] = [],
      costs = { original: cost(), attempt: cost() },
      physical = cost(),
      observe = observations(digest)
    for (const [index, t] of selected.entries()) {
      const wave = slots(t, index)
      const request = {
        campaign,
        caps,
        runCaps,
        run: t.statementHash,
        scope,
        at: 0,
        width: 2,
        perCallTokens: 30000,
        minSeconds: 1050,
        context: jobs[index],
      }
      let charges: Charge[]
      if (live) charges = await dispatch(db, io, new Map(), t, wave, request, digest)
      else {
        const a = events[index * 2 + 1],
          b = events[index * 2 + 2]
        assert(
          a.kind === 'reserve' &&
            b.kind === 'settle' &&
            b.ticket === a.digest &&
            !b.halt &&
            b.run === request.run,
        )
        assert.deepEqual(a.request, request)
        assert(
          a.time >= events[index * 2].time &&
            a.time - start <= 2550000 &&
            b.time >= a.time &&
            b.time - a.time <= 1050000,
        )
        assert(physical.tokens + 60000 <= caps.tokens)
        charges = b.charges as Charge[]
        assert(
          charges.every(
            (bill) => bill.evidence.generationMs + bill.evidence.checkMs <= b.time - a.time,
          ),
        )
      }
      assert.equal(charges.length, 2)
      const row = {} as Record<Format, Entry>
      for (const [i, c] of charges.entries()) {
        const slot = wave[i],
          { e, item } = observe(slot, t, c)
        const issue = checkSubmission(e)
        assert.equal(item.status === 'invalid', !!issue)
        add(costs[slot.format], e)
        add(physical, e)
        row[slot.format] = {
          status: item.status,
          issue,
          outputMinusReasoning: e.turn!.usage.outputTokens - e.turn!.usage.reasoningOutputTokens,
        }
      }
      rows.push({ target: t.statementHash, ...row })
      if (live) console.error(JSON.stringify({ n: rows.length, physical, at: Date.now() }))
    }
    const count = (f: Format) => ({
      verdicts: rows.filter((r) => verdict(r[f])).length,
      invalid: rows.filter((r) => r[f].status === 'invalid').length,
      verified: rows.filter((r) => verified(r[f])).length,
    })
    const original = count('original'),
      attempt = count('attempt')
    const report = {
      original,
      attempt,
      pass: attempt.verdicts >= 12 && attempt.invalid <= original.invalid,
      physical,
      costs,
      rows,
    }
    if (live) db.record(campaign, 'end', report)
    const all = db.events(campaign),
      end = all.at(-1)
    assert(
      all.length === 34 &&
        end?.kind === 'decision' &&
        end.run === 'end' &&
        end.time - start <= 3600000 &&
        physical.tokens <= caps.tokens,
    )
    assert.deepEqual(end.detail, report)
    return {
      prior: spec.tip,
      exposed,
      report: { ...report, tip: end.digest, wallMs: end.time - start },
    }
  } finally {
    db.close()
  }
}
if (import.meta.main) {
  try {
    const [cmd, arg, ...extra] = process.argv.slice(2)
    assert(!extra.length)
    const result = await qualification(cmd, arg)
    console.log(JSON.stringify(result.report ?? result, null, 2))
  } catch {
    console.error('Qualification failed. Check the sealed plan and ledger.')
    process.exitCode = 1
  }
}
