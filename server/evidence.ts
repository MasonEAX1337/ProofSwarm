import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import type { Problem } from '../shared.ts'
import { inspectOfficial } from './mathlib.ts'
import { versions } from '../verifier/official/pins.ts'
import { replayCode } from './official.ts'

const record = z.object({
  run: z.string().regex(/^\d+$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  receipts: z.array(z.object({ sha256: z.string(), verdict: z.unknown() }).passthrough()),
})

// A CI result can only describe the exact reviewed source and dependency set.
export function matchRecord(t: Problem, code: string, value: unknown) {
  const data = record.safeParse(value)
  if (!data.success) return
  const { run, commit, receipts } = data.data
  for (const item of receipts) {
    if (Object.entries(versions).some(([k, v]) => item[k] !== v)) continue
    try {
      const result = inspectOfficial(t, code, 0, item.verdict)
      if (result.receipt?.sha256 === item.sha256) return { run, commit, ...result.receipt }
    } catch {
      continue
    }
  }
}
export function reference(t: Problem) {
  const code = replayCode(t.id)
  const path = 'benchmarks/mathlib.json'
  return {
    code,
    evidence: existsSync(path)
      ? matchRecord(t, code, JSON.parse(readFileSync(path, 'utf8')))
      : undefined,
  }
}
