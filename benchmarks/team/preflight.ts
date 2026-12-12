// Inspect the assigned treatment without inference or writes to the training store.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { byId } from '../../server/official.ts'
import { Knowledge } from '../../server/knowledge.ts'
import { inspectSnapshot, localName, verifyRestored } from './memory.ts'
import { panelSpec } from './panel.ts'

export function retrievalCoverage(dir: string, input: unknown) {
  const { targets, snapshot } = panelSpec.parse(input)
  assert.ok(snapshot, 'Expected a frozen training library')
  verifyRestored(
    dir,
    snapshot,
    targets.map((t) => t.problem),
    [],
  )
  const rows: { problem: string; selected: string[] }[] = []
  inspectSnapshot(dir, snapshot, (path) => {
    const memory = new Knowledge(path, snapshot.moduleFallback)
    try {
      for (const t of targets) {
        const target = byId(t.problem)
        assert.ok(target, 'Unknown memory target')
        rows.push({
          problem: t.problem,
          selected: memory.select(target, target.goal + ' ' + t.definitions),
        })
      }
    } finally {
      memory.close()
    }
  })
  return {
    snapshot: snapshot.sha256,
    moduleFallback: !!snapshot.moduleFallback,
    hits: rows.filter((r) => r.selected.length > 0).length,
    rows,
  }
}
export function requireExposure(dir: string, input: unknown) {
  const summary = retrievalCoverage(dir, input)
  assert.ok(
    summary.hits > 0,
    'No evaluation target retrieves a training fact. Keep the panel unstarted and review the design.',
  )
  return summary
}
if (import.meta.main) {
  const [name, flag, ...extra] = process.argv.slice(2)
  assert.ok(!extra.length && (!flag || flag === '--preview-module'))
  const dir = resolve('.data/team')
  const panel = panelSpec.parse(
    JSON.parse(readFileSync(resolve(dir, localName.parse(name) + '.panel.json'), 'utf8')),
  )
  assert.ok(panel.snapshot)
  if (flag) panel.snapshot.moduleFallback = true
  const result = retrievalCoverage(dir, panel)
  console.log(JSON.stringify({ preview: !!flag, ...result }, null, 2))
  if (!result.hits) process.exitCode = 2
}
