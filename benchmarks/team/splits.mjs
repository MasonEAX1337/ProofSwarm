// Check both split types or the original unsolved goal for the remaining targets. No model, proof search or accepted-result credit.
import assert from 'node:assert/strict'
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { followUp, shortlist, validControl } from './selection.ts'
import { remainingCandidates } from '../study/plan.mjs'
import { image } from '../study/controls.mjs'
import { splitGoal } from '../../server/decomposition.ts'
import { createRun } from '../../server/runner.ts'
import { generatedSource } from '../../server/proofs.ts'
import { checkMathlib } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'

const dir = resolve(import.meta.dirname, '../../.data/team')
const args = process.argv.slice(2)
assert.ok(
  args.every((a) => ['--panel', '--run', '--next', '--follow-up'].includes(a)),
  'Unexpected argument',
)
assert.ok(!(args.includes('--run') && args.includes('--next')), 'Choose --run or --next')
const panel = args.includes('--panel')
const execute = args.includes('--run') || args.includes('--next')
const follow = args.includes('--follow-up')
assert.ok(!(follow && panel), 'The follow-up covers only new memory pairs')
const prefix = follow ? 'memory-02.' : ''
const logPath = (split) => resolve(dir, prefix + (split ? 'splits.jsonl' : 'controls.jsonl'))
const candidates = (follow ? followUp : shortlist)(remainingCandidates())
const frozen = sha(readFileSync(resolve(dir, prefix + 'candidates.json')))
assert.equal(frozen, sha(JSON.stringify(candidates, null, 2) + '\n'))
const records = (file) =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((s) => JSON.parse(s))
    : []
const prior = { split: records(logPath(true)), single: records(logPath(false)) }
const docker = image()
const splits = candidates.scheduling.filter((x) => x.simpleSplit)
assert.ok(follow || splits.length)
const targets = follow
  ? candidates.memory.flatMap((pair) => [pair.training, pair.evaluation])
  : panel
    ? [
        ...candidates.scheduling,
        ...candidates.memory.flatMap((pair) => [pair.training, pair.evaluation]),
      ]
    : splits
let count = 0
let ran = false
for (const { item, packet, simpleSplit } of targets) {
  const file = logPath(simpleSplit)
  const r = createRun({
    problem: item.id,
    engine: 'proof',
    agents: 1,
    policy: 'single',
    minutes: 5,
    budget: 1,
  })
  const graph = simpleSplit ? splitGoal(r.target, 5, packet.definitions).graph : undefined
  const tactic = graph
    ? 'refine ⟨' + graph.steps.map((n) => '(?_ : ' + n.statement + ')').join(', ') + '⟩'
    : 'skip'
  const code = generatedSource(r, {
    stage: 'goal',
    index: 1,
    branch: 0,
    state: 'active',
    started: 0,
    tactic,
  })
  const source = sha(code)
  const matches = (e) =>
    e.source === source && e.problem === item.id && e.frozen === frozen && e.docker === docker
  const valid = (e) => validControl(e, graph)
  if (!valid((graph ? prior.split : prior.single).findLast(matches))) {
    if (args.includes('--next') && ran) continue
    assert.ok(execute, 'Missing Lean control for ' + item.id)
    assert.equal(image(), docker)
    const started = Date.now()
    const result = await checkMathlib(r.target, code, 300000)
    assert.equal(image(), docker)
    const record = {
      problem: item.id,
      frozen,
      docker,
      source,
      graph,
      started,
      ended: Date.now(),
      ...result,
    }
    appendFileSync(file, JSON.stringify(record) + '\n', { mode: 0o600, flush: true })
    assert.ok(valid(record), result.log)
    console.log('Checked', item.id)
    count++
    ran = true
  } else count++
}
assert.equal(image(), docker)
console.log('Checked controls', count, 'of', targets.length)
