import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { notedStatement, putnamPool } from '../../benchmarks/minif2f/escalation-panel.ts'
import { conflict, extract, hash, sources, type Task } from '../../benchmarks/minif2f/panel.ts'
import { proofnet } from '../../benchmarks/minif2f/proofnet.ts'
import { putnam } from '../../benchmarks/minif2f/scaling-panel.ts'
import { sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { allowance, type Plan } from './capability.ts'
import { policy } from './capability-lean.ts'
import { batchId, readBatch, summarize } from './scaling.ts'
import { read, root } from './store.ts'

export const challengeKey = 'challenge-01'

// The public source notes and exercise descriptions never enter the prompt.
// A finite witness with a transition at every index gives a structural
// difficulty screen. The actual search determines whether it is challenging.
export function choose(pool: Task[], seen: Task[]) {
  const candidates = pool.filter(
    (t) =>
      t.stratum === 'putnam' &&
      t.split === 'Valid' &&
      t.tier === 'advanced' &&
      /^putnam_\d{4}_b6$/.test(t.id) &&
      /∃ \(\w+ : ℕ → \(Fin \d+ → ℕ\)\)/.test(t.statement) &&
      /∀ \w+ : Fin \w+,/.test(t.statement),
  )
  assert.equal(candidates.length, 1, 'Expected exactly one finite trajectory problem')
  const [target] = candidates
  assert(!seen.some((t) => conflict(target, t)), 'Target overlaps an existing panel')
  return target
}
type Row = { id: string; status: string; pastSmall: boolean | null; digest: string }
type Proof = {
  id: string
  ledger: string
  verification: { ok: boolean; source: string }
  deletion: { ok: boolean; log: string }
  original: { source: string }
}
export function successfulParent(status: string, rows: Row[], proofs: Proof[]) {
  assert.equal(status, 'complete')
  assert.equal(rows.length, 9)
  assert.equal(new Set(rows.map((r) => r.id)).size, 9)
  assert.equal(proofs.length, rows.length)
  for (const row of rows) {
    assert(row.status === 'verified' && row.pastSmall === false)
    const p = proofs.find((x) => x.id === row.id)
    assert(p && p.ledger === row.digest && p.verification.ok && p.original.source)
    assert(!p.deletion.ok && p.deletion.log.includes('unsolved goals'))
  }
}
function parent(db: BudgetLedger) {
  const s = summarize(readBatch(db))
  const folder = join(root, batchId),
    receipt = read(join(root, 'receipts', batchId + '.json'))
  assert.equal(receipt.ledger, db.events(batchId).at(-1)?.digest)
  assert.deepEqual(read(join(folder, 'summary.json')), s)
  const name = readdirSync(folder).find((n) => /^replay-[a-f0-9]{64}\.json$/.test(n))
  assert(name, 'Prior independent replay required')
  const replay = read(join(folder, name))
  assert.equal(name, 'replay-' + hash(replay) + '.json')
  assert.equal(replay.manifest, receipt.manifest)
  successfulParent(s.status, s.runs, replay.proofs)
  for (const p of replay.proofs as Proof[]) {
    const file = p.id + '.lean'
    assert.equal(receipt.files[file], p.verification.source)
    assert.equal(sha(readFileSync(join(folder, file))), p.verification.source)
    assert.equal(sha(readFileSync(join(folder, p.id + '-original.lean'))), p.original.source)
  }
  return receipt.ledger
}
export function challengeSelection(db: BudgetLedger) {
  const prior = parent(db)
  const mini = sources()
  const seen = [
    ...extract(mini.Valid, 'Valid').rows,
    ...extract(mini.Test, 'Test').rows,
    ...putnam(),
    ...putnamPool(),
    ...proofnet().tasks,
  ]
  const pool = putnamPool(false, notedStatement)
  const target = choose(pool, seen)
  return { target, history: hash([prior, seen.map((t) => t.statementHash), pool]) }
}
export function challengePlan(db: BudgetLedger, tier: string): Plan {
  assert.equal(tier, 'extended')
  return {
    ...challengeSelection(db),
    ...policy([
      'server/campaign/challenge.ts',
      'server/campaign/scaling.ts',
      'benchmarks/minif2f/proofnet.ts',
      'benchmarks/minif2f/scaling-panel.ts',
    ]),
    caps: allowance(tier),
  }
}

// Post-run diagnostic only. Prefer substantial top-level named blocks, keep
// every other line fixed, and credit only a matching missing-name error.
export function dependencyControls(body: string) {
  const lines = body.split('\n')
  const blocks = lines.flatMap((line, i) => {
    const name = /^have ([A-Za-z][A-Za-z_0-9]*)\s/.exec(line)?.[1]
    if (!name) return []
    let end = i + 1
    while (end < lines.length && (!lines[end].trim() || /^ /.test(lines[end]))) end++
    const token = new RegExp(
      "(?<![\\p{L}\\p{M}\\p{N}_'!?])" + name + "(?![\\p{L}\\p{M}\\p{N}_'!?])",
      'u',
    )
    if (!lines.slice(end).some((line) => token.test(line))) return []
    return [{ name, lines: end - i, proof: [...lines.slice(0, i), ...lines.slice(end)].join('\n') }]
  })
  return blocks
    .filter((b) => lines.filter((l) => l.startsWith('have ' + b.name + ' ')).length === 1)
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 6)
}
export function lostDependency(name: string, ok: boolean, diagnostic: string) {
  return (
    !ok &&
    Array.from(diagnostic.matchAll(/Unknown identifier `([^`\n]+)`/g)).some(
      (m) => m[1].split('.')[0] === name,
    )
  )
}
