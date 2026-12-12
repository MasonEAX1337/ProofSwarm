import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dir, targets, versions, assertPinned, oma, fc } from '../verifier/official/pins.ts'
import type { Problem, CatalogItem } from '../shared.ts'

export const official: Problem[] = targets.map((t) => ({
  id: t.id,
  name: t.name,
  goal: t.goal,
  source: t.parent,
  field: t.id === t.parent ? 'Warmup' : 'Reduction',
  scope: t.scope,
  official: { reference: true, module: t.module, target: t.target, path: t.path, ...versions },
}))

export function replayCode(id: string) {
  if (!targets.some((t) => t.id === id)) throw Error('No reference proof for this target.')
  return readFileSync(resolve(dir, 'proofs', id + '.lean'), 'utf8')
}

// Only the verified, local snapshot can supply imports. Live responses stay display-only.
export function directTarget(
  p: CatalogItem & { file?: string; erdosState?: string | null; line?: number },
  placeholders: Record<string, unknown>,
): Problem | undefined {
  if (
    !p.lean ||
    !p.module ||
    !p.decl ||
    !p.file ||
    Object.hasOwn(placeholders, p.id) ||
    !/^[A-Za-z0-9_][A-Za-z0-9_.\x27-]*$/.test(p.id) ||
    !/^FormalConjectures\.[\p{L}0-9_.«»\x27]+$/u.test(p.module) ||
    !/^[\p{L}_][\p{L}\p{N}_.«»\x27]+$/u.test(p.decl)
  )
    return
  // Follow tools/lint.py when the newer Erdős status differs from the research tag.
  const known =
    p.kind === 'known' ||
    (p.kind === 'open' &&
      /^(proved|disproved|solved)\b/.test(p.erdosState ?? '') &&
      !/\.variants?\./.test(p.id))
  return {
    id: p.id,
    name: p.title,
    goal: p.lean,
    source: p.id,
    field: known ? 'Known' : p.kind === 'open' ? 'Open' : 'Warmup',
    scope: p.statement?.replaceAll('**', '') || p.fields.join(' · '),
    official: {
      module: p.module,
      target: 'type_of% @' + p.decl,
      path: p.file,
      line: p.line,
      ...versions,
    },
  }
}
export function loadSnapshot() {
  const map = new Map(official.map((t) => [t.id, t]))
  try {
    assertPinned()
    const data = JSON.parse(readFileSync(resolve(oma, 'data/catalog.json'), 'utf8'))
    const placeholders = JSON.parse(readFileSync(resolve(oma, 'data/placeholders.json'), 'utf8'))
    for (const p of data.problems) {
      const t = directTarget(p, placeholders)
      if (!t) continue
      const fixed = map.get(t.id)
      if (fixed?.official)
        map.set(t.id, { ...fixed, official: { ...fixed.official, line: p.line } })
      else map.set(t.id, t)
    }
  } catch {
    // The two reference files remain inspectable in an offline checkout.
    return new Map(official.map((t) => [t.id, t]))
  }
  return map
}

let snapshot = loadSnapshot()
export function refreshSnapshot() {
  snapshot = loadSnapshot()
}
export function snapshotSize() {
  return snapshot.size
}
export function byId(id: string) {
  return snapshot.get(id)
}
export function browse(query: string, kind: string, page: number) {
  const q = query.toLowerCase()
  const filtered = [...snapshot.values()].filter(
    (p) =>
      (kind === 'Reference' ? p.official?.reference : kind === 'All' || p.field === kind) &&
      (!q || [p.name, p.id, p.goal, p.official?.module].join(' ').toLowerCase().includes(q)),
  )
  return {
    items: filtered.slice(page * 20, page * 20 + 20),
    total: filtered.length,
    available: snapshot.size,
  }
}

// Supply context from the pinned source before the declaration. Never read a proof from the submission directory.
export function moduleContext(id: string) {
  const meta = snapshot.get(id)?.official
  if (!meta?.line || !meta.path.startsWith('FormalConjectures/') || meta.path.includes('..')) return
  const path = resolve(fc, meta.path)
  if (!existsSync(path)) return
  return readFileSync(path, 'utf8')
    .split('\n')
    .slice(0, meta.line - 1)
    .join('\n')
    .slice(-6000)
}
