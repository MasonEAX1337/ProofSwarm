import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { byId } from '../server/official.ts'
import { helperWorkerHash } from '../server/mathlib.ts'
import { symbolFor, directModule, type Lemma } from '../server/lemmas.ts'
import { freeze, isolatedMemory, verifyRestored } from '../benchmarks/team/memory.ts'
import { requireExposure, retrievalCoverage } from '../benchmarks/team/preflight.ts'
import { Knowledge } from '../server/knowledge.ts'
import { sha, versions } from '../verifier/official/pins.ts'

test('freeze includes the WAL, rejects overlap, and isolates every evaluation copy', async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'proofswarm-memory-'))
  const path = resolve(dir, 'train.sqlite')
  new Knowledge(path).close()
  const db = new DatabaseSync(path)
  try {
    await assert.rejects(freeze(dir, 'train', 'empty'), /Empty/)
    db.exec(
      "PRAGMA journal_mode=WAL; INSERT INTO lemmas VALUES('k','fixture','module','train-a',0,'{}'); INSERT INTO applications VALUES('fixture','k','trial',1,'train-b',1)",
    )
    const expected = await freeze(dir, 'train', 'v1')
    const frozen = resolve(dir, 'v1.frozen.sqlite')
    assert.equal(sha(readFileSync(frozen)), expected.sha256)
    await assert.rejects(freeze(dir, 'train', 'v1'), /EEXIST/)
    assert.throws(() => isolatedMemory(dir, 'one', expected, ['unseen', 'train-a']), /overlap/)
    assert.throws(() => isolatedMemory(dir, 'two', expected, ['train-b']), /overlap/)
    assert.throws(
      () => isolatedMemory(dir, 'three', { ...expected, sha256: '0'.repeat(64) }, ['unseen']),
      /Changed/,
    )
    for (const name of ['eval-a', 'eval-b']) {
      isolatedMemory(dir, name, expected, ['unseen']).close()
      const trial = new DatabaseSync(resolve(dir, name + '.evaluation.sqlite'))
      try {
        assert.equal(trial.prepare('SELECT COUNT(*) AS n FROM applications').get()?.n, 1)
        trial.exec('DELETE FROM applications')
      } finally {
        trial.close()
      }
    }
    assert.throws(() => isolatedMemory(dir, 'eval-a', expected, ['unseen']), /EEXIST/)
    assert.equal(sha(readFileSync(frozen)), expected.sha256)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM applications').get()?.n, 1)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bind restored facts to the immutable snapshot including source, origin and receipt', async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'proofswarm-provenance-'))
  const path = resolve(dir, 'train.sqlite')
  new Knowledge(path).close()
  const item = {
    id: 'key',
    origin: 'earlier',
    module: 'module',
    proof: 'rfl',
    receipt: { audit: 'fixture' },
  } as Lemma
  const db = new DatabaseSync(path)
  try {
    db.prepare('INSERT INTO lemmas VALUES(?,?,?,?,?,?)').run(
      item.id,
      'fixture',
      item.module,
      item.origin,
      0,
      JSON.stringify(item),
    )
    const frozen = await freeze(dir, 'train', 'baseline')
    const check = (items: Lemma[]) => verifyRestored(dir, frozen, ['test'], items)
    db.exec('DELETE FROM lemmas')
    check([])
    check([item])
    assert.throws(() => check([{ ...item, proof: 'simp' }]), /Changed training helper/)
    assert.throws(() => check([{ ...item, origin: 'different' }]), /missing/)
    assert.throws(() => check([{ ...item, id: 'other' }]), /missing/)
    assert.throws(() => check([item, item]), /Duplicate/)
    assert.throws(() => verifyRestored(dir, frozen, ['earlier'], []), /overlap/)
    assert.throws(
      () => verifyRestored(dir, { ...frozen, sha256: '0'.repeat(64) }, [], []),
      /Changed/,
    )
    assert.equal(sha(readFileSync(resolve(dir, 'baseline.frozen.sqlite'))), frozen.sha256)
    writeFileSync(resolve(dir, 'baseline.frozen.sqlite-wal'), 'unexpected')
    assert.throws(() => check([]), /sidecar/)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audit the ordered retrieval including omissions, extra facts and a true miss', async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'proofswarm-selection-'))
  const training = new Knowledge(resolve(dir, 'train.sqlite'))
  const target = byId('OeisA158110.a_0')!
  const module = directModule(target)
  // Synthetic receipts exercise the local reader only. No Lean invocation.
  const facts: Lemma[] = ['∀ abc : ℕ, abc + 0 = abc', '∀ xyz : ℕ, xyz + 0 = xyz'].map(
    (statement) => {
      const proof = 'intro n; rfl'
      const symbol = symbolFor(statement)
      const code = [
        'import ' + module,
        'import Lean',
        'set_option autoImplicit false',
        'set_option maxHeartbeats 4000000',
        'theorem ' + symbol + ' : (' + statement + ') := by',
        '  ' + proof,
        '#print axioms ' + symbol,
        '',
      ].join('\n')
      return {
        statement,
        proof,
        module,
        symbol,
        dependencies: [],
        origin: 'train',
        id: sha(JSON.stringify([versions, module, statement, proof, []])),
        receipt: {
          sha256: sha(code),
          audit: "'" + symbol + "' does not depend on any axioms",
          worker: helperWorkerHash,
          pins: versions,
        },
      }
    },
  )
  try {
    training.save(
      target,
      facts,
      facts.map((f) => f.id),
    )
    const snapshot = await freeze(dir, 'train', 'snapshot')
    const verify = (definitions: string, restored: Lemma[]) =>
      verifyRestored(dir, snapshot, [target.id], restored, { target, definitions })
    verify('', [])
    verify('abc', [facts[0]])
    assert.throws(() => verify('abc', []), /assigned retrieval/)
    assert.throws(() => verify('abc', facts), /assigned retrieval/)
    const matched = facts.slice().sort((a, b) => a.id.localeCompare(b.id))
    verify('abc xyz', matched)
    const panel = {
      name: 'memory-test',
      seed: 'test',
      model: 'fixture',
      effort: 'low',
      minutes: 1,
      tokenLimit: 999,
      budget: 6,
      targets: [{ problem: target.id, definitions: '' }],
      snapshot,
    }
    assert.equal(retrievalCoverage(dir, panel).hits, 0)
    assert.throws(() => requireExposure(dir, panel), /No evaluation target/)
    const fallback = { ...snapshot, moduleFallback: true as const }
    const enabled = { ...panel, snapshot: fallback }
    const preview = requireExposure(dir, enabled)
    assert.equal(preview.hits, 1)
    assert.deepEqual(
      preview.rows[0].selected,
      matched.map((f) => f.id),
    )
    const memory = isolatedMemory(dir, 'new-policy', fallback, [target.id])
    try {
      assert.deepEqual(memory.select(target, target.goal + ' '), preview.rows[0].selected)
      assert.deepEqual(memory.select(target, 'abc'), [facts[0].id])
      verifyRestored(dir, fallback, [target.id], matched, { target, definitions: '' })
      assert.throws(
        () => verifyRestored(dir, fallback, [target.id], [], { target, definitions: '' }),
        /assigned retrieval/,
      )
    } finally {
      memory.close()
    }
    assert.equal(retrievalCoverage(dir, panel).hits, 0)
    assert.throws(() => verify('abc xyz', [...matched].reverse()), /assigned retrieval/)
  } finally {
    training.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
