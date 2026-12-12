import { DatabaseSync } from 'node:sqlite'
import { closure, directModule, proveHelper, type Lemma } from './lemmas.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { helperWorkerHash } from './mathlib.ts'
import type { Problem } from '../shared.ts'

const fingerprint = sha(JSON.stringify([versions, helperWorkerHash]))
const terms = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? [])
export type Hit = { lemma: Lemma; offered: number; used: number; relevance: number }

// A separate opt-in store. Experimental arms never open this database by default.
export class Knowledge {
  #db: DatabaseSync
  #moduleFallback: boolean
  constructor(path: string, moduleFallback = false) {
    this.#moduleFallback = moduleFallback
    this.#db = new DatabaseSync(path)
    this.#db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS lemmas (
        id TEXT NOT NULL, environment TEXT NOT NULL, module TEXT NOT NULL,
        origin TEXT NOT NULL, created INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(environment,id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS imports ON lemmas(environment,module);
      CREATE TABLE IF NOT EXISTS applications (
        environment TEXT NOT NULL,id TEXT NOT NULL,run TEXT NOT NULL,slot INTEGER NOT NULL,
        target TEXT NOT NULL,required INTEGER NOT NULL CHECK (required IN (0,1)),
        PRIMARY KEY(environment,id,run,slot),
        FOREIGN KEY(environment,id) REFERENCES lemmas(environment,id)
      ) STRICT;
    `)
  }
  close() {
    this.#db.close()
  }
  save(target: Problem, library: Lemma[], ids: string[]) {
    const ordered = closure(target, library, ids)
    const insert = this.#db.prepare('INSERT OR IGNORE INTO lemmas VALUES(?,?,?,?,?,?)')
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      for (const l of ordered)
        insert.run(l.id, fingerprint, l.module, l.origin, Date.now(), JSON.stringify(l))
      this.#db.exec('COMMIT')
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
  record(target: Problem, run: string, slot: number, ids: string[], required: Set<string>) {
    const insert = this.#db.prepare('INSERT INTO applications VALUES(?,?,?,?,?,?)')
    const known = this.load(target)
    closure(target, known, ids)
    if ([...required].some((k) => !ids.includes(k))) throw Error('Unknown application')
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      for (const id of ids)
        insert.run(fingerprint, id, run, slot, target.id, Number(required.has(id)))
      this.#db.exec('COMMIT')
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
  private load(target: Problem) {
    return this.#db
      .prepare('SELECT payload FROM lemmas WHERE environment=? AND module=? ORDER BY id')
      .all(fingerprint, directModule(target))
      .map((r) => JSON.parse(String(r.payload)) as Lemma)
  }
  search(target: Problem, query: string, limit = 3): Hit[] {
    const library = this.load(target)
    const words = terms(query)
    const stats = this.#db.prepare(
      'SELECT COUNT(*) AS offered, COALESCE(SUM(required),0) AS used FROM applications WHERE environment=? AND id=?',
    )
    const hits: Hit[] = []
    for (const lemma of library) {
      const relevance = [...terms(lemma.statement)].filter((t) => words.has(t)).length
      if (!this.#moduleFallback && !relevance && query !== lemma.statement) continue
      closure(target, library, [lemma.id])
      const counts = stats.get(fingerprint, lemma.id)!
      hits.push({
        lemma,
        relevance: relevance + Number(query === lemma.statement) * 1000,
        offered: Number(counts.offered),
        used: Number(counts.used),
      })
    }
    // A prospective fallback is allowed only for a complete lexical miss.
    // Never crowd a genuine match or cross the pinned module boundary.
    const matched = hits.filter((h) => h.relevance > 0)
    return (matched.length ? matched : hits)
      .sort(
        (a, b) =>
          b.relevance - a.relevance || b.used - a.used || a.lemma.id.localeCompare(b.lemma.id),
      )
      .slice(0, Math.max(0, Math.min(limit, 8)))
  }
  // Select a bounded union before replay so a shared ancestor is checked once.
  select(target: Problem, query: string) {
    const library = this.load(target)
    const selected = new Map<string, Lemma>()
    for (const { lemma } of this.search(target, query)) {
      if (selected.has(lemma.id)) continue
      const group = closure(target, library, [lemma.id])
      const candidate = new Map(selected)
      for (const l of group) candidate.set(l.id, l)
      if (
        candidate.size > 4 ||
        new Set([...candidate.values()].map((l) => l.symbol)).size !== candidate.size
      )
        continue
      for (const l of group) selected.set(l.id, l)
    }
    return [...selected.keys()]
  }
  async retrieve(target: Problem, query: string, deadline = Infinity) {
    return this.restore(target, this.select(target, query), deadline)
  }
  // SQLite metadata is a retrieval hint only. Recheck every dependency on a cold read.
  async restore(target: Problem, ids: string[], deadline = Infinity) {
    const checked: Lemma[] = []
    for (const item of closure(target, this.load(target), ids)) {
      const timeout = Math.min(deadline - Date.now(), 300000)
      if (timeout <= 0) throw Error('Restore deadline exceeded')
      const result = await proveHelper(target, item, checked, timeout)
      if (!result.ok || result.lemma.id !== item.id) throw Error('Persisted lemma failed replay')
      checked.push({ ...result.lemma, origin: item.origin })
    }
    return checked
  }
}
