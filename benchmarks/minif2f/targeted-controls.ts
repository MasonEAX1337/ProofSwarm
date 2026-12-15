// Predeclared small-sample contingency. This controlled cohort is never
// pooled with natural rejections and its known proof never enters a packet.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { contestWorker } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { evaluate } from './prospective.ts'
import { proofnet } from './proofnet.ts'
import { putnamPool } from './escalation-panel.ts'
import { hash, type Task } from './panel.ts'
import { boundedInspection, candidate } from './verify.ts'
import { locate, probe } from './targeted.ts'
import { load, save, type Case } from './targeted-panel.ts'

export function mask(proof: string) {
  const lines = proof.split('\n')
  for (const [i, s] of lines.entries()) {
    const m = s.match(/^have ([\p{L}][\p{L}\p{M}\p{N}_']*) : .+ := by\s*$/u)
    if (!m) continue
    let j = i + 1
    while (j < lines.length && (!lines[j].trim() || lines[j].startsWith(' '))) j++
    if (
      lines.slice(i + 1, j).filter((x) => x.trim()).length < 3 ||
      !lines.slice(j).some((x) => x.includes(m[1]))
    )
      continue
    return {
      start: i,
      proof: [...lines.slice(0, i), s.trimEnd(), '  fail', ...lines.slice(j)].join('\n'),
    }
  }
}
function candidates(natural: Case[]) {
  const tasks = new Map(
    [...putnamPool(), ...proofnet().tasks.slice(0, 72)].map((t) => [t.statementHash, t]),
  )
  const spec = load('sources')
  const omit = new Set([...spec.excluded, ...natural.map((c) => sha(c.task.family))])
  const pool: { phase: number; task: Task; origin: string; proof: string; start: number }[] = []
  const history: string[] = []
  for (const phase of [5, 6, 7, 8, 9]) {
    const dir = '.data/phase' + phase + '/comparison/'
    const panel = JSON.parse(readFileSync(dir + 'plan.json', 'utf8')).spec.digest
    for (const file of phase === 7 ? ['ledger', 'parallel'] : ['ledger']) {
      const path = dir + file + '.sqlite'
      history.push(sha(readFileSync(path)))
      const db = new DatabaseSync(path, { readOnly: true })
      try {
        for (const row of db.prepare('select body from events order by seq').all()) {
          const e = JSON.parse(String(row.body))
          if (e.kind !== 'settle' || e.halt) continue
          for (const b of e.charges) {
            const v = b.evidence
            if (!v?.proof || v.fault || v.checks.length !== 2 || !v.checks[0].ok) continue
            const task = tasks.get(e.run)
            assert(task && task.opens && task.split === 'Valid')
            if (omit.has(sha(task.family))) continue
            const masked = mask(v.proof)
            if (!masked) continue
            assert.equal(evaluate(task, b, panel, 65000, true).status, 'verified')
            omit.add(sha(task.family))
            pool.push({ phase, task, origin: v.checks[0].source, ...masked })
          }
        }
      } finally {
        db.close()
      }
    }
  }
  assert.deepEqual(history, spec.histories)
  const rank = (x: (typeof pool)[number]) => sha('masked-control-1|' + x.origin)
  return pool.sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
}
export async function masked(natural: Case[], mode: 'scan' | 'audit') {
  assert(natural.length >= 2 && natural.length < 12)
  const pool = candidates(natural)
  const selected: Case[] = []
  let count = 0,
    ms = 0,
    tip = hash(pool)
  if (mode === 'scan') save('mask-start', { tip, natural: hash(natural) })
  assert.deepEqual(load('mask-start'), { tip, natural: hash(natural) })
  for (const { phase, task, proof, start } of pool) {
    if (count === 32 || selected.length === 18 || ms + 120000 > 360000) break
    const code = candidate(task, { kind: 'direct', proof }),
      source = sha(code),
      input = probe(task, proof)
    const key = 'mask-' + count
    const binding = { tip, source, probe: sha(input.code) }
    if (mode === 'scan') {
      const t = performance.now()
      try {
        const measured = await contestWorker(input.code, 60000, true)
        const gap = locate(input, measured)
        const raw = gap && gap.start === start ? await contestWorker(code, 60000, true) : null
        save(key, { binding, measured, raw, ms: Math.ceil(performance.now() - t) })
      } catch (error) {
        save('mask-fault', { binding, ms: Math.ceil(performance.now() - t) })
        throw error
      }
    }
    const row = load(key)
    assert.deepEqual(row.binding, binding)
    assert(Number.isSafeInteger(row.ms) && row.ms > 0 && row.ms <= 120000)
    count++
    ms += row.ms
    tip = hash(row)
    const gap = locate(input, row.measured)
    if (gap && gap.start === start) {
      const rejected = boundedInspection(code, row.raw)
      assert(!rejected.ok && rejected.log.trim())
      selected.push({ phase, task, proof, gap, log: rejected.log, source, ms: row.ms })
    } else assert.equal(row.raw, null)
    if (mode === 'scan') console.error(JSON.stringify({ count, eligible: selected.length, ms }))
  }
  const result = { count, eligible: selected.length, tip, ms, panel: hash(selected) }
  if (mode === 'scan') save('masked', result)
  assert.deepEqual(load('masked'), result)
  return { selected: selected.length >= 12 ? selected : [], result }
}
