// A separate one-shot development experiment. No holdout, retries, or second campaign.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cpus, totalmem } from 'node:os'
import { z } from 'zod'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { InferenceFault, requestJSON, signedIn, writer } from '../../server/adapters.ts'
import { decodeProof, proofSchema } from '../../server/proofs.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { lockedPanel, hash, root, type Task } from './panel.ts'
import { packet, controls } from './cli.ts'
import { representatives } from './screen.ts'
import { candidate, typecheck, verify } from './verify.ts'

const config = {
  protocol: 'minif2f-development-1',
  primary: ['mathd_algebra', 'induction', 'imo'],
  reserve: ['mathd_numbertheory', 'amc', 'aime'],
  effort: 'medium',
  caps: { calls: 6, seconds: 1800, tokens: 150000 },
  slot: { calls: 1, seconds: 480, tokens: 25000 },
  generationMs: 120000,
  checkerMs: 180000,
  stop: 'Mixed after three, or first subsequent opposing outcome. Stop on any fault, insufficient reserve or uniform sixth.',
} as const
const dir = join(root, 'pilot')
const save = (name: string, value: unknown) =>
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const prompt = (task: Task) => writer + '\n' + JSON.stringify(packet(task))
const assignment = (task: Task) => ({
  target: task.statementHash,
  stratum: task.stratum,
  prompt: sha(prompt(task)),
})
export function schedule() {
  const pool = representatives()
  const tasks = [...config.primary, ...config.reserve].map((s) =>
    pool.find((t) => t.stratum === s)!,
  )
  assert.equal(new Set(tasks.map((t) => t.family)).size, 6)
  return tasks
}
function setup(model: string) {
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, { timeout: 5000, encoding: 'utf8' }).trim()
  assert.equal(
    run(
      'git',
      'status',
      '--porcelain',
      '--',
      'server',
      'benchmarks/minif2f',
      'verifier',
      'skills',
      'shared.ts',
      'package-lock.json',
    ),
    '',
    'Commit the runner before sealing',
  )
  return {
    config,
    model: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9.-]+$/)
      .parse(model),
    git: run('git', 'rev-parse', 'HEAD'),
    node: process.version,
    cpu: cpus()[0].model,
    platform: process.platform,
    arch: process.arch,
    ram: totalmem(),
    cli: run('codex', '--version'),
    image: run('docker', 'image', 'inspect', 'proofswarm-mathlib:4.33.1', '--format', '{{.Id}}'),
    worker: contestWorkerHash,
    panel: lockedPanel().seal.digest,
    assignments: schedule().map(assignment),
  }
}
type Proposal = {
  response: string
  metadata: { tokens?: number; cached?: number; output?: number }
}
type Outcome = 'verified' | 'rejected' | 'fault'
type IO = {
  propose: (text: string, timeout: number) => Promise<Proposal>
  check: (
    t: Task,
    proof: string,
    timeout: number,
  ) => Promise<{ ok: boolean; log: string; receipt?: unknown }>
  before: () => void
}
type Observation = {
  target: string
  stratum: string
  outcome: Outcome
  tokens: number | null
  generationMs: number
  checkerMs: number
  replayMs: number
  elapsedMs: number
  fault?: string
}
export async function sample(tasks: Task[], ledger: BudgetLedger, digest: string, io: IO) {
  const { caps, slot } = config
  const campaign = config.protocol
  assert.equal(ledger.events(campaign).length, 0, 'Already started')
  assert.equal(tasks.length, caps.calls)
  const rows: Observation[] = []
  ledger.record(campaign, 'campaign', { digest, assignments: tasks.map(assignment) })
  const finish = (reason: string) => {
    const summary = {
      reason,
      rows,
      calls: rows.length,
      verified: rows.filter((x) => x.outcome === 'verified').length,
      rejected: rows.filter((x) => x.outcome === 'rejected').length,
      knownTokens: rows.reduce((n, x) => n + (x.tokens ?? 0), 0),
      missingUsage: rows.some((x) => x.tokens === null),
      digest,
    }
    return { ...summary, tip: ledger.record(campaign, 'campaign', summary) }
  }
  for (const task of tasks) {
    io.before()
    const run = task.statementHash
    const balance = ledger.available(campaign, run, caps, { ...slot, tokens: caps.tokens })
    if (balance.calls < 1 || balance.tokens < slot.tokens || balance.seconds < slot.seconds)
      return finish('insufficient_reserve')
    // A 25k reserve is an admission rule. The provider reports usage after completion.
    const ticket = ledger.reserve({
      campaign,
      run,
      scope: digest,
      at: 0,
      width: 1,
      caps,
      runCaps: { ...slot, tokens: balance.tokens },
      perCallTokens: slot.tokens,
      minSeconds: slot.seconds,
      context: { ...assignment(task), balance, digest },
    })
    const timeout = (ms: number) => {
      const left = Math.min(ms, ticket.deadline - ledger.now() - 1000)
      if (left < 1) throw Error('Deadline')
      return left
    }
    let stage = 'provider'
    const row: Observation = {
      target: run,
      stratum: task.stratum,
      outcome: 'fault',
      tokens: null,
      generationMs: 0,
      checkerMs: 0,
      replayMs: 0,
      elapsedMs: 0,
    }
    const evidence: Record<string, unknown> = {}
    let mark = ticket.start
    try {
      const answer = await io.propose(prompt(task), timeout(config.generationMs))
      row.generationMs = ledger.now() - mark
      stage = 'meter'
      row.tokens = z.int().positive().parse(answer.metadata.tokens)
      evidence.usage = answer.metadata
      if (row.tokens > balance.tokens) throw Error('Overrun')
      stage = 'format'
      const proof = decodeProof(answer.response).tactic
      evidence.proof = proof
      stage = 'checker'
      mark = ledger.now()
      const verdict = await io.check(task, proof, timeout(config.checkerMs))
      row.checkerMs = ledger.now() - mark
      evidence.verdict = verdict
      if (verdict.ok) {
        assert.ok(verdict.receipt, 'Missing certificate')
        stage = 'replay'
        mark = ledger.now()
        const replay = await io.check(task, proof, timeout(config.checkerMs))
        row.replayMs = ledger.now() - mark
        evidence.replay = replay
        assert(replay.ok)
        assert.deepEqual(replay.receipt, verdict.receipt)
        row.outcome = 'verified'
      } else row.outcome = 'rejected'
    } catch (error) {
      if (stage === 'provider') row.generationMs = ledger.now() - mark
      if (stage === 'checker') row.checkerMs = ledger.now() - mark
      if (stage === 'replay') row.replayMs = ledger.now() - mark
      if (error instanceof InferenceFault) {
        row.tokens = error.meter?.tokens ?? null
        row.fault = error.category
      } else row.fault = stage
    }
    row.elapsedMs = ledger.now() - ticket.start
    const receipt = ledger.settle(ticket, [
      { tokens: row.tokens, evidence: { ...evidence, observation: row } },
    ])
    if (receipt.reason) {
      row.outcome = 'fault'
      row.fault = receipt.reason
    }
    rows.push(row)
    if (row.outcome === 'fault') return finish('fault')
    if (rows.length >= config.primary.length && new Set(rows.map((x) => x.outcome)).size === 2)
      return finish('mixed')
  }
  return finish('uniform')
}
// Rebuild the order, receipts and costs from the ledger independently of the report.
export function audit(
  tasks: Task[],
  ledger: BudgetLedger,
  report: Awaited<ReturnType<typeof sample>>,
  digest: string,
) {
  const events = ledger.events(config.protocol)
  const start = events[0],
    end = events.at(-1)
  assert(start?.kind === 'decision' && end?.kind === 'decision' && end.digest === report.tip)
  assert.deepEqual(start.detail, { digest, assignments: tasks.map(assignment) })
  assert.equal(report.digest, digest)
  assert.deepEqual(end.detail, (({ tip, ...rest }) => rest)(report))
  assert.equal(report.calls, report.rows.length)
  assert(report.calls <= config.caps.calls)
  assert.equal(events.length, 2 + 2 * report.calls)
  let total = 0,
    wins = 0,
    losses = 0,
    missing = false
  for (const [i, row] of report.rows.entries()) {
    const task = tasks[i],
      reservation = events[1 + 2 * i],
      settlement = events[2 + 2 * i]
    assert(reservation.kind === 'reserve' && settlement.kind === 'settle')
    const request = reservation.request
    assert.equal(request.scope, digest)
    assert.deepEqual(request.caps, config.caps)
    assert.equal(request.width, 1)
    assert.equal(request.run, task.statementHash)
    assert.equal(request.context.prompt, assignment(task).prompt)
    assert.equal(settlement.ticket, reservation.digest)
    assert.equal(settlement.run, task.statementHash)
    assert.equal(settlement.charges.length, 1)
    const charge = settlement.charges[0],
      evidence = charge.evidence
    assert(evidence)
    assert.equal(row.target, task.statementHash)
    assert.equal(row.stratum, task.stratum)
    assert.equal(row.tokens, charge.tokens)
    if (settlement.halt) {
      assert.equal(row.outcome, 'fault')
      assert.equal(row.fault, settlement.halt)
    } else assert.deepEqual(evidence.observation, row)
    assert(total + config.slot.tokens <= config.caps.tokens)
    total += charge.tokens ?? 0
    missing ||= charge.tokens === null
    if (row.outcome === 'fault') {
      assert.equal(i + 1, report.calls)
      assert.equal(report.reason, 'fault')
      continue
    }
    assert(!missing && total <= config.caps.tokens)
    assert.equal(z.object({ tokens: z.int().positive() }).parse(evidence.usage).tokens, row.tokens)
    const proof = z.string().parse(evidence.proof)
    const source = sha(candidate(task, { kind: 'direct', proof }))
    const result = z.object({ ok: z.boolean(), log: z.string(), receipt: z.unknown().optional() })
    const verdict = result.parse(evidence.verdict)
    assert.equal(verdict.ok, row.outcome === 'verified')
    if (verdict.ok) {
      const replay = result.parse(evidence.replay)
      assert.deepEqual(replay, verdict)
      assert.deepEqual(verdict.receipt, {
        kind: 'miniF2F',
        source,
        worker: contestWorkerHash,
        pins: versions,
        audit: verdict.log,
      })
      wins++
    } else losses++
    if (wins && losses && i + 1 >= config.primary.length) {
      assert.equal(i + 1, report.calls)
      assert.equal(report.reason, 'mixed')
    }
  }
  assert.equal(report.missingUsage, missing)
  assert.equal(report.knownTokens, total)
  assert.equal(report.verified, wins)
  assert.equal(report.rejected, losses)
  if (report.reason === 'uniform') assert(report.calls === config.caps.calls && !(wins && losses))
  if (report.reason === 'mixed') assert(wins && losses && report.calls >= config.primary.length)
  return report
}
async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(2)
  assert(!extra.length)
  if (cmd === 'rehearse' && !arg) {
    const panel = lockedPanel()
    const tasks = schedule()
    const ledger = new BudgetLedger(':memory:')
    try {
      const result = await sample(tasks, ledger, panel.seal.digest, {
        before: () => {},
        propose: async () => ({
          response: JSON.stringify({ proof: 'skip', note: '' }),
          metadata: { tokens: 10 },
        }),
        check: async () => ({ ok: false, log: 'synthetic' }),
      })
      return {
        synthetic: true,
        providerCalls: 0,
        panel: panel.seal.digest,
        assignments: tasks.map(assignment),
        stop: result.reason,
      }
    } finally {
      ledger.close()
    }
  }
  if (cmd === 'seal' && arg) {
    const plan = setup(arg)
    const preflight = await typecheck()
    const checked = await controls()
    assert(await signedIn(), 'ChatGPT required')
    mkdirSync(dir, { mode: 0o700 })
    save('plan.json', { plan, preflight, controls: checked, created: Date.now() })
    return { digest: hash(read('plan.json')), config, panel: plan.panel }
  }
  if (cmd === 'audit' && !arg) {
    const sealed = read('plan.json')
    const report = read('report.json')
    const ledger = new BudgetLedger(join(dir, 'ledger.sqlite'))
    try {
      assert.equal(read('started.json').digest, hash(sealed))
      assert.deepEqual(sealed.plan.config, config)
      assert.equal(sealed.plan.panel, lockedPanel().seal.digest)
      assert.deepEqual(sealed.plan.assignments, schedule().map(assignment))
      return audit(schedule(), ledger, report, hash(sealed))
    } finally {
      ledger.close()
    }
  }
  if (cmd !== '--live' || !arg)
    throw Error('Expected rehearse, seal <model>, audit or --live <sealed digest>')
  const sealed = read('plan.json')
  const plan = sealed.plan as ReturnType<typeof setup>
  const before = () => {
    assert.equal(hash(read('plan.json')), arg, 'Changed seal')
    assert.deepEqual(setup(plan.model), plan, 'Changed worker or assignment')
  }
  before()
  assert(await signedIn(), 'ChatGPT required')
  save('started.json', { digest: arg, at: Date.now() })
  const ledger = new BudgetLedger(join(dir, 'ledger.sqlite'))
  try {
    const report = await sample(schedule(), ledger, arg, {
      before,
      propose: (text, ms) => requestJSON(text, proofSchema, plan.model, ms, config.effort),
      check: (task, proof, ms) => verify(task, { kind: 'direct', proof }, ms),
    })
    save('report.json', report)
    return report
  } finally {
    ledger.close()
  }
}
if (import.meta.main) {
  try {
    const result = await main()
    console.log(JSON.stringify(result, null, 2))
    if ('reason' in result && result.reason === 'fault') process.exitCode = 2
  } catch (e) {
    console.error(e instanceof Error ? e.message.split('\n')[0] : 'Invalid configuration')
    process.exitCode = 1
  }
}
