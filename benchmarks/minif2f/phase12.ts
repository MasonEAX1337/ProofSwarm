import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { machine } from './phase2.ts'
import { candidate } from './verify.ts'
import { extract, hash } from './panel.ts'
import { boundChecker } from './escalation-panel.ts'
import { controls } from './targeted.ts'
import { dir, load, save, screen, type Case } from './targeted-panel.ts'
import { masked } from './targeted-controls.ts'
import { protocol, assign, runPairs } from './targeted-study.ts'
import { openSession, schemaHash } from './submissions.ts'

export function fixtures(n = 8): Case[] {
  return Array.from({ length: n }, (_, i) => {
    const [t] = extract(
      'theorem algebra_case' +
        i +
        ' (n : ℕ) (a : n = ' +
        i +
        ') : n = ' +
        i +
        ' ∧ True := by\n  sorry',
      'Valid',
    ).rows
    const task = { ...t, family: 'synthetic-' + i }
    const head = 'have h : n = ' + i + ' :='
    const proof = head + ' by\n  fail\nexact ⟨h, trivial⟩'
    const source = sha(candidate(task, { kind: 'direct', proof }))
    return {
      task,
      proof,
      source,
      log: 'Synthetic failure',
      phase: 0,
      ms: 20,
      gap: { source, name: 'h', goal: 'n = ' + i, start: 0, stop: 2, head },
    }
  })
}

export function synthetic(panel: string) {
  const counts = { writers: 0, closed: 0, checks: 0 }
  const env: import('./budget-study.ts').Environment = {
    before() {},
    writer: async (effort, format) => {
      assert(format === 'attempt')
      const thread = sha('thread' + ++counts.writers)
      return {
        close() {
          counts.closed++
        },
        ask: async (text) => {
          const usage = {
            inputTokens: 100,
            outputTokens: 20,
            cachedInputTokens: 10,
            reasoningOutputTokens: 5,
            totalTokens: 120,
          }
          const fragment = text.includes('Return ONLY tactics')
          return {
            thread,
            turn: sha(thread),
            effort,
            model: protocol.model,
            schema: schemaHash(format),
            usage,
            cumulative: usage,
            response: JSON.stringify({
              proof: fragment ? 'exact a' : 'exact ⟨a, trivial⟩',
              note: '',
            }),
          }
        },
      }
    },
    check: async (t, proof) => {
      counts.checks++
      assert(proof.includes('trivial') && !proof.includes('fail'))
      return {
        ok: false,
        source: sha(candidate(t, { kind: 'direct', proof })),
        target: t.statementHash,
        panel,
        log: 'synthetic rejection',
      }
    },
  }
  return { env, counts }
}

export async function rehearse() {
  const db = new BudgetLedger(':memory:')
  const cases = fixtures()
  const panel = hash(cases)
  const audit = () => runPairs(db, cases, 'synthetic', panel, 160)
  const { env, counts } = synthetic(panel)
  try {
    const r = await runPairs(db, cases, 'synthetic', panel, 160, env)
    const { writers, closed, checks } = counts
    assert.deepEqual(await audit(), r)
    assert(
      writers === 16 &&
        closed === 16 &&
        checks === 16 &&
        r.peak === 3 &&
        r.physical.tokens === 1920 &&
        r.comparison.neither === 8,
    )
    return { writers, closed, checks, peak: r.peak, providerCalls: 0 }
  } finally {
    db.close()
  }
}
async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  if (mode === 'rehearse' && !arg) return rehearse()
  assert(
    (mode === '--live' && arg) ||
      (!arg && (mode === 'seal' || mode === 'audit' || mode === 'prepare')),
  )
  const { selected, result } = await screen('audit')
  assert(selected.length >= 2)
  const registration = readFileSync(dir + 'registration.md', 'utf8')
  assert(registration.endsWith(readFileSync('docs/targeted-repair.md', 'utf8')))
  const extra =
    selected.length < protocol.minimum
      ? await masked(selected, mode === 'prepare' ? 'scan' : 'audit')
      : null
  if (mode === 'prepare') return { natural: result, controlled: extra?.result ?? null }
  const secondary = extra?.selected.length
    ? { cases: extra.selected, ms: extra.result.ms }
    : undefined
  const all = selected.concat(secondary?.cases ?? [])
  const panel = hash(all)
  assign(all)
  const spec = {
    protocol,
    worker: contestWorkerHash,
    versions,
    screen: result,
    controlled: extra?.result ?? null,
    panel,
    registration: sha(registration),
    schema: schemaHash(protocol.format),
    assignment: assign(selected)
      .concat(secondary ? assign(secondary.cases) : [])
      .map(({ c, order, prompts }) => ({
        source: c.source,
        order,
        prompts,
      })),
  }
  if (mode === 'seal') {
    const environment = machine()
    assert(await signedIn())
    ;(await openSession(protocol.effort, protocol.format)).close()
    const synthetic = await rehearse()
    const tested = await controls()
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, synthetic, tested, created: Date.now() }
    save('plan', plan)
    return { digest: hash(plan), synthetic, tested, result }
  }
  const plan = load('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.tested, { located: 1, unused: 1, accepted: 1, rejected: 1 })
  assert.deepEqual(plan.synthetic, {
    writers: 16,
    closed: 16,
    checks: 16,
    peak: 3,
    providerCalls: 0,
  })
  const before = () => {
    assert.equal(hash(load('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  if (mode === '--live') {
    assert.equal(scope, arg)
    before()
    assert(await signedIn())
    save('started', { scope, at: Date.now() })
  }
  const started = load('started')
  assert(started.scope === scope && started.at >= plan.created)
  const db = new BudgetLedger(dir + 'ledger.sqlite')
  const replay = () => runPairs(db, selected, scope, panel, result.ms, undefined, secondary)
  try {
    if (mode === '--live') {
      const run = await runPairs(
        db,
        selected,
        scope,
        panel,
        result.ms,
        {
          before,
          writer: openSession,
          check: boundChecker({ tasks: all.map((c) => c.task), digest: panel }),
          progress: (e) => console.error(JSON.stringify(e)),
        },
        secondary,
      )
      assert.deepEqual(await replay(), run)
      save('report', run)
    }
    const outcome = await replay()
    assert(db.events(protocol.id)[0].time >= started.at)
    assert.deepEqual(outcome, load('report'))
    return outcome
  } finally {
    db.close()
  }
}
if (import.meta.main) console.log(JSON.stringify(await main(), null, 2))
