// A fixed, solver-free measurement on one development representative per stratum.
// No live provider, rankings or eligibility changes.
import { lockedPanel, strata } from './panel.ts'
import { verify } from './verify.ts'

export const tactic = 'first | (norm_num <;> done) | (ring <;> done) | omega | linarith | nlinarith'
export function representatives() {
  const { chosen } = lockedPanel()
  return strata.map((s) => chosen.find((t) => t.split === 'Valid' && t.stratum === s)!)
}
export async function screen() {
  const rows = []
  for (const task of representatives()) {
    const start = performance.now()
    const result = await verify(task, { kind: 'direct', proof: tactic })
    rows.push({
      id: task.id,
      stratum: task.stratum,
      elapsedMs: Math.round(performance.now() - start),
      result,
    })
  }
  return {
    tactic,
    providerCalls: 0,
    accepted: rows.filter((x) => x.result.solved).length,
    checked: rows.length,
    rows,
  }
}
if (import.meta.main) {
  if (process.argv.length !== 2) throw Error('No options accepted')
  console.log(JSON.stringify(await screen(), null, 2))
}
