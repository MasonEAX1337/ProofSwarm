// Read-only diagnostic experiment. Reconstruct the complete journal chain
// before reducing first-turn Lean logs to features. No live entry point.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { sha, versions } from '../../verifier/official/pins.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { diagnostic, type Signal } from '../../server/forecast/repair-choice.ts'
import { schemaHash } from './submissions.ts'
import { study, type Charge } from './budget-study.ts'
import { policies, type Batch } from './adaptive.ts'
import { replay, training } from './diagnostic-choice.ts'

type Row = Batch['rows'][number]
const root = (phase: number) => '.data/phase' + phase + '/'
const read = (phase: number, name: string) => readFileSync(root(phase) + name, 'utf8')
const json = (phase: number, name: string) => JSON.parse(read(phase, name + '.json'))

function inputs(phase: number, rows: Row[], signals: Map<string, Signal>) {
  const consumed = new Set<string>()
  const indexed = new Map(rows.map((r) => [r.target, r]))
  for (const name of phase === 7 ? ['ledger', 'parallel'] : ['ledger']) {
    const db = new DatabaseSync(root(phase) + 'comparison/' + name + '.sqlite', { readOnly: true })
    try {
      // Find settlements by reservation hash. Adjacent rows can belong
      // to a different worker, especially in the three-lane journals.
      const requests = new Map<string, string>()
      const tips = new Map<string, string>()
      for (const entry of db.prepare('SELECT body,campaign,hash FROM events ORDER BY seq').all()) {
        const body = String(entry.body),
          campaign = String(entry.campaign)
        const h = sha(campaign + '|' + (tips.get(campaign) ?? '') + '|' + body)
        assert.equal(h, entry.hash)
        tips.set(campaign, h)
        const e = JSON.parse(body)
        if (e.kind === 'reserve' && e.request.at === 0) {
          const { context: c, run, width } = e.request
          const slot = phase === 7 ? c.slots[0] : c
          assert(
            width === 1 &&
              slot.role === 'probe' &&
              slot.format === 'rated' &&
              slot.effort === 'medium',
          )
          assert(slot.schema === schemaHash('rated') && indexed.has(run))
          requests.set(h, run)
        }
        if (e.kind !== 'settle' || !requests.has(e.ticket)) continue
        const id = requests.get(e.ticket)!
        assert(!consumed.has(id) && id === e.run && !e.halt && e.charges.length === 1)
        requests.delete(e.ticket)
        consumed.add(id)
        const row = indexed.get(id)!
        const charge: Charge = e.charges[0],
          v = charge.evidence
        assert.equal(charge.tokens, row.first.cost.tokens)
        assert.equal(v.route ?? null, row.first.route)
        if (row.first.status === 'rejected') {
          assert(v.checks.length === 1 && !v.checks[0].ok && v.checks[0].target === id)
          assert(!signals.has(id))
          signals.set(id, diagnostic(v.checks[0].log))
        }
      }
      assert.equal(requests.size, 0)
    } finally {
      db.close()
    }
  }
  assert.equal(consumed.size, rows.length)
}
export function auditChoice() {
  // The final audit transitively replays phases 8 and 7 and checks the
  // archived results and registered exposure boundaries byte for byte.
  const verified = execFileSync(process.execPath, ['benchmarks/minif2f/phase9.ts', 'audit'], {
    encoding: 'utf8',
  })
  assert.equal(verified, read(9, 'result.json'))
  const target = JSON.parse(verified)
  assert.equal(target.stop, 'too_few_changes')
  const signals = new Map<string, Signal>(),
    families = new Set<string>(),
    ids = new Set<string>()
  const reference = json(9, 'comparison/plan').environment
  const source: Row[] = []
  const studies = [7, 8, 9].map((phase) => {
    const { spec, environment, checked } = json(phase, 'comparison/plan')
    assert.deepEqual({ ...environment, git: reference.git }, reference)
    const settings = spec.protocol ?? spec.priority ?? spec.adaptive
    assert.equal(settings.model, study.model)
    assert.deepEqual(settings.level ?? settings.levels.medium, study.levels.medium)
    assert.equal(settings.checkerMs, study.checkerMs)
    assert.equal(spec.worker, contestWorkerHash)
    assert.deepEqual(checked.receipt.pins, versions)
    assert.equal(spec.schema ?? settings.schemas.rated, schemaHash('rated'))
    const data = json(phase, 'result')
    const rows: Row[] =
      phase === 7
        ? data.rows.map((r: Row, index: number) => ({ ...r, index }))
        : data.blocks.flatMap((b: Batch) => b.rows)
    assert.equal(rows.length, phase === 7 ? 40 : phase === 8 ? 54 : 72)
    for (const r of rows) {
      assert(!families.has(r.family) && !ids.has(r.target), 'Study overlap')
      families.add(r.family)
      ids.add(r.target)
    }
    inputs(phase, rows, signals)
    if (phase !== 9) source.push(...rows)
    return {
      phase,
      tip: data.tip,
      offers: rows.length,
      rejected: rows.filter((r) => r.first.status === 'rejected').length,
      repairs: rows.filter((r) => r.second).length,
    }
  })
  const { kept, excluded } = training(source, signals)
  const result = replay(kept, target.blocks, signals)
  for (const a of policies) assert.deepEqual(result.totals[a], target.comparison.totals[a])
  return { studies, excluded, ...result }
}
if (import.meta.main) {
  assert(process.argv.length === 3 && process.argv[2] === 'audit', 'Use audit')
  console.log(JSON.stringify(auditChoice(), null, 2))
}
