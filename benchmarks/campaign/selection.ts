// Retrospective analysis. Verify each archive, then feed only a single direct
// rejection and its own diagnostic to the same selector used by the live arm.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, assertPinned, versions } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { hash, environment } from '../../server/campaign/manifest.ts'
import { key as initial, replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import { ramsey } from '../../server/campaign/ladder-targets.ts'
import { erdos } from '../../server/campaign/erdos358.ts'
import { soloFirst } from '../../server/campaign/solo-first.ts'
import { qualifyGap } from '../../server/campaign/late-handoff.ts'
import { direct } from '../../server/campaign/assembly.ts'
import { selectGap, selection, enoughForGap } from '../../server/campaign/selection.ts'
import type { Query, Checked } from '../../server/campaign/ladder-lean.ts'
import { inventoryNames } from './solo-first.ts'

const dir = join(root, 'checks', 'selection')
type Sample = { q: Query; v: Checked; ms: number }
export async function screenArchive(
  db: BudgetLedger,
  worker?: (q: Query) => Checked,
  receipt?: string,
) {
  assertPinned()
  const image = environment().image
  assert.match(image, /^sha256:[a-f0-9]{64}$/)
  const file = (id: string) => join(dir, 'screen-' + id + '.json')
  if (!worker) assert.match(receipt ?? '', /^[a-f0-9]{64}$/)
  const saved = worker ? undefined : read(file(receipt!))
  if (saved) assert.equal(hash(saved), receipt)
  const seen = new Set<string>(),
    examined = new Set<string>(),
    workers = new Set<string>()
  const checked: Sample[] = [],
    ledgers: string[] = [],
    decisions = []
  const families = new Set<string>()
  let lastTime = 0
  const verify = async (q: Query) => {
    const before = Date.now()
    const item: Sample = worker
      ? { q, v: worker(q), ms: Date.now() - before }
      : saved.checked[checked.length]
    assert.deepEqual(item.q, q)
    assert(item.v.worker && !workers.has(item.v.worker) && item.v.source === sha(q.code))
    workers.add(item.v.worker)
    checked.push(item)
    if (worker)
      console.error('Checked candidate control', checked.length, q.kind, item.v.ok, item.ms)
    return item.v
  }
  for (const key of [initial, ramsey.key, erdos.key, soloFirst.key]) {
    const rows = db.events(key),
      first = rows[0],
      r = await replayLedger(db, key, key === soloFirst.key ? inventoryNames() : undefined)
    assert(
      first?.kind === 'decision' &&
        first.time >= lastTime &&
        r.ledger &&
        r.tokens !== null &&
        r.calls === r.settled,
    )
    const stamp = read(join(root, 'receipts', key + '.json'))
    assert(stamp.ledger === r.ledger && stamp.manifest === r.manifest)
    ledgers.push(r.ledger)
    assert.deepEqual(rows, read(join(root, key, 'events.json')))
    const p = first.detail.plan as Plan & { versions: typeof versions }
    assert.equal(p.environment.image, image)
    assert.deepEqual(p.versions, versions)
    let calls = 0,
      tokens = 0,
      begin = 0,
      attempts = new Set<string>()
    for (const row of rows) {
      lastTime = row.time
      if (row.kind === 'reserve') continue
      if (row.kind === 'decision' && row.detail.begin) {
        begin = row.time
        calls = 0
        tokens = 0
        attempts = new Set()
        continue
      }
      if (row.run === 'block') continue
      const t = p.targets.find((t) => row.run.startsWith(t.id + '/'))
      assert(t)
      if (row.kind === 'settle') {
        for (const c of row.charges) {
          assert(c.tokens !== null)
          calls++
          tokens += c.tokens
          const proof = (c.evidence?.answer as { proof?: string })?.proof
          if (proof)
            try {
              attempts.add(sha(direct(t, proof)))
            } catch {
              /* never submitted for checking */
            }
        }
        continue
      }
      const q = row.detail.check as Query | undefined,
        v = row.detail.data as Checked | undefined
      if (q?.kind !== 'full' || !v || v.ok || !attempts.has(v.source) || seen.has(v.source))
        continue
      assert(q.id === t.id && v.source === sha(q.code) && begin > 0)
      assert.equal(readFileSync(join(root, key, 'sources', v.source + '.lean'), 'utf8'), q.code)
      seen.add(v.source)
      const { reason, split } = selectGap(t, q.code, v)
      const left = {
        calls: selection.limits.calls - calls,
        tokens: selection.limits.tokens - tokens,
        seconds: selection.limits.seconds - (row.time - begin) / 1000,
      }
      const within = calls <= selection.direct && enoughForGap(left)
      const info = { key, run: row.run, source: v.source, calls, tokens, reason, within }
      if (!split || examined.has(hash(split))) {
        decisions.push({ ...info, duplicate: !!split })
        continue
      }
      examined.add(hash(split))
      // Qualify even a late observation as a structural control. It cannot
      // establish that this policy would have actually reached that attempt.
      const qualified = await qualifyGap(t, split, verify)
      if (qualified) families.add(t.family)
      decisions.push({ ...info, qualified, split: hash(split) })
    }
  }
  const eligible = decisions.filter((d) => 'qualified' in d && d.qualified && d.within).length
  const controls = decisions.filter((d) => d.reason === 'same_predicate').length
  const ready = eligible > 0 && families.size >= 2 && controls > 0
  const policy = hash(
    [
      'server/campaign/selection.ts',
      'server/campaign/late-handoff.ts',
      'server/campaign/assembly.ts',
      'server/campaign/ladder-recovery.ts',
      'server/campaign/ladder-lean.ts',
      'benchmarks/campaign/selection.ts',
    ].map((f) => sha(readFileSync(f))),
  )
  const data = { policy, image, ledgers, decisions, checked, ready }
  const digest = hash(data)
  if (worker) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    retain(file(digest), data)
  } else {
    assert.equal(receipt, digest)
    assert(ready, 'Archived controls did not qualify')
  }
  return {
    digest,
    ready,
    calls: 0,
    unique: seen.size,
    controls,
    eligible,
    families: families.size,
    workers: checked.length,
    ms: checked.reduce((n, c) => n + c.ms, 0),
  }
}
