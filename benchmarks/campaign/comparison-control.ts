// Full paths with scripted, metered responses and the real isolated verifier.
// This is a rehearsal only. No proof from it enters the experiment.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import {
  compare,
  auditTrial,
  limits,
  type TrialPlan,
  type TrialIO,
} from '../../server/campaign/comparison.ts'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { formatSchema, model } from '../minif2f/threads.ts'
import { check, diagnose } from '../../server/campaign/capability-lean.ts'
import { render } from '../../server/campaign/capability.ts'
import { pairSource } from '../../server/campaign/handoff.ts'
import { runner } from '../../server/campaign/service.ts'
import { independent, archiveSource } from '../../server/campaign/comparison-lean.ts'
import { locate } from '../../server/campaign/decomposition.ts'

export async function integration() {
  const dir = mkdtempSync(join(tmpdir(), 'proofswarm-synthetic-'))
  const db = new BudgetLedger(':memory:')
  const proposition = '∀ (n : ℕ), n + 1 ≠ 0'
  const p: TrialPlan = {
    target: {
      id: 'putnam_1900_a5',
      tier: 'advanced',
      stratum: 'putnam',
      split: 'Valid',
      family: 'fixture',
      opens: [],
      statement: '(n : ℕ) : n + 1 ≠ 0',
      proposition,
      statementHash: sha(proposition),
      line: 1,
      sourceHash: 's',
      shape: 's',
      induction: null,
    },
    history: 'test',
    environment: { revision: 'synthetic', model, image: 'synthetic', cli: 'synthetic' },
    policy: 'policy',
    caps: limits,
    controls: 'synthetic',
  }
  let turn = 0,
    active = 0,
    peak = 0
  const count = new Map<string, number>()
  const io: TrialIO = {
    async write(role, prompt, reset) {
      const n = count.get(role) ?? 0
      assert.equal(reset, role !== 'solo' && n === 0)
      count.set(role, n + 1)
      const id = String(++turn)
      peak = Math.max(peak, ++active)
      await new Promise((r) => setImmediate(r))
      active--
      if (n) assert(prompt.includes('compiler'))
      if (role === 'consumer')
        assert(prompt.includes('psCheckedFact') && !prompt.includes('exact Nat.succ_pos n'))
      const proof =
        role === 'opening'
          ? 'exact Nat.ne_of_gt psBridge'
          : role === 'helper'
            ? 'exact Nat.succ_pos n'
            : role === 'consumer'
              ? 'exact Nat.ne_of_gt (psCheckedFact n)'
              : role === 'independent1'
                ? 'exact Nat.succ_ne_zero n'
                : role === 'independent2'
                  ? 'exact Nat.zero_le n'
                  : n === 0
                    ? 'exact Nat.le_refl n'
                    : 'exact Nat.succ_ne_zero n'
      return {
        model,
        thread: role === 'opening' ? 'solo' : role,
        turn: id,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        proof,
        queries: [],
        ...(role === 'opening' ? { proposal: '0 < n + 1' } : {}),
        usage: {
          inputTokens: 40,
          cachedInputTokens: 0,
          outputTokens: 60,
          reasoningOutputTokens: 30,
          totalTokens: 100,
        },
      }
    },
    async check(code) {
      archiveSource(dir, code)
      return check(code)
    },
    diagnose,
    locate,
    review: independent(dir),
    original(t, proof, helper, a) {
      return (a ? pairSource(a, helper, proof) : render(t, proof)).replaceAll('candidate', t.id)
    },
  }
  try {
    const r = await compare(db, p, io)
    assert.equal(r.status, 'complete')
    assert.equal(r.calls, 7)
    assert.equal(peak, 2)
    assert(r.arms.every((a) => a.solved && a.cooperation === (a.arm === 'cooperative')))
    assert.deepEqual(await auditTrial(db, io.original), r)
    return {
      calls: 0,
      synthetic: true,
      turns: r.calls,
      peak,
      ledger: r.ledger,
      arms: r.arms.map((a) => ({ arm: a.arm, cooperation: a.cooperation })),
    }
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
if (import.meta.main) {
  const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
  try {
    console.log(await runner(db).run('comparison-control', integration))
  } finally {
    db.close()
  }
}
