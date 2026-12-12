// Produce review inputs only. No provider, approved configs or training writes.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { remainingCandidates } from '../study/plan.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { followUp, shortlist } from './selection.ts'

if (import.meta.main) {
  const base = resolve(import.meta.dirname, '../../.data/team')
  const follow = process.argv[3] === '--follow-up'
  assert.ok(process.argv.length <= 4 || (follow && process.argv.length === 5))
  const path = resolve(base, follow ? 'memory-02.candidates.json' : 'candidates.json')
  const selection = (follow ? followUp : shortlist)(remainingCandidates())
  const text = JSON.stringify(selection, null, 2) + '\n'
  const mode = process.argv[2]
  if (mode === '--save') {
    mkdirSync(base, { recursive: true })
    writeFileSync(path, text, { mode: 0o600, flag: 'wx' })
  } else if (mode === '--check') {
    assert.equal(sha(readFileSync(path)), sha(text), 'Screening inputs changed')
  } else assert.equal(mode, undefined, 'Expected --save or --check')
  console.log('Candidate SHA-256', sha(text))
  console.log('Five scheduling targets and four training/evaluation pairs. No runs authorized.')
}
