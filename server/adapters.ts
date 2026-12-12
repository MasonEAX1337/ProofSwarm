import { proofPacket, decodeProof, proofSchema, InvalidProof } from './proofs.ts'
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
const writer = readFileSync(new URL('../skills/proof-generation.md', import.meta.url), 'utf8')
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
      { timeout, cwd, env, killSignal: 'SIGKILL', maxBuffer: 2 ** 20 },
      (error, stdout, stderr) => {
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
export function usage(out: string) {
  const events = out.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)]
    } catch {
      return []
    }
  })
  const turns = events.filter((e) => e?.type === 'turn.completed' && e.usage)
  if (!turns.length) return {}
  const sum = (key: string) => turns.reduce((n, e) => n + Number(e.usage[key] || 0), 0)
  return {
    tokens: sum('input_tokens') + sum('output_tokens'),
    cached: sum('cached_input_tokens'),
    output: sum('output_tokens'),
  }
}
export async function codex(run: Run, a: Attempt, timeout: number) {
  if (!(await signedIn())) throw Error('ChatGPT login required. Run codex login, then resume.')
  const dir = await mkdtemp(join(tmpdir(), 'swarm-codex-'))
  try {
    const writing = run.engine === 'proof'
    await writeFile(join(dir, 'schema.json'), JSON.stringify(writing ? proofSchema : schema))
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
        ...(run.model === 'Codex default' ? [] : ['-m', run.model]),
        '--output-schema',
        'schema.json',
        '-o',
        'answer.json',
        '-',
      ],
      timeout,
      dir,
      (writing ? writer : skill) + '\n' + JSON.stringify(packet),
    )
    Object.assign(a, usage(result.out))
    if (result.code !== 0) throw Error(cliFailure(result.out))
    resetAuthIssue()
    try {
      const response = await readFile(join(dir, 'answer.json'), 'utf8')
      return writing ? decodeProof(response) : decodeActions(response, menu)
    } catch (err) {
      if (err instanceof InvalidProof) throw err
      if (writing) throw new InvalidProof('Return a JSON object with proof and note fields.')
      throw Error('Codex returned an invalid action sequence.')
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
