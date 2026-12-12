import { backup, DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { Lemma } from '../../server/lemmas.ts'
import type { Problem } from '../../shared.ts'
import { Knowledge } from '../../server/knowledge.ts'
import { sha } from '../../verifier/official/pins.ts'

export const localName = z.string().regex(/^[a-z0-9-]{1,64}$/)
export const snapshotSchema = z
  .object({
    name: localName,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    moduleFallback: z.literal(true).optional(),
  })
  .strict()
const file = (dir: string, id: string, suffix: string) => resolve(dir, localName.parse(id) + suffix)

// Use the SQLite backup API to include committed WAL records. Publish only a
// complete snapshot and never replace a previous baseline.
export async function freeze(dir: string, memory: string, name: string) {
  const from = file(dir, memory, '.sqlite')
  const to = file(dir, name, '.frozen.sqlite')
  const tmp = mkdtempSync(resolve(dir, 'snapshot-'))
  try {
    const db = new DatabaseSync(from, { readOnly: true })
    const dest = resolve(tmp, 'copy.sqlite')
    try {
      if (!db.prepare('SELECT 1 FROM lemmas LIMIT 1').get()) throw Error('Empty training library')
      await backup(db, dest)
    } finally {
      db.close()
    }
    const bytes = readFileSync(dest)
    writeFileSync(to, bytes, { mode: 0o400, flag: 'wx' })
    return { name, sha256: sha(bytes) }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

type Snapshot = z.infer<typeof snapshotSchema>

function snapshotBytes(dir: string, expected: Snapshot) {
  const snapshot = snapshotSchema.parse(expected)
  const path = file(dir, snapshot.name, '.frozen.sqlite')
  if (['-wal', '-journal'].some((suffix) => existsSync(path + suffix)))
    throw Error('Unexpected sidecar on frozen training snapshot')
  const bytes = readFileSync(path)
  if (sha(bytes) !== snapshot.sha256) throw Error('Changed training snapshot')
  return bytes
}

export function inspectSnapshot(dir: string, expected: Snapshot, inspect: (path: string) => void) {
  const bytes = snapshotBytes(dir, expected)
  // A fresh copy avoids sidecar state and keeps SQLite off the original file.
  const tmp = mkdtempSync(resolve(dir, 'review-'))
  try {
    const path = resolve(tmp, 'snapshot.sqlite')
    writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
    inspect(path)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return bytes
}

// Check the unmodified training snapshot, never the writable evaluation copy.
// A valid receipt alone does not establish that a helper was in the training set.
export function verifyRestored(
  dir: string,
  expected: Snapshot,
  excluded: string[],
  restored: Lemma[],
  request?: { target: Problem; definitions: string },
) {
  return inspectSnapshot(dir, expected, (path) => {
    const check = new DatabaseSync(path, { readOnly: true })
    try {
      const previous = check.prepare(
        "SELECT 1 FROM lemmas WHERE origin=? OR json_extract(payload,'$.origin')=? UNION ALL SELECT 1 FROM applications WHERE target=? LIMIT 1",
      )
      for (const target of excluded)
        if (previous.get(target, target, target))
          throw Error('Training overlap with evaluation panel')

      const stored = check.prepare(
        'SELECT payload FROM lemmas WHERE id=? AND module=? AND origin=?',
      )
      const ids = new Set<string>()
      for (const item of restored) {
        assert.ok(!ids.has(item.id), 'Duplicate restored helper')
        ids.add(item.id)
        const rows = stored.all(item.id, item.module, item.origin)
        assert.equal(rows.length, 1, 'Helper missing or ambiguous in the frozen training snapshot')
        assert.deepEqual(JSON.parse(String(rows[0].payload)), item, 'Changed training helper')
      }
    } finally {
      check.close()
    }
    if (request) {
      // Recompute the full ordered selection, including no-hit runs. Checking
      // membership alone cannot detect a dropped or reordered training fact.
      const library = new Knowledge(path, expected.moduleFallback)
      try {
        const { target, definitions } = request
        assert.ok(excluded.includes(target.id), 'Unassigned evaluation target')
        assert.deepEqual(
          restored.map((item) => item.id),
          library.select(target, target.goal + ' ' + definitions),
          'Restored facts differ from the assigned retrieval',
        )
      } finally {
        library.close()
      }
    }
  })
}

export function isolatedMemory(dir: string, run: string, expected: Snapshot, excluded: string[]) {
  const bytes = verifyRestored(dir, expected, excluded, [])
  const path = file(dir, run, '.evaluation.sqlite')
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
  return new Knowledge(path, expected.moduleFallback)
}

if (import.meta.main) {
  const [command, memory, name] = process.argv.slice(2)
  if (command !== 'freeze') throw Error('Expected freeze <library> <snapshot>')
  console.log(JSON.stringify(await freeze(resolve('.data/team'), memory, name)))
}
