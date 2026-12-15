import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { qualifiedPacket } from '../../benchmarks/campaign/gates.ts'
import { sha } from '../../verifier/official/pins.ts'
import { byId, moduleContext } from '../official.ts'
import { helperWorker, officialWorker } from '../mathlib.ts'
import { inspectHelper } from '../lemmas.ts'
import { type BudgetLedger } from '../forecast/ledger.ts'
import { hash, inventory, environment, noAnswer, type Candidate } from './manifest.ts'
import { read, readPool, verifyStored, folder } from './store.ts'
import { generate, leanFailure } from './official.ts'

type Row = Pick<Candidate, 'id' | 'family'> & { ok: boolean; fault: boolean; source?: string }
export type Packet = {
  // Absent only on historical packets. Their exact prompts remain auditable.
  format?: 'tactics'
  target: Candidate
  qualified: string
  helper: string
  context: string
  identity: string
  parent: string
  screen: string
  inventory: string
  environment: ReturnType<typeof environment>
  policy: string
}

export function firstCandidate(pool: Candidate[], rows: Row[], prior: string) {
  const seen = new Set([prior])
  const candidates = pool.filter((c) => c.split && !seen.has(c.family) && seen.add(c.family))
  assert.equal(rows.length, candidates.length, 'Incomplete screening')
  for (const [i, c] of candidates.entries()) {
    const row = rows[i]
    assert(
      !row.fault && row.family === c.family && row.id === c.id,
      'Screened family or ordering changed',
    )
  }
  const winner = candidates[rows.findIndex((r) => r.ok === true)]
  assert(winner, 'No type-qualified family')
  return winner
}

// Re-elaborate the selected declarations with their original expected types.
// Check each constant against its pinned counterpart by definitional equality.
// Scope and abbreviations never enter the submitted proof environment.
export function definitions(ns: string, names: string[], raw: string) {
  assert(/^[A-Za-z_]\w*$/.test(ns) && ns !== 'ProofSwarmDefinitions')
  const prefix = raw.split(new RegExp('^namespace ' + ns + '[ \\t]*$', 'm'))
  assert.equal(prefix.length, 2, 'Ambiguous namespace')
  const directive = prefix[0].trimEnd().split('\n').at(-1) ?? ''
  const scope = /^open (?:Filter|Real|Filter Real)$/.test(directive) ? [directive] : []
  const blocks = new Map<string, string>()
  for (const match of prefix[1].matchAll(
    /^(?:(?:noncomputable )?def|abbrev) ([\p{L}_][\p{L}\p{N}_]*)(?= |:)[^\n]*(?:\n +[^\n]+)*/gmu,
  )) {
    assert(!blocks.has(match[1]), 'Duplicate definition')
    blocks.set(match[1], match[0])
  }
  const selected = new Set<string>()
  function visit(name: string) {
    if (selected.has(name)) return
    const block = blocks.get(name)
    assert(
      block &&
        block.length < 1400 &&
        !noAnswer.test(block) &&
        !/\n +(?:end|section|namespace|open|export|notation|attribute|set_option|initialize|abbrev|def|noncomputable|variable)\b/u.test(
          block,
        ) &&
        !/[#;"`@\\\x00-\x09\x0b-\x1f]|\b(?:where|macro|unsafe|syntax|instance|unseal|opaque|run_cmd|deriving|elab)\b/u.test(
          block,
        ),
      'Unsupported definition',
    )
    assert.equal(block.split(':=').length, 2)
    selected.add(name)
    for (const word of block.split(':=')[1].match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? [])
      if (blocks.has(word)) visit(word)
  }
  for (const name of names) visit(name)
  if (!selected.size) return { context: '', checks: '' }
  assert(selected.size <= 5)
  const declarations: string[] = []
  const checks: string[] = []
  for (const [name, text] of blocks) {
    if (!selected.has(name)) continue
    const header = text.replace(/\s+/g, ' ').split(':=')[0].trim()
    assert(
      /^(?:noncomputable )?def \w+\s*(\([a-zA-Z_]\w* : [^()]+\))?\s*:\s*[^:]+$/.test(header) ||
        (/^abbrev [\p{L}_][\p{L}\p{N}_]*$/u.test(header) && !text.includes('\n')),
      'Unsupported declaration',
    )
    declarations.push(text)
    checks.push(
      'example : @ProofSwarmDefinitions.' + name + ' = @' + ns + '.' + name + ' := by rfl',
    )
  }
  const render = (name: string) => [...scope, 'namespace ' + name, ...declarations, 'end ' + name]
  return {
    context: render(ns).join('\n'),
    checks: ['section', ...render('ProofSwarmDefinitions'), ...checks, 'end'].join('\n'),
  }
}

export function material(c: Candidate) {
  const { qualified, parts, code, names } = qualifiedPacket(c)
  assert.equal(parts.length, 2)
  assert.equal(parts[0].key, 'h1')
  const { context, checks } = definitions(c.id.split('.')[0], names, moduleContext(c.id) ?? '')
  const identity = code.replace('theorem ps_packet', checks + '\ntheorem ps_packet')
  return { qualified, helper: parts[0].statement, context, identity, screenSource: sha(code) }
}

export function prepareTransfer(ledger: BudgetLedger, digest: string): Packet {
  assert.match(digest, /^[0-9a-f]{64}$/)
  const prior = verifyStored(ledger)
  assert(prior.target && ['verified_in_budget', 'stopped_with_evidence'].includes(prior.status))
  const screen = read(join(folder, 'gates-' + digest.slice(0, 12) + '.json'))
  assert.equal(hash(screen), digest)
  assert.equal(screen.ledger, prior.digest)
  assert.equal(screen.inventory, prior.plan.inventoryHash)
  assert(screen.calls === 0 && !screen.T17.passed)
  const pool = readPool(screen.inventory)
  assert.equal(hash(inventory()), screen.inventory, 'Exposure register changed')
  const target = firstCandidate(pool.candidates, screen.T17.rows, prior.target.family)
  const { screenSource, ...m } = material(target)
  assert.equal(screenSource, screen.T17.rows.find((r: Row) => r.ok).source)
  const env = environment()
  assert.equal(env.image, prior.plan.environment.image)
  assert.equal(env.model, prior.plan.environment.model)
  assert.match(env.revision, /^[a-f0-9]{40}$/)
  assert(env.cli.startsWith('codex-cli '))
  const policy = hash(
    [
      'server/campaign/transfer.ts',
      'server/campaign/transfer-evidence.ts',
      'server/campaign/transfer-input.ts',
      'server/campaign/official.ts',
      'server/campaign/live.ts',
      'benchmarks/campaign/transfer.ts',
      'benchmarks/campaign/gates.ts',
      'benchmarks/minif2f/threads.ts',
      'server/lemmas.ts',
      'server/attempt.ts',
      'server/proofs.ts',
    ].map((x) => sha(readFileSync(x, 'utf8'))),
  )
  return {
    target,
    format: 'tactics',
    ...m,
    parent: prior.digest,
    screen: digest,
    inventory: screen.inventory,
    environment: env,
    policy,
  }
}

export async function preflight(
  packet: Pick<Packet, 'target' | 'identity' | 'qualified'>,
  timeout: number,
) {
  const { target, identity } = packet
  const t = byId(target.id)!
  const end = Date.now() + timeout
  const remaining = (ms: number) => {
    const budget = Math.min(end - Date.now(), ms)
    assert(budget > 0)
    return budget
  }
  const code = generate(
    target,
    {
      key: 'goal',
      slot: 0,
      role: 'incomplete',
      statement: packet.qualified,
      dependencies: [],
      proof: 'skip',
    },
    [],
  )
  const incomplete = await officialWorker(t, code, remaining(180000))
  assert(
    !incomplete.ok && leanFailure(incomplete.log) && incomplete.log.includes('unsolved goals'),
    'Failed incomplete control',
  )
  const raw = await helperWorker(target.module, identity, remaining(120000))
  const v = inspectHelper(identity, 'ps_packet', raw.code, raw.out)
  return {
    ok: v.ok,
    receipt: {
      incompleteWorker: incomplete.worker,
      incomplete: sha(code),
      diagnostic: sha(incomplete.log),
      worker: raw.worker,
      identity: sha(identity),
      log: v.log,
      receipt: v.ok ? v.receipt : null,
    },
  }
}
