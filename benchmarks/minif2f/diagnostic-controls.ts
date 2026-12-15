import assert from 'node:assert/strict'
import { boundChecker } from './escalation-panel.ts'
import { extract, hash, type Task } from './panel.ts'
import { localize } from './diagnostic-localization.ts'
import { splice } from './targeted.ts'

export async function controls() {
  const [t] = extract(
    'theorem algebra_hint (P Q : Prop) (a : P) (k : P → Q) : Q ∧ P := by\n  sorry',
    'Valid',
  ).rows
  const task: Task = { ...t, opens: ['open Nat'], stratum: 'putnam' }
  const check = boundChecker({ tasks: [task], digest: hash([task]) })
  const script = 'classical\nhave h₁ : Q := by\n  exact missingDiagnosticTerm\nexact ⟨h₁, a⟩'
  const rejection = await check(task, script, 120000)
  assert(!rejection.ok && rejection.log.includes('missingDiagnosticTerm'))
  const gap = localize(task, script, rejection)
  assert(gap && gap.name === 'h₁' && gap.start === 1 && gap.stop === 3)
  const legacy = localize(task, script, { source: rejection.source, ok: false, log: rejection.log })
  assert.deepEqual(legacy, gap)
  const correct = splice(task, script, gap, 'exact k a')
  assert((await check(task, correct, 120000)).ok)
  const other = script.replace('⟨h₁, a⟩', '⟨h₁, anotherMissingTerm⟩')
  const multi = await check(task, other, 120000)
  assert(!multi.ok && multi.sites && multi.sites.length >= 2 && !localize(task, other, multi))
  return { position: 1, legacy: 1, accepted: 1, abstained: 1 }
}
if (import.meta.main) console.log(await controls())
