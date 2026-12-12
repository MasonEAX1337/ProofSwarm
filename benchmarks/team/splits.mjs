// Ask Lean to match both proposed types to the exact target, leaving the
// subgoals unsolved. No model, proof search or accepted-result credit.
import assert from 'node:assert/strict'
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { shortlist } from './selection.ts'
import { remainingCandidates } from '../study/plan.mjs'
import { image } from '../study/controls.mjs'
import { splitGoal } from '../../server/decomposition.ts'
import { createRun } from '../../server/runner.ts'
import { generatedSource } from '../../server/proofs.ts'
import { checkMathlib } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'

const dir = resolve(import.meta.dirname, '../../.data/team')
const file = resolve(dir, 'splits.jsonl')
const candidates = shortlist(remainingCandidates())
const frozen = sha(readFileSync(resolve(dir, 'candidates.json')))
assert.equal(frozen, sha(JSON.stringify(candidates, null, 2) + '\n'))
const prior = existsSync(file)
  ? readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
  : []
const docker = image()
const splits = candidates.scheduling.filter((x) => x.simpleSplit)
assert.ok(splits.length)
for (const { item, packet } of splits) {
  const r = createRun({
    problem: item.id,
    engine: 'proof',
    agents: 1,
    policy: 'single',
    minutes: 5,
    budget: 1,
  })
  const { graph } = splitGoal(r.target, 5, packet.definitions)
  const tactic = 'refine ⟨' + graph.steps.map((n) => '(?_ : ' + n.statement + ')').join(', ') + '⟩'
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
  const valid = (e) =>
    e.ok === false &&
    (e.log.match(/: error:/g) ?? []).length === 1 &&
    e.log.includes('error: unsolved goals') &&
    (e.log.match(/^⊢ /gm) ?? []).length === 2
  if (!valid(prior.findLast(matches) ?? {})) {
    assert.equal(process.argv[2], '--run', 'Missing split control for ' + item.id)
    assert.equal(image(), docker)
    const result = await checkMathlib(r.target, code, 300000)
    const record = { problem: item.id, frozen, docker, source, graph, ...result }
    appendFileSync(file, JSON.stringify(record) + '\n', { mode: 0o600, flush: true })
    assert.ok(valid(record), result.log)
  }
  console.log('Two open subgoals', item.id)
}
assert.equal(image(), docker)
