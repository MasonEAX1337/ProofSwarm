import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { BudgetLedger } from '../forecast/ledger.ts'
import { Searches } from './jobs.ts'
import { checkProof, type Worker } from './check.ts'
import { describe } from '../../theorem.ts'

// Compare the exported record with the server-owned sequence first. Never
// dispatch proof bytes taken directly from an imported JSON file.
export async function auditRecord(jobs: Searches, input: unknown, worker?: Worker) {
  const {
    job: { id },
  } = z.object({ job: z.object({ id: z.uuid() }) }).parse(input)
  const saved = jobs.read(id)
  assert(
    saved.job.ended !== undefined && !saved.stale,
    'Only completed, current-environment records can be audited.',
  )
  assert.deepEqual(
    input,
    JSON.parse(JSON.stringify(saved)),
    'Record differs from the local ledger.',
  )
  const rechecked: string[] = []
  for (const entry of saved.job.items) {
    if (!entry.verified) continue
    const result = await checkProof(entry.id, entry.verified.proof, () => {}, worker)
    assert(result.ok, 'Reverification failed')
    assert.deepEqual(result.verified, entry.verified, 'Source or audit changed')
    rechecked.push(describe(entry.id).symbol)
  }
  return { id, calls: saved.calls, tokens: saved.tokens, state: saved.job.state, rechecked }
}
if (import.meta.main) {
  const path = '.data/workspace/allowances.sqlite'
  assert(
    process.argv[2] && existsSync(path),
    'Run npm run search:audit -- path/to/search.json on the original server.',
  )
  const ledger = new BudgetLedger(path)
  try {
    console.log(
      await auditRecord(new Searches(ledger), JSON.parse(readFileSync(process.argv[2], 'utf8'))),
    )
  } finally {
    ledger.close()
  }
}
