// A descriptive breakdown of budgets on a completed and re-audited panel.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { localName } from './memory.ts'
import { audit, compare, design } from './panel.ts'
import type { Trial } from '../../server/team.ts'

type Slot = Pick<Trial, 'key' | 'outcome' | 'role' | 'tokens' | 'proof'>
export function breakdown(runs: Slot[][]) {
  const trials = runs.flat()
  const category = (key: string) =>
    key === 'plan' ? 'planning' : key === 'goal' ? 'final' : 'helper'
  const groups = Object.fromEntries(
    (['planning', 'helper', 'final'] as const).map((kind) => {
      const group = trials.filter((t) => category(t.key) === kind)
      return [
        kind,
        {
          calls: group.length,
          tokens: group.reduce((s, t) => s + t.tokens, 0),
          invalid: group.filter((t) => t.outcome === 'invalid').length,
          duplicates: group.filter((t) => t.outcome === 'duplicate').length,
          repairs: group.filter((t) => t.role === 'Repairer').length,
          checked: group.filter((t) => t.proof !== undefined).length,
          successes: group.filter(
            (t) =>
              t.outcome ===
              ({ planning: 'planned', helper: 'newLemma', final: 'goal' } as const)[kind],
          ).length,
        },
      ]
    }),
  )
  return {
    groups,
    runsWithNewHelper: runs.filter((a) => a.some((t) => t.outcome === 'newLemma')).length,
    checkedFinalsAfterNewHelper: runs.reduce((s, a) => {
      const first = a.findIndex((t) => t.outcome === 'newLemma')
      return (
        s +
        (first < 0
          ? 0
          : a.slice(first + 1).filter((t) => t.key === 'goal' && t.proof !== undefined).length)
      )
    }, 0),
    runsWithoutFinalCheck: runs.filter(
      (a) => !a.some((t) => t.key === 'goal' && t.proof !== undefined),
    ).length,
  }
}

if (import.meta.main) {
  const name = localName.parse(process.argv[2])
  // The descriptive counts must use exactly the bytes that passed audit.
  const files = new Map<string, string>()
  const read = (file: string) => {
    if (!files.has(file)) files.set(file, readFileSync(resolve('.data/team', file), 'utf8'))
    return files.get(file)!
  }
  const plan = design(JSON.parse(read(name + '.panel.json')))
  const json = (x: unknown) => JSON.stringify(x, null, 2) + '\n'
  assert.equal(read(name + '.order.json'), json(plan), 'Changed order')
  const results = audit(plan.rows, read)
  const analysis = { protocol: plan.protocol, results, ...compare(plan, results) }
  assert.equal(read(name + '.analysis.json'), json(analysis), 'Changed analysis')
  const data = Object.fromEntries(
    Object.entries(analysis.totals).map(([arm, total]) => {
      const runs = plan.rows
        .filter((r) => r.condition === arm)
        .map((r) =>
          read(r.config.name + '.jsonl')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
            .filter((e) => e.type === 'trial')
            .map((e) => e.trial),
        )
      const summary = breakdown(runs)
      const buckets = Object.values(summary.groups)
      for (const [key, expected] of [
        ['calls', total.attempts],
        ['tokens', total.tokens],
        ['invalid', total.invalid],
        ['duplicates', total.duplicates],
      ] as const) {
        assert.equal(
          buckets.reduce((s, b) => s + b[key], 0),
          expected,
        )
      }
      assert.equal(summary.groups.final.successes, total.successes)
      assert.equal(summary.groups.helper.successes, total.verifiedHelpers)
      return [arm, summary]
    }),
  )
  process.stdout.write(json(data))
}
