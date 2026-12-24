import test from 'node:test'
import assert from 'node:assert/strict'
import { deadlineReceipt } from '../server/mathlib.ts'
import { execute, WorkerTimeout } from '../server/adapters.ts'

const name = 'proofswarm-' + 'a'.repeat(36)
const start = 1700000000000
const line = (ms: number, s: string) =>
  String(start + ms) + '000000 ' + 'b'.repeat(64) + ' ' + name + ' proofswarm-mathlib:4.33.1 ' + s
const events = [
  line(50, 'start <no value>'),
  line(360021, 'kill <no value>'),
  line(360420, 'die 137'),
].join('\n')
test('a deadline needs an exact worker lifetime and an on-time cleanup kill', () => {
  const ok = (x: string) => deadlineReceipt(name, x, start, start + 360600, 360000)
  assert(ok(events))
  for (const x of [
    '',
    events.replace('137', '1'),
    events.replace('kill', 'oom'),
    events.replace(name, 'other'),
    events.replace('360021', '350021'),
    events.replace('360420', '360620'),
    events.replace('4.33', '4.32'),
    events.replace('bb', 'ab'),
    events + '\n' + line(360421, 'oom <no value>'),
    events.split('\n').reverse().join('\n'),
  ])
    assert(!ok(x))
  assert(!deadlineReceipt(name, events, start, start + 360600, 0))
})
test('worker timeout is typed, while an ordinary process exit does not count', async () => {
  await assert.rejects(
    execute(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], 100),
    WorkerTimeout,
  )
  assert.equal((await execute(process.execPath, ['-e', 'process.exit(137)'], 4000)).code, 137)
})
