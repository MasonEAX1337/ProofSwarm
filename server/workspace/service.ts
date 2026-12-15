import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { sha, versions } from '../../verifier/official/pins.ts'
import { examples, writerSeconds, type Diagnostic, type WorkspaceResult } from '../../workspace.ts'
import { InferenceFault, model, requestJSON, signedIn, writer } from '../adapters.ts'
import { guideAttempt } from '../attempt.ts'
import { contestWorker } from '../mathlib.ts'
import { InvalidProof, attemptSchema, classifySubmission, proofBody } from '../proofs.ts'
import { checkProof, findRepair, render, type Stage, type Worker } from './check.ts'

import { describe, starter, type Target } from '../../theorem.ts'
export const submission = z
  .object({
    id: z.union([
      z.enum(examplesKeys()),
      z.object({ declaration: z.string().min(1).max(1000) }).strict(),
    ]),
    proof: z.string().max(6000),
  })
  .strict()
const draft = submission
function examplesKeys() {
  return Object.keys(examples) as (keyof typeof examples)[]
}
const fallback = draft.extend({ ticket: z.uuid(), confirmOneCall: z.literal(true) })
type Dependencies = {
  worker: Worker
  find: typeof findRepair
  connected: typeof signedIn
  write: typeof requestJSON
}
export const live: Dependencies = {
  worker: contestWorker,
  find: findRepair,
  connected: signedIn,
  write: requestJSON,
}

// Short-lived consent opportunities, scoped to a failed draft. The browser
// cannot supply a Lean log or spend the same authorization twice.
export function workspaceService(deps = live) {
  const tickets = new Map<string, { source: string; diagnostic: Diagnostic; until: number }>()
  function offer(source: string, diagnostic: Diagnostic) {
    for (const [key, v] of tickets)
      if (Date.now() >= v.until || v.source === source || tickets.size >= 32) tickets.delete(key)
    const ticket = randomUUID()
    tickets.set(ticket, { source, diagnostic, until: Date.now() + 15 * 60_000 })
    return ticket
  }

  return async (
    mode: 'repair' | 'writer',
    input: unknown,
    stage: Stage = () => {},
  ): Promise<WorkspaceResult> => {
    const start = Date.now()
    let diagnostic: Diagnostic | undefined
    let calls: 0 | 1 = 0
    let tokens: number | null = 0
    const details = () => ({ calls, tokens, diagnostic, elapsedMs: Date.now() - start })
    function stopped(reason: string, ticket?: string): WorkspaceResult {
      return { ...details(), status: 'unverified', reason, ticket }
    }
    try {
      const data = (mode === 'repair' ? draft : fallback).safeParse(input)
      if (!data.success)
        return stopped(
          'Select a bundled example and send only its tactic body, up to 6,000 characters. A writer request also needs explicit confirmation.',
        )
      const { id } = data.data
      try {
        describe(id)
      } catch (e) {
        return stopped((e as Error).message)
      }
      const proof = proofBody(
        typeof id !== 'string' && !data.data.proof.trim() ? starter : data.data.proof,
      )
      const source = sha(render(id, proof))
      let edit: string | null
      if ('ticket' in data.data && typeof data.data.ticket === 'string') {
        const ticket = tickets.get(data.data.ticket)
        if (!ticket || ticket.source !== source || ticket.until <= Date.now())
          return stopped('This preview has changed or expired. Run Repair again.')
        tickets.delete(data.data.ticket)
        diagnostic = ticket.diagnostic
        if (!(await deps.connected()))
          return stopped('Sign in to Codex with ChatGPT and refresh Settings. No call was made.')
        stage('Requesting one Codex repair')
        calls = 1
        tokens = null
        const reply = await generate(deps.write, id, proof, diagnostic, writerSeconds * 1000)
        tokens = reply.metadata.tokens ?? null
        if (!tokens) return stopped('The writer did not report usage. No retry was made.')
        const parsed = classifySubmission(reply.response, true)
        if (!parsed.ok || parsed.tactic === proof)
          return stopped('The writer did not return a usable edit. The original is unchanged.')
        edit = parsed.tactic
      } else {
        const original = await checkProof(id, proof, stage, deps.worker)
        if (original.ok) return { ...details(), status: 'verified', verified: original.verified }
        diagnostic = original.diagnostic
        if (!diagnostic) return stopped(original.reason ?? 'No usable Lean diagnostic.')
        // The release test proves the negation of this exact pinned statement.
        // Reproduce the real compiler error, then skip retrieval and inference.
        if (id === 'missing_bound')
          return stopped(
            'The statement is false for a = 1 and b = 0. It needs a hypothesis such as a ≤ b. Changing a theorem name cannot fix it, so the writer is disabled.',
          )
        if (diagnostic.line < 4 || diagnostic.line > proof.split('\n').length + 3)
          return stopped(
            'Lean rejected the declaration. Check the variable types and statement before searching.',
          )
        if (!original.name) return stopped(original.reason!, offer(source, diagnostic))
        edit = await deps.find(id, proof, diagnostic, original.name, stage)
        if (!edit)
          return stopped(
            'No checked reference completed the proof. Try editing the tactic body.',
            offer(source, diagnostic),
          )
      }
      const result = await checkProof(id, edit, stage, deps.worker)
      if (!result.ok)
        return stopped(
          'The proposed change failed ordinary Lean verification. The original is unchanged.',
          !calls && diagnostic ? offer(source, diagnostic) : undefined,
        )
      return { ...details(), status: 'verified', verified: result.verified }
    } catch (error) {
      if (error instanceof InvalidProof) return stopped(error.message)
      if (error instanceof InferenceFault) tokens = error.meter?.tokens ?? null
      if (calls && tokens === null)
        return stopped(
          'The writer stopped without confirmed usage. Check your ChatGPT allowance before retrying.',
        )
      if (error instanceof InferenceFault) return stopped('The writer failed. No retry was made.')
      return stopped(
        'Could not complete isolated verification. Check Docker and the pinned Mathlib setup, then retry.',
      )
    }
  }
}

export function generate(
  write: typeof requestJSON,
  id: Target,
  proof: string,
  diagnostic: Diagnostic,
  ms: number,
  alternative = false,
) {
  const target = describe(id)
  const packet = {
    lean: versions.toolchain,
    imports: ['Mathlib'],
    theorem: target.symbol + ' ' + target.statement,
    previous: { proof, diagnostic: diagnostic.message },
    strategy: alternative
      ? 'Use a different argument and replace the whole proof.'
      : 'Repair the failing step.',
  }
  return write(
    guideAttempt(writer, target.statement) + '\n' + JSON.stringify(packet),
    attemptSchema,
    model,
    ms,
    'medium',
  )
}
