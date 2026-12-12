import { mkdirSync, writeFileSync } from 'node:fs'
import { suite as problems } from './problems.ts'
import { createRun, drive } from './runner.ts'
import { version, signedIn } from './adapters.ts'
import { summary, type Run } from '../shared.ts'

const budget = Number(process.env.ATTEMPTS || 9)
const engine = process.argv.includes('--codex') ? 'codex' : 'local'
if (!Number.isInteger(budget) || budget < 1 || budget > 30) throw Error('ATTEMPTS must be 1–30')
const lean = await version()
if (!lean) throw Error('Install Lean 4.19.0 first')
if (engine === 'codex' && !(await signedIn())) throw Error('ChatGPT login required')
const runs: Run[] = []
const cohort = new Date().toISOString().replaceAll(':', '-')
mkdirSync('.data', { recursive: true })
for (const [i, target] of problems.entries()) {
  const order = ['independent', 'adaptive'] as const
  for (const policy of i % 2 ? [...order].reverse() : order) {
    const run = createRun(
      { problem: target.id, policy, budget, agents: 3, engine, minutes: 10 },
      cohort,
    )
    runs.push(run)
    await drive(run, () =>
      writeFileSync('.data/' + cohort + '.json', JSON.stringify({ lean, runs }, null, 2)),
    )
    console.log(target.id, policy, run.status, run.attempts.length)
    if (run.status === 'Paused') throw Error(run.reason)
  }
}
for (const policy of ['independent', 'adaptive']) {
  console.log(policy, summary(runs.filter((r) => r.policy === policy)))
}
console.log('Full trace in .data/' + cohort + '.json')
