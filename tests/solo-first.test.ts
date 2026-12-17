import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha } from '../verifier/official/pins.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash } from '../server/campaign/manifest.ts'
import { direct, type Target } from '../server/campaign/assembly.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { repairCandidate, route, soloFirst, repairReserve } from '../server/campaign/solo-first.ts'

const t: Target = { ...soloFirst.target, family: 'sample' }
const names = ['Insert.insert', 'Nat.mul_comm', 'Nat.notMem_empty', 'Sup.sup']
const issue = (name: string, line = 5, col = 8) =>
  'does not compile\nOMASubmission_7.lean:' +
  line +
  ':' +
  col +
  ': error: Unknown constant `' +
  name +
  '`'
const missing = 'exact Finset.insert a b'
const src = direct(t, missing)
const plan: Plan = {
  study: soloFirst.key,
  feedback: 'solo-first',
  targets: [t],
  policy: 'synthetic',
  controls: 'fixture',
  environment: { model, revision: 'test', image: 'test', cli: 'test' },
  index: hash(names),
}
test('one located name in the tactic can change, including projections and unambiguous spelling', () => {
  const fix = repairCandidate(t, src, issue('Finset.insert'), names)
  assert.equal(fix?.code, direct(t, 'exact Insert.insert a b'))
  assert.equal(
    repairCandidate(t, direct(t, 'exact Nat.mul_com'), issue('Nat.mul_com'), names)?.code,
    direct(t, 'exact Nat.mul_comm'),
  )
  assert.equal(
    repairCandidate(t, direct(t, 'exact Nat.not_mem_empty'), issue('Nat.not_mem_empty'), names)
      ?.code,
    direct(t, 'exact Nat.notMem_empty'),
  )
  const other = direct(t, 'have α := Finset.insert a b\nexact α')
  assert.equal(
    repairCandidate(t, other, issue('Finset.insert', 5, 12), names)?.code,
    other.replace('Finset.insert', 'Insert.insert'),
  )
  for (const msg of [
    issue('Finset.insert', 5, 9),
    issue('Finset.insert', 4),
    issue('Finset.insert') + '\nOMASubmission_7.lean:6:3: error: Unknown identifier `x`',
    issue('Finset.insert') + ' '.repeat(6000),
    'bad',
  ])
    assert.equal(repairCandidate(t, src, msg, names), null)
  assert(!repairCandidate(t, src, issue('Finset.insert'), []))
  assert(!repairCandidate(t, src + 'exact x\n', issue('Finset.insert'), names))
  assert(!repairCandidate(t, direct(t, missing + ' Finset.insert'), issue('Finset.insert'), names))
  assert(
    !repairCandidate(t, direct(t, 'exact Nat.mul_com'), issue('Nat.mul_com'), [
      ...names,
      'Nat.mul_cos',
    ]),
  )
  assert(!repairCandidate(t, direct(t, 'exact Nat.mul_com'), issue('Nat.mul_com'), ['Nat.sorry']))
  assert(
    !repairCandidate(t, src.replace('OMA.solution', 'OMA.changed'), issue('Finset.insert'), names),
  )
})
test('routing needs persistent, measured failure and a funded handoff', () => {
  const available = { calls: 9, tokens: 240000, seconds: 5800 }
  const tried = [
    { source: 'a', errors: 4 },
    { source: 'b', errors: 4 },
  ]
  assert.equal(route(tried, available), 'split')
  assert.equal(route([tried[0], { source: 'b', errors: 2 }], available), 'improving')
  assert.equal(route([tried[0], { source: 'b' }], available), 'unmeasured')
  assert.equal(route([tried[0], tried[0]], available), 'duplicate')
  for (const low of [{ calls: 2 }, { tokens: 194999 }, { seconds: 5199 }])
    assert.equal(route(tried, { ...available, ...low }), 'reserve')
  assert.equal(repairReserve(1), 3000)
  assert.equal(repairReserve(2), 4820)
})
async function fixture(mode: string) {
  const db = new BudgetLedger(':memory:')
  let n = 0
  const prompts = new Map<string, string[]>()
  const io: IO = {
    async write(session, prompt, reset) {
      const hist = prompts.get(session) ?? []
      assert.equal(reset, !hist.length)
      hist.push(prompt)
      prompts.set(session, hist)
      const role = session.split('/').at(-1)
      const seeking = prompt.includes('Plan a useful reduction')
      const planner = role === 'planner'
      const multiple = mode === 'partial'
      const late = mode === 'late'
      const proof =
        mode === 'repair' || mode === 'delete' || (mode === 'miss' && reset)
          ? missing
          : seeking
            ? multiple
              ? 'exact ⟨psFact1, psFact2⟩'
              : 'exact psFact1'
            : (planner && mode !== 'miss' && hist.length < (late ? 5 : 3)) || role === 'lemma1'
              ? 'exact fail' + hist.length
              : 'rfl'
      return {
        proof,
        ...(seeking ? { facts: multiple ? ['2 + 2 = 4', '3 + 3 = 6'] : ['2 + 2 = 4'] } : {}),
        turn: String(++n),
        thread: session,
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        usage: {
          inputTokens: 1000,
          cachedInputTokens: 5,
          outputTokens: 400,
          reasoningOutputTokens: 300,
          totalTokens: 1400,
        },
      }
    },
    async check(q) {
      const bad = q.code.includes(missing)
      const cut = ['psFact1', 'psFact2'].find(
        (s) =>
          q.code.includes(s) &&
          !q.code.includes('theorem ' + s + ' ') &&
          !q.code.includes('(' + s + ' :'),
      )
      const invalid =
        q.code.includes('exact fail') || (mode === 'miss' && q.code.includes('Insert.insert'))
      const blank = q.code.includes('  skip\n')
      const ok = !(bad || invalid || cut || (blank && mode !== 'delete'))
      return {
        ok,
        source: sha(q.code),
        worker: String(++n),
        log: bad
          ? issue('Finset.insert')
          : invalid
            ? 'does not compile' +
              '\nOMASubmission_5.lean:5:8: error: unsolved goals'.repeat(
                mode === 'late' ? Math.max(1, 4 - Number(q.code.match(/fail(\d)/)?.[1])) : 1,
              )
            : cut
              ? 'Unknown identifier `' + cut + '`'
              : ok
                ? 'passed'
                : 'unsolved goals',
        ...(q.kind === 'term' ? { used: true } : {}),
      }
    },
  }
  try {
    const result = await ladder(db, plan, io, names)
    assert.deepEqual(await replayLedger(db, soloFirst.key, names), result)
    await assert.rejects(replayLedger(db, soloFirst.key, ['Other.name']))
    await assert.rejects(ladder(db, plan, io, names))
    return { rows: db.events(soloFirst.key), result, prompts }
  } finally {
    db.close()
  }
}
test('all arms use checked mechanical repair before buying more inference', async () => {
  const { rows, result, prompts } = await fixture('repair')
  assert.equal(result.status, 'complete')
  assert.equal(result.calls, 4)
  assert.equal(result.tokens, 5600)
  assert(
    result.runs.every((r) => r.solved && r.winner === sha(direct(t, 'exact Insert.insert a b'))),
  )
  assert.equal(rows.filter((x) => x.kind === 'decision' && x.detail.repair).length, 4)
  assert(
    [...prompts.values()].every(
      (ps) => ps.length === 1 && !ps[0].includes('Plan a useful reduction'),
    ),
  )
  assert.equal((await fixture('delete')).result.reason, 'blank_accepted')
})
test('a stalled solo thread becomes the planner and dispatches only after a checked split', async () => {
  const { rows, result, prompts } = await fixture('split')
  const team = result.runs.find((x) => x.arm === 'cooperative')!
  assert(team.solved && team.assembly && team.helpers === 1 && team.calls === 4)
  const thread = prompts.get(team.run + '/planner')!
  assert.equal(thread.length, 3)
  assert.equal(thread[0], prompts.get(t.id + '/solo/solo')![0])
  assert(
    !thread[1].includes('Plan a useful reduction') && thread[2].includes('Plan a useful reduction'),
  )
  assert(rows.some((x) => x.kind === 'decision' && x.detail.route === 'split'))
  assert.equal(result.runs.find((x) => x.arm === 'solo')!.calls, 1)
})

test('a plateau at call four can still fund one checked prerequisite within six calls', async () => {
  const four = [
    { source: 'a', errors: 10 },
    { source: 'b', errors: 5 },
    { source: 'c', errors: 3 },
    { source: 'd', errors: 3 },
  ]
  assert.equal(route(four, { calls: 2, tokens: 130000, seconds: 4440 }), 'split')
  assert.equal(route(four, { calls: 2, tokens: 129999, seconds: 4440 }), 'reserve')
  const { rows, result, prompts } = await fixture('late')
  const team = result.runs.find((x) => x.arm === 'cooperative')!
  assert(team.solved && team.assembly && team.calls === 6)
  assert.deepEqual(
    rows.flatMap((e) => (e.kind === 'decision' && e.detail.route ? [e.detail.route] : [])),
    ['improving', 'improving', 'split'],
  )
  assert(
    prompts
      .get(team.run + '/planner')!
      .at(-1)!
      .includes('exactly ONE'),
  )
})
test('a partial split at the checkpoint earns a single integration call, with no repeat grant', async () => {
  const { result, rows, prompts } = await fixture('partial')
  const team = result.runs.find((x) => x.arm === 'cooperative')!
  assert(team.helpers === 1 && team.calls === 7 && team.solved && !team.assembly)
  const attempts = prompts.get(team.run + '/planner')!
  assert(attempts.at(-1)!.includes('checked'))
  assert(rows.some((e) => e.kind === 'decision' && e.detail.checkpoint === 6))
})
test('a repair rejection returns control to the same writer without chaining edits', async () => {
  const { result, rows, prompts } = await fixture('miss')
  assert.equal(result.calls, 8)
  assert.equal(rows.filter((e) => e.kind === 'decision' && e.detail.repair).length, 4)
  for (const ps of prompts.values()) assert(ps[1].includes('rejected a mechanical edit'))
})
test('comparison separates proposals, verified automatic repairs and checked helpers', async () => {
  const { compareCheckpoint } = await import('../server/campaign/call-allocation.ts')
  const summary = (await fixture('repair')).rows
  const points = compareCheckpoint(summary)
  assert.equal(points.length, 3)
  assert(points.every((p) => 'routing' in p && p.routing?.wonByRepair))
  const partial = compareCheckpoint((await fixture('partial')).rows).find((p) =>
    p.run.endsWith('/cooperative'),
  )!
  assert(!partial.six.solved && partial.extraCalls === 1 && partial.final.solved)
  assert(
    'routing' in partial && partial.routing?.checkedHelpers === 1 && !partial.routing?.wonByRepair,
  )
})
test('two productive writers narrow to one if an extra repair check does not fit', async () => {
  const { allocate } = await import('../server/campaign/call-allocation.ts')
  const history = Array.from({ length: 6 }, (_, i) => ({
    role: i % 2 ? 'right' : 'left',
    source: String(i),
    tokens: 10000,
    errors: 10 - i,
  }))
  const args = {
    state: 'checked' as const,
    arm: 'independent' as const,
    history,
    elapsedMs: 2400000,
    extended: true,
  }
  assert.equal(allocate(args).roles.length, 2)
  assert.equal(allocate({ ...args, repairs: true }).roles.length, 1)
})
