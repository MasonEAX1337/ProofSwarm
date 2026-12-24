import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { audited, execute, WorkerTimeout } from './adapters.ts'
import {
  assertPinned,
  dir,
  fc,
  linuxVolume,
  oma,
  root,
  versions,
  sha,
} from '../verifier/official/pins.ts'
import type { Problem } from '../shared.ts'

const verdictSchema = z
  .object({
    verdict: z.enum(['accepted', 'rejected', 'fault']),
    reason: z.string(),
    log: z.string(),
    file: z.string(),
    problem: z.string(),
    ok: z.boolean(),
    imports: z.string().optional(),
    theorem: z.string().optional(),
    target: z.string().nullish(),
    errors: z.array(z.string()),
  })
  .passthrough()

export function inspectOfficial(t: Problem, code: string, status: number, value: unknown) {
  const parsed = verdictSchema.safeParse(value)
  if (!parsed.success) throw Error('Missing or malformed Left to Solve verdict.')
  const verdict = parsed.data
  const log = verdict.reason + '\n' + verdict.log
  if (verdict.file !== 'proofs/' + t.id + '.lean' || verdict.problem !== t.id || !t.official)
    throw Error('Wrong problem in checker verdict.')
  if (status === 1 && verdict.verdict === 'rejected' && !/killed|timeout:/i.test(verdict.reason))
    return { ok: false, log, receipt: undefined }
  const audit = verdict.log.match(/^OMA_AUDIT_[a-f0-9]{32}\n('OMA\.solution' [^\n]*)/m)
  if (
    !/^OMA guard: ok$/m.test(verdict.log) ||
    !audit ||
    !audited(audit[1], 'OMA.solution') ||
    status !== 0 ||
    verdict.verdict !== 'accepted' ||
    !verdict.ok ||
    verdict.errors.length ||
    verdict.theorem !== 'OMA.solution' ||
    verdict.imports !== t.official.module ||
    verdict.target !== t.official.target
  )
    throw Error('Official checker failed. ' + log)
  return { ok: true, log, receipt: { ...versions, sha256: sha(code), verdict } }
}

const prefixFile = resolve(root, 'lean-prefix')
type Installation = { volume: string } | { prefix: string }

export function checkerMounts(installation: Installation) {
  if ('volume' in installation) {
    const mount = (subpath: string, to: string) => [
      '--mount',
      `type=volume,src=${installation.volume},volume-subpath=${subpath},dst=${to},readonly,volume-nocopy`,
    ]
    return [
      ...mount('lean', '/opt/lean'),
      ...mount('fc', '/template'),
      ...mount('oma', '/pinned'),
      '--env',
      'PROOFSWARM_CHECKSUMS=' + readFileSync(resolve(dir, 'SHA256SUMS'), 'utf8'),
      '--env',
      'PROOFSWARM_FC=' + versions.formalConjectures,
      '--env',
      'PROOFSWARM_MATHLIB=' + versions.mathlib,
    ]
  }
  const bind = (path: string, to: string) => [
    '--mount',
    'type=bind,src=' + path + ',dst=' + to + ',readonly',
  ]
  return [
    ...bind(installation.prefix, '/opt/lean'),
    ...bind(fc, '/template'),
    ...['tools', 'data', 'reductions'].flatMap((d) => bind(resolve(oma, d), '/pinned/' + d)),
  ]
}
function dockerArgs(name: string, helper = false) {
  const installation = linuxVolume
    ? { volume: linuxVolume }
    : { prefix: readFileSync(prefixFile, 'utf8').trim() }
  const uid = process.getuid?.() || 65534
  const gid = process.getgid?.() || 65534
  return [
    'run',
    '--rm',
    '--pull',
    'never',
    '--name',
    name,
    '--network',
    'none',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    uid + ':' + gid,
    '--memory',
    '4g',
    '--cpus',
    '2',
    '--pids-limit',
    '160',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=1g,mode=1777',
    ...checkerMounts(installation),
    ...(helper ? ['--entrypoint', '/bin/bash'] : []),
    '-i',
    'proofswarm-mathlib:4.33.1',
  ]
}
export async function mathlibReady() {
  if (
    !linuxVolume &&
    (!existsSync(prefixFile) ||
      !existsSync(resolve(fc, '.lake/build/lib/lean/FormalConjecturesUtil.olean')))
  )
    return false
  try {
    assertPinned()
    const version = await execute(
      'docker',
      [...dockerArgs('proofswarm-' + randomUUID()), '--version'],
      15000,
    )
    return version.code === 0 && version.out.includes('Lean (version 4.33.1,')
  } catch {
    return false
  }
}
export async function checkMathlib(t: Problem, code: string, timeout: number) {
  const { worker: _worker, ...verdict } = await officialWorker(t, code, timeout)
  return verdict
}
export async function officialWorker(t: Problem, code: string, timeout: number, bounded = false) {
  if (!t.official || !/^[A-Za-z0-9_][A-Za-z0-9_.'-]*$/.test(t.id))
    throw Error('Unknown Mathlib target.')
  const result = await mathlibWorker([t.id], code, timeout, false)
  const line = result.out.split('\n')[0]
  if (!line.startsWith('{'))
    throw Error(
      'Mathlib worker unavailable. Check Docker and the pinned installation. ' +
        result.out.slice(-500),
    )
  const value = JSON.parse(line)
  if (bounded && result.code === 1 && value?.reason === leanKilled) {
    const events = await workerEvents(result.start)
    const end = Date.now()
    const receipt = officialMemoryReceipt(
      result.worker,
      events,
      result.start,
      end,
      t.id,
      result.code,
      value,
    )
    if (receipt)
      throw new OfficialMemoryLimit({
        ...receipt,
        start: result.start,
        end,
        status: result.code,
        verdict: value,
      })
  }
  return { ...inspectOfficial(t, code, result.code, value), worker: result.worker }
}

const helperScript = readFileSync(resolve(dir, 'helper.sh'), 'utf8')
export const helperWorkerHash = sha(helperScript)

// A separate statement-only benchmark. Never pass a solver-supplied shell command
// or mount the benchmark repository, study files or reference solutions.
const contestScript = readFileSync(
  new URL('../benchmarks/minif2f/worker.sh', import.meta.url),
  'utf8',
)
export const contestWorkerHash = sha(contestScript)

// Only the fixed name inventories need a larger stdout buffer.
// User submissions and all verdicts still go through execute's normal cap.
export async function theoremNames(timeout = 180000) {
  return nameInventory(timeout, false)
}
export async function repairNames() {
  return nameInventory(360000, true)
}
async function nameInventory(timeout: number, repair: boolean) {
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > (repair ? 360000 : 180000))
    throw Error('Invalid inventory timeout')
  assertPinned()
  const code = readFileSync(
    new URL(
      repair ? '../benchmarks/campaign/repair-names.lean' : '../benchmarks/minif2f/premises.lean',
      import.meta.url,
    ),
    'utf8',
  )
  const name = 'proofswarm-' + randomUUID()
  const script = 'set -e\n(\n' + contestScript + '\n)\ncat /tmp/PSNames'
  const args = [
    ...dockerArgs(name, true),
    '-c',
    script,
    'contest',
    versions.formalConjectures,
    versions.mathlib,
    versions.toolchain,
  ]
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(
        'docker',
        args,
        {
          env: {
            HOME: process.env.HOME,
            PATH: process.env.PATH,
            DOCKER_HOST: process.env.DOCKER_HOST,
          },
          timeout,
          maxBuffer: 32 * 2 ** 20,
          killSignal: 'SIGKILL',
        },
        (error, stdout) => {
          if (error)
            reject(
              Error(
                'Mathlib inventory failed: ' + stdout.slice(0, 500) + error.message.slice(0, 120),
              ),
            )
          else resolve(stdout)
        },
      )
      child.stdin?.on('error', () => {}).end(code)
    })
  } catch (err) {
    await execute('docker', ['rm', '--force', name], 5000).catch(() => {})
    throw err
  }
}
// An exit of 137 alone could also be an external kill. Require the daemon's
// ordered memory and death events for this exact ephemeral container.
export function memoryReceipt(name: string, events: string, start: number, end: number) {
  return orderedKill(name, events, start, end, '137')
}

// The pinned shell wrapper returns 1 when Lean itself was killed with 137.
// Require the complete rejected envelope AND the daemon's matching OOM.
// A failed worker, timeout, missing events or unknown signal remains a fault.
const leanKilled = 'does not compile (exit 137: killed)'
export function officialMemoryReceipt(
  name: string,
  events: string,
  start: number,
  end: number,
  id: string,
  status: number,
  value: unknown,
) {
  const v = verdictSchema.safeParse(value)
  if (
    status !== 1 ||
    !v.success ||
    // check.sh retains the lint success bit even when Lean rejects the file.
    !v.data.ok ||
    v.data.errors.length ||
    v.data.verdict !== 'rejected' ||
    v.data.problem !== id ||
    v.data.file !== 'proofs/' + id + '.lean' ||
    v.data.reason !== leanKilled
  )
    return
  return orderedKill(name, events, start, end, '1')
}
export type MemoryEvidence = {
  name: string
  events: string
  start: number
  end: number
  status: number
  verdict: unknown
}
export class OfficialMemoryLimit extends Error {
  evidence: MemoryEvidence
  constructor(evidence: MemoryEvidence) {
    super('Official submission exceeded worker memory')
    this.evidence = evidence
  }
}
function orderedKill(name: string, events: string, start: number, end: number, exit: string) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return
  if (!/^proofswarm-[a-f0-9-]{36}$/.test(name)) return
  const lines = events
    .trim()
    .split('\n')
    .map((s) => s.split(' '))
    .filter((e) => e[2] === name)
  if (lines.length !== 2) return
  const [a, b] = lines
  if (
    !/^[0-9a-f]{64}$/.test(a[1]) ||
    a[1] !== b[1] ||
    a[3] !== 'proofswarm-mathlib:4.33.1' ||
    b[3] !== a[3] ||
    a[4] !== 'oom' ||
    b[4] !== 'die' ||
    b[5] !== exit ||
    ![a[0], b[0]].every((s) => /^\d{19}$/.test(s)) ||
    a[0] > b[0] ||
    Number(a[0].slice(0, -6)) < start ||
    Number(b[0].slice(0, -6)) > end
  )
    return
  return { name, events: lines.map((a) => a.join(' ')).join('\n') }
}
export class WorkerMemoryLimit extends Error {
  receipt: NonNullable<ReturnType<typeof memoryReceipt>>
  constructor(receipt: NonNullable<ReturnType<typeof memoryReceipt>>) {
    super('Container memory limit')
    this.receipt = receipt
  }
}
export function contestWorker(source: string, timeout: number, observeMemory = false) {
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 300000)
    throw Error('Invalid benchmark timeout')
  return mathlibWorker(
    [
      '-c',
      contestScript,
      'contest',
      versions.formalConjectures,
      versions.mathlib,
      versions.toolchain,
    ],
    source,
    timeout,
    true,
    observeMemory,
  )
}

export function helperWorker(module: string, code: string, timeout: number, observeMemory = false) {
  if (!/^FormalConjectures\.[\p{L}0-9_.«»\x27]+$/u.test(module))
    throw Error('Invalid direct import')
  return mathlibWorker(
    [
      '-c',
      helperScript,
      'helper',
      module,
      versions.formalConjectures,
      versions.mathlib,
      versions.toolchain,
    ],
    code,
    timeout,
    true,
    observeMemory,
  )
}

// A CLI timeout by itself does not identify a running verifier. Require
// successful cleanup and a single, time-matched container lifecycle too.
export function deadlineReceipt(
  name: string,
  events: string,
  start: number,
  end: number,
  timeout: number,
) {
  if (
    !/^proofswarm-[a-f0-9-]{36}$/.test(name) ||
    ![start, end, timeout].every(Number.isSafeInteger) ||
    timeout <= 0 ||
    end < start + timeout
  )
    return
  const rows = events
    .trim()
    .split('\n')
    .map((x) => x.split(' '))
    .filter((r) => r[2] === name)
  if (rows.length !== 3) return
  const [a, b, c] = rows
  if (
    !rows.every(
      (r) => /^\d{19}$/.test(r[0]) && r[1] === a[1] && r[3] === 'proofswarm-mathlib:4.33.1',
    ) ||
    !/^[a-f0-9]{64}$/.test(a[1]) ||
    a[4] !== 'start' ||
    b[4] !== 'kill' ||
    c[4] !== 'die' ||
    c[5] !== '137' ||
    a[0] > b[0] ||
    b[0] > c[0] ||
    Number(a[0].slice(0, -6)) < start ||
    Number(a[0].slice(0, -6)) >= start + timeout ||
    Number(b[0].slice(0, -6)) < start + timeout ||
    Number(c[0].slice(0, -6)) > end
  )
    return
  return { name, start, end, timeout, events: rows.map((r) => r.join(' ')).join('\n') }
}
export type DeadlineEvidence = NonNullable<ReturnType<typeof deadlineReceipt>>
export class VerifiedDeadline extends WorkerTimeout {
  evidence: DeadlineEvidence
  constructor(evidence: DeadlineEvidence) {
    super()
    this.evidence = evidence
  }
}
async function mathlibWorker(
  args: string[],
  code: string,
  timeout: number,
  helper: boolean,
  observeMemory = false,
) {
  assertPinned()
  const name = 'proofswarm-' + randomUUID()
  const start = Date.now()
  let result
  try {
    result = await execute(
      'docker',
      [...dockerArgs(name, helper), ...args],
      timeout,
      undefined,
      code,
    )
  } catch (e) {
    const cleanup = await execute('docker', ['rm', '--force', name], 5000).catch(() => undefined)
    if (e instanceof WorkerTimeout && cleanup?.code === 0) {
      const log = await workerEvents(start, true)
      const verified = deadlineReceipt(name, log, start, Date.now(), timeout)
      if (verified) throw new VerifiedDeadline(verified)
    }
    throw e
  }
  if (observeMemory && result.code === 137) {
    const events = await workerEvents(start)
    const receipt = memoryReceipt(name, events, start, Date.now())
    if (receipt) throw new WorkerMemoryLimit(receipt)
    throw Error('Unexplained worker exit')
  }
  return { ...result, worker: name, start }
}

async function workerEvents(start: number, deadline = false) {
  const events = await execute(
    'docker',
    [
      'events',
      '--since',
      String(Math.floor(start / 1000) - 1),
      '--until',
      (Date.now() / 1000).toFixed(3),
      '--filter',
      'type=container',
      '--filter',
      ...(deadline ? ['event=start', '--filter', 'event=kill', '--filter'] : []),
      'event=oom',
      '--filter',
      'event=die',
      '--format',
      '{{.TimeNano}} {{.Actor.ID}} {{.Actor.Attributes.name}} {{.Actor.Attributes.image}} {{.Action}} {{.Actor.Attributes.exitCode}}',
    ],
    5000,
  )
  return events.code === 0 ? events.out : ''
}
