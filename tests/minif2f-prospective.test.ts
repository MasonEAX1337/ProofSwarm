import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { contestWorkerHash } from '../server/mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { conduct, reconstruct, settings, type IO } from '../benchmarks/minif2f/prospective.ts'

const panel = 'fixture'
const tasks = Array.from(
  { length: 30 },
  (_, i) =>
    extract(
      'theorem ' +
        (i % 2 ? 'aime' : 'imo') +
        '_sample_' +
        i +
        ' (x : ℕ) : x + ' +
        i +
        ' ≥ x := by\n  sorry',
      'Valid',
    ).rows[0],
)
const raw = (proof: string, tokens = 10) => ({
  response: JSON.stringify({ proof, note: '' }),
  metadata: { tokens },
})
const io: IO = {
  before: () => {},
  generate: async (p) => raw(p.includes('"previousProof"') ? 'omega' : 'skip'),
  check: async (t, proof) => {
    const source = sha(candidate(t, { kind: 'direct', proof }))
    const ok = proof === 'omega'
    const log = ok ? "'candidate' does not depend on any axioms" : 'unsolved goals'
    return {
      ok,
      source,
      target: t.statementHash,
      panel,
      log,
      ...(ok
        ? {
            receipt: {
              kind: 'miniF2F',
              source,
              worker: contestWorkerHash,
              pins: versions,
              audit: log,
            },
          }
        : {}),
    }
  },
}
test('prospective ledger funds both branches together, isolates feedback and replays the earliest valid decision', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const prompts: string[] = []
  const a = await conduct(tasks, db, 'plan', panel, {
    ...io,
    generate: async (p, ms) => {
      prompts.push(p)
      return io.generate(p, ms)
    },
  })
  const events = db.events(settings.campaign)
  assert.equal(a.stop, 'handoff')
  assert.equal(a.physical.calls, 21)
  assert.equal(a.retry.calls, 14)
  assert.equal(a.handoff.calls, 14)
  assert.equal(events.filter((e) => e.kind === 'reserve' && e.request.width === 2).length, 7)
  assert(!prompts.some((p) => p.includes('_sample_')))
  for (let i = 0; i < prompts.length; i += 3) {
    const pair = prompts.slice(i + 1, i + 3)
    assert(pair.includes(prompts[i]))
    assert.equal(pair.filter((p) => p.includes('unsolved goals')).length, 1)
  }
  const b = await reconstruct(tasks, events, 'plan', panel)
  assert.deepEqual(b.stats, a.stats)
  await assert.rejects(conduct(tasks, db, 'plan', panel, io), /Already started/)
  await assert.rejects(reconstruct(tasks, events, 'altered', panel))
  const bad = events.find((e) => e.kind === 'reserve')
  assert(bad?.kind === 'reserve')
  bad.request.context.prompts = ['forged']
  await assert.rejects(reconstruct(tasks, events, 'plan', panel))
})
test('stop with no pair on a format or measured check deadline, accounting for both', async (t) => {
  let now = 0,
    calls = 0
  const db = new BudgetLedger(':memory:', () => now)
  t.after(() => db.close())
  const report = await conduct(tasks, db, 'plan', panel, {
    ...io,
    generate: async () => raw(++calls % 2 === 0 ? 'sorry' : 'skip'),
    check: async () => {
      now += 120000
      throw Error('Worker timed out')
    },
  })
  assert.equal(report.stats.invalid, 12)
  assert.equal(report.stats.expired, 12)
  assert.equal(report.stop, 'low_yield')
  assert.equal(report.physical.calls, 24)
  await reconstruct(tasks, db.events(settings.campaign), 'plan', panel)
})
test('do not substitute another sample after a fault, replay mismatch or budget violation', async () => {
  for (const mode of ['provider', 'meter', 'excess', 'worker', 'replay', 'wrong_target']) {
    const db = new BudgetLedger(':memory:')
    let checked = 0
    try {
      await assert.rejects(
        conduct(tasks, db, 'plan', panel, {
          ...io,
          generate: async () => {
            if (mode === 'provider') throw Error('offline')
            return raw('omega', mode === 'meter' ? 0 : mode === 'excess' ? 30001 : 50)
          },
          check: async (...args) => {
            if (mode === 'worker') throw Error('worker failure')
            const verdict = await io.check(...args)
            if (mode === 'wrong_target' || (mode === 'replay' && ++checked === 2))
              verdict.target = 'wrong'
            return verdict
          },
        }),
        /Stopped/,
      )
      assert.deepEqual(
        db.events(settings.campaign).map((e) => e.kind),
        ['decision', 'reserve', 'settle'],
      )
      await assert.rejects(
        reconstruct(tasks, db.events(settings.campaign), 'plan', panel),
        /Incomplete/,
      )
    } finally {
      db.close()
    }
  }
})
test('schedule rejects holdout and allows no spend with insufficient time', async (t) => {
  let now = 0
  const db = new BudgetLedger(':memory:', () => now)
  t.after(() => db.close())
  await assert.rejects(
    conduct(
      [...tasks, { ...tasks[0], family: 'extra', split: 'Test', statementHash: 'different' }],
      db,
      'plan',
      panel,
      io,
    ),
    /Holdout sealed/,
  )
  const result = await conduct(tasks, db, 'plan', panel, {
    ...io,
    progress: () => {
      now += 9300000
    },
    generate: async () => {
      return raw('omega')
    },
  })
  assert.equal(result.stop, 'reserve')
  assert.equal(result.physical.calls, 1)
  await reconstruct(tasks, db.events(settings.campaign), 'plan', panel)
})
