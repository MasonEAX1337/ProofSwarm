import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { hash } from './panel.ts'
import { inputs } from './phase15.ts'
import { machine } from './phase2.ts'
import { parse, proposal, query, reconstruct, prioritize, type Fit } from './type-fit.ts'
import { controls } from './type-fit-controls.ts'
import { boundedInspection, candidate, DeclarationLimit } from './verify.ts'
import type { Repair } from './premises.ts'

const dir = '.data/phase16/'
const read = (f: string) => readFileSync(f, 'utf8')
const load = (key: string) => JSON.parse(read(dir + key + '.json'))
function save(key: string, value: unknown) {
  writeFileSync(dir + key + '.json', JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    flush: true,
    mode: 0o600,
  })
}
const limits = {
  id: 'type-fit-1',
  cases: 30,
  look: 12,
  ms: 1200000,
  diagnostic: 60000,
  ordinary: 120000,
}
type Raw = { code: number; out: string }
type Execute = (kind: string, source: string, limit: number) => Promise<{ raw: Raw; ms: number }>

export async function check(c: Repair, proof: string, execute: Execute, kind: string) {
  const source = candidate(c.task, { kind: 'direct', proof })
  const { raw, ms } = await execute(kind, source, limits.ordinary)
  let v
  try {
    v = boundedInspection(source, raw)
  } catch (e) {
    if (!(e instanceof DeclarationLimit)) throw e
    return { verified: false, source: sha(source), ms, limit: true }
  }
  if (!v.ok) return { verified: false, source: sha(source), ms, limit: !!('limit' in v && v.limit) }
  const repeat = await execute(kind + '-repeat', source, limits.ordinary)
  assert.deepEqual(boundedInspection(source, repeat.raw), v)
  return { verified: true, source: sha(source), ms: ms + repeat.ms, limit: false }
}

export async function trial(c: Repair, execute: Execute) {
  const q = query(c)
  const diagnostic = await execute('probe', q.code, limits.diagnostic)
  const hits = parse(q, diagnostic.raw)
  const first = reconstruct(q, { name: q.names[0], edit: null })
  const typed = proposal(q, hits)
  const baseline = first ? await check(c, first, execute, 'first') : null
  const matched = typed === first ? baseline : typed ? await check(c, typed, execute, 'fit') : null
  if (baseline?.verified || matched?.verified) {
    const source = candidate(c.task, { kind: 'direct', proof: 'skip' })
    const deletion = await execute('deletion', source, limits.ordinary)
    const v = boundedInspection(source, deletion.raw)
    assert(!v.ok && v.log.includes('unsolved goals'))
  }
  return {
    source: c.source,
    target: c.task.statementHash,
    family: sha(c.task.family),
    diagnosticMs: diagnostic.ms,
    hits,
    order: prioritize(c, hits).map((x) => x.name),
    baseline,
    matched,
    shared: !!first && first === typed,
  }
}
type Row = Awaited<ReturnType<typeof trial>>
export function summarize(rows: Row[]) {
  const metrics = (key: 'baseline' | 'matched') => {
    const ms = rows.reduce(
      (s, r) => s + (r[key]?.ms ?? 0) + (key === 'matched' ? r.diagnosticMs : 0),
      0,
    )
    return {
      submitted: rows.filter((r) => r[key]).length,
      verified: rows.filter((r) => r[key]?.verified).length,
      limited: rows.filter((r) => r[key]?.limit).length,
      ms,
    }
  }
  const complete = (hits: Fit[] | null) => hits?.some((x) => x.complete)
  const baseline = metrics('baseline'),
    matched = metrics('matched')
  const ms = Math.min(baseline.ms, matched.ms)
  const prefix = (key: 'baseline' | 'matched') => {
    let elapsed = 0,
      cases = 0,
      verified = 0
    for (const r of rows) {
      const cost = (r[key]?.ms ?? 0) + (key === 'matched' ? r.diagnosticMs : 0)
      if (elapsed + cost > ms) break
      elapsed += cost
      cases++
      if (r[key]?.verified) verified++
    }
    return { elapsed, cases, verified }
  }
  return {
    cases: rows.length,
    baseline,
    matched,
    equalTime: { ms, baseline: prefix('baseline'), matched: prefix('matched') },
    shared: rows.filter((r) => r.shared).length,
    sharedVerified: rows.filter((r) => r.shared && r.matched?.verified).length,
    gained: rows.filter((r) => r.matched?.verified && !r.baseline?.verified).length,
    lost: rows.filter((r) => r.baseline?.verified && !r.matched?.verified).length,
    used: rows.filter((r) => r.hits?.length).length,
    unavailable: rows.filter((r) => r.hits === null).length,
    complete: rows.filter((r) => complete(r.hits)).length,
    adapted: rows.filter((r) => r.matched?.verified && r.hits?.some((h) => h.complete && h.edit))
      .length,
    diagnosticMs: rows.reduce((s, r) => s + r.diagnosticMs, 0),
    enabled: false,
    providerCalls: 0,
  }
}

async function plan() {
  const { spec, material } = await inputs()
  const prior = JSON.parse(read('.data/phase15/plan.json'))
  const registration = read(dir + 'registration.md')
  assert(registration.endsWith(read('docs/type-aware-retrieval.md')))
  assert(registration.includes(sha(read(dir + 'rules.md')) + '  ' + dir + 'rules.md'))
  assert.equal(hash(prior), JSON.parse(read('.data/phase15/seal.json')).digest)
  assert.deepEqual(spec, prior.spec)
  assert.deepEqual(material, JSON.parse(read('.data/phase15/material.json')))
  const { cases } = material
  assert(
    cases.length === limits.cases && new Set(cases.map((c) => c.task.family)).size === limits.cases,
  )
  return {
    cases,
    spec: {
      limits,
      worker: contestWorkerHash,
      versions,
      registration: sha(registration),
      prior: hash(prior),
      panel: hash(cases),
      queries: cases.map((c) => sha(query(c).code)),
    },
  }
}
async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  if (mode === 'controls' && !arg) return controls()
  assert((mode === 'run' && arg) || (!arg && (mode === 'seal' || mode === 'audit')))
  const { cases, spec } = await plan()
  if (mode === 'seal') {
    const environment = machine()
    const tested = await controls()
    assert.deepEqual(environment, machine())
    const value = { spec, environment, tested, created: Date.now() }
    save('plan', value)
    return { digest: hash(value), tested, count: cases.length }
  }
  const run = mode === 'run'
  const frozen = load('plan')
  assert.deepEqual(frozen.spec, spec)
  assert.deepEqual(frozen.tested, { rechecked: 4, partial: 1, abstained: 4, providerCalls: 0 })
  const scope = hash(frozen)
  if (run) {
    assert.equal(arg, scope)
    assert.deepEqual(frozen.environment, machine())
    save('started', { scope, at: Date.now() })
  }
  const started = load('started')
  assert(started.scope === scope && started.at >= frozen.created)
  const rows: Row[] = []
  let spent = 0,
    index = 0,
    tip = scope,
    stop = 'complete'
  const execute: Execute = async (kind, code, limit) => {
    assert(spent + limit <= limits.ms)
    const binding = { tip, index, kind, case: rows.length, source: sha(code), limit }
    const key = 'event-' + index++
    if (run) {
      const t = performance.now()
      const raw = await contestWorker(code, limit)
      const ms = Math.ceil(performance.now() - t)
      save(key, { binding, ms, raw })
    }
    const event = load(key)
    assert.deepEqual(binding, event.binding)
    assert(Number.isSafeInteger(event.ms) && event.ms > 0 && event.ms <= limit)
    spent += event.ms
    tip = hash(event)
    return event
  }
  for (const c of cases) {
    if (spent + limits.diagnostic + 5 * limits.ordinary > limits.ms) {
      stop = 'reserve'
      break
    }
    const row = await trial(c, execute)
    rows.push(row)
    if (run) console.error(JSON.stringify({ completed: rows.length, workers: index, spent }))
    if (rows.length === limits.look && !rows.some((r) => r.hits?.length || r.baseline?.verified)) {
      stop = 'no-fit'
      break
    }
  }
  const report = { scope, tip, stop, spent, workers: index, rows, summary: summarize(rows) }
  if (run) {
    assert.deepEqual(frozen.environment, machine())
    save('report', report)
  } else assert.deepEqual(load('report'), report)
  return report
}
if (import.meta.main) console.log(JSON.stringify(await main(), null, 2))
