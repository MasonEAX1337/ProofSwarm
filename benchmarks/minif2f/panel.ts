import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { sha, versions } from '../../verifier/official/pins.ts'

export const root = resolve('.data/phase1')
const repo = 'https://github.com/google-deepmind/miniF2F'
export const pin = 'f0a20e14c1eeccd859d51bb4c2b3ee487889c303'
export const seed = 'proofswarm-mini-v1'
const files = {
  'MiniF2F/Valid.lean': '57fd247dd3539ce91e6c9659d00490c5b473b4d1aafae53f46455c92419b8850',
  'MiniF2F/Test.lean': '8e135204947654a6f5234ee3da830ea7b72337f33dc29229fd8be6c69ac1c0b7',
  'MiniF2F/ProblemImports.lean': 'ed4eb9efdfe3698c65ccd225e804a32f4027f32d64e47376df20681f268024d6',
  LICENSE: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
}
export const hash = (v: unknown) => sha(JSON.stringify(v))
export const strata = [
  'mathd_algebra',
  'mathd_numbertheory',
  'amc',
  'aime',
  'imo',
  'algebra',
  'numbertheory',
  'induction',
] as const
type Stratum = (typeof strata)[number]
export type Partition = 'Valid' | 'Test'
export const counts = { Valid: 4, Test: 6 }
const tiers: Record<Stratum, string> = {
  mathd_algebra: 'foundation',
  mathd_numbertheory: 'foundation',
  amc: 'contest',
  aime: 'advanced',
  imo: 'advanced',
  algebra: 'contest',
  numbertheory: 'contest',
  induction: 'contest',
}
export const path = join(root, 'upstream')
export function sources(dir = path, fetch = false) {
  const data = new Map<string, string>()
  for (const [file, digest] of Object.entries(files)) {
    const p = join(dir, file)
    if (!existsSync(p) && fetch) {
      const bytes = execFileSync('curl', [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--proto',
        '=https',
        '--max-time',
        '45',
        '--retry',
        '2',
        'https://raw.githubusercontent.com/google-deepmind/miniF2F/' + pin + '/' + file,
      ])
      assert.equal(sha(bytes), digest, 'Wrong upstream file ' + file)
      mkdirSync(join(dir, 'MiniF2F'), { recursive: true })
      writeFileSync(p, bytes, { flag: 'wx', mode: 0o600 })
    }
    if (!existsSync(p)) throw Error('Missing miniF2F source. Run npm run panel -- fetch')
    const bytes = readFileSync(p)
    if (sha(bytes) !== digest) throw Error('Changed miniF2F input ' + file)
    data.set(file, bytes.toString())
  }
  return { Valid: data.get('MiniF2F/Valid.lean')!, Test: data.get('MiniF2F/Test.lean')! }
}

function family(id: string) {
  // Group multi-part problems and alternate AMC forms of the same year/question.
  return id
    .toLowerCase()
    .replace(/^amc12[ab]_/, 'amc12_')
    .replace(/^(.*_\d{4}_p\d+)_\d+$/, '$1')
}

function shape(statement: string) {
  // Conservative holdout screen for close templates, including changed numerals and binder names.
  return statement
    .normalize('NFKC')
    .replace(/\b[a-zA-Z]\d*\b/g, 'v')
    .replace(/\d+/g, '0')
    .replace(/\s/g, '')
}
export function conflict(a: Task, b: Task) {
  if (a.family === b.family || a.statementHash === b.statementHash || a.shape === b.shape)
    return true
  // Only reject nearly identical symbolic strings. Use edit distance to catch small local variants.
  const x = a.shape,
    y = b.shape
  const limit = Math.floor(Math.max(x.length, y.length) * 0.1)
  if (Math.abs(x.length - y.length) > limit) return false
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const row = [i]
    for (let j = 1; j <= y.length; j++)
      row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + Number(x[i - 1] !== y[j - 1])))
    if (Math.min(...row) > limit) return false
    prev = row
  }
  return prev[y.length] <= limit
}
function quantify(binders: string, body: string) {
  return binders ? '∀ ' + binders + ', ' + body : body
}
export function extract(
  source: string,
  split: Partition,
  corpus: 'miniF2F' | 'PutnamBench' | 'ProofNetVerified' = 'miniF2F',
) {
  const rows: Task[] = []
  const excluded: Record<string, number> = {}
  const reject = (why: string) => {
    excluded[why] = (excluded[why] ?? 0) + 1
  }
  const names = new Set<string>()
  // Accept only a simple standalone header followed by a bare placeholder. Never
  // strip a supplied proof and silently treat its statement as a fresh task.
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const top = lines[i].match(/^theorem (\S+)(.*)$/)
    if (!top) continue
    const id = top[1]
    assert(!names.has(id), 'Duplicate source id')
    names.add(id)
    if (!/^[a-zA-Z]\w*$/.test(id)) {
      reject('variant_or_qualified')
      continue
    }
    const stratum =
      corpus === 'PutnamBench'
        ? /^putnam_\d{4}_[ab][1-6]$/.test(id)
          ? 'putnam'
          : undefined
        : corpus === 'ProofNetVerified'
          ? /^proofnet_\d+$/.test(id)
            ? 'proofnet'
            : undefined
          : strata.find((key) => id.startsWith(key))
    if (!stratum) {
      reject('unclassified')
      continue
    }
    let raw = top[2]
    for (let j = i + 1; j < lines.length && /^[ \t]/.test(lines[j]); j++) raw += '\n' + lines[j]
    const m = raw.trim().match(/^([\s\S]*?)\s*:=\s*by\s+sorry$/)
    if (!m || /^(?:open|attribute|set_option)/.test(lines[i - 1] ?? '')) {
      reject('nonstandard_or_proved')
      continue
    }
    const header = m[1].replace(/\s+/g, ' ').trim()
    if (
      !header ||
      header.length > 1100 ||
      /--|\/-|-\/|:=|["`#@;]|\b(?:sorry\w*|admit|axiom|by|theorem|lemma|def|example|import|let|where|nthRoot|run_cmd|set_option)\b|[\p{Cf}\p{Zl}\p{Zp}]/u.test(
        header,
      )
    ) {
      reject('unsupported_syntax')
      continue
    }
    // Non-placeholder answer(x) is the conjectured expression, part of the
    // proposed theorem. Retain x with parentheses, without the retired annotation.
    const statement = header.replace(/\banswer\(/g, '(')
    let depth = 0,
      colon = -1
    for (let k = 0; k < statement.length; k++) {
      if ('([{'.includes(statement[k])) depth++
      if (')]}'.includes(statement[k])) depth--
      if (!depth && statement[k] === ':') {
        colon = k
        break
      }
    }
    if (colon < 0 || /\banswer\b/.test(statement)) {
      reject('not_a_header')
      continue
    }
    const binders = statement.slice(0, colon).trim(),
      body = statement.slice(colon + 1).trim()
    const first = '(n : ℕ)'
    const induction =
      stratum === 'induction'
        ? binders.startsWith(first)
          ? quantify(binders.slice(first.length).trim(), body)
          : null
        : null
    if (stratum === 'induction' && !induction) {
      reject('not_nat_first')
      continue
    }
    const proposition = quantify(binders, body)
    rows.push({
      id,
      split,
      stratum,
      tier:
        stratum === 'proofnet'
          ? 'undergraduate'
          : stratum === 'putnam'
            ? 'advanced'
            : tiers[stratum],
      family: family(id),
      line: i + 1,
      sourceHash: sha(header),
      statement,
      statementHash: sha(proposition),
      proposition,
      shape: shape(proposition),
      induction,
    })
  }
  return { rows, total: names.size, excluded }
}
export type Task = {
  id: string
  // When present, preserve the exact sequence of upstream namespace opens.
  opens?: string[]
  split: Partition
  stratum: Stratum | 'putnam' | 'proofnet'
  tier: string
  family: string
  line: number
  sourceHash: string
  statement: string
  statementHash: string
  proposition: string
  shape: string
  induction: string | null
}

function ordered(tasks: Task[], salt: string) {
  const score = (t: Task) => sha(seed + '|' + salt + '|' + t.split + '|' + t.id)
  return [...tasks].sort((a, b) => (score(a) < score(b) ? -1 : score(a) > score(b) ? 1 : 0))
}

export function panel(data = sources()) {
  const pool = { Valid: extract(data.Valid, 'Valid'), Test: extract(data.Test, 'Test') }
  const chosen: Task[] = []
  // Scarce categories first. Reserve the upstream test set before selecting
  // compatible development items. No scores or checker outcomes are inputs.
  for (const stratum of [...strata].reverse()) {
    for (const split of ['Test', 'Valid'] as const) {
      let n = 0
      for (const t of ordered(
        pool[split].rows.filter((r) => r.stratum === stratum),
        'selection',
      )) {
        if (chosen.some((other) => conflict(t, other))) continue
        chosen.push(t)
        if (++n === counts[split]) break
      }
      if (n !== counts[split])
        throw Error(
          'Insufficient independent candidates for ' + stratum + ' ' + split + ' (' + n + ')',
        )
    }
  }
  const records = chosen.map(
    ({ id, split, stratum, tier, family, line, sourceHash, statementHash, induction }) => ({
      id,
      split,
      stratum,
      tier,
      family,
      line,
      sourceHash,
      statementHash,
      staged: !!induction,
    }),
  )
  const splitDigest = (split: Partition) => hash(records.filter((r) => r.split === split))
  const summary = {
    schema: 1,
    repo,
    pin,
    files,
    seed,
    versions,
    totals: { Valid: pool.Valid.total, Test: pool.Test.total },
    exclusions: { Valid: pool.Valid.excluded, Test: pool.Test.excluded },
    counts,
    strata,
    tiers,
    size: chosen.length,
    staged: chosen.filter((t) => t.induction).length,
    development: splitDigest('Valid'),
    holdout: splitDigest('Test'),
  }
  const seal = { ...summary, digest: hash(summary) }
  return { chosen, records, seal }
}

export function lockedPanel() {
  const current = panel()
  assert.deepEqual(
    current.seal,
    JSON.parse(readFileSync(new URL('./panel.lock.json', import.meta.url), 'utf8')),
    'Panel commitment mismatch',
  )
  return current
}
