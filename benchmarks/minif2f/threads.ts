import { schema, type Format as ResearchFormat } from '../../server/campaign/director-schema.ts'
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
import { route } from '../../server/forecast/difficulty.ts'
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
  progress?: { commentary: number; partial: number }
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
// Retain a bounded reason for future failed turns. Never store raw events,
// provider error bodies, corrupt identities, or an untrusted partial response.
export const integrityIssue = z.enum([
  'changed_turn',
  'multiple_answers',
  'unexpected_phase',
  'memory_citation',
  'changed_input',
  'unexpected_item',
  'reroute',
  'provider_event',
  'compaction',
  'missing_cumulative',
  'missing_identity',
  'start_identity',
  'completion',
  'user_count',
  'missing_answer',
])
type IntegrityIssue = z.infer<typeof integrityIssue>
export function itemIssue(
  item: Record<string, any>,
  input: string,
  answered: boolean,
): IntegrityIssue | undefined {
  if (item.type === 'agentMessage') {
    if (answered) return 'multiple_answers'
    if (item.phase !== 'final_answer') return 'unexpected_phase'
    if (item.memoryCitation) return 'memory_citation'
  } else if (item.type === 'userMessage') {
    if (item.content?.length !== 1 || item.content[0]?.text !== input) return 'changed_input'
  } else if (item.type !== 'reasoning') return 'unexpected_item'
}
// The continuation accepts only explicitly tagged, pre-final progress.
// Count those items without retaining their text or using them as answers.
export function turnItems(input: string, phaseAware = false) {
  let issue: IntegrityIssue | undefined,
    answer: string | undefined,
    users = 0
  const progress = { commentary: 0, partial: 0 }
  function add(item: Record<string, any>) {
    if (issue) return
    if (
      phaseAware &&
      item.type === 'agentMessage' &&
      (item.phase === 'commentary' || item.phase === 'partial_answer')
    ) {
      if (answer !== undefined) issue = 'multiple_answers'
      else if (item.memoryCitation != null) issue = 'memory_citation'
      else if (typeof item.text !== 'string') issue = 'unexpected_item'
      else if (item.phase === 'commentary') progress.commentary++
      else progress.partial++
      return
    }
    issue = itemIssue(item, input, answer !== undefined)
    if (issue) return
    if (item.type === 'userMessage') users++
    if (item.type === 'agentMessage') {
      if (typeof item.text !== 'string') issue = 'missing_answer'
      else answer = item.text
    }
  }
  function finish() {
    if (users !== 1) issue ??= 'user_count'
    if (answer === undefined) issue ??= 'missing_answer'
    return { issue, answer: issue ? undefined : answer, progress }
  }
  return { add, finish }
}

export class SessionFault extends Error {
  usage: Meter | null
  issue?: IntegrityIssue
  constructor(tag: string, usage?: Meter, issue?: IntegrityIssue) {
    super(tag)
    this.usage = usage ?? null
    this.issue = issue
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
export type Format = 'original' | 'attempt' | 'rated'
type WriterFormat = ResearchFormat | Format | 'tactics' | 'partial'
export function formatSchema(format: WriterFormat) {
  if (
    format === 'director' ||
    format === 'researcher' ||
    format === 'investigator' ||
    format === 'peer'
  )
    return schema(format)
  // The transfer checker supplies := by. Constrain just the first token,
  // allowing by_cases, by_contra and nested blocks. Keep the independent
  // server-side filter unchanged even if the provider ignores the pattern.
  if (format === 'partial' || format === 'tactics') {
    const tactics = { type: 'string', pattern: '^\\s*([^\\sb]|b[^y]|by[A-Za-z0-9_])' }
    return {
      ...attemptSchema,
      properties: {
        ...attemptSchema.properties,
        proof: format === 'partial' ? { anyOf: [tactics, { type: 'null' }] } : tactics,
      },
    }
  }
  if (format === 'rated')
    return {
      ...attemptSchema,
      required: [...attemptSchema.required, 'route'],
      properties: { ...attemptSchema.properties, route: { type: 'string', enum: route.options } },
    }
  return format === 'attempt' ? attemptSchema : proofSchema
}
export function writerProcess(
  effort: Effort,
  format?: WriterFormat,
  phaseAware = false,
  instructions?: { baseInstructions: string; developerInstructions: string },
) {
  assert((format === 'peer') === !!instructions)
  if (instructions)
    assert(
      phaseAware &&
        instructions.baseInstructions.trim() &&
        instructions.developerInstructions.trim(),
    )
  if (phaseAware)
    assert(
      format === 'director' ||
        format === 'researcher' ||
        format === 'investigator' ||
        format === 'peer',
    )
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
      ...(instructions
        ? {
            baseInstructions: instructions.baseInstructions,
            developerInstructions: instructions.developerInstructions,
          }
        : {}),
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
      turnId = ''
    const items = turnItems(text, phaseAware)
    let fault: IntegrityIssue | undefined
    let finish!: (value: string) => void
    const done = new Promise<string>((resolve) => {
      finish = resolve
    })
    // Terminal status and accounting travel as separate notifications. Join
    // both for this turn only, including when cancellation races completion.
    let terminal: { id: string; status: string; error?: unknown } | undefined
    let meterTurn: string | undefined, started: string | undefined
    let expired = false
    let drain: ReturnType<typeof setTimeout> | undefined
    const joinTurn = () => {
      if (!terminal) return
      if (usage && cumulative) finish('terminal')
      else drain ??= setTimeout(() => finish('meter'), 5000)
    }
    const timer = setTimeout(() => {
      if (terminal) return
      expired = true
      drain = setTimeout(() => finish('deadline'), 20000)
      if (started)
        void rpc('turn/interrupt', { threadId, turnId: started }).catch(() => finish('deadline'))
    }, timeout)
    const exit = () => finish('transport')
    proc.once('exit', exit)
    onEvent = ({ method, params: p }) => {
      if (p?.threadId !== threadId) return
      if (p.turnId) {
        if (turnId && p.turnId !== turnId) fault = 'changed_turn'
        turnId = p.turnId
      }
      if (method === 'thread/tokenUsage/updated') {
        const last = meter.safeParse(p.tokenUsage?.last)
        const total = meter.safeParse(p.tokenUsage?.total)
        meterTurn = p.turnId
        usage = last.data
        cumulative = total.data
        joinTurn()
      }
      if (method === 'item/completed') {
        if (phaseAware && !p.turnId) fault = 'changed_turn'
        items.add(p.item)
      }
      if (method === 'model/rerouted') fault ??= 'reroute'
      if (method === 'error') fault ??= 'provider_event'
      if (method === 'thread/compacted') fault ??= 'compaction'
      if (method === 'turn/completed') {
        terminal = p.turn
        if (expired) {
          clearTimeout(drain)
          drain = undefined
        }
        joinTurn()
      }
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
      started = reply.turn.id
      const ended = await done
      if (ended !== 'terminal' || !terminal || !usage || !cumulative)
        throw new SessionFault(expired ? 'deadline' : ended)
      if (
        !turnId ||
        meterTurn !== turnId ||
        started !== turnId ||
        terminal.id !== turnId ||
        fault === 'changed_turn'
      )
        throw new SessionFault('turn-integrity', undefined, 'changed_turn')
      try {
        validateTurn(usage, cumulative, previous)
      } catch {
        throw new SessionFault('meter')
      }
      if (expired) throw new SessionFault('deadline', usage)
      if (terminal.status !== 'completed' || terminal.error) fault ??= 'completion'
      const { answer, issue, progress } = items.finish()
      fault ??= issue
      if (fault || typeof answer !== 'string')
        throw new SessionFault('turn-integrity', usage, fault ?? 'missing_answer')
      previous = cumulative
      return {
        thread: sha(threadId),
        turn: sha(turnId),
        model,
        effort,
        usage,
        cumulative,
        ...(format ? { schema: sha(JSON.stringify(outputSchema)) } : {}),
        ...(phaseAware ? { progress } : {}),
        response: answer,
      }
    } catch (e) {
      if (e instanceof SessionFault) throw e
      throw new SessionFault('transport')
    } finally {
      clearTimeout(timer)
      clearTimeout(drain)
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
