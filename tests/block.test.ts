import { test } from 'node:test'
import assert from 'node:assert/strict'
import { design } from '../benchmarks/team/panel.ts'
import { assignment, nextBlock } from '../benchmarks/team/block.ts'
import { runOne } from '../benchmarks/team/run.ts'

const spec = {
  name: 'offline',
  seed: 'fixed',
  model: 'fixture',
  effort: 'medium',
  minutes: 15,
  budget: 6,
  tokenLimit: 100000,
  targets: [
    { problem: 'a', definitions: 'defs' },
    { problem: 'b', definitions: 'other' },
  ],
}
test('bind a named assignment and reject edits before writing any run configs', async () => {
  const order = JSON.stringify(design(spec), null, 2) + '\n'
  const input = JSON.stringify(spec)
  assert.deepEqual(assignment('offline', input, order), design(spec))
  assert.throws(() => assignment('other', input, order))
  assert.throws(() => assignment('offline', input.replace('100000', '200000'), order))
  assert.throws(() => assignment('offline', input, order.replace('other', 'different')))
  await assert.rejects(runOne('../offline'))
})

test('accept exactly the next whole five-arm or memory block, without replaying a partial block', () => {
  for (const warm of [false, true]) {
    const plan = design(
      warm ? { ...spec, snapshot: { name: 'frozen', sha256: '0'.repeat(64) } } : spec,
    )
    const width = warm ? 2 : 5
    const files = new Set<string>()
    const check = (n: number) => nextBlock(plan, n, (f) => files.has(f))
    for (const invalid of [0, -1, 1.5, NaN, 2, 5]) assert.throws(() => check(invalid))
    const future = plan.rows.at(-1)!.config.name
    for (const ext of ['.json', '.jsonl', '.evaluation.sqlite']) {
      files.add(future + ext)
      assert.throws(() => check(1))
      files.clear()
    }
    for (let i = 1; i <= 4; i++) {
      const { previous, rows } = check(i)
      assert.equal(previous.length, (i - 1) * width)
      assert.equal(rows.length, width)
      assert.deepEqual(rows, plan.rows.slice(previous.length, previous.length + width))
      for (const { config } of rows) {
        files.add(config.name + '.json')
        assert.throws(() => check(i))
        assert.throws(() => check(i + 1))
        files.add(config.name + '.jsonl')
      }
      assert.throws(() => check(i))
    }
  }
})
