import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkMathlib } from '../../server/mathlib.ts'
import { official, replayCode } from '../../server/official.ts'
import { root } from './pins.ts'

const results = resolve(root, 'results')
mkdirSync(results, { recursive: true })
for (const problem of official) {
  const code = replayCode(problem.id)
  const result = await checkMathlib(problem, code, 600000)
  console.log(problem.id, result.log)
  if (!result.ok) process.exitCode = 1
  else
    writeFileSync(
      resolve(results, problem.id + '.json'),
      JSON.stringify(result.receipt, null, 2) + '\n',
    )
}
const warmup = official[1]
const incomplete = replayCode(warmup.id).split(' := by\n')[0] + ' := by\n  skip\n'
const negative = await checkMathlib(warmup, incomplete, 300000)
console.log('Negative control', negative.log)
if (negative.ok || !negative.log.includes('unsolved goals'))
  throw Error('Expected an unsolved Lean goal.')
