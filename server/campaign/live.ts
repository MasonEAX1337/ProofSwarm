import { SessionFault, writerProcess } from '../../benchmarks/minif2f/threads.ts'
import { classifySubmission } from '../proofs.ts'
import { disallowed } from './official.ts'
import type { IO } from './controller.ts'

// One ephemeral thread, one request, one metered turn. No implicit retry.
export const write: IO['write'] = async (task, ms, target) => {
  const end = Date.now() + ms
  const process = writerProcess('medium', task.format ?? 'attempt')
  try {
    await process.open()
    if (Date.now() >= end) throw Error('Writer admission expired')
    const result = await process.ask(task.prompt, end - Date.now())
    const a = classifySubmission(result.response, true)
    const metadata = {
      tokens: result.usage.totalTokens,
      cached: result.usage.cachedInputTokens,
      output: result.usage.outputTokens,
      thread: result.thread,
      turn: result.turn,
      observedModel: result.model,
      observedEffort: result.effort,
    }
    if (!a.ok || disallowed(target, a.tactic))
      return { ...metadata, error: 'format', issue: a.ok ? 'self_reference' : a.reason }
    return { ...metadata, proof: a.tactic }
  } catch (e) {
    if (e instanceof SessionFault)
      return {
        tokens: e.usage?.totalTokens ?? null,
        error: 'provider',
        issue: e.issue ?? e.message,
      }
    return { tokens: null, error: 'settings' }
  } finally {
    process.close()
  }
}
