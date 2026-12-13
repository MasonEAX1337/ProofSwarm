// Public commands are offline except for the explicit, digest-checked fetch.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { lockedPanel, sources, extract, type Task } from './panel.ts'
import { candidate, inspect, typecheck, verify } from './verify.ts'
import { contestWorker } from '../../server/mathlib.ts'

const submission = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), proof: z.string() }).strict(),
  z.object({ kind: z.literal('base'), proof: z.string() }).strict(),
  z.object({ kind: z.literal('step'), proof: z.string() }).strict(),
  z.object({ kind: z.literal('combine'), base: z.string(), step: z.string() }).strict(),
])

export function packet(t: Task) {
  assert.equal(t.split, 'Valid', 'Holdout sealed')
  return {
    lean: '4.33.1',
    imports: ['Mathlib'],
    ...(t.opens ? { opens: t.opens } : { scopes: ['Real', 'Nat', 'Topology', 'Polynomial'] }),
    theorem: 'candidate ' + t.statement,
  }
}
export async function controls() {
  const [fixture] = extract(
    'theorem induction_fixture (n : ℕ) : n + n = 2 * n := by\n  sorry',
    'Valid',
  ).rows
  const base = 'simp [PSFamily]',
    step = 'intro n ih\nunfold PSFamily at *\nomega'
  for (const [sub, want] of [
    [{ kind: 'direct', proof: 'omega' }, true],
    [{ kind: 'direct', proof: 'skip' }, false],
    [{ kind: 'combine', base, step }, true],
    [{ kind: 'combine', base, step: 'skip' }, false],
  ] as const) {
    const code = candidate(fixture, sub)
    const checked = inspect(code, 'candidate', await contestWorker(code, 180000))
    assert.equal(checked.ok, want, 'Unexpected control result: ' + checked.log.slice(-400))
    if (!want) assert.match(checked.log, /unsolved goals/)
  }
  return { accepted: 2, rejected: 2 }
}
export async function main(args: string[]) {
  const [cmd, id, file, ...extra] = args
  if (extra.length) throw Error('Too many arguments')
  if (cmd === 'fetch' && !id) {
    sources(undefined, true)
    return lockedPanel().seal
  }
  if (cmd === 'inspect' && !id) return lockedPanel().seal
  if (cmd === 'check' && !id) return { ...(await typecheck()), controls: await controls() }
  const development = lockedPanel().chosen.filter((t) => t.split === 'Valid')
  if (cmd === 'development' && !id)
    return development.map(({ id, stratum, tier, induction, statementHash }) => ({
      id,
      stratum,
      tier,
      staged: !!induction,
      statementHash,
    }))
  if ((cmd === 'packet' || cmd === 'verify') && id) {
    const task = development.find((t) => t.id === id)
    if (!task) throw Error('Expected a selected development ID')
    if (cmd === 'packet' && !file) return packet(task)
    if (cmd === 'verify' && file)
      return verify(task, submission.parse(JSON.parse(readFileSync(file, 'utf8'))))
  }
  throw Error(
    'Expected fetch, inspect, check, development, packet <id> or verify <id> <submission.json>',
  )
}

if (import.meta.main) {
  try {
    const result = await main(process.argv.slice(2))
    console.log(JSON.stringify(result, null, 2))
    if ('ok' in result && !result.ok) process.exitCode = 2
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'Invalid input')
    process.exitCode = 1
  }
}
