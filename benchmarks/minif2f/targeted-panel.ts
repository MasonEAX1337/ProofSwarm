import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { escalationPanel } from './escalation-panel.ts'
import { thirdPanel } from './third-panel.ts'
import { difficultyPanel } from './difficulty-panel.ts'
import { proofnet } from './proofnet.ts'
import { hash, type Task } from './panel.ts'
import { candidate } from './verify.ts'
import { locate, probe, type Gap } from './targeted.ts'

export const dir = '.data/phase12/'
const read = (p: string) => readFileSync(p, 'utf8')
export const load = (key: string) => JSON.parse(read(dir + key + '.json'))
export function save(key: string, data: unknown) {
  writeFileSync(dir + key + '.json', JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}
export type Parent = { task: Task; phase: number; proof: string; log: string; source: string }
export type Case = Parent & { gap: Gap; ms: number }
const limits = { scans: 240, ms: 900000, timeout: 60000, target: 36, minimum: 2, look: 60 }
export function archive(mode: 'lemma' | 'reference' = 'lemma') {
  const difficulty = difficultyPanel().tasks
  const net = proofnet().tasks.slice(0, 72)
  const pools = [
    escalationPanel().tasks,
    thirdPanel().tasks.slice(0, 83),
    difficulty.slice(0, 40),
    difficulty.slice(40, 94),
    net,
  ]
  const excluded = JSON.parse(read('.data/phase11/result.json'))
    .observations.filter((x: { state?: { gap?: string } }) => x.state?.gap)
    .map((x: { index: number }) => net[x.index].family)
  assert.equal(excluded.length, 2)
  const histories: string[] = []
  const inputs = new Map<string, Parent>()
  for (const [j, tasks] of pools.entries()) {
    const phase = j + 5
    const base = '.data/phase' + phase + '/'
    const { spec, checked } = JSON.parse(read(base + 'comparison/plan.json'))
    const tip = JSON.parse(read(base + 'result.json')).tip
    assert.equal(spec.worker, contestWorkerHash)
    assert.deepEqual(checked.receipt.pins, versions)
    const index = new Map(tasks.map((t) => [t.statementHash, t]))
    const tips = new Map<string, string>()
    for (const name of phase === 7 ? ['ledger', 'parallel'] : ['ledger']) {
      const path = base + 'comparison/' + name + '.sqlite'
      const digest = sha(readFileSync(path))
      assert(
        read(base + 'SHA256SUMS')
          .replaceAll('  ./', '  ')
          .split('\n')
          .includes(digest + '  ' + path.slice(base.length)),
      )
      histories.push(digest)
      const db = new DatabaseSync(path, { readOnly: true })
      try {
        for (const entry of db
          .prepare('select campaign,body,hash from events order by seq')
          .all()) {
          const key = String(entry.campaign),
            body = String(entry.body)
          const h = sha(key + '|' + (tips.get(key) ?? '') + '|' + body)
          assert.equal(h, entry.hash)
          tips.set(key, h)
          const e = JSON.parse(body)
          if (e.kind !== 'settle' || e.halt) continue
          for (const c of e.charges) {
            const v = c.evidence
            if (!v?.proof || v.fault || v.checks.length !== 1 || v.checks[0].ok !== false) continue
            const { target, source, panel, log, limit } = v.checks[0]
            const t = index.get(target)
            assert(t && t.split === 'Valid' && t.opens && e.run === target && panel === spec.digest)
            const proof: string = v.proof
            assert.equal(sha(candidate(t, { kind: 'direct', proof })), source)
            if (
              excluded.includes(t.family) ||
              inputs.has(source) ||
              limit ||
              !log.trim() ||
              /maximum|timeout|out of memory/i.test(log) ||
              (mode === 'reference'
                ? log.length >= 4000
                : log.length > 1800 ||
                  (log.match(/⊢/g)?.length ?? 0) > 1 ||
                  !/^have [^ :\n]+ : .+ :=/m.test(proof))
            )
              continue
            inputs.set(source, { task: t, proof, phase, source, log })
          }
        }
      } finally {
        db.close()
      }
    }
    assert([...tips.values()].includes(tip))
  }
  const parents = [...inputs.values()].sort(
    (a, b) => a.log.length - b.log.length || (a.source < b.source ? -1 : 1),
  )
  const spec = {
    histories,
    excluded: excluded.map(sha),
    worker: contestWorkerHash,
    versions,
    limits,
    screen: sha(read(dir + 'screen.md')),
    files: ['progress.lean', 'locate.lean', 'targeted.ts', 'targeted-panel.ts'].map((f) =>
      sha(read('benchmarks/minif2f/' + f)),
    ),
    sources: parents.map((p) => p.source),
  }
  return { spec, parents }
}
// Close only a timed-out *next* diagnostic. Never launch a replacement,
// accept a partial state, or remove an existing record from the prefix.
export function timeoutCharge(
  event: { count: number; ms: number; binding: unknown },
  binding: unknown,
  count: number,
  spent: number,
) {
  assert.equal(event.count, count)
  assert.deepEqual(event.binding, binding)
  assert(
    Number.isSafeInteger(event.ms) && event.ms >= limits.timeout && spent + event.ms <= limits.ms,
  )
  return event.ms
}
export async function screen(mode: 'scan' | 'audit' | 'close-timeout') {
  const { spec, parents } = archive()
  if (mode === 'scan') save('sources', spec)
  const frozen = load('sources')
  const interrupted = existsSync(dir + 'interruption.json')
  assert(mode !== 'close-timeout' || interrupted)
  const event = interrupted ? load('interruption') : null
  // The original scanner at 2efc74f recorded the timeout and halted.
  // Accept that revision only for an interrupted archive. All inputs,
  // locator code, limits, output hashes and input order must still match.
  const previous = 'd0c2d9dc0e4ebd1d52520f27a4ad979bab479918e73062d3171dc9af02b0a9bf'
  if (interrupted && frozen.files.at(-1) === previous)
    assert.deepEqual(frozen, { ...spec, files: [...spec.files.slice(0, -1), previous] })
  else assert.deepEqual(frozen, spec)
  const selected: Case[] = []
  const families = new Set<string>()
  let ms = 0,
    count = 0,
    tip = hash(frozen)
  let timeoutMs = 0
  for (const p of parents) {
    if (
      count >= limits.scans ||
      selected.length >= limits.target ||
      (count === limits.look && selected.length < limits.minimum) ||
      ms + limits.timeout > limits.ms
    )
      break
    if (families.has(p.task.family)) continue
    const input = probe(p.task, p.proof)
    const name = 'scan-' + count
    const binding = { tip, source: p.source, code: sha(input.code) }
    if (interrupted && count === event.count) {
      assert(
        !existsSync(dir + name + '.json') &&
          read(dir + 'screen.log').includes('Error: Worker timed out'),
      )
      timeoutMs = timeoutCharge(event, binding, count, ms)
      ms += timeoutMs
      tip = hash(event)
      break
    }
    if (mode === 'scan') {
      const start = performance.now()
      try {
        const output = await contestWorker(input.code, limits.timeout, true)
        save(name, { binding, output, ms: Math.ceil(performance.now() - start) })
      } catch (e) {
        save('interruption', { binding, count, ms: Math.ceil(performance.now() - start) })
        throw e
      }
    }
    const row = load(name)
    assert.deepEqual(row.binding, binding)
    tip = hash(row)
    assert(Number.isSafeInteger(row.ms) && row.ms > 0 && row.ms <= limits.timeout)
    ms += row.ms
    count++
    const gap = locate(input, row.output)
    if (gap) {
      assert.equal(gap.source, p.source)
      selected.push({ ...p, gap, ms: row.ms })
      families.add(p.task.family)
    }
    if (mode === 'scan' && (count % 10 === 0 || gap))
      console.error(JSON.stringify({ count, ms, eligible: selected.length }))
  }
  assert.equal(new Set(selected.map((c) => c.task.statementHash)).size, selected.length)
  assert.equal(!!timeoutMs, interrupted)
  const result = {
    tip,
    candidates: parents.length,
    scanned: count,
    timeoutMs,
    ms,
    eligible: selected.length,
    panel: hash(selected),
  }
  if (mode !== 'audit') save('screen', result)
  assert.deepEqual(load('screen'), result)
  return { selected, result }
}
if (import.meta.main) {
  const mode = process.argv[2]
  assert(mode === 'scan' || mode === 'audit' || mode === 'inventory' || mode === 'close-timeout')
  if (mode === 'inventory') {
    const { parents } = archive()
    console.log({
      scripts: parents.length,
      families: new Set(parents.map((p) => p.task.family)).size,
    })
  } else console.log((await screen(mode)).result)
}
