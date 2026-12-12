// Review a metered worker kill or a discarded provider event separately.
// A review cannot replace a slot, a missing answer, a changed checker or a replay.
import assert from 'node:assert/strict'

export const checkerKill = 'Official checker failed. does not compile (exit 137: killed)\n'
type Timing = { checking: number; ended: number }
export function checkOom(events: string, slot: Timing) {
  assert.ok(Number.isSafeInteger(slot.checking) && Number.isSafeInteger(slot.ended))
  const actions: string[] = []
  let container: string | undefined
  let previous = 0n
  for (const line of events.trimEnd().split('\n')) {
    const match = line.match(
      /^(\d{19}) (create|attach|start|oom|die|destroy) (proofswarm-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}) proofswarm-mathlib:4\.33\.1 (1|<no value>)$/,
    )
    assert.ok(match, 'Unexpected Docker event')
    const [, time, event, name, exit] = match
    container ??= name
    assert.equal(name, container)
    const ns = BigInt(time)
    const ms = Number(ns / 1000000n)
    assert.ok(
      ns >= previous && ms >= slot.checking && ms <= slot.ended,
      'Event outside the failed check',
    )
    previous = ns
    assert.equal(exit, event === 'die' ? '1' : '<no value>')
    actions.push(event)
  }
  assert.deepEqual(
    actions,
    ['create', 'attach', 'start', 'oom', 'die', 'destroy'],
    'Incomplete worker evidence',
  )
}

export function boundary(from: number, blocks: number, length: number) {
  assert.ok(Number.isSafeInteger(from) && from >= 0 && from <= length)
  assert.ok(Number.isSafeInteger(blocks) && blocks >= 1 && blocks <= 24)
  assert.ok(Number.isSafeInteger(length) && length % 3 === 0)
  // The first block after an interruption includes any already completed arms.
  return Math.min((Math.floor(from / 3) + blocks) * 3, length)
}

export function checkRepair(changed: string[], before: string, after: string) {
  const allowed = new Set([
    'benchmarks/study/README.md',
    'benchmarks/study/report.mjs',
    'benchmarks/study/execute.mjs',
    'benchmarks/study/interruption.ts',
    'benchmarks/study/simulate.mjs',
    'benchmarks/study/diagnostics.ts',
    'benchmarks/study/diagnostics.mjs',
    'server/study-status.ts',
  ])
  for (const file of changed) assert.ok(allowed.has(file), 'Frozen runner changed: ' + file)
  const loop = (s: string) => {
    const start = s.indexOf('  for (const row of rows.slice(from, to))')
    const end = s.indexOf('  if (to < rows.length)', start)
    assert.ok(start > 0 && end > start)
    return s.slice(start, end)
  }
  assert.equal(loop(before), loop(after), 'Changed live run loop')
}

export const unexpectedEvent = 'Unexpected model event or tool invocation'

// A rejected provider event still consumes one attempt. Absent usage stays unknown.
// A separate continuation allowance can only shrink the remaining metered budget.
export function remainingLimit(ceiling: number, known: number, additional: number) {
  assert.ok([ceiling, known, additional].every(Number.isSafeInteger))
  assert.ok(
    known >= 0 && additional > 0 && additional <= ceiling - known,
    'Invalid continuation allowance',
  )
  return known + additional
}

export function checkDiscarded(original: Record<string, unknown>, a: Record<string, unknown>) {
  const { index, branch, stage, started, history, inputHash, revisionOf } = a
  const fields = {
    index,
    branch,
    stage,
    started,
    history,
    inputHash,
    ...(revisionOf === undefined ? {} : { revisionOf }),
  }
  assert.deepEqual(original, { ...fields, state: 'active' })
  assert.deepEqual(a, {
    ...fields,
    state: 'error',
    result: 'fault',
    modelStarted: a.modelStarted,
    ended: a.ended,
    log: unexpectedEvent,
  })
}
