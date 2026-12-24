import { z } from 'zod'

const job = z.strictObject({
  mode: z.enum(['explore', 'repair', 'challenge', 'decompose', 'lemma', 'integrate']),
  sources: z.array(z.string()),
  obligation: z.string(),
  brief: z.string(),
})
export const direction = z.strictObject({
  reason: z.string(),
  jobs: z.array(job),
  lastCall: z.enum(['none', 'repair1', 'repair2', 'repair3']),
})
export const research = z.strictObject({
  proof: z.string(),
  facts: z.array(z.string()),
  finding: z.string(),
})
export const investigation = research.extend({
  action: z.enum(['program', 'proof', 'decompose', 'lemma', 'delegate', 'stop']),
  program: z.string(),
  jobs: z.array(job),
  obligation: z.string(),
})
export const peer = research.extend({
  action: z.enum(['note', 'program', 'proof', 'decompose', 'lemma', 'read', 'stop']),
  program: z.string(),
  obligation: z.string(),
  uses: z.array(z.string()),
})
export type Peer = z.infer<typeof peer>
export type Investigation = z.infer<typeof investigation>
export type Job = z.infer<typeof job>
export type Format = 'director' | 'researcher' | 'investigator' | 'peer'
export function schema(format: Format) {
  const out = z.toJSONSchema(
    format === 'peer'
      ? peer
      : format === 'investigator'
        ? investigation
        : format === 'director'
          ? direction
          : research,
  )
  delete out.$schema
  return out as {
    type: string
    properties: Record<string, any>
    required: string[]
    additionalProperties: false
  }
}
