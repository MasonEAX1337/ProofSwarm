// Statement-only ingestion. The upstream file also contains solution fields.
// Project it in memory and independently pin the allowed fields on disk.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { sources, extract, conflict, hash, type Task } from './panel.ts'
import { putnam } from './scaling-panel.ts'
import { putnamPool, preflight } from './escalation-panel.ts'

const revision = '57c4e00534b242138713909050dcaf2162e34c4b'
const repo = 'marcusm117/ProofNet-Verified'
const seed = 'proofswarm-flex-9-1'
const input = '2e913014ad9f010466eea9e4f0991b1fb97a1b011995052dec28aa629b63d827'
const statements = '15ca82697ea6c061ff289d418f463547798d0d85eabdeaaad2c3552c519f43d7'
const license = 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4'
const dir = resolve('.data/phase9')
export function project(text: string) {
  return (
    text
      .trim()
      .split('\n')
      .map((line) => {
        const { index, name, header, textbook, helper, formal_stmt } = JSON.parse(line)
        return JSON.stringify({
          index,
          name,
          header,
          textbook,
          hasHelper: helper.trim() !== '',
          formal_stmt,
        })
      })
      .join('\n') + '\n'
  )
}
function source(fetch: boolean) {
  const load = (path: string, digest: string) => {
    const data = execFileSync('curl', [
      '--proto',
      '=https',
      '-fsSL',
      '--max-time',
      '60',
      '--retry',
      '2',
      'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + path,
    ])
    assert.equal(sha(data), digest)
    return data.toString()
  }
  function pin(name: string, digest: string, get: () => string) {
    const file = resolve(dir, name)
    if (fetch && !existsSync(file)) {
      const data = get()
      assert.equal(sha(data), digest)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(file, data, { flag: 'wx', mode: 0o600 })
    }
    const data = readFileSync(file, 'utf8')
    assert.equal(sha(data), digest)
    return data
  }
  pin('LICENSE', license, () => load('LICENSE', license))
  return pin('statements.jsonl', statements, () =>
    project(load('data/proofnet-verified-latest.jsonl', input)),
  )
}

type Input = {
  index: number
  name: string
  textbook: string
  hasHelper: boolean
  header: string
  formal_stmt: string
}
export function proofnetTask(r: Input): Task | undefined {
  if (r.hasHelper || r.textbook === 'Putnam' || !Number.isSafeInteger(r.index) || r.index < 1)
    return
  const name = r.name.match(/^([A-Za-z_]+)_exercise_(\d+(?:_\d+)+)(?:[a-z]\d*)?$/)
  if (!name || name[1].replaceAll('_', ' ') !== r.textbook) return
  const [imp, ...opens] = r.header
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (imp !== 'import Mathlib' || !opens.every((l) => /^open(?: [A-Za-z][\w.]*)+$/.test(l))) return
  const m = r.formal_stmt.trim().match(/^theorem (\w+)\s+([\s\S]+?)\s*:=\s*by\s+sorry$/)
  if (!m || m[1] !== r.name) return
  const header = m[2].replace(/\s+/g, ' ').trim()
  const t = extract(
    'theorem proofnet_' + r.index + ' ' + header + ' := by\n  sorry',
    'Valid',
    'ProofNetVerified',
  ).rows[0]
  if (t?.statement !== header) return
  return { ...t, opens, family: 'proofnet_' + name[1] + '_' + name[2], line: r.index }
}
export function proofnet(fetch = false) {
  const raw = source(fetch)
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Input)
  assert(raw.length === 367 && new Set(raw.map((r) => r.index)).size === 367)
  const historical = sources()
  const prior = [
    ...extract(historical.Valid, 'Valid').rows,
    ...extract(historical.Test, 'Test').rows,
    ...putnam(),
    ...putnamPool(),
  ]
  const tasks: Task[] = []
  const exclusions: Record<string, number> = {}
  const reject = (why: string) => {
    exclusions[why] = (exclusions[why] ?? 0) + 1
  }
  const rank = (r: Input) => sha(seed + '|' + r.name)
  for (const r of raw.sort((a, b) => (rank(a) < rank(b) ? -1 : 1))) {
    const t = proofnetTask(r)
    if (!t) {
      reject(r.textbook === 'Putnam' ? 'putnam' : r.hasHelper ? 'helper' : 'unsupported')
      continue
    }
    if (prior.some((p) => conflict(t, p))) {
      reject('history')
      continue
    }
    if (tasks.some((p) => p.family === t.family)) {
      reject('multipart')
      continue
    }
    if (tasks.some((p) => conflict(t, p))) {
      reject('template')
      continue
    }
    // Four headers need implicit identifiers (F or f_a). The worker
    // disables autoImplicit. Never invent binders or use external helpers.
    if ([25, 207, 208, 280].includes(r.index)) {
      reject('unbound')
      continue
    }
    tasks.push(t)
  }
  assert.equal(tasks.length, 272)
  const provenance = { repo, revision, seed, statements, input, license, exclusions }
  return { tasks, candidates: raw.length, digest: hash({ provenance, tasks }), provenance }
}
if (import.meta.main) {
  const [cmd, ...args] = process.argv.slice(2)
  assert(!args.length && ['fetch', 'preflight', 'inspect'].includes(cmd))
  const panel = proofnet(cmd === 'fetch')
  console.log(
    JSON.stringify(
      cmd === 'preflight'
        ? await preflight(panel)
        : { digest: panel.digest, ...panel.provenance, selected: panel.tasks.length },
      null,
      2,
    ),
  )
}
