import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extract, type Task } from '../benchmarks/minif2f/panel.ts'
import {
  play,
  exact,
  summary,
  prompt,
  type Job,
  type Observation,
} from '../benchmarks/minif2f/comparison.ts'

const task = (n: number, stage = false) =>
  extract(
    'theorem ' +
      (stage ? 'induction' : 'amc') +
      '_case_' +
      n +
      ' (n : ℕ) : n + ' +
      n +
      ' ≥ n := by\n  sorry',
    'Valid',
  ).rows[0]
const trial = async (tasks: Task[], success: string[], invalid: string[] = []) => {
  const jobs: Job[] = []
  const result = await play(tasks, async (job) => {
    jobs.push(job)
    const bad = invalid.includes(job.role),
      ok = success.includes(job.role) && !bad
    const row: Observation = {
      role: job.role,
      proof: bad ? null : 'simp',
      ok,
      log: ok ? 'ok' : 'test diagnostic',
      tokens: 10,
      ms: 20,
    }
    return row
  })
  return { jobs, result, stats: summary(result) }
}
test('matched trial shares one success, bills each policy once, and blocks held-out and repeated families before spend', async () => {
  const t = task(1)
  const { jobs, stats } = await trial([t], ['probe'])
  assert.equal(jobs.length, 1)
  assert.equal(stats.retry.tokens, 10)
  assert.equal(stats.handoff.tokens, 10)
  assert.equal(stats.physical.tokens, 10)
  assert.equal(stats.both, 1)
  let calls = 0
  for (const bad of [t, { ...task(2), split: 'Test' as const }]) {
    await assert.rejects(
      play([t, bad], async () => {
        calls++
        throw Error('unexpected')
      }),
    )
    assert.equal(calls, 0)
  }
})
test('only handoff sees the proof and its own diagnostic, order is balanced across triggered pairs', async () => {
  const { jobs, stats, result } = await trial([task(1), task(2)], ['handoff'])
  for (const j of jobs) {
    assert.equal(prompt(j).includes('test diagnostic'), j.role === 'handoff')
    assert(!prompt(j).includes(j.task.id))
  }
  assert.equal(prompt(jobs[0]), prompt(jobs.find((x) => x.role === 'retry')!))
  assert.notEqual(result[0].calls[1].role, result[1].calls[1].role)
  assert.equal(stats.handoffOnly, 2)
  assert.equal(stats.retryOnly, 0)
  assert.equal(stats.physical.calls, 6)
  assert.equal(stats.handoff.calls, 4)
  assert.equal(stats.handoff.solved, 2)
  assert.equal(stats.handoff.tokens, 40)
  assert.equal(stats.handoff.ms, 80)
  assert.equal(stats.advance, false)
})
test('invalid proposal cannot expose a fake Lean failure or give either policy an extra call', async () => {
  const { jobs, stats } = await trial([task(1)], ['fallback'], ['probe'])
  assert.deepEqual(
    jobs.map((j) => j.role),
    ['probe', 'fallback'],
  )
  assert.equal(stats.both, 1)
  assert.equal(stats.invalid, 1)
  assert.equal(stats.triggered, 0)
  assert.equal(stats.physical.calls, 2)
})
test('induction specialists run even after direct success, and require both stages', async () => {
  const { jobs, stats } = await trial([task(4, true)], ['probe', 'base', 'step'])
  assert.equal(stats.staged.solved, 1)
  assert.equal(stats.staged.calls, 2)
  assert.equal(stats.physical.calls, 3)
  for (const job of jobs.filter((j) => j.role !== 'probe')) assert.match(prompt(job), /PSFamily/)
  const partial = await trial([task(4, true)], ['base'])
  assert.equal(partial.stats.staged.solved, 0)
  const stop = await trial([task(4, true)], [])
  assert.equal(stop.stats.staged.calls, 1)
  assert.equal(stop.stats.staged.solved, 0)
})
test('exact sign test treats ties and matched losses conservatively', async () => {
  assert.equal(exact(0, 0), 1)
  assert.equal(exact(6, 0), 0.03125)
  assert.equal(exact(1, 5), 0.21875)
  assert.equal(
    (
      await trial(
        Array.from({ length: 6 }, (_, i) => task(i)),
        ['retry'],
      )
    ).stats.advance,
    false,
  )
})
