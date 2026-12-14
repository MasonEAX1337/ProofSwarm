// One local app-server per ephemeral writer. No session files, history import,
// API credentials, external tools, model fallback or shared directories.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { proofSchema, attemptSchema } from '../../server/proofs.ts'

export const model = 'gpt-6-astra'
export type Effort = 'medium' | 'xhigh'
const count = z.int().nonnegative()
const totals = z.object({
  inputTokens: count,
  cachedInputTokens: count,
  outputTokens: count,
  reasoningOutputTokens: count,
  totalTokens: count,
})
export const meter = totals.refine(
  (u) =>
    u.totalTokens === u.inputTokens + u.outputTokens &&
    u.inputTokens >= u.cachedInputTokens &&
    u.outputTokens >= u.reasoningOutputTokens &&
    u.outputTokens > 0,
)
export type Meter = z.infer<typeof totals>
export type Turn = {
  schema?: string
  response: string
  thread: string
  turn: string
  model: string
  effort: Effort
  usage: Meter
  cumulative: Meter
}
export function validateTurn(last: Meter, total: Meter, previous?: Meter) {
  meter.parse(last)
  meter.parse(total)
  for (const key of Object.keys(totals.shape) as (keyof Meter)[])
    assert.equal(last[key] + (previous?.[key] ?? 0), total[key], 'Meter mismatch')
}
export class SessionFault extends Error {
  usage: Meter | null
  constructor(tag: string, usage?: Meter) {
    super(tag)
    this.usage = usage ?? null
  }
}
const disabled = [
  'apps',
  'plugins',
  'hooks',
  'memories',
  'multi_agent',
  'multi_agent_v2',
  'shell_tool',
  'unified_exec',
  'image_generation',
  'in_app_browser',
]
const config = [
  'model_provider="openai"',
  'forced_login_method="chatgpt"',
  'web_search="disabled"',
  ...['computer-use', 'devrelay-gateway', 'node_repl'].map(
    (name) => 'mcp_servers.' + name + '.enabled=false',
  ),
]
export type Format = 'original' | 'attempt'
export function formatSchema(format: Format) {
  return format === 'attempt' ? attemptSchema : proofSchema
}
export function writerProcess(effort: Effort, format?: Format) {
  const outputSchema = formatSchema(format ?? 'original')
  const cwd = mkdtempSync(join(tmpdir(), 'proofswarm-ephemeral-'))
  const env = { ...process.env }
  for (const k of Object.keys(env))
    if (/^(OPENAI_|CODEX_API|CODEX_ACCESS|AZURE_|ANTHROPIC_)/.test(k)) delete env[k]
  const args = [
    'app-server',
    '--stdio',
    ...config.flatMap((c) => ['-c', c]),
    ...disabled.flatMap((f) => ['--disable', f]),
  ]
  const proc = spawn('codex', args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: proc.stdout })
  let next = 0,
    threadId = '',
    closed = false,
    previous: Meter | undefined
  // RPC data never enters the experiment ledger. Only hashed identities, the
  // validated meter, and a bounded proof response leave this adapter.
  type Message = Record<string, any>
  let onEvent: ((m: Message) => void) | undefined
  let active: { id: number; ok: (msg: Message) => void; fail: (e: Error) => void } | undefined
  const fail = () => active?.fail(Error('RPC unavailable'))
  proc.on('error', fail)
  proc.on('exit', fail)
  proc.stdin.on('error', fail)
  lines.on('line', (text) => {
    try {
      const msg = JSON.parse(text)
      if (msg.method) {
        if (msg.id != null) throw Error('Unexpected request')
        onEvent?.(msg)
      } else if (active && active.id === msg.id) {
        if (msg.error) throw Error('Request failed')
        active.ok(msg.result)
      }
    } catch {
      fail()
    }
  })
  const send = (m: Message) => proc.stdin.write(JSON.stringify(m) + '\n')
  function rpc(method: string, params: Message) {
    return new Promise<Message>((ok, fail) => {
      assert(!closed && proc.exitCode === null && !active)
      const id = ++next
      const timer = setTimeout(() => end(Error('RPC deadline')), 20000)
      const end = (error?: Error, result?: Message) => {
        clearTimeout(timer)
        active = undefined
        if (error) fail(error)
        else ok(result!)
      }
      active = { id, ok: (r) => end(undefined, r), fail: end }
      send({ method, params, id })
    })
  }
  async function open() {
    await rpc('initialize', {
      capabilities: { experimentalApi: true },
      clientInfo: { name: 'proofswarm', title: 'ProofSwarm', version: '1.0.0' },
    })
    send({ method: 'initialized' })
    assert.equal((await rpc('account/read', { refreshToken: false })).account?.type, 'chatgpt')
    const x = await rpc('thread/start', {
      model,
      modelProvider: 'openai',
      approvalPolicy: 'never',
      cwd,
      sandbox: 'read-only',
      ephemeral: true,
      environments: [],
      allowProviderModelFallback: false,
      config: { model_reasoning_effort: effort },
    })
    assert(
      x.model === model &&
        x.modelProvider === 'openai' &&
        x.reasoningEffort === effort &&
        x.sandbox.type === 'readOnly' &&
        x.approvalPolicy === 'never',
    )
    assert(
      x.thread.ephemeral &&
        x.thread.turns.length === 0 &&
        !x.thread.forkedFromId &&
        x.instructionSources.length === 0,
    )
    threadId = z.string().min(10).parse(x.thread.id)
    const inventory = await rpc('mcpServerStatus/list', { threadId })
    assert(
      !inventory.nextCursor &&
        inventory.data.every((s: Message) => Object.keys(s.tools).length === 0),
      'Unexpected tools',
    )
    return { thread: sha(threadId), model, effort }
  }
  async function ask(text: string, timeout: number): Promise<Turn> {
    assert(threadId && !active && !closed)
    let usage: Meter | undefined,
      cumulative: Meter | undefined,
      answer: string | undefined,
      turnId = '',
      users = 0
    let fault = false
    let finish!: (value: string) => void
    const done = new Promise<string>((resolve) => {
      finish = resolve
    })
    const timer = setTimeout(() => finish('deadline'), timeout)
    const exit = () => finish('transport')
    proc.once('exit', exit)
    onEvent = ({ method, params: p }) => {
      if (p?.threadId !== threadId) return
      if (p.turnId) {
        if (turnId && p.turnId !== turnId) fault = true
        turnId = p.turnId
      }
      if (method === 'thread/tokenUsage/updated') {
        const last = meter.safeParse(p.tokenUsage?.last)
        const total = meter.safeParse(p.tokenUsage?.total)
        if (last.success && total.success) {
          usage = last.data
          cumulative = total.data
        }
      }
      if (method === 'item/completed') {
        const a = p.item
        if (a.type === 'agentMessage') {
          if (answer !== undefined || a.phase !== 'final_answer' || a.memoryCitation) fault = true
          answer = a.text
        } else if (a.type === 'userMessage') {
          users++
          if (a.content?.length !== 1 || a.content[0].text !== text) fault = true
        } else if (a.type !== 'reasoning') fault = true
      }
      if (method === 'model/rerouted' || method === 'error' || method === 'thread/compacted')
        fault = true
      if (method === 'turn/completed')
        finish(p.turn.status === 'completed' && !p.turn.error ? p.turn.id : 'failed')
    }
    try {
      const reply = await rpc('turn/start', {
        threadId,
        input: [{ type: 'text', text }],
        model,
        effort,
        outputSchema,
        environments: [],
      })
      const ended = await done
      if (
        !usage ||
        !cumulative ||
        !turnId ||
        turnId !== reply.turn.id ||
        ended !== turnId ||
        fault ||
        users !== 1 ||
        typeof answer !== 'string'
      )
        throw new SessionFault(
          ended === 'deadline' ? 'deadline' : !usage ? 'meter' : 'turn-integrity',
          usage,
        )
      validateTurn(usage, cumulative, previous)
      previous = cumulative
      return {
        thread: sha(threadId),
        turn: sha(turnId),
        model,
        effort,
        usage,
        cumulative,
        ...(format ? { schema: sha(JSON.stringify(outputSchema)) } : {}),
        response: answer,
      }
    } catch (e) {
      if (e instanceof SessionFault) throw e
      throw new SessionFault('transport', usage)
    } finally {
      clearTimeout(timer)
      proc.off('exit', exit)
      onEvent = undefined
    }
  }
  function close() {
    closed = true
    lines.close()
    proc.stdin.end()
    proc.kill('SIGTERM')
    rmSync(cwd, { recursive: true, force: true })
  }
  return { open, ask, close }
}
