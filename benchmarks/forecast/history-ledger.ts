// Read-only historical accounting. A wave closes once, after all its reservations settle.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { packageAccepted } from '../../server/evaluation.ts'

export const hash = (value: unknown) => sha(JSON.stringify(value))
const count = z.int().nonnegative()
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const proof = z
  .object({ certificate: digest, receipt: digest, replay: digest, replayMs: count })
  .strict()

// Revalidate the checker and dependencies in both receipts. A digest alone is insufficient.
export function replay(problem: string, code: string, original: unknown, raw: string) {
  const item = packageAccepted(problem, code, original)
  const record = z
    .object({
      problem: z.literal(problem),
      sha256: z.literal(item.sha256),
      certificate: z.literal(sha(JSON.stringify(item, null, 2) + '\n')),
      started: count.positive(),
      ended: count,
      revision: z.string().regex(/^[a-f0-9]{40}$/),
      docker: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      receipt: z.unknown(),
    })
    .parse(JSON.parse(raw))
  assert.deepEqual(packageAccepted(problem, code, record.receipt), item)
  return proof.parse({
    certificate: record.certificate,
    receipt: hash(original),
    replay: sha(raw),
    replayMs: record.ended - record.started,
  })
}

const observation = z
  .object({
    index: count.positive(),
    wave: count.positive(),
    role: z.enum(['plan', 'helper', 'goal']),
    outcome: z.enum([
      'accepted',
      'helper',
      'planned',
      'invalid',
      'duplicate',
      'rejected',
      'fault',
      'unspent',
      'pending',
      'unconfirmed',
    ]),
    checked: z.boolean(),
    started: count,
    ended: count.nullable(),
    tokens: count.nullable(),
    cached: count.nullable(),
    output: count.nullable(),
    modelMs: count.nullable(),
    checkerMs: count.nullable(),
    proof: proof.optional(),
    script: digest.optional(),
    diagnostic: digest.optional(),
    input: digest.optional(),
    branch: count.optional(),
    specialist: z.string().optional(),
    fault: z.string().optional(),
  })
  .strict()
export type Observation = z.infer<typeof observation>
const envelope = z.object({
  started: count,
  ended: count.nullable(),
  budget: count.positive(),
  minutes: count.positive(),
  tokenLimit: count.positive().nullable(),
})
type Envelope = z.infer<typeof envelope>

export function settle(input: Envelope, entries: Observation[]) {
  const { started, ended, budget, minutes, tokenLimit } = envelope.parse(input)
  const events = z.array(observation).max(budget).parse(entries)
  let calls = 0,
    tokens = 0,
    cached = 0,
    missingUsage = 0,
    helpers = 0,
    finalChecks = 0,
    workerMs = 0,
    last = started
  let firstProof: number | null = null
  let interrupted = false
  let parent = hash({ started, budget, minutes, tokenLimit })
  const boundaries: {
    calls: number
    tokens: number
    seconds: number
    helpers: number
    finalChecks: number
    verified: boolean
    digest: string
  }[] = []
  for (const [i, e] of events.entries()) {
    assert.equal(e.index, i + 1)
    assert.ok(e.wave === (events[i - 1]?.wave ?? 0) + 1 || e.wave === events[i - 1]?.wave)
    assert.ok(
      e.started >= started &&
        (e.ended === null || (e.ended >= e.started && (ended === null || e.ended <= ended))),
    )
    assert.equal(e.outcome === 'accepted', !!e.proof)
    if (e.outcome === 'unspent') {
      assert.ok(!e.checked && e.tokens === null)
      interrupted = true
      continue
    }
    if (e.ended !== null) {
      last = Math.max(last, e.ended)
      workerMs += e.ended - e.started
    }
    if (e.outcome !== 'pending') calls++
    if (e.tokens === null) missingUsage++
    else {
      assert.ok((e.cached ?? 0) + (e.output ?? 0) <= e.tokens)
      tokens += e.tokens
      cached += e.cached ?? 0
    }
    if (e.role === 'goal' && e.checked) finalChecks++
    if (e.outcome === 'helper') {
      assert.ok(e.role === 'helper' && e.checked)
      helpers++
    }
    if (e.proof) {
      assert.ok(e.role === 'goal' && e.checked)
      firstProof ??= e.index
    }
    interrupted ||= e.ended === null || ['pending', 'fault', 'unconfirmed'].includes(e.outcome)
    parent = hash([parent, e])
    if (e.wave !== events[i + 1]?.wave && !interrupted && !missingUsage) {
      const seconds = ((i + 1 === events.length && ended !== null ? ended : last) - started) / 1000
      boundaries.push({
        calls,
        tokens,
        seconds,
        helpers,
        finalChecks,
        verified: firstProof !== null,
        digest: hash([parent, seconds]),
      })
    }
  }
  assert.ok(ended === null || ended >= last)
  const verified = firstProof !== null
  const tokenOverrun = tokenLimit === null || missingUsage ? null : Math.max(0, tokens - tokenLimit)
  const wallSeconds = ended === null ? null : (ended - started) / 1000
  interrupted ||=
    ended === null || (!verified && calls < budget && (tokenLimit === null || tokens < tokenLimit))
  const sum = (key: 'modelMs' | 'checkerMs') => events.reduce((s, e) => s + (e[key] ?? 0), 0) / 1000
  return {
    reserved: events.length,
    calls,
    knownTokens: tokens,
    tokens: missingUsage ? null : tokens,
    missingUsage,
    cached: events.some((e) => e.outcome !== 'unspent' && e.cached === null) ? null : cached,
    tokenOverrun,
    wallSeconds,
    workerSeconds: workerMs / 1000,
    beforeFirstWorkerSeconds: events.length ? (events[0].started - started) / 1000 : null,
    knownModelSeconds: sum('modelMs'),
    knownCheckerSeconds: sum('checkerMs'),
    firstProof,
    verified,
    finalChecks,
    helpers,
    interrupted,
    observed: !interrupted && !missingUsage,
    boundaries,
  }
}

export type HistoryInput = Omit<Envelope, 'started'> & {
  id: string
  source: string
  protocol: string
  problem: string
  definitions: string
  arm: string
  model: string
  effort: string | null
  agents: number
  worker: {
    revision: string
    cli: string
    docker: string
    prompt: string
    pins: string
    memory: string | null
  } | null
  hardware: null
  started: number | null
  events: Observation[]
  parents: string[]
  audited: boolean
  exclusion?: string
  restorationMs?: number
}
export type Import = {
  entries: HistoryInput[]
  invalid: number
  reasons: string[]
  parents: string[]
}
export const empty = (): Import => ({ entries: [], invalid: 0, reasons: [], parents: [] })
export function lines(raw: string) {
  return raw
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line))
}
