// Untrusted source is stdin for a disposable worker. Never invoke a host interpreter.
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { z } from 'zod'

export const pythonImage = 'sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'
export const validProgram = (s: string) =>
  !!s.trim() && !s.includes('\0') && Buffer.byteLength(s) <= 8192
function numbers(v: unknown, d = 0): boolean {
  return (
    d <= 5 &&
    (Number.isSafeInteger(v) ||
      (Array.isArray(v) && v.length > 0 && v.every((x) => numbers(x, d + 1))))
  )
}
const numeric = z.array(z.unknown()).refine((v) => numbers(v) && JSON.stringify(v).length <= 4096)
const base = z.strictObject({
  worker: z.string().min(1),
  source: z.string().regex(/^[a-f0-9]{64}$/),
  ms: z.int().nonnegative(),
})
export const receipt = z.discriminatedUnion('status', [
  base.extend({ status: z.literal('data'), data: numeric }),
  base.extend({ status: z.enum(['empty', 'limit', 'format', 'failed']) }),
])
export type Receipt = z.infer<typeof receipt>
export function output(stdout: string) {
  const s = stdout.trim()
  if (s.length <= 4096 && /^\[[\d\s,\[\]\-]*\]$/.test(s)) {
    try {
      const value = JSON.parse(s)
      if (Array.isArray(value) && !value.length) return { status: 'empty' as const }
      if (numeric.safeParse(value).success)
        return { status: 'data' as const, data: value as unknown[] }
    } catch {
      /* discard malformed and non-numerical output */
    }
  }
  return { status: 'format' as const }
}
// Docker --rm can win the race with forced removal after a buffer overflow.
// A conflict alone proves nothing. Require a successful daemon inventory with
// the exact disposable worker absent. Never repeat the program.
function removed(worker: string, diagnostic: string) {
  if (!diagnostic.includes('removal of container ' + worker + ' is already in progress'))
    return false
  const wait = new Int32Array(new SharedArrayBuffer(4))
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) Atomics.wait(wait, 0, 0, 100)
    const inventory = spawnSync('docker', ['container', 'ls', '--all', '--format', '{{.Names}}'], {
      timeout: 1500,
      encoding: 'utf8',
    })
    if (inventory.error || inventory.status !== 0) return false
    if (!inventory.stdout.split(/\s+/).includes(worker)) return true
  }
  return false
}
export function runProgram(code: string): Receipt {
  assert(validProgram(code))
  const worker = 'proofswarm-tool-' + randomUUID()
  const start = Date.now()
  const args = [
    'run',
    '--rm',
    '--pull',
    'never',
    '--name',
    worker,
    '--network',
    'none',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    '65534:65534',
    '--memory',
    '256m',
    '--memory-swap',
    '256m',
    '--cpus',
    '1',
    '--pids-limit',
    '16',
    '--ulimit',
    'nofile=64:64',
    '--ulimit',
    'cpu=12:14',
    '--log-driver',
    'none',
    '-i',
    pythonImage,
    'python3',
    '-I',
    '-S',
    '-B',
    '-',
  ]
  const r = spawnSync('docker', args, {
    input: code + '\n',
    encoding: 'utf8',
    maxBuffer: 16384,
    timeout: 25000,
    killSignal: 'SIGKILL',
  })
  const finish = (result: object) =>
    receipt.parse({ worker, source: sha(code), ms: Date.now() - start, ...result })
  if (r.error) {
    const killed = spawnSync('docker', ['container', 'rm', '--force', worker], {
      timeout: 8000,
      encoding: 'utf8',
    })
    assert(
      !killed.error &&
        (killed.status === 0 ||
          killed.stderr.includes('No such container: ' + worker) ||
          removed(worker, killed.stderr)),
      'Sandbox cleanup failed',
    )
    if (['ETIMEDOUT', 'ENOBUFS'].includes((r.error as NodeJS.ErrnoException).code ?? ''))
      return finish({ status: 'limit' })
    throw r.error
  }
  assert(r.status !== null && ![125, 126, 127].includes(r.status), 'Sandbox infrastructure failure')
  return finish(r.status !== 0 ? { status: 'failed' } : output(r.stdout))
}
