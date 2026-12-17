// Offline benchmark only. Revalidate the input panel and every historical
// ledger. Never request a writer or append to a closed study.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'
import { contestWorker, contestWorkerHash, repairNames } from '../../server/mathlib.ts'
import { catalog, missing, unknowns } from '../../server/workspace/references.ts'
import { boundedInspection, candidate } from '../minif2f/verify.ts'
import type { Repair } from '../minif2f/premises.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { key as prior, replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import { ramsey } from '../../server/campaign/ladder-targets.ts'
import { erdos } from '../../server/campaign/erdos358.ts'
import {
  replacement,
  repairCandidate,
  route,
  type Attempt,
} from '../../server/campaign/solo-first.ts'
import { errorCount } from '../../server/campaign/ladder-recovery.ts'
import { direct } from '../../server/campaign/assembly.ts'
import { query, type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'

const path = join(root, 'checks', 'solo-first')
const file = join(path, 'names.json')
const digest = '08e5ad302c08855f3cef6a711c0121f1ec552ac95e75231cd87a9421605b180e'
export function inventoryNames(): string[] {
  const names = read(file)
  assert(hash(names) === digest, 'Rebuild the pinned Mathlib index')
  return names
}
export async function buildIndex() {
  const start = Date.now()
  const names = catalog(await repairNames())
  assert.equal(hash(names), digest)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  retain(file, names)
  return { digest, names: names.length, ms: Date.now() - start, calls: 0 }
}

async function screen(names: string[], save: (code: string) => void) {
  // This older panel records the offending name without a source location.
  // Require a unique literal occurrence. Only evaluates the selection rule.
  const dir = '.data/phase15/'
  const p = read(dir + 'plan.json')
  const cases = read(dir + 'material.json').cases as Repair[]
  assert.equal(hash(p), read(dir + 'seal.json').digest)
  assert.deepEqual(p.spec.versions, versions)
  assert.equal(p.spec.worker, contestWorkerHash)
  assert.equal(p.spec.panel, hash(cases))
  const results = []
  for (const c of cases) {
    assert.equal(c.source, sha(candidate(c.task, { kind: 'direct', proof: c.proof })))
    assert.equal(c.name, missing(c))
    const row = { id: c.task.id, source: c.source }
    const name =
      unknowns(c.log).length === 1 &&
      c.proof.split(c.name).length === 2 &&
      replacement(c.name, names)
    if (!name) {
      results.push({ ...row, action: 'abstain' })
      continue
    }
    const code = candidate(c.task, { kind: 'direct', proof: c.proof.replace(c.name, name) })
    save(code)
    const checks = []
    const start = Date.now()
    for (let i = 0; i < 4; i++) {
      const src = i === 3 ? candidate(c.task, { kind: 'direct', proof: 'skip' }) : code
      save(src)
      const raw = await contestWorker(src, 120000)
      const v = boundedInspection(src, raw)
      checks.push({ worker: raw.worker, source: sha(src), ...v })
      if (!i && !v.ok) break
      if (i === 3) assert(!v.ok && v.log.includes('unsolved goals'))
      else assert(v.ok)
    }
    assert.equal(new Set(checks.map((c) => c.worker)).size, checks.length)
    results.push({
      ...row,
      action: checks[0].ok ? 'recovered' : 'rejected',
      name,
      checks,
      ms: Date.now() - start,
    })
  }
  return results
}

export async function benchmark(
  db: BudgetLedger,
  names: string[],
  worker: (q: Query, mode: 'extended') => Checked,
) {
  assertPinned()
  const start = Date.now(),
    env = environment()
  assert.equal(hash(names), digest)
  const dir = join(path, 'archive')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const save = (code: string) => retain(join(dir, sha(code) + '.lean'), code)
  const decisions: { run: string; key: string; calls: number; source: string; route: string }[] =
      [],
    cases = []
  const workers = new Set<string>()
  for (const key of [prior, ramsey.key, erdos.key]) {
    const report = await replayLedger(db, key)
    const receipt = read(join(root, 'receipts', key + '.json'))
    const rows = db.events(key),
      first = rows[0]
    assert(
      first.kind === 'decision' &&
        report.ledger === receipt.ledger &&
        report.manifest === receipt.manifest,
    )
    assert.deepEqual(rows, read(join(root, key, 'events.json')))
    const plan = first.detail.plan as Plan
    assert.equal(plan.environment.image, env.image)
    for (const e of rows)
      if (e.kind === 'decision' && e.detail.data) workers.add((e.detail.data as Checked).worker)
    let history: Attempt[] = [],
      begin = 0,
      calls = 0,
      tokens = 0
    for (const e of rows) {
      if (e.kind === 'settle') {
        for (const c of e.charges) {
          calls++
          tokens += c.tokens ?? Infinity
        }
        continue
      }
      if (e.kind !== 'decision') continue
      if (e.detail.begin) {
        history = []
        begin = e.time
        calls = 0
        tokens = 0
      }
      const q = e.detail.check as Query | undefined,
        v = e.detail.data as Checked | undefined
      if (!q || q.kind !== 'full' || !v || v.ok || e.detail.fresh) continue
      const target = plan.targets.find((t) => t.id === q.id)!
      assert(target && v.source === sha(q.code))
      assert.equal(q.code, readFileSync(join(root, key, 'sources', v.source + '.lean'), 'utf8'))
      const info = { key, run: e.run, source: v.source }
      if (e.run.endsWith('/solo')) {
        history.push({ source: v.source, errors: v.probe ? undefined : errorCount(v.log, true) })
        if (
          calls === history.length &&
          calls >= 2 &&
          calls <= 4 &&
          Number.isFinite(tokens) &&
          !decisions.some((d) => d.run === e.run && d.route === 'split')
        ) {
          decisions.push({
            ...info,
            calls,
            route: route(history, {
              calls: 12 - calls,
              tokens: 390000 - tokens,
              seconds: 7200 - (e.time - begin) / 1000,
            }),
          })
        }
      }
      const patch = !v.probe && repairCandidate(target, q.code, v.log, names)
      if (!patch) {
        cases.push({ ...info, action: 'abstain' })
        continue
      }
      const checks = [],
        started = Date.now()
      for (let i = 0; i < 4; i++) {
        const code: string = i === 3 ? direct(target, 'skip') : patch.code
        save(code)
        const check = worker(query(target, code), 'extended')
        assert(!workers.has(check.worker) && check.worker && check.source === sha(code))
        workers.add(check.worker)
        checks.push(check)
        if (!i && !check.ok) break
        if (i === 3) assert(!check.ok && check.log.includes('unsolved goals'))
        else assert(check.ok && check.receipt && check.log === checks[0].log)
      }
      cases.push({
        ...info,
        action: checks[0].ok ? 'recovered' : 'rejected',
        candidate: sha(patch.code),
        checks,
        ms: Date.now() - started,
      })
    }
  }
  const older = await screen(names, save)
  assert.deepEqual(environment(), env)
  const result = {
    calls: 0,
    mode: 'archive',
    index: digest,
    env,
    decisions,
    cases,
    older,
    ms: Date.now() - start,
  }
  const output = join(dir, hash(result) + '.json')
  retain(output, result)
  const stats = (xs: { action: string }[]) => ({
    total: xs.length,
    submitted: xs.filter((x) => x.action !== 'abstain').length,
    recovered: xs.filter((x) => x.action === 'recovered').length,
  })
  return {
    output,
    calls: 0,
    ms: result.ms,
    decisions,
    official: stats(cases),
    priorPanel: stats(older),
  }
}
