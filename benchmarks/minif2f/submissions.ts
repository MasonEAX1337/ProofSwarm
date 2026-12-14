import assert from 'node:assert/strict'
import { classifySubmission, submissionIssue } from '../../server/proofs.ts'
import { sha } from '../../verifier/official/pins.ts'
import { prompt } from './comparison.ts'
import type { Task } from './panel.ts'
import { feedbackPacket, type Receipt } from './budget-study.ts'
import { writerProcess, formatSchema, type Format, type Effort } from './threads.ts'

// Keep the original request byte-identical in the paired format comparison.
// No local tactic is inserted, truncated, or rewritten on the writer's behalf.
const directions = [
  'Submit a concrete Lean tactic proof for this exact goal, even when uncertain. The checker will test your best attempt.',
  'Never leave proof empty or fill it with prose, skip, done, sorry, admit or a placeholder. Put only a short technique description in note.',
  'Prefer a short, targeted proof. Aim for under 80 lines. Keep within 100 lines, 6000 characters, and 1000 characters for note.',
  'Do not use backslashes, backticks, comments, quoted strings, @, # or commands. Use explicit library names and spaces for indentation.',
].join('\n')
export function submissionText(t: Task, parent?: Receipt) {
  const packet = parent ? feedbackPacket(t, parent) : prompt({ task: t, role: 'probe' })
  return directions + '\n' + packet
}

export const schemaHash = (mode: Format) => sha(JSON.stringify(formatSchema(mode)))
export async function openSession(effort: Effort, format?: Format) {
  assert(format)
  const w = writerProcess(effort, format)
  try {
    await w.open()
    return w
  } catch (err) {
    w.close()
    throw err
  }
}

// The stored content of a rejection is limited to a code. During replay,
// reapply the live filter to every retained script, including proof size limits.
export function checkSubmission(e: Receipt) {
  if (e.proof === null) {
    assert.equal(e.note, undefined)
    assert(!e.checks.length && !e.expired && !e.memory && !e.outputLimit)
    return submissionIssue.parse(e.issue)
  }
  assert.equal(e.issue, undefined)
  assert(typeof e.note === 'string')
  const parsed = classifySubmission(JSON.stringify({ proof: e.proof, note: e.note }), true)
  assert(parsed.ok && parsed.tactic === e.proof)
  return null
}
