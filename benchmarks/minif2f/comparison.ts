// A fixed paired experiment. No provider calls, disk writes or evaluation access here.
import assert from 'node:assert/strict'
import { writer } from '../../server/adapters.ts'
import { sha } from '../../verifier/official/pins.ts'
import { packet } from './cli.ts'
import { lockedPanel, strata, type Task } from './panel.ts'
import { representatives } from './screen.ts'

export const config = {
  campaign: 'minif2f-comparison-1',
  seed: 'matched-development-20261212',
  model: 'gpt-6-astra',
  effort: 'medium',
  caps: { calls: 73, tokens: 1000000, seconds: 5400 },
  slot: { calls: 1, tokens: 25000, seconds: 480 },
  generateMs: 240000,
  checkMs: 90000,
  minGain: 0.05,
  minDiscordant: 6,
  alpha: 0.05,
} as const
const rehearsal = '27e422c4f13e56190239faf1d0c11206f8c2dc852570ad2b1bdc3fcb8d49b83b'
const rank = (key: string) => sha(config.seed + '|' + key)
export function development() {
  const { chosen } = lockedPanel()
  const excluded = new Set([rehearsal, ...representatives().map((t) => t.statementHash)])
  const pool = chosen.filter((t) => t.split === 'Valid' && !excluded.has(t.statementHash))
  assert.equal(pool.length, 23)
  assert.equal(pool.filter((t) => t.induction).length, 2)
  const groups = strata.map((s) =>
    pool
      .filter((t) => t.stratum === s)
      .sort((a, b) => (rank(a.statementHash) < rank(b.statementHash) ? -1 : 1)),
  )
  const tasks = [0, 1, 2].flatMap((i) => groups.flatMap((g) => g.slice(i, i + 1)))
  assert.equal(tasks.length, 23)
  return tasks
}
export type Role = 'probe' | 'retry' | 'handoff' | 'fallback' | 'base' | 'step'
export type Observation = {
  role: Role
  proof: string | null
  ok: boolean
  log: string
  tokens: number
  ms: number
}
export type Job = { task: Task; role: Role; parent?: Observation }
export function prompt({ task, role, parent }: Job) {
  const clean = packet(task)
  const rules =
    'Plain tactics only. Do not use @, #, exact?, apply?, angle quotes, line comments, block comments, strings, tabs, or more than 100 lines or 6000 characters.'
  let data: object = clean
  if (role === 'handoff') {
    assert(parent?.role === 'probe' && parent.proof && !parent.ok && parent.log)
    data = { ...clean, previousProof: parent.proof, diagnostic: parent.log }
  } else if (role === 'base' || role === 'step') {
    assert(task.induction)
    data = {
      ...clean,
      definitions: 'def PSFamily (n : ℕ) : Prop := ' + task.induction,
      theorem:
        'candidate : ' +
        (role === 'base' ? 'PSFamily 0' : '∀ n : ℕ, PSFamily n → PSFamily (n + 1)'),
    }
  }
  return writer + '\n' + rules + '\n' + JSON.stringify(data)
}
export type Pair = {
  target: string
  stratum: string
  calls: Observation[]
  retry: boolean
  handoff: boolean
  staged: boolean | null
}
const first = (name: string) => Number.parseInt(rank(name).slice(0, 2), 16) % 2
export async function play(
  tasks: Task[],
  ask: (job: Job) => Promise<Observation>,
  checkpoint?: (t: Task, completed: Pair[]) => void,
  offset = { branches: 0, stages: 0 },
) {
  assert(tasks.length > 0)
  assert.equal(new Set(tasks.map((t) => t.family)).size, tasks.length)
  assert.equal(new Set(tasks.map((t) => t.statementHash)).size, tasks.length)
  tasks.forEach((t) => packet(t))
  let branch = first('handoff') + offset.branches,
    stage = first('stage') + offset.stages
  const rows: Pair[] = []
  for (const task of tasks) {
    checkpoint?.(task, rows)
    const calls: Observation[] = []
    const take = async (role: Role, parent?: Observation) => {
      const answer = await ask({ task, role, parent })
      assert.equal(answer.role, role)
      assert(!answer.ok || answer.proof)
      calls.push(answer)
      return answer
    }
    let staged: boolean | null = null
    const split = async () => {
      const base = await take('base')
      staged = base.ok && (await take('step', base)).ok
    }
    const splitFirst = !!task.induction && stage++ % 2 === 0
    if (splitFirst) await split()
    const probe = await take('probe')
    let retry = probe.ok,
      handoff = probe.ok
    if (!probe.ok) {
      if (probe.proof === null) retry = handoff = (await take('fallback')).ok
      else {
        const fresh = async () => {
          retry = (await take('retry')).ok
        }
        const repair = async () => {
          handoff = (await take('handoff', probe)).ok
        }
        for (const f of branch++ % 2 === 0 ? [fresh, repair] : [repair, fresh]) await f()
      }
    }
    if (task.induction && !splitFirst) await split()
    rows.push({ target: task.statementHash, stratum: task.stratum, calls, retry, handoff, staged })
  }
  return rows
}
// Exact two-sided binomial sign test on discordant families only.
export function exact(wins: number, losses: number) {
  const n = wins + losses
  let term = 1,
    sum = 1
  for (let k = 1; k <= Math.min(wins, losses); k++) {
    term *= (n - k + 1) / k
    sum += term
  }
  return Math.min(1, (2 * sum) / 2 ** n)
}
function usage(list: Observation[]) {
  return {
    calls: list.length,
    tokens: list.reduce((n, c) => n + c.tokens, 0),
    ms: list.reduce((n, c) => n + c.ms, 0),
  }
}
export function summary(rows: Pair[]) {
  const stagedRows = rows.filter((r) => r.staged !== null)
  const total = (subset: Pair[], key: 'retry' | 'handoff' | 'staged') => {
    const roles: Role[] = key === 'staged' ? ['base', 'step'] : ['probe', 'fallback', key]
    const list = subset.flatMap((r) => r.calls.filter((c) => roles.includes(c.role)))
    return { offered: subset.length, solved: subset.filter((r) => r[key]).length, ...usage(list) }
  }
  const all = rows.flatMap((r) => r.calls)
  const retryOnly = rows.filter((r) => r.retry && !r.handoff).length
  const handoffOnly = rows.filter((r) => !r.retry && r.handoff).length
  const discordant = retryOnly + handoffOnly
  const net = handoffOnly - retryOnly
  const p = exact(handoffOnly, retryOnly)
  const gain = rows.length ? net / rows.length : null
  const copies = (role: Role) =>
    rows.filter((r) => {
      const prior = r.calls.find((c) => c.role === 'probe')?.proof
      return prior && r.calls.find((c) => c.role === role)?.proof === prior
    }).length
  return {
    offered: rows.length,
    probeWins: all.filter((c) => c.role === 'probe' && c.ok).length,
    triggered: all.filter((c) => c.role === 'handoff').length,
    invalid: all.filter((c) => !c.proof).length,
    retry: total(rows, 'retry'),
    handoff: total(rows, 'handoff'),
    staged: total(stagedRows, 'staged'),
    stagedRetry: total(stagedRows, 'retry'),
    stagedHandoff: total(stagedRows, 'handoff'),
    both: rows.filter((r) => r.handoff && r.retry).length,
    neither: rows.filter((r) => !r.handoff && !r.retry).length,
    retryOnly,
    handoffOnly,
    copied: { retry: copies('retry'), handoff: copies('handoff') },
    discordant,
    net,
    gain,
    p,
    physical: usage(all),
    advance:
      rows.length === 23 &&
      gain !== null &&
      gain >= config.minGain &&
      discordant >= config.minDiscordant &&
      p < config.alpha,
  }
}
