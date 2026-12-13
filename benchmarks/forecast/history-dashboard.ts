import { normalizedDiagnostic } from '../../server/forecast/policy.ts'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sha } from '../../verifier/official/pins.ts'
import { usesCodex, type Run } from '../../shared.ts'
import { empty, settle, type Observation } from './history-ledger.ts'

// Even a read-only SQLite connection can modify shared memory on the original.
// Only open a copy, include committed WAL pages, and reject a changing source.
export function copyDatabase(from: string, tmp: string, name: string) {
  const path = join(tmp, name)
  const read = (suffix: string) =>
    existsSync(from + suffix) ? readFileSync(from + suffix) : undefined
  const db = read('')
  const wal = read('-wal')
  assert.ok(db && !existsSync(from + '-journal'))
  writeFileSync(path, db, { flag: 'wx', mode: 0o600 })
  if (wal) writeFileSync(path + '-wal', wal, { flag: 'wx', mode: 0o600 })
  assert.ok(db.equals(read('')!))
  assert.deepEqual(read('-wal'), wal)
  return path
}

export function dashboard(root: string, tmp: string) {
  const data = empty()
  const smoke = join(root, 'v0.3.1/live/run.json')
  const originals = new Map<string, Run>()
  function add(raw: string, source: 'dashboard' | 'smoke', id?: string) {
    try {
      const r: Run = JSON.parse(raw)
      assert.ok(r.id && r.problem && typeof r.problem === 'string' && (!id || r.id === id))
      if (originals.has(r.id)) {
        assert.deepEqual(r, originals.get(r.id))
        data.reasons.push('dashboard_duplicate_of_smoke')
        return
      }
      const events: Observation[] = r.attempts.map((a) => ({
        index: a.index,
        wave: 1,
        role: a.stage === 'lemma' ? 'helper' : 'goal',
        branch: a.branch,
        started: a.started,
        ended: a.ended ?? null,
        checked: a.checking !== undefined || a.state === 'verified',
        outcome:
          a.state === 'verified'
            ? a.stage === 'lemma'
              ? 'helper'
              : 'unconfirmed'
            : a.state === 'active'
              ? 'pending'
              : a.state === 'error'
                ? 'fault'
                : 'rejected',
        script: a.code ? sha(a.code) : undefined,
        diagnostic: a.log ? sha(normalizedDiagnostic(a.log)) : undefined,
        tokens: a.tokens ?? (usesCodex(r.engine) ? null : 0),
        cached: a.cached ?? null,
        output: a.output ?? null,
        modelMs: null,
        checkerMs: a.checking && a.ended ? a.ended - a.checking : null,
      }))
      const settled = ['Verified', 'Exhausted', 'Stopped'].includes(r.status)
      const ended = settled
        ? Math.max(r.created + r.elapsed, ...events.map((e) => e.ended ?? 0))
        : null
      const budget = {
        budget: r.budget,
        minutes: r.minutes,
        tokenLimit: null,
        started: r.created,
        ended,
      }
      settle(budget, events)
      const digest = sha(raw)
      data.parents.push(digest)
      data.entries.push({
        id: sha(r.id),
        source,
        protocol: 'snapshot',
        problem: r.problem,
        definitions: '',
        arm: r.engine + '/' + r.policy,
        agents: r.agents,
        model: r.model,
        effort: null,
        worker: null,
        hardware: null,
        ...budget,
        events,
        parents: [digest],
        audited: false,
        exclusion: source === 'smoke' ? 'engineering_smoke' : 'mutable_snapshot',
      })
      originals.set(r.id, r)
    } catch {
      data.invalid++
      data.reasons.push(source + '_invalid_snapshot')
    }
  }
  if (existsSync(smoke)) add(readFileSync(smoke, 'utf8'), 'smoke')
  const original = join(root, 'research.sqlite')
  if (!existsSync(original)) data.reasons.push('dashboard_missing')
  else {
    try {
      const db = new DatabaseSync(copyDatabase(original, tmp, 'dashboard.sqlite'), {
        readOnly: true,
      })
      try {
        for (const row of db.prepare('SELECT id,snapshot FROM runs ORDER BY id').iterate()) {
          add(String(row.snapshot), 'dashboard', String(row.id))
        }
      } finally {
        db.close()
      }
    } catch {
      data.invalid++
      data.reasons.push('dashboard_unreadable_or_changing')
    }
  }
  return data
}
