// Matched diagnostics study. No model is called unless the CLI supplies a provider.
import { writer, type Settings } from './adapters.ts'
import { checkMathlib, inspectOfficial } from './mathlib.ts'
import { proofPacket, generatedSource, decodeProof, InvalidProof, repairParent } from './proofs.ts'
import { allocate, visible } from './search.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import type { Attempt, Run } from '../shared.ts'

export type FixedPacket = {
  statement: string
  theorem: string
  definitions: string
  lean: string
  imports: string[]
}
type Observation = {
  tokens?: number
  cached?: number
  output?: number
  observedModel?: string | null
  observedEffort?: string | null
}
type StudySlot = Attempt &
  Observation & {
    history: number[]
    inputHash: string
    outputHash?: string
    sourceHash?: string
    invalidBody?: ReturnType<typeof invalidBody>
    result?: 'accepted' | 'rejected' | 'malformed' | 'fault' | 'unspent'
    modelStarted?: number
    modelEnded?: number
  }
type Dependencies = {
  instructions?: string
  propose: (prompt: string, timeout: number) => Promise<{ response: string; metadata: Observation }>
  check: typeof checkMathlib
  guard: () => void
  append: (entry: object) => void
}
export type Allowance = { limit: number; spent: number; calls: number; maxCalls: number }

export function frozenPrompt(run: Run, a: Attempt, fixed: FixedPacket, instructions = writer) {
  const p = proofPacket(run, a)
  if (
    fixed.theorem !== p.theorem ||
    fixed.statement !== p.statement ||
    fixed.lean !== p.lean ||
    fixed.imports.length !== 1 ||
    fixed.imports[0] !== p.imports[0]
  )
    throw Error('Frozen packet mismatch')
  // Whitelist fields, including the reviewed prefix. Neither scope nor moduleContext is forwarded.
  return (
    instructions +
    '\n' +
    JSON.stringify({
      attempt: p.attempt,
      lean: p.lean,
      imports: p.imports,
      statement: p.statement,
      strategy: p.strategy,
      definitions: fixed.definitions,
      theorem: p.theorem,
      previous: p.previous,
      otherAttempts: p.otherAttempts,
    })
  )
}

export function auditAccepted(run: Run, code: string, receipt: unknown) {
  const r = receipt as Record<string, unknown> | undefined
  if (
    r?.sha256 !== sha(code) ||
    Object.entries(versions).some(([k, v]) => r[k] !== v) ||
    !inspectOfficial(run.target, code, 0, r.verdict).ok
  )
    throw Error('Acceptance receipt mismatch')
}

// A single validation message covers empty and oversized proofs. Record
// only dimensions when decoding failed. Never add these to the next prompt.
export function invalidBody(response: string) {
  let answer
  try {
    answer = JSON.parse(response)
  } catch {
    return null
  }
  if (typeof answer?.proof !== 'string') return null
  const body = answer.proof.replaceAll('\r\n', '\n').trim()
  return { characters: body.length, lines: body ? body.split('\n').length : 0 }
}

export async function studyRun(
  run: Run,
  fixed: FixedPacket,
  settings: Settings,
  allowance: Allowance,
  io: Dependencies,
) {
  if (
    run.attempts.length ||
    run.engine !== 'proof' ||
    !run.target.official ||
    run.target.lemma ||
    run.budget !== 6 ||
    run.minutes !== 60 ||
    run.agents !== (run.policy === 'single' ? 1 : 3)
  )
    throw Error('Invalid study configuration')
  const deadline = Date.now() + run.minutes * 60000
  const remaining = (cap: number) => {
    const timeout = Math.min(cap, deadline - Date.now())
    if (timeout <= 0) throw Error('Run deadline exceeded')
    return timeout
  }
  const guard = () => {
    if (!(allowance.spent < allowance.limit && allowance.calls < allowance.maxCalls))
      throw Error('Usage ceiling reached')
    io.guard()
  }
  let wave = 0
  let fault: string | undefined
  let accepted = false
  while (run.attempts.length < run.budget && !accepted && !fault) {
    guard()
    wave++
    const frozen = structuredClone(run)
    const batch = allocate(frozen, run.agents).map((branch, i) => {
      if (branch !== i) throw Error('Unbalanced wave')
      const a: Attempt = {
        branch,
        index: run.attempts.length + i + 1,
        stage: 'goal',
        state: 'active',
        started: Date.now(),
      }
      const prompt = frozenPrompt(frozen, a, fixed, io.instructions)
      const slot: StudySlot = {
        ...a,
        history: visible(frozen, branch).map((x) => x.index),
        revisionOf: repairParent(frozen, a)?.index,
        inputHash: sha(prompt),
      }
      return { slot, prompt }
    })
    const base = { run: run.id, wave, ...settings }
    run.attempts.push(...batch.map((b) => b.slot))
    io.append({ ...base, type: 'reserve', slots: batch.map((b) => ({ ...b.slot })) })
    for (const { slot, prompt } of batch) {
      try {
        if (fault) {
          slot.result = 'unspent'
          slot.state = 'error'
          continue
        }
        guard()
        const timeout = remaining(180000)
        slot.modelStarted = Date.now()
        allowance.calls++
        const { response, metadata } = await io.propose(prompt, timeout)
        slot.modelEnded = Date.now()
        slot.outputHash = sha(response)
        if (!metadata.tokens || !Number.isSafeInteger(metadata.tokens) || metadata.tokens < 1)
          throw Error('Missing usage')
        allowance.spent += metadata.tokens
        Object.assign(slot, metadata)
        if (
          (metadata.observedModel && metadata.observedModel !== settings.model) ||
          (metadata.observedEffort && metadata.observedEffort !== settings.effort)
        )
          throw Error('Inference mismatch')
        try {
          slot.tactic = decodeProof(response).tactic
          slot.code = generatedSource(frozen, slot)
        } catch (e) {
          if (!(e instanceof InvalidProof || e instanceof SyntaxError)) throw e
          slot.state = 'pruned'
          slot.result = 'malformed'
          slot.invalidBody = invalidBody(response)
          slot.log = e instanceof InvalidProof ? e.message : 'Invalid JSON'
          continue
        }
        slot.sourceHash = sha(slot.code)
        slot.verifier = 'mathlib'
        io.append({ ...base, type: 'proposal', slot: { ...slot } })
        io.guard()
        slot.checking = Date.now()
        const check = await io.check(run.target, slot.code, remaining(300000))
        slot.log = check.log
        if (check.ok) {
          auditAccepted(run, slot.code, check.receipt)
          slot.receipt = check.receipt
          accepted = true
        }
        slot.result = check.ok ? 'accepted' : 'rejected'
        slot.state = check.ok ? 'verified' : 'pruned'
      } catch (e) {
        fault = e instanceof Error ? e.message : 'Worker fault'
        slot.state = 'error'
        slot.result = 'fault'
        slot.log = fault
      } finally {
        slot.ended = Date.now()
        io.append({ ...base, type: 'slot', slot: { ...slot } })
      }
    }
    if (
      !accepted &&
      !fault &&
      run.attempts.length < run.budget &&
      (allowance.spent >= allowance.limit || allowance.calls >= allowance.maxCalls)
    )
      fault = 'Usage ceiling reached'
  }
  const outcome = { run: run.id, accepted, fault, ended: Date.now(), reserved: run.attempts.length }
  io.append({ type: 'outcome', ...outcome })
  return outcome
}
