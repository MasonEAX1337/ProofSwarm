import { test } from 'node:test'
import assert from 'node:assert/strict'
import { examples, statement, writerSeconds } from '../workspace.ts'
import { workspaceService } from '../server/workspace/service.ts'
import { inspect, render } from '../server/workspace/check.ts'
import { fitQuery, proposal } from '../server/workspace/matcher.ts'
import { sha } from '../verifier/official/pins.ts'
import { inferenceMetadata } from '../server/adapters.ts'

const draft = { id: 'add_swap' as const, proof: examples.add_swap.proof }
const corrected = 'exact Nat.add_comm a b'
const bad = render(draft.id, draft.proof)
const good = render(draft.id, corrected)
const log = 'Unknown constant `Nat.add_com`'
const message = (data: string, line = 4, column = 8, severity = 'error') =>
  JSON.stringify({ fileName: 'Helper.lean', severity, data, pos: { line, column } })
const fail = { code: 1, out: message(log) }
const pass = {
  code: 0,
  out: message("'add_swap' does not depend on any axioms", 7, 0, 'information'),
}
function harness() {
  const files: string[] = []
  let writes = 0,
    lookups = 0
  const dependencies: Parameters<typeof workspaceService>[0] = {
    worker: async (file) => {
      files.push(file)
      return file === good ? pass : fail
    },
    find: async () => {
      lookups++
      return corrected
    },
    connected: async () => true,
    write: async (prompt, _schema, _model, timeout, effort) => {
      writes++
      assert(prompt.includes(log) && prompt.includes(draft.proof))
      assert.equal(timeout, writerSeconds * 1000)
      assert.equal(effort, 'medium')
      return {
        response: JSON.stringify({ proof: corrected, note: '' }),
        metadata: { tokens: 120, cached: 0, output: 10 },
      }
    },
  }
  return {
    run: workspaceService(dependencies),
    dependencies,
    files,
    writes: () => writes,
    lookups: () => lookups,
  }
}
test('workspace rejects changed imports, goals, official targets and unsupported tactics before starting workers', async () => {
  const h = harness()
  for (const data of [
    { ...draft, id: 'OeisA158110.a_0' },
    { ...draft, imports: ['Std'] },
    { ...draft, statement: 'True' },
    { ...draft, ticket: 'forged' },
    ...[
      'sorry',
      'by rfl',
      'ps_fit x',
      'exact a\n#check True',
      'rfl\naxiom a : False',
      ''.padStart(6001, 'a'),
    ].map((proof) => ({ ...draft, proof })),
  ]) {
    const r = await h.run('repair', data)
    assert(r.status === 'unverified' && !r.ticket && r.calls === 0)
  }
  assert.deepEqual(h.files, [])
  assert.equal(h.writes(), 0)
})
test('workspace probes are bound to the original source, statement, body and diagnostic, partial hits never export', () => {
  const c = {
    original: bad,
    source: sha(bad),
    symbol: draft.id,
    statement: statement(draft.id),
    proof: draft.proof,
    log,
    name: 'Nat.add_com',
    suggestions: [{ name: 'Nat.add_comm', signature: '' }],
  }
  const q = fitQuery(c)
  assert.equal(proposal(q, [{ name: 'Nat.add_comm', complete: false, edit: null }]), null)
  for (const patch of [
    { source: sha(good) },
    { proof: 'exact Nat.add_com b b' },
    { log: 'unknown' },
    { statement: 'True' },
    { symbol: 'candidate' },
  ])
    assert.throws(() => fitQuery({ ...c, ...patch }))
})
test('a repair checks the original once and the exported bytes twice, a valid draft needs no edit', async () => {
  const h = harness()
  const r = await h.run('repair', draft)
  assert(r.status === 'verified')
  assert.equal(r.calls, 0)
  assert.equal(r.diagnostic?.line, 4)
  assert.equal(r.verified.file, good)
  assert.equal(r.verified.sha256, sha(good))
  assert.deepEqual(h.files, [bad, good, good])
  assert.equal(h.writes(), 0)
  const again = await h.run('repair', { ...draft, proof: corrected })
  assert(again.status === 'verified' && !again.diagnostic)
  assert.deepEqual(h.files, [bad, good, good, good, good])
  assert.equal(h.lookups(), 1)
})
test('no badge on failed recheck, broken audit, malformed worker data or timeouts', async () => {
  for (const fault of [
    fail,
    {
      ...pass,
      out: pass.out.replace('does not depend on any axioms', 'depends on axioms: [sorryAx]'),
    },
    { ...pass, out: pass.out + '\ngarbage' },
    { ...pass, code: 137 },
    { ...pass, out: pass.out.replace('Helper.lean', 'Other.lean') },
    { ...pass, out: pass.out.replace('"line":7', '"line":6') },
    { ...fail, out: message('timed out') },
  ]) {
    const h = harness()
    let n = 0
    h.dependencies.worker = async () => [fail, pass, fault][n++]
    const result = await h.run('repair', draft)
    assert(result.status === 'unverified' && !('verified' in result) && !result.calls)
    assert.equal(n, 3)
  }
})
test('multiple errors, non-name errors and stale locations abstain before retrieval', () => {
  for (const out of [
    fail.out + '\n' + fail.out,
    message('unsolved goals'),
    message(log, 3),
    message(log, 4, 3),
  ]) {
    const r = inspect(draft.id, bad, { code: 1, out })
    assert(!r.ok && !r.name && r.reason)
  }
})
test('writer requires an explicit single-use grant for the rejected proof and verifies the result twice', async () => {
  const h = harness()
  h.dependencies.find = async () => null
  const local = await h.run('repair', draft)
  assert(local.status === 'unverified' && local.ticket && !local.calls)
  const request = { ...draft, ticket: local.ticket, confirmOneCall: true }
  for (const invalid of [
    { ...request, confirmOneCall: false },
    { ...request, proof: corrected },
    { ...request, id: 'missing_bound' },
    { ...request, diagnostic: 'spoof' },
  ]) {
    assert.equal((await h.run('writer', invalid)).calls, 0)
  }
  assert.equal(h.writes(), 0)
  const result = await h.run('writer', request)
  assert(result.status === 'verified' && result.calls === 1 && result.tokens === 120)
  assert.deepEqual(h.files, [bad, good, good])
  assert.equal((await h.run('writer', request)).calls, 0)
  assert.equal(h.writes(), 1)
})
test('missing sign-in, invalid output and unknown cost never dispatch retries or yield a file', async () => {
  for (const kind of ['login', 'placeholder', 'meter', 'timeout']) {
    const h = harness()
    h.dependencies.find = async () => null
    h.dependencies.connected = async () => kind !== 'login'
    let attempts = 0
    h.dependencies.write = async () => {
      attempts++
      if (kind === 'timeout') throw Error()
      return {
        response: JSON.stringify({ proof: kind === 'placeholder' ? 'sorry' : corrected, note: '' }),
        metadata: kind === 'meter' ? {} : { tokens: 3, cached: 0, output: 1 },
      }
    }
    const local = await h.run('repair', draft)
    assert(local.status === 'unverified' && local.ticket)
    const r = await h.run('writer', { ...draft, ticket: local.ticket, confirmOneCall: true })
    assert(r.status === 'unverified' && !r.ticket)
    assert.equal(attempts, kind === 'login' ? 0 : 1)
    assert.equal(r.calls, attempts)
    assert.equal(r.tokens, kind === 'login' ? 0 : kind === 'placeholder' ? 3 : null)
    assert.deepEqual(h.files, [bad])
  }
})
test('CLI default may resolve to one model, pinned settings still enforce exact identity', () => {
  const out = JSON.stringify({
    model: 'example',
    type: 'turn.completed',
    usage: { input_tokens: 5, output_tokens: 1 },
  })
  const settings = { model: 'Codex default', effort: 'medium' as const }
  assert.equal(inferenceMetadata(out, settings).tokens, 6)
  assert.throws(() => inferenceMetadata(out, { ...settings, model: 'another' }))
  assert.throws(() => inferenceMetadata('{"model":"another"}\n' + out, settings))
})

test('the refuted example still checks the draft but authorizes no retry, even on edited input', async () => {
  const h = harness()
  h.dependencies.worker = async (file) => {
    h.files.push(file)
    return {
      code: 1,
      out: message(file.includes('rfl') ? 'tactic failed' : 'Unknown constant `Nat.lt_succ_of_l`'),
    }
  }
  for (const proof of [examples.missing_bound.proof, 'rfl']) {
    const r = await h.run('repair', { id: 'missing_bound', proof })
    assert(r.status === 'unverified' && !r.ticket && !r.calls && r.diagnostic?.line === 4)
    assert.match(r.reason, /a = 1 and b = 0/)
  }
  assert.equal(h.files.length, 2)
  assert.equal(h.lookups(), 0)
  assert.equal(h.writes(), 0)
})
