import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const cli = (...args: string[]) =>
  JSON.parse(
    execFileSync(process.execPath, ['benchmarks/forecast/cli.ts', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  )
test('T01 offline workflow defaults to a named synthetic fixture, including all terminal states', () => {
  const d = cli('demo')
  assert.deepEqual(d, cli('demo'))
  assert.equal(d.providerCalls, 0)
  assert.deepEqual(
    d.runs.map((r: { status: string }) => r.status),
    ['verified', 'exhausted', 'fault', 'stopped'],
  )
  for (const command of ['inventory', 'assess', 'backtest', 'shadow', 'report'])
    assert.equal(cli(command, '--fixture').synthetic, true)
  assert.throws(() => cli('demo', '--live'))
  assert.throws(() => cli('report', '--data'))
})
test('T12 a later win prevents promotion and a malformed history is distinct from abstention', () => {
  const replay = cli('shadow', '--fixture')
  assert.equal(replay.stopping.missed, 1)
  assert.equal(replay.stopping.gate, 'failed')
  const dir = mkdtempSync(join(tmpdir(), 'no-history-'))
  try {
    const empty = cli('report', '--data', dir)
    assert.equal(empty.synthetic, false)
    assert.equal(empty.totals.calls, 0)
    assert.equal(empty.assessment.probability, null)
    assert.ok(empty.reasons.includes('no_audited_history'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
