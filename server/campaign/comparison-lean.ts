import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  notedStatement,
  putnamOriginal,
  putnamPool,
} from '../../benchmarks/minif2f/escalation-panel.ts'
import { conflict, extract, sources } from '../../benchmarks/minif2f/panel.ts'
import { putnam } from '../../benchmarks/minif2f/scaling-panel.ts'
import { proofnet } from '../../benchmarks/minif2f/proofnet.ts'
import { sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { capabilityWriter, check, diagnose, policy } from './capability-lean.ts'
import { decode } from './capability.ts'
import { hash } from './manifest.ts'
import { challengeSelection } from './challenge.ts'
import { adaptiveKey, inspectHandoff } from './handoff.ts'
import { upstreamSource } from './handoff-lean.ts'
import { locate } from './decomposition.ts'
import { read, retain, root } from './store.ts'
import { key, limits, order, type ReviewInput, type TrialIO, type TrialPlan } from './comparison.ts'

export function selection(db: BudgetLedger) {
  const parent = inspectHandoff(db, adaptiveKey)
  const receipt = read(join(root, 'receipts', adaptiveKey + '.json'))
  assert(parent.status === 'verified' && parent.digest === receipt.ledger)
  const first = globSync(join(root, adaptiveKey, 'replay-*.json')).sort()[0]
  const replay = read(first)
  assert(
    replay.ledger === parent.digest &&
      replay.cooperation &&
      replay.term.used &&
      !replay.deletion.ok &&
      replay.inBudget,
  )
  const previous = challengeSelection(db),
    mini = sources()
  const seen = [
    ...extract(mini.Valid, 'Valid').rows,
    ...extract(mini.Test, 'Test').rows,
    ...putnam(),
    ...putnamPool(),
    ...proofnet().tasks,
    previous.target,
    parent.plan.target,
  ]
  const ranked = putnamPool(false, notedStatement)
    .filter(
      (t) =>
        t.split === 'Valid' &&
        t.tier === 'advanced' &&
        /[56]$/.test(t.id) &&
        !seen.some((s) => conflict(s, t)),
    )
    .map((t) => ({ t, rank: sha('one-family-v1|' + t.statementHash) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : 1))
  const target = ranked[0].t
  assert.equal(
    target.statementHash,
    'ecab900432897ae7a94966945eafe868291e0d3479b404ac139f9910c06c3111',
  )
  const ledgers = []
  for (const file of globSync('.data/**/*.sqlite').sort()) {
    const b = new DatabaseSync(file, { readOnly: true })
    try {
      if (
        !b
          .prepare('pragma table_info(events)')
          .all()
          .some((x) => x.name === 'body')
      )
        continue
      const other: unknown = b
        .prepare(
          'select campaign from events where campaign<>? and (instr(body,?) or instr(body,?) or instr(body,?)) limit 1',
        )
        .get(key, target.id, target.statementHash, sha(target.family))
      assert(!other, 'Prior exposure in ' + file)
      ledgers.push(file)
    } finally {
      b.close()
    }
  }
  const { source: _, ...upstream } = putnamOriginal(target, 'skip')
  const ranks = ranked.map((x) => x.rank)
  return {
    target,
    history: hash([
      parent.digest,
      hash(replay),
      previous.history,
      seen.map((x) => x.statementHash),
      ranks,
      ledgers,
      upstream,
    ]),
    inventory: {
      ledgers: ledgers.length,
      candidates: ranked.length,
      order: order(target.statementHash),
      upstream,
    },
  }
}
export function prepare(db: BudgetLedger) {
  const { target, history, inventory } = selection(db)
  return {
    target,
    history,
    inventory,
    caps: limits,
    ...policy([
      'server/campaign/comparison.ts',
      'server/campaign/comparison-lean.ts',
      'server/campaign/decomposition.ts',
      'server/campaign/challenge.ts',
      'server/campaign/handoff.ts',
      'server/campaign/handoff-lean.ts',
      'server/campaign/scaling.ts',
      'server/campaign/store.ts',
      'server/campaign/manifest.ts',
      'benchmarks/minif2f/diagnostic-localization.ts',
      'benchmarks/campaign/comparison.ts',
      'benchmarks/campaign/comparison-replay.ts',
      'benchmarks/campaign/decomposition.ts',
      'benchmarks/campaign/comparison-control.ts',
      'docs/comparison.md',
    ]),
  }
}

export const original: TrialIO['original'] = (t, proof, helper, p) => {
  if (helper && p) return upstreamSource(p, helper, proof).code
  const { source } = putnamOriginal(t, proof)
  const at = source.indexOf('/--')
  assert(at > 0)
  return source.slice(0, at) + 'set_option maxHeartbeats 4000000\n' + source.slice(at)
}
export function archiveSource(dir: string, code: string) {
  const name = join(dir, 'sources', sha(code) + '.lean')
  retain(name, code)
  return name
}
export function independent(dir: string) {
  mkdirSync(join(dir, 'sources'), { recursive: true, mode: 0o700 })
  return async (input: ReviewInput): ReturnType<TrialIO['review']> => {
    for (const { code } of input.checked)
      assert.equal(readFileSync(join(dir, 'sources', sha(code) + '.lean'), 'utf8'), code)
    for (const code of [input.blank, input.upstream, input.without])
      if (code) archiveSource(dir, code)
    const path = join(dir, 'review-' + hash(input) + '.json')
    retain(path, input)
    const host = execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { encoding: 'utf8' },
    ).trim()
    assert(host.startsWith('unix://'))
    const home = mkdtempSync(join(tmpdir(), 'proofswarm-review-'))
    try {
      const result = execFileSync(
        process.execPath,
        ['benchmarks/campaign/comparison-replay.ts', path],
        {
          env: {
            HOME: home,
            CODEX_HOME: join(home, 'codex'),
            PATH: process.env.PATH,
            DOCKER_HOST: host,
          },
          encoding: 'utf8',
          timeout: 1500000,
          maxBuffer: 2 ** 22,
        },
      )
      return JSON.parse(result)
    } finally {
      rmSync(home, { force: true, recursive: true })
    }
  }
}

export function liveIO(plan: TrialPlan, dir: string) {
  const writers = new Map<string, ReturnType<typeof capabilityWriter>>()
  const io: TrialIO = {
    async write(role, prompt, reset) {
      const id = role === 'opening' ? 'solo' : role
      if (reset) {
        assert(!writers.has(id))
        let opening = role === 'opening'
        const writer = capabilityWriter(plan, undefined, (text) => {
          const a = decode(text)
          const isPlan = opening
          opening = false
          if (!isPlan || !a.proof) return a
          const proposal = JSON.parse(text).note.trim()
          return proposal ? { proof: a.proof, proposal, queries: [] } : a
        })
        writers.set(id, writer)
      }
      return writers.get(id)!.write(prompt, reset)
    },
    async check(code) {
      archiveSource(dir, code)
      return check(code)
    },
    diagnose,
    locate,
    original,
    review: independent(dir),
  }
  return {
    io,
    close() {
      for (const w of writers.values()) w.close()
    },
  }
}
