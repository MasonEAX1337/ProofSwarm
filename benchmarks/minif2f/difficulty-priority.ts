// Exploratory replay only. Cost is unknown beyond the first unobserved
// follow-up in each order. Never substitute a free repair or impute a win.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { repairPriority } from '../../server/forecast/difficulty.ts'
import { sumCost, type Family } from './difficulty-evidence.ts'
import { verified } from './third-evidence.ts'

export function repairCurve(rows: Family[]) {
  const probe = sumCost(rows.map((r) => r.first.cost))
  const direct = rows.filter((r) => verified(r.first)).length
  const eligible = rows.filter((r) => r.first.status === 'rejected')
  const lookup = new Map(eligible.map((r) => [r.family, r]))
  const plan = repairPriority(
    eligible.map(({ family, first }) => ({ family, status: first.status, route: first.route })),
  )
  function replay(order: string[]) {
    let solved = direct,
      spent = probe
    const curve = [{ repairs: 0, solved, spent }]
    for (const family of order) {
      const r = lookup.get(family)
      assert(r)
      if (!r.second) return { curve, blocked: true }
      spent = sumCost([spent, r.second.cost])
      if (verified(r.second)) solved++
      curve.push({ repairs: curve.length, solved, spent })
    }
    return { curve, blocked: false }
  }
  return {
    mode: plan.mode,
    enabled: plan.enabled,
    exploratory: true,
    offered: rows.length,
    eligible: eligible.length,
    direct,
    original: replay(plan.original),
    proposed: replay(plan.proposed),
  }
}

if (import.meta.main) {
  const [cmd, ...extra] = process.argv.slice(2)
  assert(!extra.length && (cmd === 'demo' || cmd === 'stdin'), 'Use demo or stdin')
  const input =
    cmd === 'demo'
      ? [
          { family: 'a', status: 'rejected', route: 'partial' },
          { family: 'b', status: 'rejected', route: 'complete' },
          { family: 'c', status: 'rejected', route: 'none' },
        ]
      : JSON.parse(readFileSync(0, 'utf8'))
  console.log(JSON.stringify(repairPriority(input), null, 2))
}
