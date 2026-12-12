import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { inputsFor } from './controls.mjs'
import { schedule, build, revisionSchema } from './execute.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { frozenPrompt, auditAccepted } from '../../server/study.ts'
import { generatedSource, repairParent } from '../../server/proofs.ts'
import { estimate } from './estimate.mjs'

const sum = (items, fn) => items.reduce((n, x) => n + fn(x), 0)
export function review(stage, raw) {
  const { read, manifest, instructions, fingerprint } = inputsFor(stage)
  const packets = JSON.parse(read('packets.json'))
  let previous = null
  const events = raw
    .trimEnd()
    .split('\n')
    .map((line) => {
      const event = JSON.parse(line)
      assert.equal(event.prev, previous)
      previous = sha(line)
      return event
    })
  let cursor = 0
  function next(type, run) {
    const e = events[cursor++]
    assert.equal(e?.type, type, 'Missing or reordered ' + type)
    if (run) assert.equal(e.run, run)
    return e
  }
  const header = next('start')
  assert.equal(header.stage, stage)
  assert.deepEqual(header.pins, manifest.pins)
  assert.equal(header.writer, manifest.writerSha256)
  assert.deepEqual(header.inputs, fingerprint())
  if (stage === 'revision') assert.equal(header.schema, sha(JSON.stringify(revisionSchema)))
  const runs = []
  const ids = new Set()
  let spent = 0,
    calls = 0
  for (const row of schedule(stage)) {
    const start = next('run')
    assert.deepEqual(start.row, row)
    const id = start.run
    assert.ok(id && !ids.has(id))
    ids.add(id)
    const r = build(row)
    let wave = 0,
      matched = false,
      solved = false
    const slots = []
    let end = start.started
    while (events[cursor]?.type === 'reserve') {
      assert.ok(!solved && slots.length < 6)
      const reservation = next('reserve', id)
      assert.equal(reservation.wave, ++wave)
      assert.equal(reservation.slots.length, r.agents)
      const batch = []
      for (const [branch, original] of reservation.slots.entries()) {
        const proposal = events[cursor]?.type === 'proposal' ? next('proposal', id) : null
        const event = next('slot', id)
        const a = event.slot
        assert.equal(event.wave, wave)
        assert.equal(event.model, header.approval.model)
        assert.equal(event.effort, header.approval.effort)
        assert.equal(a.index, slots.length + 1)
        assert.equal(a.branch, branch)
        assert.equal(a.stage, 'goal')
        assert.equal(a.revisionOf, repairParent(r, a)?.index)
        assert.deepEqual(
          a.history,
          r.attempts
            .filter((x) => row.policy === 'adaptive' || x.branch === branch)
            .map((x) => x.index),
        )
        assert.equal(a.inputHash, sha(frozenPrompt(r, a, packets[row.target], instructions)))
        assert.equal(original.inputHash, a.inputHash)
        assert.ok(
          a.modelStarted >= end && a.modelStarted <= a.modelEnded && a.modelEnded <= a.ended,
        )
        assert.ok(a.ended - start.started <= 3600000)
        assert.ok(a.tokens > 0 && a.output >= 0 && a.cached >= 0 && a.output + a.cached <= a.tokens)
        assert.ok(spent < header.approval.tokenLimit)
        assert.match(a.outputHash, /^[a-f0-9]{64}$/)
        spent += a.tokens
        calls++
        if (a.result === 'malformed') assert.ok(!a.code && !proposal && a.state === 'pruned')
        else {
          assert.equal(a.code, generatedSource(r, a))
          assert.equal(a.sourceHash, sha(a.code))
          assert.equal(proposal?.slot.code, a.code)
          assert.ok(a.checking >= a.modelEnded && a.ended >= a.checking)
          if (a.result === 'accepted') {
            assert.equal(a.state, 'verified')
            auditAccepted(r, a.code, a.receipt)
            solved = true
          } else assert.ok(a.result === 'rejected' && a.state === 'pruned' && a.log)
        }
        end = a.ended
        batch.push(a)
        slots.push(a)
      }
      r.attempts.push(...batch)
      if (solved && sum(slots, (a) => a.tokens) <= 50000) matched = true
    }
    const outcome = next('outcome', id)
    assert.equal(outcome.accepted, solved)
    assert.ok(!outcome.fault && (solved || slots.length === 6))
    for (const a of slots.filter((a) => a.result === 'accepted')) {
      const replay = next('replay', id)
      assert.ok(replay.ok && replay.index === a.index)
      auditAccepted(r, a.code, replay.receipt)
    }
    const sources = slots.map((a) => a.sourceHash).filter(Boolean)
    runs.push({
      target: row.target,
      repetition: +row.repetition,
      policy: row.policy,
      verified: solved,
      fault: false,
      matched,
      attempts: slots.length,
      duplicates: sources.length - new Set(sources).size,
      malformed: slots.filter((a) => a.result === 'malformed').length,
      rejected: slots.filter((a) => a.result === 'rejected').length,
      tokens: sum(slots, (a) => a.tokens),
      cached: sum(slots, (a) => a.cached),
      output: sum(slots, (a) => a.output),
      modelMs: sum(slots, (a) => a.modelEnded - a.modelStarted),
      checkerMs: sum(slots, (a) => (a.checking ? a.ended - a.checking : 0)),
      wallMs: outcome.ended - start.started,
    })
  }
  const finish = next('end')
  assert.equal(cursor, events.length)
  assert.equal(finish.allowance.spent, spent)
  assert.equal(finish.allowance.calls, calls)
  const totals = {}
  for (const policy of ['single', 'independent', 'adaptive']) {
    const group = runs.filter((r) => r.policy === policy)
    const total = Object.fromEntries(
      [
        'verified',
        'matched',
        'attempts',
        'duplicates',
        'malformed',
        'rejected',
        'tokens',
        'cached',
        'output',
        'modelMs',
        'checkerMs',
        'wallMs',
      ].map((key) => [key, sum(group, (r) => Number(r[key]))]),
    )
    totals[policy] = {
      ...total,
      runs: group.length,
      tokensPerVerified: total.verified ? total.tokens / total.verified : null,
    }
  }
  return {
    stage,
    journal: sha(raw),
    readyForReview: true,
    calls,
    spent,
    elapsedMs: finish.ended - header.started,
    totals,
    runs,
    analysis: stage === 'study' ? estimate(runs) : undefined,
    matchedAnalysis:
      stage === 'study' ? estimate(runs.map((r) => ({ ...r, verified: r.matched }))) : undefined,
  }
}
if (import.meta.main) {
  const stage = process.argv[2]
  const { read, path } = inputsFor(stage)
  const report = review(stage, read(stage + '.jsonl'))
  const body = JSON.stringify(report, null, 2) + '\n'
  writeFileSync(path(stage + '.report.json'), body, { flag: 'wx', mode: 0o600 })
  console.log(report.totals, sha(body))
}
