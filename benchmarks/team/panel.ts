// Generate an order and audit completed searches. This module never runs inference.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { localName, snapshotSchema, verifyRestored } from './memory.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { byId } from '../../server/official.ts'
import { directModule } from '../../server/lemmas.ts'
import { packageAccepted } from '../../server/evaluation.ts'
import { checkMeter } from '../../server/studyAudit.ts'
import { createRun } from '../../server/runner.ts'
import { replayDecisions } from './decisions.ts'
import type { Arm } from '../../server/team.ts'

export const panelSpec = z
  .object({
    name: localName.refine((n) => n.length <= 40),
    seed: z.string().min(1),
    model: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.-]+$/),
    effort: z.enum(['low', 'medium', 'high']),
    minutes: z.number().int().min(1).max(240),
    budget: z.number().int().min(4).max(100),
    tokenLimit: z.number().int().positive(),
    targets: z
      .array(z.object({ problem: z.string().min(1), definitions: z.string().max(6000) }).strict())
      .min(1)
      .max(5000),
    snapshot: snapshotSchema.optional(),
  })
  .strict()
const cold = ['single', 'independent', 'diagnostics', 'collaborative', 'adaptive'] as const
type Condition = Arm | 'warm'
export function design(input: unknown) {
  const p = panelSpec.parse(input)
  const panel = p.targets.map((t) => t.problem)
  assert.equal(new Set(panel).size, panel.length, 'Repeated target')
  const order = <T>(items: readonly T[], key: (x: T) => string) =>
    [...items].sort((x, y) => sha(p.seed + '|' + key(x)).localeCompare(sha(p.seed + '|' + key(y))))
  const arms: Condition[] = p.snapshot ? ['adaptive', 'warm'] : order(cold, (a) => 'arm|' + a)
  const targets = order(p.targets, (t) => 'target|' + t.problem)
  const rows = [1, 2].flatMap((repetition) =>
    order(targets, (t) => 'pass|' + repetition + '|' + t.problem).flatMap((t) => {
      const i = targets.indexOf(t)
      const offset = p.snapshot ? (i + parseInt(sha(p.seed).slice(0, 2), 16)) % 2 : i % arms.length
      const perm = arms.slice(offset).concat(arms.slice(0, offset))
      if (repetition === 2) perm.reverse()
      return perm.map((condition) => {
        const config = {
          name: [p.name, i + 1, repetition, condition].join('-'),
          ...t,
          arm: condition === 'warm' ? 'adaptive' : condition,
          model: p.model,
          effort: p.effort,
          minutes: p.minutes,
          budget: p.budget,
          tokenLimit: p.tokenLimit,
          ...(condition === 'warm' ? { snapshot: p.snapshot, panel } : {}),
        }
        return { condition, repetition, config }
      })
    }),
  )
  return {
    protocol: sha(JSON.stringify(p)),
    pins: versions,
    rows,
    maximumCalls: rows.length * p.budget,
  }
}
type Row = ReturnType<typeof design>['rows'][number]
export type TrainingRow = {
  condition: 'adaptive'
  repetition: 0
  config: Omit<Row['config'], 'arm' | 'panel' | 'snapshot'> & {
    arm: 'adaptive'
    memory: string
    panel?: never
    snapshot?: never
  }
}
type Result = {
  condition: Condition
  repetition: number
  problem: string
  solved: boolean
  calls: number
  tokens: number
  wallMs: number
  cached: number
  output: number
  modelMs: number
  restoreMs?: number
  observedModelCalls: number
  observedEffortCalls: number
  lemmas: number
  reused: number
  invalid: number
  duplicates: number
  decisions: ReturnType<typeof replayDecisions>
}
export function compare(plan: ReturnType<typeof design>, results: Result[]) {
  const key = (p: string, r: number, c: string) => JSON.stringify([p, r, c])
  const table = new Map(results.map((r) => [key(r.problem, r.repetition, r.condition), r]))
  assert.equal(results.length, plan.rows.length, 'Incomplete panel')
  assert.equal(table.size, results.length, 'Duplicate result')
  for (const r of plan.rows)
    assert.ok(table.has(key(r.config.problem, r.repetition, r.condition)), 'Unmatched condition')
  const arms = [...new Set(plan.rows.map((r) => r.condition))]
  const totals = Object.fromEntries(
    arms.map((arm) => {
      const group = results.filter((r) => r.condition === arm)
      const sum = (f: (r: Result) => number) => group.reduce((n, r) => n + f(r), 0)
      const successes = sum((r) => Number(r.solved))
      const tokens = sum((r) => r.tokens)
      return [
        arm,
        {
          runs: group.length,
          successes,
          rate: successes / group.length,
          attempts: sum((r) => r.calls),
          tokens,
          tokensPerSuccess: successes ? tokens / successes : null,
          cached: sum((r) => r.cached),
          output: sum((r) => r.output),
          modelMs: sum((r) => r.modelMs),
          ...(group.some((r) => r.restoreMs !== undefined)
            ? {
                restoreMs: group.every((r) => r.restoreMs !== undefined)
                  ? sum((r) => r.restoreMs!)
                  : null,
              }
            : {}),
          observedModelCalls: sum((r) => r.observedModelCalls),
          observedEffortCalls: sum((r) => r.observedEffortCalls),
          wallMs: sum((r) => r.wallMs),
          verifiedHelpers: sum((r) => r.lemmas),
          requiredHelpers: sum((r) => r.reused),
          invalid: sum((r) => r.invalid),
          duplicates: sum((r) => r.duplicates),
          invalidPlans: sum((r) => Number(r.decisions.invalidPlan)),
          plannedSteps: sum((r) => r.decisions.plannedSteps),
          blockedSteps: sum((r) => r.decisions.blocked),
          restoredHelpers: sum((r) => r.decisions.restored),
          requiredFromSnapshot: sum((r) => r.decisions.transferred),
          departuresFromRotation: sum((r) => r.decisions.changes),
        },
      ]
    }),
  )
  const pairs: [Condition, Condition][] = arms.includes('warm')
    ? [['warm', 'adaptive']]
    : [
        ['adaptive', 'collaborative'],
        ['collaborative', 'diagnostics'],
        ['diagnostics', 'independent'],
        ['independent', 'single'],
      ]
  const contrasts = pairs.map(([treatment, control]) => {
    const differences = new Map<string, number>()
    let wins = 0,
      losses = 0,
      ties = 0
    for (const r of results.filter((r) => r.condition === treatment)) {
      const d = Number(r.solved) - Number(table.get(key(r.problem, r.repetition, control))!.solved)
      differences.set(r.problem, (differences.get(r.problem) ?? 0) + d / 2)
      if (d === 1) wins++
      else if (d === -1) losses++
      else ties++
    }
    // Each value is one complete matched pair of repetitions for one target.
    const values = [...differences.keys()].sort().map((k) => differences.get(k)!)
    // Xorshift32, seeded once per paired bootstrap so row order is irrelevant.
    let state = parseInt(plan.protocol.slice(0, 8), 16) || 1
    const draws = Array.from({ length: 10000 }, () => {
      let s = 0
      for (let j = 0; j < values.length; j++) {
        state ^= state << 13
        state ^= state >>> 17
        state ^= state << 5
        s += values[Math.floor(((state >>> 0) / 2 ** 32) * values.length)]
      }
      return s / values.length
    }).sort((a, b) => a - b)
    return {
      treatment,
      control,
      wins,
      losses,
      ties,
      difference: (wins - losses) / (wins + losses + ties),
      targetDifferences: Object.fromEntries(differences),
      interval95: [draws[249], draws[9749]],
    }
  })
  return { totals, contrasts }
}

const dir = resolve('.data/team')
const read = (name: string) => readFileSync(resolve(dir, name), 'utf8')
const asJSON = (v: unknown) => JSON.stringify(v, null, 2) + '\n'
export function audit(rows: Row[] | TrainingRow[], load = read, snapshotDir = dir) {
  let environment: string | undefined
  let previous = 0
  const ids = new Set<string>()
  return rows.map(({ config: c, condition, repetition }): Result => {
    const raw = load(c.name + '.json')
    assert.deepEqual(JSON.parse(raw), c)
    const events = load(c.name + '.jsonl')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const [meta, start] = events
    const end = events.at(-1)
    assert.deepEqual(meta.pins, versions)
    assert.equal(meta.config, sha(raw))
    assert.equal(meta.snapshot, 'snapshot' in c ? c.snapshot?.sha256 : undefined)
    assert.ok(meta.revision && meta.cli && meta.docker, 'Missing environment metadata')
    const signature = JSON.stringify([meta.revision, meta.cli, meta.docker, start.promptVersion])
    environment ??= signature
    assert.equal(environment, signature, 'Changed environment')
    assert.equal(start.type, 'start')
    assert.equal(start.arm, c.arm)
    assert.equal(start.problem, c.problem)
    const training = 'memory' in c
    if (training) {
      assert.equal(repetition, 0, 'Training cannot enter the panel')
      assert.equal(c.arm, 'adaptive')
      assert.ok(!c.panel && !c.snapshot)
    }
    assert.equal(start.cold, !training && condition !== 'warm')
    assert.equal(start.budget, c.budget)
    assert.equal(start.tokenLimit, c.tokenLimit)
    assert.deepEqual(start.settings, { model: c.model, effort: c.effort })
    assert.ok(start.run && !ids.has(start.run))
    ids.add(start.run)
    assert.equal(end.type, 'end', 'Interrupted or incomplete search')
    assert.ok(start.started >= previous && end.ended >= start.started)
    previous = end.ended
    const trials = events.filter((e) => e.type === 'trial').map((e) => e.trial)
    const usage = events.filter((e) => e.type === 'usage')
    assert.equal(trials.length, usage.length)
    assert.ok(trials.length > 0 && trials.length <= c.budget)
    const run = createRun({
      problem: c.problem,
      minutes: c.minutes,
      budget: c.budget,
      engine: 'proof',
      agents: c.arm === 'single' ? 1 : 3,
      policy: c.arm === 'single' || c.arm === 'independent' ? c.arm : 'adaptive',
    })
    const decisions = replayDecisions(
      run,
      {
        arm: c.arm,
        definitions: c.definitions,
        tokenLimit: c.tokenLimit,
        settings: start.settings,
      },
      events,
      training ? [] : c.panel,
    )
    if (training) assert.equal(decisions.restored, 0, 'Expected a new module for each training run')
    if (c.snapshot) {
      assert.ok(c.panel?.includes(c.problem))
      assert.equal(events[2].type, 'restored')
      verifyRestored(snapshotDir, c.snapshot, c.panel!, events[2].library, {
        target: run.target,
        definitions: c.definitions,
      })
    }
    let tokens = 0,
      cached = 0,
      output = 0,
      modelMs = 0,
      observedModelCalls = 0,
      observedEffortCalls = 0,
      reused = 0,
      accepted = 0
    for (const [i, t] of trials.entries()) {
      assert.equal(usage[i].answer, t.answer)
      assert.match(t.answer, /^[0-9a-f]{64}$/)
      assert.equal(usage[i].slot, t.slot)
      assert.ok(t.started >= start.started && t.ended <= end.ended && t.started <= t.ended)
      assert.ok(i === 0 || t.started >= trials[i - 1].ended)
      assert.ok(tokens < c.tokenLimit && Number.isSafeInteger(t.tokens) && t.tokens > 0)
      const meter = usage[i].metadata
      checkMeter(start.settings, meter)
      assert.equal(meter.tokens, t.tokens)
      assert.ok([t.started, usage[i].ended, t.ended].every(Number.isSafeInteger))
      modelMs += usage[i].ended - t.started
      tokens += t.tokens
      cached += meter.cached
      output += meter.output
      observedModelCalls += Number(meter.observedModel != null)
      observedEffortCalls += Number(meter.observedEffort != null)
      if (t.outcome === 'goal') {
        assert.equal(i, trials.length - 1)
        const item = packageAccepted(c.problem, t.final.code, t.final.receipt)
        const replay = JSON.parse(load('../review/' + item.sha256 + '.recheck.json'))
        assert.equal(replay.problem, c.problem)
        assert.equal(replay.sha256, item.sha256)
        assert.equal(replay.certificate, sha(asJSON(item)))
        packageAccepted(c.problem, item.code, replay.receipt)
        accepted++
        reused = t.final.ablations.filter((a: { required: boolean }) => a.required).length
      }
    }
    assert.equal(end.solved, accepted === 1)
    assert.equal(end.tokens, tokens)
    const restored = events[2].type === 'restored' ? events[2].ended : undefined
    if (restored !== undefined)
      assert.ok(
        Number.isSafeInteger(restored) &&
          restored >= start.started &&
          restored <= trials[0].started,
        'Invalid retrieval timing',
      )
    assert.ok(end.solved || tokens >= c.tokenLimit || trials.length === c.budget, 'Premature stop')
    const count = (s: string) => trials.filter((t) => t.outcome === s).length
    return {
      condition,
      repetition,
      problem: c.problem,
      solved: end.solved,
      calls: trials.length,
      tokens,
      cached,
      output,
      modelMs,
      ...(restored !== undefined ? { restoreMs: restored - start.started } : {}),
      observedModelCalls,
      observedEffortCalls,
      wallMs: end.ended - start.started,
      decisions,
      lemmas: count('newLemma'),
      invalid: count('invalid'),
      duplicates: count('duplicate'),
      reused,
    }
  })
}
if (import.meta.main) {
  const [mode, id] = process.argv.slice(2)
  const name = localName.parse(id)
  const plan = design(JSON.parse(read(name + '.panel.json')))
  for (const { config } of plan.rows) {
    const t = byId(config.problem)
    assert.ok(t?.official && !t.official.reference, 'Require non-reference pinned targets')
    directModule(t)
  }
  const path = resolve(dir, name + '.order.json')
  if (mode === 'plan') {
    writeFileSync(path, asJSON(plan), { mode: 0o600, flag: 'wx' })
    console.log(plan.rows.length, 'runs planned, maximum calls', plan.maximumCalls)
  } else if (mode === 'audit') {
    assert.equal(readFileSync(path, 'utf8'), asJSON(plan), 'Changed assignment')
    const results = audit(plan.rows)
    writeFileSync(
      resolve(dir, name + '.analysis.json'),
      asJSON({ protocol: plan.protocol, results, ...compare(plan, results) }),
      { mode: 0o600, flag: 'wx' },
    )
  } else throw Error('Expected plan or audit')
}
