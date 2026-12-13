import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { budgetForFloor, assessForecast, forecastRowSchema, type ForecastRow } from './models.ts'
import type { Control } from './guard.ts'
import { normalizedDiagnostic, type Feedback } from './policy.ts'
import { features } from './targets.ts'
import type { Problem } from '../../shared.ts'
import { z } from 'zod'

// Explicit immutable profiles only. Never transfer across solver or hardware revisions.
const snapshot = z
  .object({
    schema: z.literal(1),
    provenance: z.literal('reviewed'),
    expires: z.int().positive(),
    rows: z.array(forecastRowSchema),
  })
  .strict()
const profiles = new Map<string, z.infer<typeof snapshot>>()
export function loadProfile(digest: string | null | undefined) {
  if (!digest) return { rows: [] as ForecastRow[], reason: 'no_reviewed_profile', expires: null }
  try {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw Error()
    if (!profiles.has(digest)) {
      const bytes = readFileSync(resolve('.data/forecast/profiles', digest + '.json'))
      if (sha(bytes) !== digest) throw Error()
      profiles.set(digest, snapshot.parse(JSON.parse(bytes.toString())))
    }
    const p = profiles.get(digest)!
    if (p.expires < Date.now()) throw Error()
    return { rows: p.rows, reason: null, expires: p.expires }
  } catch {
    return { rows: [] as ForecastRow[], reason: 'invalid_or_expired_profile', expires: null }
  }
}
export function scopeFor(c: Control) {
  const { target, ...solver } = c.context
  return sha(JSON.stringify({ ...solver, mode: c.mode, featureSchema: 1 }))
}
export function forecastAt(
  p: Problem,
  c: Control,
  feedback: Feedback[],
  seconds: number,
  tokens: number,
  horizon = c.runCaps.calls,
) {
  const { rows, reason, expires } = loadProfile(c.profile)
  const f = features(p)
  const query = {
    scope: scopeFor(c),
    cohort: p.official ? p.field : 'development',
    horizon,
    boundary: feedback.length,
    features: [
      ...f.vector,
      ...(feedback.length
        ? [
            seconds,
            tokens,
            feedback.filter((x) => x.success).length,
            new Set(feedback.map((x) => normalizedDiagnostic(x.diagnostic))).size,
            Number(/unsolved goals/.test(feedback.at(-1)?.diagnostic ?? '')),
          ]
        : []),
    ],
    difficulty: null,
    costStratum: f.statementChars < 150 ? 'short' : 'long',
  }
  const assess = (pool: ForecastRow[]) => assessForecast(pool, query)
  let forecast: ReturnType<typeof assess>
  try {
    forecast = assess(rows)
  } catch {
    forecast = assess([])
    forecast.reasons.push('profile_conflict')
  }
  if (reason) forecast.reasons.push(reason)
  return {
    ...forecast,
    profile: c.profile,
    expires,
    features: query.features,
    asOf: feedback.length,
  }
}

export function reachable(budget: number, agents: number, boundary = 0) {
  return [...new Set([1, 3, 6, budget])]
    .filter((h) => h > boundary && h <= budget && (h === budget || h % agents === 0))
    .sort((a, b) => a - b)
}

export function previewCurve(target: Problem, c: Control, floor = 0.5) {
  const forecasts = reachable(c.runCaps.calls, c.context.agents).map((h) =>
    forecastAt(target, c, [], 0, 0, h),
  )
  return { floor, forecasts, minimum: budgetForFloor(forecasts, floor) }
}
