import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attemptSchema,
  classifySubmission,
  decodeProof,
  proofSchema,
  proofBody,
  submissionIssue,
} from '../server/proofs.ts'
import { checkSubmission, schemaHash, submissionText } from '../benchmarks/minif2f/submissions.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'
import { prompt } from '../benchmarks/minif2f/comparison.ts'
import type { Receipt } from '../benchmarks/minif2f/budget-study.ts'
const encode = (proof: string, note = '') => JSON.stringify({ proof, note })
test('all submission failures have fixed non-content labels', () => {
  const cases: Record<(typeof submissionIssue.options)[number], string> = {
    json: '{"secret"',
    schema: JSON.stringify({ note: 'secret', proof: 'rfl', extra: 1 }),
    note_limit: encode('rfl', 's'.repeat(1001)),
    empty: encode('   \n \t'),
    character_limit: encode('x'.repeat(6001)),
    line_limit: encode('rfl\n'.repeat(101)),
    placeholder: encode('have h : P := by sorry'),
    command: encode('native_decide'),
    comment: encode('exact h -- secret'),
    control: encode('simp\u202esecret'),
    symbol: encode('exact @f'),
    leading_by: encode('by exact h'),
    no_op: encode('skip\ndone'),
  }
  for (const [reason, raw] of Object.entries(cases)) {
    assert.deepEqual(classifySubmission(raw, true), { ok: false, reason })
  }
  for (const tactic of [
    'skip',
    'done',
    'all_goals skip',
    'skip; skip',
    'all_goals done',
    'apply?',
    'exact?',
    'axiom x : True',
    'admit',
    'run_tac pure ()',
    'exact sorryAx _ true',
    'rfl\n#eval 1',
    'set_option maxHeartbeats 0',
    'exact "bad"',
    '-- note',
    'simp\tbad',
    '/- comment -/',
    'exact ⟨by sorry⟩',
  ]) {
    assert.equal(classifySubmission(encode(tactic), true).ok, false)
  }
  assert.equal(proofBody('skip'), 'skip')
  const proof = '  have h := h₁\r\nexact h '
  assert.deepEqual(classifySubmission(encode(proof, 'note'), true), {
    ok: true,
    ...decodeProof(encode(proof, 'note')),
  })
  assert(classifySubmission(encode('x'.repeat(6000), 'x'.repeat(1000)), true).ok)
  assert(classifySubmission(encode('rfl\n'.repeat(100)), true).ok)
})
test('guarded format prevents blank strings while the historical format stays pinned', () => {
  assert(!('pattern' in proofSchema.properties.proof))
  const allowed = new RegExp(attemptSchema.properties.proof.pattern)
  assert(!allowed.test('  \t\n'))
  assert(allowed.test('exact h'))
  assert.notEqual(schemaHash('attempt'), schemaHash('original'))
  const t = extract('theorem imo_fixture : True := by\n  sorry', 'Valid').rows[0]
  assert(submissionText(t).endsWith(prompt({ task: t, role: 'probe' })))
  assert.throws(() => submissionText({ ...t, split: 'Test' }))
  const receipt: Receipt = {
    proof: null,
    usage: null,
    generationMs: 1,
    checkMs: 0,
    checks: [],
    issue: 'empty',
  }
  assert.equal(checkSubmission(receipt), 'empty')
  assert.throws(() => checkSubmission({ ...receipt, issue: undefined }))
  assert.throws(() => checkSubmission({ ...receipt, proof: 'rfl' }))
  assert.throws(() => checkSubmission({ ...receipt, note: 'secret' }))
  assert.throws(() => checkSubmission({ ...receipt, proof: 'skip', note: '', issue: undefined }))
  assert.equal(checkSubmission({ ...receipt, proof: 'rfl', note: '', issue: undefined }), null)
})
