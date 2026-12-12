import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { freeze, isolatedMemory } from '../benchmarks/team/memory.ts'
import { Knowledge } from '../server/knowledge.ts'
import { sha } from '../verifier/official/pins.ts'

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
