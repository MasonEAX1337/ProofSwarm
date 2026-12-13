// Public statement-only benchmark. Exposure is checked separately at live sealing.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { extract, conflict, hash, lockedPanel, type Task } from './panel.ts'
import { contest } from './contest.ts'
import { headers, inspect, boundedInspection, candidate } from './verify.ts'

const lock: { repo: string; revision: string; files: Record<string, string> } = JSON.parse(
  readFileSync(new URL('./putnam.lock.json', import.meta.url), 'utf8'),
)
const dir = resolve('.data/phase4/putnam')
export function putnamHeader(id: string, text: string) {
  // No other declarations or local notation, and no importing upstream proofs.
  const m = text.match(
    /^\s*import Mathlib\s+\/--(?:(?!-\/)[\s\S])*-\/\s+theorem (putnam_\d{4}_[ab][123])\s+([\s\S]+?)\s*:=\s*sorry\s*$/,
  )
  if (!m || m[1] !== id || m[2].includes('answer(')) return
  const header = m[2].trim().replace(/\s+/g, ' ')
  const task = extract('theorem ' + id + ' ' + header + ' := by\n  sorry', 'Valid', 'PutnamBench')
    .rows[0]
  if (task?.statement === header)
    return { ...task, line: text.split('theorem ' + id)[0].split('\n').length }
}
export function putnam(fetch = false) {
  if (fetch) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const pool: Task[] = []
  for (const [name, digest] of Object.entries(lock.files)) {
    assert(name === 'LICENSE' || /^putnam_\d{4}_[ab][123]\.lean$/.test(name))
    const path = resolve(dir, name)
    if (!existsSync(path) && fetch) {
      const url =
        'https://raw.githubusercontent.com/' +
        lock.repo +
        '/' +
        lock.revision +
        '/lean4/' +
        (name === 'LICENSE' ? '' : 'src/') +
        name
      const data = execFileSync('curl', [
        '--proto',
        '=https',
        '-fsSL',
        '--max-time',
        '35',
        '--retry',
        '2',
        url,
      ])
      assert.equal(sha(data), digest)
      writeFileSync(path, data, { flag: 'wx', mode: 0o600 })
    }
    const data = readFileSync(path)
    assert.equal(sha(data), digest)
    if (name !== 'LICENSE') {
      const task = putnamHeader(name.slice(0, -5), data.toString('utf8'))
      if (task) pool.push(task)
    }
  }
  return pool
}
export const seed = 'proofswarm-budget-continuity-v1'
const rank = (t: Task) => sha(seed + '|' + t.statementHash)
const shuffle = (a: Task, b: Task) => rank(a).localeCompare(rank(b), 'en')
export function scalingPanel() {
  const old = lockedPanel(),
    previous = contest()
  const used = [...old.chosen, ...previous.tasks]
  const mini = previous.tasks
    .filter((t) => t.stratum !== 'amc')
    .slice(-16)
    .sort(shuffle)
  const hard: Task[] = []
  for (const t of putnam().sort(
    (a, b) => a.statement.length - b.statement.length || shuffle(a, b),
  )) {
    if (![...used, ...hard].some((o) => conflict(t, o))) hard.push(t)
    if (hard.length === 16) break
  }
  assert.equal(hard.length, 16)
  hard.sort(shuffle)
  const tasks = mini.flatMap((t, i) => (i % 2 ? [hard[i], t] : [t, hard[i]]))
  assert.equal(tasks.length, 32)
  for (const [i, t] of tasks.entries()) {
    assert(t.split === 'Valid' && !t.induction && !tasks.slice(i + 1).some((o) => conflict(t, o)))
    assert(!old.chosen.some((o) => conflict(t, o)))
  }
  const digest = hash({
    seed,
    prior: previous.digest,
    upstream: lock,
    targets: tasks.map((t) => [t.family, t.sourceHash, t.statementHash]),
  })
  return { tasks, digest }
}
export async function scalingPreflight() {
  const { tasks, digest } = scalingPanel()
  const code = headers(tasks)
  const verdict = inspect(code, 'panelReady', await contestWorker(code, 300000))
  assert(verdict.ok, verdict.log.slice(0, 600))
  return { digest, checked: tasks.length, receipt: verdict.receipt }
}
export async function scalingCheck(t: Task, proof: string, ms: number) {
  const { tasks, digest } = scalingPanel()
  assert(t.split === 'Valid')
  assert.deepEqual(
    tasks.find((x) => x.statementHash === t.statementHash),
    t,
  )
  const code = candidate(t, { kind: 'direct', proof })
  const verdict = boundedInspection(code, await contestWorker(code, ms, true))
  return { ...verdict, source: sha(code), target: t.statementHash, panel: digest }
}
if (import.meta.main) {
  const cmd = process.argv[2]
  assert(process.argv.length === 3)
  if (cmd === 'fetch') putnam(true)
  else assert.equal(cmd, 'preflight')
  const { digest, tasks } = scalingPanel()
  console.log(
    JSON.stringify(
      cmd === 'fetch' ? { digest, eligible: tasks.length } : await scalingPreflight(),
      null,
      2,
    ),
  )
}
