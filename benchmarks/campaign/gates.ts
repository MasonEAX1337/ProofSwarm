// Offline questions only. Do not import a model dispatcher or mutate the C1 event history.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { byId, moduleContext } from '../../server/official.ts'
import {
  directModule,
  inspectHelper,
  deletionEvidence,
  omittedClosure,
  type Lemma,
} from '../../server/lemmas.ts'
import { helperWorker } from '../../server/mathlib.ts'
import { splitGoal } from '../../server/decomposition.ts'
import { Knowledge } from '../../server/knowledge.ts'
import { inspectSnapshot, verifyRestored } from '../team/memory.ts'
import { panelSpec } from '../team/panel.ts'
import { type Candidate, hash, id, environment } from '../../server/campaign/manifest.ts'
import { verifyStored, folder, readPool, retain } from '../../server/campaign/store.ts'
import { type Report } from '../../server/campaign/controller.ts'
import { runner } from '../../server/campaign/service.ts'
import { fresh, generate } from '../../server/campaign/official.ts'
import { goal } from '../../server/campaign/decide.ts'
import { sha } from '../../verifier/official/pins.ts'

// A source prefix may be truncated. Accept one matching namespace and only simple
// definition identifiers already present in the public statement. No right-hand sides.
export function packetHeader(name: string, statement: string, prefix: string) {
  const text = prefix.replace(/\/-[\s\S]*?-\//gu, ' ').replace(/--.*/gu, '')
  if (/\/-|-\//.test(text) || /^\s*end\b/m.test(text)) return ''
  const scopes = [...text.matchAll(/^\s*namespace\s+(\S+)/gm)]
  if (scopes.length !== 1) return ''
  const ns = scopes[0][1]
  if (!/^[A-Za-z_]\w*$/.test(ns) || !name.startsWith(ns + '.')) return ''
  const defs = [
    ...text.slice(scopes[0].index).matchAll(/^\s*(?:noncomputable\s+)?def\s+([\w']+)(?=\s|:)/gm),
  ]
  const ids = new Set(statement.split(/[^\p{L}\p{N}_'.]+/u))
  const names = defs.map((x) => x[1]).filter((n) => ids.has(n))
  return names.length ? ['namespace ' + ns, ...names.map((x) => 'def ' + x)].join('\n') : ''
}
export function qualifiedPacket(c: Candidate) {
  const t = byId(c.id)!
  assert(!t.official?.reference && directModule(t) === c.module && t.goal === c.statement)
  const header = packetHeader(c.id, c.statement, moduleContext(c.id) ?? '')
  const statement = goal(c).replace(/\s+/g, ' ')
  const op = statement.includes('↔') ? ' ↔ ' : ' ∧ '
  // Use the same qualification transformation as splitGoal for the parent proposition.
  const names = header
    .split('\n')
    .slice(1)
    .map((line) => line.slice(4))
  const qualified = statement.replace(
    /(?<![\p{L}\p{N}_.'])[\p{L}_][\p{L}\p{N}_']*(?![\p{L}\p{N}_.'])/gu,
    (name) => (names.includes(name) ? header.split('\n')[0].slice(10) + '.' + name : name),
  )
  const split = splitGoal({ ...t, goal: 'theorem packet : ' + qualified }, 5)
  assert(split)
  const parts = split.graph.steps
  const type = '(' + t.official!.target + ')'
  const code = [
    'import ' + c.module,
    'import Lean',
    'set_option autoImplicit false',
    'theorem ps_packet : (' + qualified + ') = ' + type + ' := by rfl',
    'example ' +
      parts.map((x) => '(' + x.key + ' : ' + x.statement + ')').join(' ') +
      ' : ' +
      type +
      ' := by exact ⟨h1, h2⟩',
    '#print axioms ps_packet',
    '',
  ].join('\n')
  return { qualified, parts, names, statement, op, code }
}
async function screen(c: Candidate) {
  const { code, op, names, qualified, statement } = qualifiedPacket(c)
  const started = Date.now()
  const worker = await helperWorker(c.module, code, 120000)
  const v = inspectHelper(code, 'ps_packet', worker.code, worker.out)
  const fault =
    !v.ok &&
    /timeout|heartbeat|failed to import|unknown module|out of memory|internal error/i.test(v.log)
  return {
    id: c.id,
    family: c.family,
    kind: op.trim(),
    names,
    changed: qualified !== statement,
    source: sha(code),
    worker: worker.worker,
    ok: v.ok,
    fault,
    elapsedMs: Date.now() - started,
    log: v.log,
  }
}

export function transfer(x: {
  solved: number
  author: number
  consumer: number
  seen: boolean
  referenced: boolean
  required: boolean
}) {
  return (
    x.solved === 1 &&
    x.author > 0 &&
    x.consumer > 0 &&
    x.author !== x.consumer &&
    x.seen &&
    x.referenced &&
    x.required
  )
}
async function attribution(r: Report) {
  const last = r.checks.findLast((c) => c.key === 'goal' && c.role !== 'replay')
  if (!last?.ok || r.solved !== 1 || !last.slot || !last.dependencies.length) return []
  const consumer = r.attempts.find((a) => a.slot === last.slot)!
  const helpers = last.dependencies.map((key) => r.checks.find((c) => c.ok && c.key === key)!)
  const library = helpers.map((c) => c.receipt as Lemma)
  const results = []
  for (const helper of helpers) {
    const lemma = helper.receipt as Lemma
    const omitted = omittedClosure(library, lemma.id)
    const kept = helpers.filter((c) => !omitted.has((c.receipt as Lemma).id))
    const source = generate(r.target!, last, kept)
    const check = await fresh(r.target!.id, source, 180000)
    const evidence = deletionEvidence(library, lemma.id, source, check)
    const x = {
      author: helper.slot,
      consumer: consumer.slot,
      solved: r.solved,
      seen: consumer.parents.includes(helper.slot) && consumer.dependencies.includes(helper.key),
      referenced: consumer.proof!.includes(lemma.symbol),
      required: evidence.required,
    }
    results.push({ ...x, evidence, worker: check.worker, credit: transfer(x) })
  }
  return results
}

// Exact McNemar power. Condition on D discordant families, use both tails of
// Bin(D,1/2) at alpha/2, then integrate over D. Stable recurrence from the mode.
function binomial(n: number, p: number) {
  const mass = new Float64Array(n + 1)
  const m = Math.floor((n + 1) * p)
  if (p === 0 || p === 1) {
    mass[p * n] = 1
    return mass
  }
  mass[m] = 1
  for (let i = m; i > 0; i--) mass[i - 1] = (((mass[i] * i) / (n - i + 1)) * (1 - p)) / p
  for (let i = m; i < n; i++) mass[i + 1] = (((mass[i] * (n - i)) / (i + 1)) * p) / (1 - p)
  const z = mass.reduce((a, b) => a + b, 0)
  return mass.map((x) => x / z)
}
export function pairedPower(n: number, discordance: number, lift: number) {
  assert(
    Number.isInteger(n) &&
      n > 0 &&
      n <= 5000 &&
      discordance > 0 &&
      discordance <= 1 &&
      lift >= 0 &&
      lift <= discordance,
  )
  const D = binomial(n, discordance)
  let power = 0
  for (let d = 6; d <= n; d++) {
    if (D[d] === 0) continue
    const underNull = binomial(d, 0.5)
    const underAlternative = binomial(d, 0.5 + lift / (2 * discordance))
    let cdf = 0
    for (let i = 0; 2 * i < d; i++) {
      cdf += underNull[i]
      if (cdf > 0.025) break
      power += D[d] * (underAlternative[i] + underAlternative[d - i])
    }
  }
  return power
}

function retrieval(r: Report) {
  const dir = resolve('.data/team')
  const panel = panelSpec.parse(
    JSON.parse(readFileSync(resolve(dir, 'memory-02.panel.json'), 'utf8')),
  )
  const snapshot = panel.snapshot!
  const target = byId(r.target!.id)!
  verifyRestored(dir, snapshot, [target.id], [])
  let eligible = 0,
    retrieved = 0
  inspectSnapshot(dir, snapshot, (path) => {
    const memory = new Knowledge(path, snapshot.moduleFallback)
    try {
      eligible = memory.search(target, target.goal + ' ' + (r.target!.definitions ?? '')).length
      retrieved = memory.select(target, target.goal + ' ' + (r.target!.definitions ?? '')).length
    } finally {
      memory.close()
    }
  })
  return {
    snapshot: snapshot.sha256,
    eligible,
    retrieved,
    rechecked: 0,
    presented: 0,
    referenced: 0,
    dependent: 0,
  }
}

async function review(ledger: BudgetLedger) {
  const r = verifyStored(ledger)
  assert(r.target && ['stopped_with_evidence', 'verified_in_budget'].includes(r.status))
  assert.equal(environment().image, r.plan.environment.image)
  const pool = readPool(r.plan.inventoryHash) as { candidates: Candidate[] }
  const families = new Set([r.target.family])
  const candidates = pool.candidates.filter(
    (c) => c.split && !families.has(c.family) && families.add(c.family),
  )
  const tests = await attribution(r)
  const memory = (() => {
    try {
      return retrieval(r)
    } catch {
      return { retrieved: null, reason: 'Frozen training snapshot unavailable or incompatible' }
    }
  })()
  const rows = []
  const remaining = new Set(candidates.map((c) => c.family))
  for (const c of candidates) {
    try {
      rows.push(await screen(c))
    } catch {
      rows.push({ id: c.id, family: c.family, ok: false, fault: true })
    }
    remaining.delete(c.family)
    console.log(
      'Screened',
      rows.length,
      'of',
      candidates.length,
      'eligible so far',
      rows.filter((x) => x.ok).length,
    )
    if (rows.at(-1)?.fault) break
  }
  const sensitivity = [0.1, 0.2, 0.3, 0.5].map((discordance) => ({
    discordance,
    pairedLift: 0.05,
    sameSize: candidates.length ? pairedPower(candidates.length, discordance, 0.05) : 0,
    grid: [100, 250, 500, 1000, 1500, 2000].map((n) => ({
      n,
      power: pairedPower(n, discordance, 0.05),
    })),
  }))
  const result = {
    id,
    ledger: r.digest,
    calls: 0,
    inventory: r.plan.inventoryHash,
    T17: {
      tests,
      passed: tests.some((x) => x.credit),
      candidates: candidates.length,
      untested: [...remaining],
      rows,
    },
    T18: { independentTrials: 0, sensitivity, canPromote: false },
    T19: { development: 1, independentHoldout: 0, forecast: 'insufficient_evidence' },
    T20: memory,
    T21: { openTarget: false, novelty: 'unreviewed' },
  }
  assert.equal(ledger.events(id).at(-1)?.digest, r.digest)
  retain(folder + '/gates-' + hash(result).slice(0, 12) + '.json', result)
  console.log(
    'Offline only',
    hash(result),
    'T17',
    result.T17.passed,
    'T20 hits',
    result.T20.retrieved,
  )
}
if (import.meta.main) {
  assert.deepEqual(process.argv.slice(2), [id, '--offline'])
  const ledger = new BudgetLedger('.data/forecast/dashboard.sqlite')
  try {
    await runner(ledger).run('offline-review', () => review(ledger))
  } finally {
    ledger.close()
  }
}
