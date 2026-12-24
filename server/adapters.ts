import { guideAttempt } from './attempt.ts'
import { proofPacket, classifySubmission, attemptSchema, InvalidProof } from './proofs.ts'
import { replay, witnessMenu } from './witness.ts'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { strategy, type Attempt, type Run } from '../shared.ts'
import { tactics, visible } from './search.ts'

const installed = join(homedir(), '.local/lean-4.19.0-linux/bin/lean')
const lean = process.env.LEAN_BIN || (existsSync(installed) ? installed : 'lean')
const skill = readFileSync(new URL('../skills/proof-search.md', import.meta.url), 'utf8')
export const writer = readFileSync(
  new URL('../skills/proof-generation.md', import.meta.url),
  'utf8',
)
export let authIssue: string | undefined
export function resetAuthIssue() {
  authIssue = undefined
}
export function cliFailure(out: string) {
  if (/401|unauthorized|login required|sign in again|token could not be refreshed/i.test(out)) {
    authIssue = 'ChatGPT session rejected. Run codex login on the runner and refresh Settings.'
    return authIssue
  }
  return /usage.limit|quota|429|rate.limit/i.test(out)
    ? 'Codex usage limit reached. Resume when allowance resets.'
    : 'Codex failed. Check login, CLI version and model access.'
}
const env: NodeJS.ProcessEnv = { ...process.env, ELAN_TOOLCHAIN: 'leanprover/lean4:v4.19.0' }
for (const k of [
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'OPENAI_BASE_URL',
  'OPENAI_ORG_ID',
  'OPENAI_PROJECT_ID',
  'CODEX_ACCESS_TOKEN',
])
  delete env[k]
export const model = process.env.PROOFSWARM_MODEL || 'Codex default'
const maxBuffer = 2 ** 20
// A cut-off stream cannot be parsed as a proof verdict. Preserve only the
// typed limit and affected stream, never a prefix of the worker's output.
export class WorkerOutputLimit extends Error {
  stream: 'stdout' | 'stderr'
  bytes = maxBuffer
  constructor(stream: 'stdout' | 'stderr') {
    super('Worker output limit')
    this.stream = stream
  }
}
export class WorkerTimeout extends Error {
  constructor() {
    super('Worker timed out')
  }
}
export function execute(
  bin: string,
  args: string[],
  timeout: number,
  cwd = process.cwd(),
  input = '',
) {
  return new Promise<{ code: number; out: string }>((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      { timeout, cwd, env, killSignal: 'SIGKILL', maxBuffer },
      (error, stdout, stderr) => {
        if (String(error?.code) === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          const stream = error!.message.match(/^(stdout|stderr) maxBuffer length exceeded$/)?.[1]
          if (stream === 'stdout' || stream === 'stderr')
            return reject(new WorkerOutputLimit(stream))
        }
        if (error?.killed && error.signal === 'SIGKILL') return reject(new WorkerTimeout())
        if (error && (error.killed || typeof error.code !== 'number'))
          return reject(
            new Error(error.killed ? 'Worker timed out' : bin + ' unavailable or interrupted'),
          )
        resolve({ code: Number(error?.code ?? 0), out: stdout + '\n' + stderr })
      },
    )
    child.stdin?.on('error', () => {}).end(input)
  })
}
export async function signedIn() {
  try {
    const s = await execute('codex', ['login', 'status'], 5000)
    return s.code === 0 && /logged in using ChatGPT/i.test(s.out)
  } catch {
    return false
  }
}
export async function version() {
  try {
    const res = await execute(lean, ['--version'], 10000)
    return res.out.match(/Lean \(version 4\.19\.0,/)?.[0] ? 'Lean 4.19.0' : ''
  } catch {
    return ''
  }
}
export function audited(output: string, name: string) {
  const match = output
    .replace(/\s+/g, ' ')
    .match(
      new RegExp(
        "'" + name + "' (does not depend on any axioms|depends on axioms: \\[([^\\]]+)\\])",
      ),
    )
  return (
    !!match &&
    (!match[2] ||
      match[2]
        .split(',')
        .every((x) => ['propext', 'Classical.choice', 'Quot.sound'].includes(x.trim())))
  )
}
export async function verify(code: string, name = 'candidate', timeout = 15000) {
  const dir = await mkdtemp(join(tmpdir(), 'proofswarm-'))
  try {
    await writeFile(join(dir, 'Proof.lean'), code)
    const result = await execute(lean, ['-j1', 'Proof.lean'], timeout, dir)
    if (result.code !== 0 && !result.out.includes('error:'))
      throw Error('Lean failed to start. Check the toolchain.')
    return {
      ok: result.code === 0 && audited(result.out, name),
      log: result.out.trim().slice(-3000),
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['actions', 'note'],
  properties: {
    actions: { type: 'array', items: { type: 'integer' } },
    note: { type: 'string' },
  },
}
export function decodeActions(text: string, menu = tactics) {
  const data = z
    .object({
      actions: z
        .array(
          z
            .number()
            .int()
            .min(0)
            .max(menu.length - 1),
        )
        .min(1)
        .max(menu === witnessMenu ? 1 : 4),
      note: z.string().max(1000),
    })
    .parse(JSON.parse(text))
  return { tactic: data.actions.map((i) => menu[i]).join('\n  '), notes: data.note }
}
function events(out: string) {
  return out.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)]
    } catch {
      return []
    }
  })
}
export function usage(out: string) {
  const turns = events(out).filter((e) => e?.type === 'turn.completed')
  const valid = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  if (
    !turns.length ||
    turns.some(
      ({ usage: u }) =>
        !u ||
        !valid(u.input_tokens) ||
        !valid(u.output_tokens) ||
        (u.cached_input_tokens !== undefined &&
          (!valid(u.cached_input_tokens) || u.cached_input_tokens > u.input_tokens)),
    )
  )
    return {}
  const sum = (key: string) => turns.reduce((n, e) => n + Number(e.usage[key] || 0), 0)
  const tokens = sum('input_tokens') + sum('output_tokens')
  if (!valid(tokens)) return {}
  return {
    tokens,
    cached: sum('cached_input_tokens'),
    output: sum('output_tokens'),
  }
}
export type Settings = { model: string; effort: 'low' | 'medium' | 'high' }
type Rejection =
  | 'reroute'
  | 'turn-failed'
  | 'provider-error'
  | 'unexpected-item'
  | 'settings'
  | 'meter'
  | 'cli-exit'
// Keep only a fixed category and an unambiguous meter. The underlying provider
// events and the rejected answer never leave the ephemeral request.
export class InferenceFault extends Error {
  readonly category: Rejection
  readonly meter: { tokens: number; cached: number; output: number } | null
  constructor(message: string, category: Rejection, out: string) {
    super(message)
    this.category = category
    const totals = usage(out)
    this.meter =
      totals.tokens && events(out).filter((e) => e?.type === 'turn.completed').length === 1
        ? { tokens: totals.tokens, cached: totals.cached, output: totals.output }
        : null
  }
}

export function inferenceMetadata(out: string, settings: Settings) {
  const data = events(out)
  const observed = new Set<string>()
  const effort = new Set<string>()
  for (const event of data) {
    if (!event) continue
    if (event.model) observed.add(event.model)
    if (event.model_reasoning_effort) effort.add(event.model_reasoning_effort)
    if (event.reasoning_effort) effort.add(event.reasoning_effort)
    let category: Rejection | undefined
    if (event.type === 'model.rerouted' || event.type === 'model_reroute') category = 'reroute'
    else if (event.type === 'turn.failed') category = 'turn-failed'
    else if (event.type === 'error') category = 'provider-error'
    else if (event.item?.type && !['agent_message', 'reasoning'].includes(event.item.type))
      category = 'unexpected-item'
    if (category)
      throw new InferenceFault('Unexpected model event or tool invocation', category, out)
  }
  if (
    (settings.model === 'Codex default'
      ? observed.size > 1
      : [...observed].some((x) => x !== settings.model)) ||
    [...effort].some((x) => x !== settings.effort)
  )
    throw new InferenceFault('Inference configuration changed', 'settings', out)
  const totals = usage(out)
  if (!totals.tokens || data.filter((e) => e?.type === 'turn.completed').length !== 1)
    throw new InferenceFault('Missing or ambiguous usage', 'meter', out)
  return {
    ...totals,
    observedModel: [...observed][0] ?? null,
    observedEffort: [...effort][0] ?? null,
  }
}

// Study callers supply the entire frozen prompt. Never return raw provider logs.
export async function requestJSON(
  prompt: string,
  outputSchema: object,
  model: string,
  timeout: number,
  effort?: Settings['effort'],
) {
  if (!(await signedIn())) throw Error('ChatGPT login required. Run codex login, then resume.')
  const dir = await mkdtemp(join(tmpdir(), 'swarm-codex-'))
  try {
    await writeFile(join(dir, 'schema.json'), JSON.stringify(outputSchema))
    const result = await execute(
      'codex',
      [
        'exec',
        '--json',
        '--ignore-user-config',
        '--ephemeral',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '-c',
        'model_provider="openai"',
        '-c',
        'forced_login_method="chatgpt"',
        '-c',
        'features.shell_tool=false',
        ...(model === 'Codex default' ? [] : ['-m', model]),
        ...(effort
          ? [
              '-c',
              'model_reasoning_effort=' + JSON.stringify(effort),
              '-c',
              'web_search="disabled"',
              '--disable',
              'apps',
              '--disable',
              'plugins',
              '--disable',
              'memories',
              '--disable',
              'multi_agent',
              '--disable',
              'unified_exec',
            ]
          : []),
        '--output-schema',
        'schema.json',
        '-o',
        'answer.json',
        '-',
      ],
      timeout,
      dir,
      prompt,
    )
    if (result.code !== 0) throw new InferenceFault(cliFailure(result.out), 'cli-exit', result.out)
    resetAuthIssue()
    const metadata = effort ? inferenceMetadata(result.out, { model, effort }) : usage(result.out)
    const response = await readFile(join(dir, 'answer.json'), 'utf8').catch(() => '')
    return { response, metadata }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function codex(run: Run, a: Attempt, timeout: number) {
  const writing = run.engine === 'proof'
  const menu = run.problem === replay.id ? witnessMenu : tactics
  const packet = writing
    ? proofPacket(run, a)
    : {
        strategy: strategy(run, a.branch),
        maxActions: menu === witnessMenu ? 1 : 4,
        definitions: run.target.definitions,
        goal: a.stage === 'lemma' ? run.target.lemma : run.target.goal,
        helper: a.sharedFrom != null ? run.target.lemma : null,
        history: visible(run, a.branch)
          .slice(-8)
          .map((m) => [m.stage, m.tactic, m.state, m.log?.slice(-400), m.notes]),
        menu: menu.map((s, i) => [i, s]),
      }
  const { response, metadata } = await requestJSON(
    (writing ? guideAttempt(writer, run.target.goal) : skill) + '\n' + JSON.stringify(packet),
    writing ? attemptSchema : schema,
    run.model,
    timeout,
    run.control?.context.collection?.effort,
  )
  Object.assign(a, metadata)
  if (writing) {
    const value = classifySubmission(response, true)
    if (!value.ok)
      throw new InvalidProof(
        'Proof submission rejected (' +
          value.reason +
          '). Return a concrete tactic body within the format limits.',
      )
    return { tactic: value.tactic, notes: value.notes }
  }
  try {
    return decodeActions(response, menu)
  } catch {
    throw Error('Codex returned an invalid action sequence.')
  }
}
