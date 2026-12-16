import assert from 'node:assert/strict'
import { test } from 'node:test'
import { edits } from '../server/campaign/recover.ts'

test('only guard the simplification named by a located no-progress diagnostic', () => {
  const p = 'have hx := h\n  · dsimp only [f]\n  · simp [g]\nexact hx'
  const faults = [
    { line: 1, column: 4, last: 1, message: '`dsimp` made no progress' },
    { line: 2, column: 4, last: 2, message: '`simp` made no progress' },
  ]
  const proposals = edits(p, faults)
  assert.equal(proposals[0], p.replace('dsimp', 'try dsimp').replace('· simp', '· try simp'))
  assert.equal(edits(p, [faults[1], faults[1]])[0], p.replace('· simp', '· try simp'))
  for (const fake of [
    { column: 3 },
    { line: 0 },
    { last: 2 },
    { message: 'unknown constant' },
    { message: '`simp` made no progress' },
    { column: 0 },
  ]) {
    assert.deepEqual(edits(p, [{ ...faults[0], ...fake }]), [])
  }
  assert.deepEqual(edits('try dsimp', [{ ...faults[0], line: 0, last: 0, column: 4 }]), [])
})
test('no edits outside the tactic block or without failure evidence', () => {
  assert.deepEqual(edits('rfl', []), [])
  assert.throws(() => edits('sorry', []))
  const event = { line: 0, column: 0, last: 0, message: '`dsimp` made no progress' }
  assert.deepEqual(edits('dsimp_only\ntrivial', [event]), [])
  assert.deepEqual(
    edits('dsimp\ntrivial', [event, { ...event, line: 1, last: 1, message: 'unsolved goals' }]),
    [],
  )
})

test('only attempt reflexivity at the end of a local proof with remaining equalities', async () => {
  const { finish } = await import('../server/campaign/recover.ts')
  const p = 'have h : a = a := by\n  try simp\nexact h'
  const d = 'Line 1, column 18: unsolved goals\ncase eq\n⊢ a = a\ncase other\n⊢ b = b'
  assert.equal(finish(p, d)[0], 'have h : a = a := by\n  try simp\n  all_goals rfl\nexact h')
  for (const bad of [
    d.replace('a = a', 'Q'),
    d.replace('Line 1', 'Line 2'),
    d + '\nLine 3, column 0: unknown tactic',
    d.replace('unsolved goals', 'wrong type'),
  ])
    assert.deepEqual(finish(p, bad), [])
})

test('a receipt without its archived report or a matching digest cannot show a proof', async () => {
  const { recoveredProof } = await import('../server/campaign/recover.ts')
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'ps-view-'))
  try {
    assert.equal(recoveredProof(dir), null)
    mkdirSync(join(dir, 'receipts'))
    mkdirSync(join(dir, 'recovery-02'))
    writeFileSync(join(dir, 'receipts', 'recovery-02.json'), '{"hash":"changed","source":null}')
    assert.throws(() => recoveredProof(dir))
    writeFileSync(join(dir, 'recovery-02', 'report.json'), '{"winner":null}')
    assert.throws(() => recoveredProof(dir))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
