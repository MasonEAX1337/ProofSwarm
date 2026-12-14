import assert from 'node:assert/strict'
import { serialVerifier } from './difficulty-parallel.ts'
import { dispatch, type Environment, type Slot, type Writer, type Charge } from './budget-study.ts'
import type { Effort } from './threads.ts'
import type { Task } from './panel.ts'
import type { BudgetLedger, Reservation } from '../../server/forecast/ledger.ts'

export const concurrency = 3

// Bounded work stealing within a stage. Keep output aligned to assignment,
// even when the last probe to start finishes first.
export async function three<T, U>(input: readonly T[], run: (value: T) => Promise<U>) {
  let cursor = 0
  const output = new Array<U>(input.length)
  let fatal = false
  async function lane() {
    while (!fatal && cursor < input.length) {
      const i = cursor++
      try {
        output[i] = await run(input[i])
      } catch (error) {
        fatal = true
        throw error
      }
    }
  }
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(input.length, concurrency) }, lane),
  )
  const error = results.find((r) => r.status === 'rejected')
  if (error) throw error.reason
  return output
}

export type Execute = (task: Task, slot: Slot, request: Reservation) => Promise<Charge>
export async function retainedBlock<T>(
  db: BudgetLedger,
  io: Environment,
  panel: string,
  body: (execute: Execute) => Promise<T>,
) {
  const env = { ...io, acquireVerifier: serialVerifier(), isolateFirstCheck: true }
  const sessions = new Map<string, Map<Effort, Writer>>()
  const repaired = new Set<string>()
  try {
    return await body(async (task, slot, request) => {
      const id = task.statementHash
      assert(
        request.run === id &&
          request.width === 1 &&
          slot.effort === 'medium' &&
          slot.format === 'rated',
      )
      if (slot.role === 'probe') {
        assert(!sessions.has(id) && sessions.size < 2 * concurrency && request.at === 0)
        sessions.set(id, new Map())
      } else {
        assert(slot.role === 'stay' && sessions.has(id) && !repaired.has(id) && request.at === 1)
        repaired.add(id)
      }
      const [bill] = await dispatch(db, env, sessions.get(id)!, task, [slot], request, panel)
      return bill
    })
  } finally {
    const errors: unknown[] = []
    for (const group of sessions.values())
      for (const w of group.values()) {
        try {
          w.close()
        } catch (e) {
          errors.push(e)
        }
      }
    if (errors.length) throw new AggregateError(errors, 'Unable to close writer sessions')
  }
}
