import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dir, targets, versions } from '../verifier/official/pins.ts'
import type { Problem } from '../shared.ts'

export const official: Problem[] = targets.map((t) => ({
  id: t.id,
  name: t.name,
  goal: t.goal,
  source: t.parent,
  field: t.id === t.parent ? 'Warmup' : 'Reduction',
  scope: t.scope,
  official: { module: t.module, target: t.target, path: t.path, ...versions },
}))

export function replayCode(id: string) {
  if (!targets.some((t) => t.id === id)) throw Error('No reference proof for this target.')
  return readFileSync(resolve(dir, 'proofs', id + '.lean'), 'utf8')
}
