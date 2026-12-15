import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { measure } from '../demo.ts'
import { compare } from '../verifier/official/demo.ts'
test('guided demo records elapsed steps and the first export, without source or user data', () => {
  let j = measure({ events: [] }, 'opened', 0)
  j = measure(j, 'setup needed', 40)
  j = measure(j, 'no repair', 100)
  j = measure(j, 'export requested', 123.6)
  j = measure(j, 'export requested', 456)
  assert.equal(j.firstExportMs, 124)
  assert.deepEqual(j.events[1], { step: 'setup needed', ms: 40 })
  assert.deepEqual(Object.keys(j).sort(), ['events', 'firstExportMs'])
})
test('independent public replay refuses a changed byte before dispatch', () => {
  const file = readFileSync('docs/demo/rectangle_area.lean')
  compare(file)
  assert.throws(() => compare(Buffer.concat([file, Buffer.from(' ')])))
})
