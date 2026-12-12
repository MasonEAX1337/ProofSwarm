import { backup, DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { Knowledge } from '../../server/knowledge.ts'
import { sha } from '../../verifier/official/pins.ts'

export const localName = z.string().regex(/^[a-z0-9-]{1,64}$/)
export const snapshotSchema = z
  .object({ name: localName, sha256: z.string().regex(/^[a-f0-9]{64}$/) })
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

export function isolatedMemory(
  dir: string,
  run: string,
  expected: z.infer<typeof snapshotSchema>,
  excluded: string[],
) {
  const snapshot = snapshotSchema.parse(expected)
  const bytes = readFileSync(file(dir, snapshot.name, '.frozen.sqlite'))
  if (sha(bytes) !== snapshot.sha256) throw Error('Changed training snapshot')
  const path = file(dir, run, '.evaluation.sqlite')
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
  const check = new DatabaseSync(path, { readOnly: true })
  try {
    const previous = check.prepare(
      "SELECT 1 FROM lemmas WHERE origin=? OR json_extract(payload,'$.origin')=? UNION ALL SELECT 1 FROM applications WHERE target=? LIMIT 1",
    )
    for (const target of excluded)
      if (previous.get(target, target, target))
        throw Error('Training overlap with evaluation panel')
  } finally {
    check.close()
  }
  return new Knowledge(path)
}

if (import.meta.main) {
  const [command, memory, name] = process.argv.slice(2)
  if (command !== 'freeze') throw Error('Expected freeze <library> <snapshot>')
  console.log(JSON.stringify(await freeze(resolve('.data/team'), memory, name)))
}
