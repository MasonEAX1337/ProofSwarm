import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { assertPinned, oma, sha, versions } from '../../verifier/official/pins.ts'
import { loadSnapshot } from '../../server/official.ts'
import { assessTarget, exposure, groups } from '../../server/forecast/targets.ts'
import { retrievalCoverage } from '../team/preflight.ts'
import { panelSpec } from '../team/panel.ts'

export function catalogue(id?: string, calls = 3) {
  assertPinned()
  const targets = loadSnapshot()
  if (targets.size <= 2) throw Error('No direct targets in snapshot')
  const raw: { problems: { id: string; fields: string[]; difficulty?: number }[] } = JSON.parse(
    readFileSync(resolve(oma, 'data/catalog.json'), 'utf8'),
  )
  const items = new Map(raw.problems.map((p) => [p.id, p]))
  const rows = [...targets.values()]
    .filter((t) => id === undefined || t.id === id)
    .map((p) => {
      const item = items.get(p.id)
      return {
        ...assessTarget(p, { calls, domain: item?.fields?.join(', ') }),
        catalogueBaseline: item?.difficulty ?? null,
      }
    })
  if (!rows.length) throw Error('Unknown pinned declaration')
  const content = { versions, rows, groups: new Set(groups([...targets.values()]).values()).size }
  return { ...content, digest: sha(JSON.stringify(content)) }
}
export function inspectPanel(path: string) {
  const panel = panelSpec.parse(JSON.parse(readFileSync(path, 'utf8')))
  const coverage = retrievalCoverage(resolve(path, '..'), panel)
  const assessment = exposure(
    'memory',
    panel.budget,
    coverage.rows.map((r) => r.selected.length),
  )
  return { assessment, coverage }
}
if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    if (args[0] === '--panel' && args.length === 2) {
      const result = inspectPanel(args[1])
      console.log(JSON.stringify(result))
      if (!result.assessment.possible) process.exitCode = 2
    } else {
      const [id, calls] = z
        .tuple([z.string().min(1).optional(), z.coerce.number().int().min(1).max(100).default(3)])
        .parse([args[0], args[1]])
      if (args.length > 2) throw Error('Expected optional ID and attempt limit or --panel <path>')
      console.log(JSON.stringify(catalogue(id, calls)))
    }
  } catch (e) {
    console.error(JSON.stringify({ error: e instanceof Error ? e.message : 'Invalid input' }))
    process.exitCode = 1
  }
}
