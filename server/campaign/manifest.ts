import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Problem } from '../../shared.ts'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'
import { loadSnapshot } from '../official.ts'
import { features, groups, split } from '../forecast/targets.ts'
import { model } from '../../benchmarks/minif2f/threads.ts'

export const seed = 'proofswarm-c1-01'
export const id = 'first'
export const caps = { calls: 6, tokens: 120000, seconds: 1200 }
export const reserve = 20000
export const hash = (x: unknown) => sha(JSON.stringify(x))
export type Offer = {
  problem: Problem
  split: 'development' | 'holdout' | 'exposed' | 'unknown'
  prefix: string
  placeholder?: boolean
}
export type Candidate = {
  id: string
  family: string
  statement: string
  module: string
  cohort: string
  statementHash: string
  split: boolean
  priority: string
  definitions?: string
}
export const noAnswer =
  /\b(?:answer|sorry|admit|axiom|by|import|example|lemma|proof|solution|private|unsafe|run_tac)\b|--|\/-|#[a-z]|[\x00-\x08]/i

// Never retain rejected text, arbitrary metadata or unreviewed source prefixes.
export function rank(pool: Offer[]) {
  const sorted = [...pool].sort((a, b) => a.problem.id.localeCompare(b.problem.id, 'en'))
  const families = groups(sorted.map((x) => x.problem))
  const blocked = new Set(
    sorted
      .filter((x) => x.split !== 'development' || x.problem.official?.reference)
      .map((x) => families.get(x.problem.id)!),
  )
  const excluded: Record<string, string> = {}
  const seen = new Set<string>()
  const candidates: Candidate[] = []
  for (const { problem: t, split: partition, prefix, placeholder } of sorted) {
    const m = t.official
    const f = features(t)
    const family = families.get(t.id)!
    const reason = m?.reference
      ? 'reference'
      : placeholder
        ? 'placeholder'
        : partition !== 'development'
          ? partition
          : blocked.has(family)
            ? 'related_exposure'
            : !['Known', 'Warmup'].includes(t.field)
              ? 'cohort'
              : !m ||
                  !/^FormalConjectures\.[\p{L}0-9_.«»']+$/u.test(m.module) ||
                  Object.entries(versions).some(([k, v]) => m[k as keyof typeof m] !== v)
                ? 'import'
                : prefix ||
                    !/^theorem\s+\S+\s*:/u.test(t.goal) ||
                    t.goal.length > 800 ||
                    noAnswer.test(t.goal)
                  ? 'unreviewed_context'
                  : seen.has(f.statementHash)
                    ? 'duplicate'
                    : null
    if (reason || !m) {
      excluded[t.id] = reason ?? 'import'
      continue
    }
    seen.add(f.statementHash)
    candidates.push({
      id: t.id,
      family,
      statement: t.goal,
      module: m.module,
      statementHash: f.statementHash,
      cohort: t.field,
      split: f.splittable,
      priority: sha(seed + '|' + family + '|' + f.statementHash),
    })
  }
  candidates.sort(
    (a, b) => Number(b.split) - Number(a.split) || a.priority.localeCompare(b.priority, 'en'),
  )
  return { offered: sorted.length, candidates, excluded }
}

export function inventory() {
  assertPinned()
  const problems = [...loadSnapshot().values()]
  assert(problems.length > 2, 'Pinned catalogue unavailable')
  const prior = new Set<string>()
  const add = (s: string) => {
    if (problems.some((t) => t.id === s)) prior.add(s)
  }
  const path = '.data/forecast/baseline/inventory.final.json'
  if (existsSync(path)) {
    const history = z
      .object({ rows: z.array(z.object({ target: z.string() })) })
      .parse(JSON.parse(readFileSync(path, 'utf8')))
    const hashes = new Set(history.rows.map((x) => x.target))
    for (const t of problems) if (hashes.has(features(t).statementHash)) prior.add(t.id)
    assert(
      [...hashes].every((h) => problems.some((t) => features(t).statementHash === h)),
      'Unreconciled prior exposure',
    )
  }
  // Read assignment identifiers only. Never pass a study row to prompt construction.
  for (const folder of ['.data/team', '.data/v0.4', '.data/forecast/profiles']) {
    if (!existsSync(folder)) continue
    for (const file of readdirSync(folder).filter((n) =>
      /(?:manifest|\.panel|\.split|\.training-binding|\.design)\.json$/.test(n),
    )) {
      const obj = JSON.parse(readFileSync(folder + '/' + file, 'utf8'))
      const visit = (v: unknown) => {
        if (typeof v === 'string') add(v)
        else if (Array.isArray(v)) v.forEach(visit)
        else if (v && typeof v === 'object') Object.values(v).forEach(visit)
      }
      visit(obj)
    }
  }
  if (existsSync('.data/research.sqlite')) {
    const db = new DatabaseSync('.data/research.sqlite', { readOnly: true })
    try {
      for (const row of db
        .prepare("SELECT DISTINCT json_extract(snapshot,'$.problem') AS name FROM runs")
        .all())
        add(String(row.name))
    } finally {
      db.close()
    }
  }
  const assignments = split(problems, seed, prior)
  return rank(
    problems.map((problem, i) => ({
      problem,
      prefix: '',
      split: prior.has(problem.id) ? 'exposed' : assignments[i].split,
    })),
  )
}

const text = z.string().min(1)
const env = z.object({ revision: text, cli: text, model: text, image: text }).strict()
const contract = z
  .object({
    schema: z.literal(1),
    id: z.literal('first'),
    seed: z.literal(seed),
    effort: z.literal('medium'),
    policy: z.literal('direct-plus-helpers-v1'),
    writers: z.literal(3),
    verifiers: z.literal(1),
    caps: z
      .object({ calls: z.literal(6), tokens: z.literal(120000), seconds: z.literal(1200) })
      .strict(),
    reserveTokens: z.literal(20000),
    pins: z
      .object({
        checker: z.literal(versions.checker),
        toolchain: z.literal(versions.toolchain),
        mathlib: z.literal(versions.mathlib),
        formalConjectures: z.literal(versions.formalConjectures),
      })
      .strict(),
    environment: env,
    policyHash: text,
    promptHash: text,
    inventoryHash: text,
    offered: z.int().nonnegative(),
    eligible: z.int().nonnegative(),
    exclusions: z.record(text, z.int().nonnegative()),
    candidates: z
      .array(
        z
          .object({
            id: text,
            family: text,
            statement: text,
            module: text,
            cohort: text,
            statementHash: text,
            split: z.boolean(),
            priority: text,
          })
          .strict(),
      )
      .max(3),
  })
  .strict()
export type Manifest = z.infer<typeof contract> & { digest: string }
export function seal(pool: ReturnType<typeof rank>, environment: z.infer<typeof env>): Manifest {
  const exclusions: Record<string, number> = {}
  for (const reason of Object.values(pool.excluded))
    exclusions[reason] = (exclusions[reason] ?? 0) + 1
  const families = new Set<string>()
  const candidates = pool.candidates
    .filter((x) => !families.has(x.family) && families.add(x.family))
    .slice(0, 3)
  const base = contract.parse({
    schema: 1,
    id,
    seed,
    effort: 'medium',
    policy: 'direct-plus-helpers-v1',
    writers: 3,
    verifiers: 1,
    caps,
    reserveTokens: reserve,
    pins: versions,
    environment,
    policyHash: hash(
      [
        'server/campaign/manifest.ts',
        'server/campaign/controller.ts',
        'server/campaign/decide.ts',
        'server/campaign/official.ts',
        'server/campaign/live.ts',
        'benchmarks/minif2f/threads.ts',
        'server/mathlib.ts',
        'server/lemmas.ts',
        'verifier/official/helper.sh',
      ].map((file) => sha(readFileSync(file, 'utf8'))),
    ),
    promptHash: hash(
      ['server/attempt.ts', 'server/campaign/decide.ts', 'server/proofs.ts'].map((file) =>
        sha(readFileSync(file, 'utf8')),
      ),
    ),
    inventoryHash: hash(pool),
    offered: pool.offered,
    eligible: pool.candidates.length,
    exclusions,
    candidates,
  })
  return { ...base, digest: hash(base) }
}
export function validate(input: Manifest) {
  const { digest, ...base } = input
  const plan = contract.parse(base)
  assert.equal(hash(plan), digest, 'Campaign seal changed')
  assert.equal(
    new Set(plan.candidates.map((x) => x.family)).size,
    plan.candidates.length,
    'Duplicate family',
  )
  assert.equal(
    new Set(plan.candidates.map((x) => x.statementHash)).size,
    plan.candidates.length,
    'Repeated statement',
  )
}
function fingerprint(bin: string, args: string[]) {
  try {
    return (
      execFileSync(bin, args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 10000,
      }).trim() || 'unavailable'
    )
  } catch {
    return 'unavailable'
  }
}
export function environment() {
  return {
    revision: fingerprint('git', ['rev-parse', 'HEAD']),
    cli: fingerprint('codex', ['--version']),
    model,
    image: fingerprint('docker', [
      'image',
      'inspect',
      'proofswarm-mathlib:4.33.1',
      '--format',
      '{{.Id}}',
    ]),
  }
}
export function preview() {
  return seal(inventory(), environment())
}
