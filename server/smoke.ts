import { createRun, drive } from './runner.ts'
import { verifierReady } from './container.ts'
import { signedIn } from './adapters.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { summary } from '../shared.ts'

const live = process.argv.includes('--codex')
const team = process.argv.includes('--team')
if (!(await verifierReady())) throw Error('Run npm run verifier:build first.')
if (live && !(await signedIn())) throw Error('Run codex login on this computer.')
const r = createRun({
  engine: live ? 'proof' : 'repair',
  agents: team ? 3 : 1,
  policy: team ? 'adaptive' : 'single',
  problem: 'PS105',
  minutes: 5,
  budget: team ? 6 : 2,
})
mkdirSync('.data', { recursive: true })
const path = '.data/smoke-' + r.id + '.json'
console.log(r.engine, r.policy, '·', r.budget, 'attempts maximum')
await drive(r, () => writeFileSync(path, JSON.stringify(r, null, 2)))
for (const a of r.attempts)
  console.log(
    '#' + a.index,
    a.stage,
    a.state,
    a.revisionOf ? 'revision of #' + a.revisionOf : '',
    a.log,
  )
console.log(r.status, r.reason ?? '', summary([r]), path)
if (r.status !== 'Verified') process.exitCode = 1
