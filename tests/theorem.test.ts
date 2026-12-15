import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe, parseTheorem, declaration } from '../theorem.ts'
import { render } from '../server/workspace/check.ts'
import { decode, encode, mergeEdits } from '../src/notebook.ts'
import { workspaceService } from '../server/workspace/service.ts'

test('standalone imports preserve names, typed hypotheses and nested tactic indentation', () => {
  const line = 'theorem bound (a b : ℕ) (h : a ≤ b) : a < b + 1'
  const { id, proof } = parseTheorem(
    'import Mathlib\r\n\r\n' + line + ' := by\n  have h2 : a ≤ b := by\n    exact h\n  omega',
  )
  assert.equal(proof, 'have h2 : a ≤ b := by\n  exact h\nomega')
  assert.equal(declaration(id), line)
  assert.equal(describe(id).proposition, '∀ (a b : ℕ) (h : a ≤ b), a < b + 1')
  assert(
    render(id, proof).endsWith(
      'example : ∀ (a b : ℕ) (h : a ≤ b), a < b + 1 := @bound\n#print axioms bound\n',
    ),
  )
  assert.equal(parseTheorem(line).proof, '')
  assert.equal(parseTheorem('theorem two : 1 + 1 = 2 := by rfl').proof, 'rfl')
})
test('unsupported imports, commands, loose variables, duplicate binders and placeholders fail before dispatch', async () => {
  for (const text of [
    'import Std\ntheorem ok : True',
    'theorem a : by sorry',
    'theorem a : True := by\n  sorry',
    'theorem a : x = x',
    'theorem a (n n : ℤ) : n = n',
    'theorem a (x : IO Nat) : True',
    'theorem OMA.solution : True',
    'theorem a : True := by\n  rfl\n#eval 3',
    'theorem a : True\naxiom b : False',
    'theorem x : (1 = 2',
  ]) {
    assert.throws(() => parseTheorem(text), text)
  }
  let hits = 0
  const reject = async () => {
    hits++
    throw Error()
  }
  const run = workspaceService({ worker: reject, find: reject, connected: reject, write: reject })
  for (const id of [
    { declaration: 'theorem f : True\naxiom x : False' },
    { declaration: 'theorem f : True', imports: ['other'] },
    'OMA.solution',
  ]) {
    const result = await run('repair', { id, proof: 'rfl' })
    assert.equal(result.status, 'unverified')
  }
  assert.equal(hits, 0)
})
test('restoring drafts preserves corrections but strips all claims of verification and writer tickets', () => {
  const book = decode(null)
  const entry = book.pages.add_swap
  const key = 'draft-' + crypto.randomUUID()
  const id = parseTheorem('theorem my_check : True').id
  book.active = key
  book.pages[key] = {
    ...entry,
    id,
    initial: 'rfl',
    undo: 'rfl',
    body: 'trivial',
    versions: ['rfl', 'trivial'],
    applied: true,
    result: {
      calls: 0,
      status: 'unverified',
      reason: 'x',
      ticket: 'SECRET',
      elapsedMs: 1,
      tokens: 0,
    },
  }
  const saved = encode(book)
  assert(!saved.includes('SECRET'))
  const tamper = JSON.parse(saved)
  const last = tamper.pages.at(-1)
  last.result = { status: 'verified', verified: { proof: 'trivial', file: 'forged' } }
  last.id.declaration = 'theorem my_check : False'
  const next = decode(JSON.stringify(tamper)).pages[key]
  assert.equal(next.result, undefined)
  assert.equal(next.applied, undefined)
  assert.equal(next.body, 'trivial')
  assert.deepEqual(next.versions, ['rfl', 'trivial'])
  last.id.declaration = 'import Other'
  assert.throws(() => decode(JSON.stringify(tamper)))
})

test('only an export with the exact generated audit suffix is importable as a fresh draft', () => {
  const file = render('add_swap', 'exact Nat.add_comm a b')
  const restored = parseTheorem(file)
  assert.equal(render(restored.id, restored.proof), file)
  assert.throws(() => parseTheorem(file.replace('#print axioms add_swap', '#print axioms other')))
  assert.throws(() => parseTheorem(file.replace('example : ∀', 'example : ¬ ∀')))
  assert.throws(() => parseTheorem(file + '\n#eval 1'))
})

test('a stale tab keeps new drafts and cannot resurrect deleted drafts on autosave', () => {
  const before = decode(null)
  const old = 'draft-' + crypto.randomUUID()
  const fresh = 'draft-' + crypto.randomUUID()
  const example = { ...before.pages.add_swap, id: { declaration: declaration('add_swap') } }
  before.pages[old] = example
  const next = decode(encode(before))
  next.pages.add_swap.body = 'omega'
  const stored = decode(null)
  stored.pages[fresh] = example
  const { disk } = mergeEdits(before, next, stored)
  assert.equal(disk.pages.add_swap.body, 'omega')
  assert.equal(disk.pages[old], undefined)
  assert.deepEqual(disk.pages[fresh], example)
})
test('overlapping edits create a separate draft and protect the more recent revision from deletion', () => {
  const before = decode(null),
    next = decode(null),
    stored = decode(null)
  stored.pages.add_swap.body = 'omega'
  next.pages.add_swap.body = 'exact Nat.add_comm a b'
  const result = mergeEdits(before, next, stored)
  assert(result.conflict)
  const saved = decode(encode(result.disk))
  assert.equal(saved.pages.add_swap.body, 'omega')
  assert.equal(saved.pages[saved.active].body, 'exact Nat.add_comm a b')
  const fresh = decode(encode(saved))
  fresh.pages[fresh.active].body = 'simp [Nat.add_comm]'
  const removing = decode(encode(saved))
  delete removing.pages[removing.active]
  removing.active = 'add_swap'
  assert.deepEqual(mergeEdits(saved, removing, fresh).disk.pages, fresh.pages)
})
