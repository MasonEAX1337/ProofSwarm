import { z } from 'zod'
import { validate, type Manifest } from './manifest.ts'
export function authorization(input: unknown, plan: Manifest) {
  validate(plan)
  return z
    .object({
      digest: z.literal(plan.digest),
      key: z.literal('first'),
      live: z.literal(true),
      acceptReportedMetering: z.literal(true),
    })
    .strict()
    .parse(input)
}
