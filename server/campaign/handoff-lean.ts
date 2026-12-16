import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { globSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { inputs } from '../../benchmarks/minif2f/phase13.ts'
import { putnamOriginal } from '../../benchmarks/minif2f/escalation-panel.ts'
import { inspect } from '../../benchmarks/minif2f/verify.ts'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../mathlib.ts'
import { read } from './store.ts'
import { hash } from './manifest.ts'
import { render } from './capability.ts'
import { check, controls, policy } from './capability-lean.ts'
import { lostDependency } from './challenge.ts'
import {
  handoffKey,
  budget,
  prerequisite,
  symbol,
  declaration,
  type Assignment,
} from './handoff.ts'

function prior(phase: 6 | 13) {
  const saved = read('.data/phase' + phase + '/result.json')
  const text = execFileSync(
    process.execPath,
    ['benchmarks/minif2f/phase' + phase + '.ts', phase === 6 ? 'inspect' : 'audit'],
    { encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 },
  )
  assert.deepEqual(JSON.parse(text), saved)
  return saved
}

// Track earlier exposures without treating duplicate snapshots as extra attempts.
function exposures(id: string, target: string, family: string) {
  const matched = []
  for (const file of globSync('.data/**/*.sqlite').sort()) {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      if (
        !db
          .prepare('pragma table_info(events)')
          .all()
          .some((x) => x.name === 'body')
      )
        continue
      const rows = db
        .prepare(
          'select campaign from events where campaign<>? and (instr(body,?) or instr(body,?) or instr(body,?))',
        )
        .all(handoffKey, id, target, sha(family))
      if (rows.length)
        matched.push([file, rows.length, [...new Set(rows.map((x) => x.campaign))].sort()])
    } finally {
      db.close()
    }
  }
  const saved = read('.data/campaigns/challenge-01/offline/exposures.json')
  assert.equal(saved.needle, target)
  assert.deepEqual(matched, saved.matches, 'Exposure changed')
  return matched
}

export function history() {
  const earlier = prior(6),
    recent = prior(13)
  const pair = recent.pairs[0]
  const { cases } = inputs()
  const c = cases.find((x) => x.task.statementHash === pair.target)!
  const { task: target, gap, proof } = c
  assert(
    target.id === 'putnam_1978_a5' &&
      target.split === 'Valid' &&
      target.stratum === 'putnam' &&
      pair.phase === 6,
  )
  assert.equal(
    target.statementHash,
    'a4e76b0efb65146079b7df47f4412cb88f82837ee82fd06cbc25f20b80786aeb',
  )
  assert.equal(pair.family, sha(target.family))
  const row = earlier.rows.find((x: { target: string }) => x.target === pair.target)
  const outcomes = [
    row.first,
    row.original,
    row.second,
    row.third.medium,
    row.third.xhigh,
    pair.results.whole,
    pair.results.targeted,
  ]
  assert(outcomes.every((x) => x.status === 'rejected'))
  assert.equal(gap.source, sha(render(target, proof)))
  assert.equal(gap.source, c.source)
  assert.equal(sha(gap.goal), '124389b30ca95fd3cc87d0dd595ba9879c5a1beeefd5174dded2ecfe024e4ab0')
  const { source: _, ...upstream } = putnamOriginal(target, proof)
  const seen = exposures(target.id, target.statementHash, target.family)
  return {
    target,
    fact: gap.goal,
    history: hash([earlier.tip, recent.tip, upstream, gap, seen]),
    c,
  }
}
export function prepareHandoff() {
  const { c, ...selection } = history()
  const p = {
    ...selection,
    caps: budget,
    ...policy([
      'server/campaign/handoff.ts',
      'server/campaign/handoff-lean.ts',
      'benchmarks/campaign/handoff.ts',
      'server/campaign/challenge.ts',
      'benchmarks/minif2f/phase13.ts',
      'server/campaign/manifest.ts',
      'server/campaign/store.ts',
    ]),
  }
  return { p, c }
}

// Additional evidence only. Inspect the compiled theorem in an instrumented
// copy. A missing or ambiguous report cannot earn transfer credit.
export async function termUse(source: string) {
  const tail = '#print axioms candidate\n'
  assert(source.endsWith(tail))
  const code =
    source.slice(0, -tail.length) +
    [
      'run_cmd do',
      '  let some (.thmInfo info) := (← Lean.getEnv).find? `candidate | throwError "missing declaration"',
      '  if info.value.getUsedConstants.contains `' + symbol + ' then',
      '    Lean.logInfo "transfer present"',
      '  else',
      '    Lean.logInfo "transfer absent"',
      '',
    ].join('\n') +
    tail
  const raw = await contestWorker(code, 180000)
  const v = inspect(code, 'candidate', raw)
  assert(v.ok)
  const line = source.slice(0, -tail.length).split('\n').length
  const reports = raw.out
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
    .filter((x) => x.severity === 'information' && x.pos.line === line && x.pos.column === 0)
  assert(reports.length === 1 && ['transfer present', 'transfer absent'].includes(reports[0].data))
  return {
    source: sha(source),
    worker: raw.worker,
    receipt: v.receipt,
    used: reports[0].data === 'transfer present',
  }
}

export async function rehearse(input: ReturnType<typeof prepareHandoff>) {
  const { p, c } = input
  const plan = { ...p, controls: '' }
  const original = await controls(p.target)
  const helper = await controls(prerequisite(plan))
  const failed = await check(render(p.target, c.proof))
  assert(!failed.ok && failed.source === c.source && failed.log === c.log)
  const lines = c.proof.split('\n')
  const g = c.gap
  assert(lines[g.start] === g.head + ' by' && g.head === 'have ' + g.name + ' : ' + g.goal + ' :=')
  lines.splice(g.start, g.stop - g.start)
  const removed = render(p.target, lines.join('\n'))
  const conditional = removed
    .replace('def PSGoal : Prop := ', () => 'def PSGoal : Prop := (' + p.fact + ') → ')
    .replace('theorem candidate ', () => 'theorem candidate (' + g.name + ' : ' + p.fact + ') ')
  const implication = await check(conditional)
  const deletion = await check(removed)
  assert(implication.ok && lostDependency(g.name, deletion.ok, deletion.diagnostic ?? ''))
  const example = (body: string) =>
    'import Mathlib\ntheorem ' +
    symbol +
    ' : True := by trivial\ntheorem candidate : True := by ' +
    body +
    '\n#print axioms candidate\n'
  const positive = await termUse(example('exact ' + symbol))
  const negative = await termUse(example('exact True.intro'))
  assert(positive.used && !negative.used)
  return { calls: 0, original, helper, failed, implication, deletion, positive, negative }
}

export function upstreamSource(p: Assignment, helper: string, proof: string) {
  const { source, ...meta } = putnamOriginal(p.target, proof)
  const at = source.indexOf('/--')
  assert(at > 0 && source.slice(at).includes('theorem ' + p.target.id + '\n'))
  // Retain the pinned header, original name, documentation, binders and
  // submitted tactics. Use the same heartbeat limit as the search worker.
  return {
    code:
      source.slice(0, at) +
      'set_option maxHeartbeats 4000000\n' +
      declaration(p, helper) +
      '\n' +
      source.slice(at),
    meta,
  }
}
