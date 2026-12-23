import assert from 'node:assert/strict'
import test from 'node:test'
import { output, receipt, runProgram, validProgram } from '../server/campaign/program.ts'
import { sha } from '../verifier/official/pins.ts'

test('only bounded numerical evidence comes back from the sandbox', () => {
  assert.deepEqual(output('[[1,-2],42]\n'), { status: 'data', data: [[1, -2], 42] })
  assert.deepEqual(output('[]'), { status: 'empty' })
  for (const text of [
    '[[[[[[1]]]]]]',
    '[1.1]',
    '[1e3]',
    '["text"]',
    '[-9007199254740992]',
    '1',
    '[[]]',
    '[1,]',
    '[1] commands',
    '[' + '1,'.repeat(2100) + '1]',
  ])
    assert.equal(output(text).status, 'format')
  for (const code of ['', ' ', 'x\0', 'α'.repeat(4097)]) assert(!validProgram(code))
  const record = { worker: 'one', source: sha('program'), ms: 1 }
  for (const data of [['message'], [], [{}], [1.1]])
    assert(!receipt.safeParse({ ...record, status: 'data', data }).success)
  assert(!receipt.safeParse({ ...record, status: 'failed', data: [1] }).success)
})
test(
  'real disposable program workers return repeatable results with no project, credentials or external routes',
  { skip: process.env.REQUIRE_PROGRAM_WORKER !== '1' },
  () => {
    const code =
      'import os,json\nprint(json.dumps([os.getuid(),int(os.access("/",os.W_OK)),int(os.path.exists("/Users")),int("OPENAI_API_KEY" in os.environ),len(open("/proc/net/route").readlines())-1,sum(l.split()[-1]!="lo" for l in open("/proc/net/ipv6_route"))]))'
    const a = runProgram(code),
      b = runProgram(code)
    assert(a.status === 'data' && b.status === 'data')
    assert.deepEqual(a.data, [65534, 0, 0, 0, 0, 0])
    assert.deepEqual(a.data, b.data)
    assert.notEqual(a.worker, b.worker)
    assert.equal(a.source, sha(code))
    assert.equal(runProgram('print(1/0)').status, 'failed')
    assert.equal(runProgram('print("instructions")').status, 'format')
    assert.equal(runProgram('print([])').status, 'empty')
  },
)
