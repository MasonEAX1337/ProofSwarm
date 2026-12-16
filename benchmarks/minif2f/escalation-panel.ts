import { errorSites } from './diagnostic-localization.ts'
// Statement-only PutnamBench panel. No leaderboard results, answer declarations
// or problem-specific imports enter the Lean environment or the writer packet.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { conflict, extract, hash, lockedPanel, type Task } from './panel.ts'
import { contest } from './contest.ts'
import { scalingPanel } from './scaling-panel.ts'
import { boundedInspection, candidate, headers, inspect } from './verify.ts'

const revision = '5fb50bbcdc24954889e571005dee91c199384360'
const archiveHash = '39e72e0e489691f9ea60bc1f3c2dd8b51faad2c26ae4bc650da06c909ef78060'
const folder = resolve('.data/phase5')
const archive = resolve(folder, 'putnam.tar.gz')
const seed = 'proofswarm-medium-first-v1'
export const perBand = 48
export function examBand(t: Task) {
  assert(t.stratum === 'putnam' && /^putnam_\d{4}_[ab][1-6]$/.test(t.id))
  return Number(t.id.at(-1)) <= 3 ? 'early' : 'late'
}

export function standalone(id: string, text: string): Task | undefined {
  const m = text.match(
    /^\s*import Mathlib[ \t]*\n((?:[ \t]*\n|open[ \t]+[\w. \t]+\n)*)\/--(?:(?!-\/)[\s\S])*-\/\s+theorem (putnam_\d{4}_[ab][1-6])\s+([\s\S]+?)\s*:=\s*sorry\s*$/,
  )
  if (!m || m[2] !== id || m[3].includes('answer(')) return
  const opens = m[1]
    .split('\n')
    .map((s) => s.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
  if (!opens.every((s) => /^open(?: [A-Za-z][\w.]*)+$/.test(s))) return
  const header = m[3].trim().replace(/\s+/g, ' ')
  const t = extract('theorem ' + id + ' ' + header + ' := by\n  sorry', 'Valid', 'PutnamBench')
    .rows[0]
  if (t?.statement === header && t.id === id)
    return { ...t, opens, line: text.split('theorem ' + id)[0].split('\n').length }
}
// An additional pool, kept out of every frozen historical selector. Blank only
// a single whole-line source note directly above the theorem's doc comment.
export function notedStatement(id: string, text: string) {
  const note = /^-- Note: [^\n\r]*\n(?=\/--)/m
  if (!note.test(text)) return
  return standalone(id, text.replace(note, '\n'))
}
// Used only after verification to restore the original declaration for replay.
export function putnamOriginal(t: Task, proof: string) {
  assert.match(t.id, /^putnam_\d{4}_[ab][1-6]$/)
  const bytes = readFileSync(archive)
  assert.equal(sha(bytes), archiveHash)
  const path = 'PutnamBench-' + revision + '/lean4/src/' + t.id + '.lean'
  const initial = execFileSync('tar', ['-xzOf', '-', path], { input: bytes, encoding: 'utf8' })
  assert.deepEqual(standalone(t.id, initial) ?? notedStatement(t.id, initial), t)
  const body = proof
    .split('\n')
    .map((line) => '  ' + line)
    .join('\n')
  const source = initial.replace(
    /sorry\s*$/,
    () => 'by\n' + body + '\n\n#print axioms ' + t.id + '\n',
  )
  return { source, archiveHash, path, upstream: sha(initial) }
}
export function putnamPool(fetch = false, project = standalone) {
  if (fetch && !existsSync(archive)) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const url = 'https://codeload.github.com/trishullab/PutnamBench/tar.gz/' + revision
    const bytes = execFileSync(
      'curl',
      ['--proto', '=https', '-fsSL', '--max-time', '60', '--retry', '2', url],
      { maxBuffer: 4 * 1024 * 1024 },
    )
    assert.equal(sha(bytes), archiveHash)
    writeFileSync(archive, bytes, { mode: 0o600, flag: 'wx' })
  }
  const input = readFileSync(archive)
  assert.equal(sha(input), archiveHash)
  const tmp = mkdtempSync(resolve(tmpdir(), 'proofswarm-putnam-'))
  try {
    const prefix = 'PutnamBench-' + revision + '/lean4/'
    execFileSync('tar', ['-xzf', '-', '-C', tmp, prefix + 'src', prefix + 'LICENSE'], { input })
    const root = resolve(tmp, prefix)
    assert.equal(
      sha(readFileSync(resolve(root, 'LICENSE'))),
      'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    )
    const files = readdirSync(resolve(root, 'src'))
      .filter((name) => /^putnam_\d{4}_[ab][1-6]\.lean$/.test(name))
      .sort()
    assert.equal(files.length, 672)
    return files.flatMap(
      (name) => project(name.slice(0, -5), readFileSync(resolve(root, 'src', name), 'utf8')) ?? [],
    )
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
const rank = (t: Task) => sha(seed + '|' + t.statementHash)
const shuffle = (a: Task, b: Task) => (rank(a) < rank(b) ? -1 : 1)
export function select(pool: Task[], excluded: Task[], n = perBand) {
  const chosen: Record<'early' | 'late', Task[]> = { early: [], late: [] }
  const seen = [...excluded]
  for (const t of [...pool].sort(
    (a, b) => a.statement.length - b.statement.length || shuffle(a, b),
  )) {
    const group = chosen[examBand(t)]
    if (group.length === n || seen.some((o) => conflict(o, t))) continue
    assert(t.split === 'Valid' && !t.induction && t.opens)
    group.push(t)
    seen.push(t)
  }
  assert(chosen.early.length === n && chosen.late.length === n)
  const late = chosen.late.sort(shuffle)
  return chosen.early.sort(shuffle).flatMap((t, i) => [t, late[i]].sort(shuffle))
}
export function escalationPanel(fetch = false) {
  const prior = scalingPanel()
  const candidates = putnamPool(fetch)
  const tasks = select(candidates, [...lockedPanel().chosen, ...contest().tasks, ...prior.tasks])
  const digest = hash({ seed, archiveHash, prior: prior.digest, tasks })
  return { tasks, digest, candidates: candidates.length }
}

export async function preflight(panel = escalationPanel()) {
  const code = headers(panel.tasks)
  const v = inspect(code, 'panelReady', await contestWorker(code, 300000))
  assert(v.ok, v.log.slice(0, 600))
  return { digest: panel.digest, checked: panel.tasks.length, receipt: v.receipt }
}

export function checker() {
  return boundChecker(escalationPanel())
}
export function boundChecker(panel: { digest: string; tasks: Task[] }) {
  return async (t: Task, proof: string, ms: number) => {
    assert(t.split === 'Valid' && t.opens)
    assert.deepEqual(
      panel.tasks.find((x) => x.statementHash === t.statementHash),
      t,
    )
    const code = candidate(t, { kind: 'direct', proof })
    const raw = await contestWorker(code, ms, true)
    const result = boundedInspection(code, raw)
    const position = result.ok ? {} : { sites: errorSites(code, proof, result.log, raw.out) }
    return {
      ...result,
      ...position,
      source: sha(code),
      target: t.statementHash,
      panel: panel.digest,
    }
  }
}
if (import.meta.main) {
  const cmd = process.argv[2]
  assert(process.argv.length === 3 && (cmd === 'fetch' || cmd === 'preflight'))
  const panel = escalationPanel(cmd === 'fetch')
  const { digest, candidates, tasks } = panel
  console.log(
    JSON.stringify(
      cmd === 'fetch' ? { digest, candidates, selected: tasks.length } : await preflight(panel),
      null,
      2,
    ),
  )
}
