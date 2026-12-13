// Offline, append-only decisions. These files never authorize spending or activate a profile.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  finishReview,
  sealReview,
  type ReviewPlan,
  type ReviewRecord,
  type ReviewResult,
} from '../../server/forecast/review.ts'

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const name = (n: number, kind: 'plan' | 'result') =>
  String(n + 1).padStart(6, '0') + '.' + kind + '.json'
function save(dir: string, file: string, value: unknown) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}

export function readJournal(dir: string, expected?: string) {
  const history: ReviewRecord[] = []
  let pending: ReturnType<typeof sealReview> | undefined
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
    : []
  for (const file of files) {
    const entry = json(join(dir, file))
    if (!pending) {
      assert.equal(file, name(history.length, 'plan'), 'Missing plan')
      pending = sealReview(history, entry.plan)
      assert.deepEqual(pending, entry, 'Plan digest mismatch')
    } else {
      assert.equal(file, name(history.length, 'result'), 'Missing outcome')
      const result = finishReview(history, pending, entry.result)
      assert.deepEqual(result, entry, 'Review digest mismatch')
      history.push(result)
      pending = undefined
    }
  }
  const tip = pending?.digest ?? history.at(-1)?.digest ?? ''
  if (expected !== undefined) assert.equal(expected, tip, 'Unexpected journal tip')
  return { tip, history, pending }
}

export function openPlan(dir: string, input: ReviewPlan, now = Date.now()) {
  const { history, pending } = readJournal(dir)
  assert.ok(!pending, 'Resolve the pending plan first')
  const plan = sealReview(history, input)
  assert.ok(
    plan.plan.trainedThrough <= now && now < plan.plan.evaluationStarts,
    'Seal before evaluation and after training',
  )
  save(dir, name(history.length, 'plan'), plan)
  return plan
}

export function appendResult(dir: string, tip: string, data: ReviewResult, now = Date.now()) {
  const { history, pending } = readJournal(dir, tip)
  assert.ok(pending, 'No pending plan')
  assert.ok(data.at <= now, 'Cannot record a future outcome')
  const record = finishReview(history, pending, data)
  save(dir, name(history.length, 'result'), record)
  return record
}

if (import.meta.main) {
  try {
    const dir = resolve('.data/forecast/reviews')
    const [op, a, b, ...extra] = process.argv.slice(2)
    assert.ok(!extra.length, 'Too many arguments')
    if (op === 'seal' && a && !b) console.log(JSON.stringify(openPlan(dir, json(a))))
    else if (op === 'finish' && a && b) console.log(JSON.stringify(appendResult(dir, a, json(b))))
    else if (op === 'verify' && !b) {
      const journal = readJournal(dir, a)
      console.log(
        JSON.stringify({
          tip: journal.tip,
          pending: !!journal.pending,
          decisions: journal.history.map((r) => r.decision),
        }),
      )
    } else throw Error('Expected seal <plan>, finish <tip> <result> or verify [tip]')
  } catch (e) {
    console.error(
      JSON.stringify({ error: e instanceof Error ? e.message.split('\n')[0] : 'Invalid review' }),
    )
    process.exitCode = 1
  }
}
