import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { demoSolution, demoSource } from '../../demo.ts'
import { describe, parseTheorem } from '../../theorem.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { inspectHelper } from '../../server/lemmas.ts'
import { render } from '../../server/workspace/check.ts'
import { sha } from './pins.ts'

export const demo = parseTheorem(demoSource)
export const expected = render(demo.id, demoSolution)
export function compare(file: Buffer) {
  assert(
    file.equals(Buffer.from(expected)),
    'File differs from the pinned public demo. No code was run.',
  )
}
if (import.meta.main) {
  const file = readFileSync(
    process.argv[2] ?? new URL('../../docs/demo/rectangle_area.lean', import.meta.url),
  )
  compare(file)
  const raw = await contestWorker(expected, 240000)
  const audit = inspectHelper(expected, describe(demo.id).symbol, raw.code, raw.out)
  assert(audit.ok)
  console.log(audit.log, '\nFile SHA-256 ·', sha(file))
}
