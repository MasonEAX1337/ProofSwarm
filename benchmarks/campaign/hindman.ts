// Bind a single closed lemma to the exact unsuccessful writer, its private
// offline projection, the original pivot ledger and independent replay.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, versions } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { byId } from '../../server/official.ts'
import { replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import { read, root } from '../../server/campaign/store.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { pivot } from '../../server/campaign/pivot.ts'
import { qualifyFacts } from '../../server/campaign/paired-gaps.ts'
import { hindman } from '../../server/campaign/hindman.ts'
import { replayLog } from '../../server/campaign/ladder-recovery.ts'
import type { Checked } from '../../server/campaign/ladder-lean.ts'
import type { Split } from '../../server/campaign/assembly.ts'

export async function hindmanParent(db: BudgetLedger, image: string) {
  const rows = db.events(pivot.key),
    first = rows[0]
  assert(first?.kind === 'decision')
  const p = first.detail.plan as Plan
  const r = await replayLedger(db, pivot.key)
  assert(
    r.status === 'complete' &&
      r.ledger === hindman.parent &&
      r.manifest === hash(p) &&
      r.calls === 5 &&
      r.tokens === 224857 &&
      r.unknown === 0,
  )
  assert.deepEqual(rows, read(join(root, pivot.key, 'events.json')))
  assert.deepEqual(JSON.parse(JSON.stringify(r)), read(join(root, pivot.key, 'report.json')))
  const receipt = read(join(root, 'receipts', pivot.key + '.json'))
  assert(receipt.ledger === r.ledger && receipt.manifest === r.manifest)
  const t = p.targets[1],
    m = byId(hindman.id)?.official
  assert(
    m &&
      !m.reference &&
      m.module === t.module &&
      m.target === 'type_of% @' + hindman.id &&
      m.formalConjectures === versions.formalConjectures,
  )
  assert(
    t.id === hindman.id &&
      t.decl === t.id &&
      p.environment.image === image &&
      r.runs[1].target === t.id &&
      r.runs[1].reason === 'invalid_submission' &&
      !r.runs[1].solved,
  )
  const replay = '05a017670898dbfceb7679ac050529b4376e2fd464d2ab58028776ce9b2c299a'
  const reviewed = read(join(root, 'checks', pivot.key + '-replay-' + replay + '.json'))
  assert(hash(reviewed) === replay && reviewed.ledger === hindman.parent && reviewed.calls === 0)
  const checks = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check ? [e.detail.data as Checked] : [],
  )
  assert.equal(checks.length, reviewed.results.length)
  const workers = new Set(checks.map((v) => v.worker))
  for (const [i, v] of checks.entries()) {
    const a: Checked = reviewed.results[i]
    assert(
      a.source === v.source &&
        a.ok === v.ok &&
        replayLog(a.log) === replayLog(v.log) &&
        a.worker &&
        !workers.has(a.worker),
    )
    workers.add(a.worker)
    assert.equal(sha(readFileSync(join(root, pivot.key, 'sources', v.source + '.lean'))), v.source)
  }
  const answers = rows.flatMap((e) =>
    e.kind === 'settle' && e.run === r.runs[1].run
      ? e.charges.map((c) => c.evidence!.answer as { thread: string; proof?: string })
      : [],
  )
  assert(answers.length === 2 && answers[0].thread === answers[1].thread && answers[1].proof)
  const source = sha(answers[1].proof)
  const archive = read(join(root, 'checks', 'pivot', 'offline-reductions.json'))
  assert(hash(archive) === '46dd52eaf55c1f501ef4cd84896e8bbf3f6ee5d5f01b6ccc41f78f66648179bc')
  assert(
    archive.source === source &&
      archive.ledger === hindman.parent &&
      archive.calls === 0 &&
      !archive.scored,
  )
  const split: Split = archive.results[0].split
  assert(hash(split) === hindman.split && split.target === hash(t) && split.facts.length === 1)
  const [body, use] = split.proof.split('\nexact fromSet ')
  assert(answers[1].proof.startsWith(body + '\n') && use === '(psFact1 c)')
  let n = 0
  assert(
    await qualifyFacts(
      t,
      split,
      async (q) => {
        const saved = archive.checked[n++]
        assert.deepEqual(saved.q, q)
        return saved.v
      },
      true,
      true,
    ),
  )
  assert(
    n === 4 &&
      archive.checked[n].v.ok &&
      archive.checked[n].v.source === archive.checked[0].v.source &&
      archive.checked[n].v.worker !== archive.checked[0].v.worker,
  )
  return {
    study: hindman.key,
    feedback: 'hindman-v1' as const,
    targets: [t],
    handoff: { parent: hindman.parent, source, split, threads: [answers[1].thread] },
  }
}
