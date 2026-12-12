// Opt-in. One exclusive journal per stage. A crash leaves a reservation for manual review.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { parseArgs } from 'node:util'
import { image, preflight } from './controls.mjs'
import { sha, assertPinned } from '../../verifier/official/pins.ts'
import { writer, requestJSON, signedIn } from '../../server/adapters.ts'
import { approvedInputs, schedule, build, checkerHash, limits, hash } from './protocol.mjs'
import { checkMathlib } from '../../server/mathlib.ts'
import { boundary, checkOom, checkRepair, remainingLimit } from './interruption.ts'
import { reviewCheckpoint, reviewInterrupted } from './report.mjs'
import { auditAccepted, studyRun } from '../../server/study.ts'

const command = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8' }).trim()

async function runStage(stage, options) {
  const afterKill = options['after-oom'] !== undefined
  const afterDiscard = options['after-discard'] !== undefined
  const repair = afterKill || afterDiscard
  assert.ok(
    [options.resume, options['after-oom'], options['after-discard']].filter((x) => x !== undefined)
      .length <= 1,
    'Choose one continuation',
  )
  assert.equal(
    afterKill,
    options.evidence !== undefined,
    'Docker evidence required only for a memory kill',
  )
  assert.equal(
    afterDiscard,
    options['remaining-tokens'] !== undefined,
    'Set a separate allowance for unmetered events',
  )
  const digest = options['after-oom'] ?? options['after-discard'] ?? options.resume
  const resume = digest === undefined ? undefined : hash.parse(digest)
  let decision
  const blocks =
    options.blocks === undefined ? 24 : z.coerce.number().int().min(1).max(24).parse(options.blocks)
  if (resume || options.blocks !== undefined)
    assert.equal(stage, 'study', 'Only complete comparison blocks can be checkpointed')
  const { read, path, manifest, instructions, fingerprint, approval, inputs, schema, writerHash } =
    approvedInputs(stage)
  const rows = schedule(stage)
  assert.equal(rows.length, stage === 'study' ? 72 : 3)
  const packets = JSON.parse(read('packets.json'))
  const docker = await preflight(false, stage)
  assert.ok(await signedIn(), 'ChatGPT login required')
  const paths = [
    'server',
    'shared.ts',
    'verifier/official',
    'benchmarks/study',
    'skills/proof-generation.md',
    'package-lock.json',
    'package.json',
  ]
  assert.equal(
    command('git', 'status', '--porcelain', '--', ...paths),
    '',
    'Commit runner changes first',
  )
  const revision = command('git', 'rev-parse', 'HEAD')
  const settings = { model: approval.model, effort: approval.effort }
  const allowance = { limit: approval.tokenLimit, maxCalls: rows.length * 6, spent: 0, calls: 0 }
  const guard = () => {
    assertPinned()
    assert.equal(command('codex', '--version'), approval.cli)
    assert.equal(image(), docker)
    assert.equal(sha(instructions ?? writer), writerHash)
    assert.deepEqual(JSON.parse(read(stage + '.approval.json')), approval)
    assert.deepEqual(fingerprint(), inputs)
  }
  guard()
  const log = path(stage + '.jsonl')
  let from = 0
  let prev = null
  if (resume) {
    const raw = readFileSync(log, 'utf8')
    const state = repair ? reviewInterrupted(raw) : reviewCheckpoint(raw)
    assert.equal(state.journal, resume, 'Checkpoint changed')
    assert.equal(state.docker, docker)
    // Permit unrelated commits between invocations, never a change to runner inputs.
    if (repair) {
      const changed = command(
        'git',
        'diff',
        '--name-only',
        '--no-renames',
        state.revision,
        revision,
        '--',
        ...paths,
      )
        .split('\n')
        .filter(Boolean)
      const runner = (ref) => command('git', 'show', ref + ':benchmarks/study/execute.mjs')
      checkRepair(changed, runner(state.revision), runner(revision))
      assert.equal(
        afterDiscard,
        state.details.kind === 'discarded-event',
        'Wrong interruption type',
      )
      const evidence = afterKill ? readFileSync(options.evidence, 'utf8') : undefined
      if (afterKill) checkOom(evidence, state.details)
      const remaining = afterDiscard ? Number(options['remaining-tokens']) : undefined
      if (afterDiscard)
        state.allowance.limit = remainingLimit(
          state.allowance.limit,
          state.allowance.spent,
          remaining,
        )
      const run = JSON.parse(raw.trimEnd().split('\n').at(-1)).run
      decision = {
        type: 'adjudication',
        decision: afterKill ? 'retain-checker-oom' : 'retain-unmetered-event',
        remaining,
        run,
        revision,
        journal: resume,
        details: state.details,
        evidence,
      }
    } else command('git', 'diff', '--quiet', state.revision, revision, '--', ...paths)
    assert.ok(state.allowance.spent < state.allowance.limit, 'Usage ceiling reached')
    Object.assign(allowance, state.allowance)
    from = state.completed
    prev = sha(raw.trimEnd().split('\n').at(-1))
    // An exclusive claim prevents two processes from extending the same prefix.
    writeFileSync(path('study.resume-' + resume), resume + '\n', { flag: 'wx', mode: 0o600 })
    assert.equal(sha(readFileSync(log)), resume)
  } else writeFileSync(log, '', { flag: 'wx', mode: 0o600 })
  const append = (event) => {
    const line = JSON.stringify({ prev, ...event })
    appendFileSync(log, line + '\n', { flush: true })
    prev = sha(line)
  }
  if (decision) append({ ...decision, started: Date.now() })
  else if (resume) append({ type: 'resume', checkpoint: resume, revision, started: Date.now() })
  else
    append({
      type: 'start',
      stage,
      approval,
      inputs,
      docker,
      revision,
      pins: manifest.pins,
      writer: sha(instructions ?? writer),
      schema: sha(JSON.stringify(schema)),
      checker: checkerHash(),
      limits,
      started: Date.now(),
    })
  const to = boundary(from, blocks, rows.length)
  for (const row of rows.slice(from, to)) {
    guard()
    assert.ok(allowance.spent < allowance.limit, 'Usage ceiling reached')
    const r = build(row)
    append({ type: 'run', run: r.id, row, started: r.created })
    const outcome = await studyRun(r, packets[row.target], settings, allowance, {
      instructions,
      append: (event) => {
        append(event)
        if (event.type === 'slot')
          console.log(
            'Row',
            row.row,
            'slot',
            event.slot.index,
            event.slot.result,
            allowance.spent,
            'tokens so far',
          )
      },
      guard,
      check: checkMathlib,
      propose: (prompt, timeout) =>
        requestJSON(prompt, schema, settings.model, timeout, settings.effort),
    })
    for (const a of r.attempts.filter((a) => a.state === 'verified')) {
      guard()
      const replay = await checkMathlib(r.target, a.code, 300000)
      append({
        type: 'replay',
        run: r.id,
        index: a.index,
        ended: Date.now(),
        receipt: replay.receipt,
        ok: replay.ok,
      })
      auditAccepted(r, a.code, replay.receipt)
    }
    if (outcome.fault) throw Error(outcome.fault)
  }
  guard()
  if (to < rows.length) {
    assert.notEqual(rows[to - 1].block, rows[to].block)
    append({ type: 'checkpoint', completed: to, allowance, ended: Date.now() })
    console.log('Verified checkpoint', reviewCheckpoint(readFileSync(log, 'utf8')))
  } else append({ type: 'end', allowance, ended: Date.now() })
}

if (import.meta.main) {
  assert.equal(process.argv[2], '--live')
  const { values } = parseArgs({
    args: process.argv.slice(4),
    options: {
      blocks: { type: 'string' },
      resume: { type: 'string' },
      'after-oom': { type: 'string' },
      'after-discard': { type: 'string' },
      'remaining-tokens': { type: 'string' },
      evidence: { type: 'string' },
    },
  })
  await runStage(process.argv[3], values)
}
