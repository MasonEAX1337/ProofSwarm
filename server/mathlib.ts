import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { audited, execute } from './adapters.ts'
import { assertPinned, fc, oma, root, versions, sha } from '../verifier/official/pins.ts'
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
function dockerArgs(name: string) {
  const prefix = readFileSync(prefixFile, 'utf8').trim()
  const mount = (path: string, to: string) => [
    '--mount',
    'type=bind,src=' + path + ',dst=' + to + ',readonly',
  ]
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
    ...mount(prefix, '/opt/lean'),
    ...mount(fc, '/template'),
    ...['tools', 'data', 'reductions'].flatMap((d) => mount(resolve(oma, d), '/pinned/' + d)),
    '-i',
    'proofswarm-mathlib:4.33.1',
  ]
}
export async function mathlibReady() {
  if (
    !existsSync(prefixFile) ||
    !existsSync(resolve(fc, '.lake/build/lib/lean/FormalConjecturesUtil.olean'))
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
  if (!t.official || !/^[A-Za-z0-9_][A-Za-z0-9_.'-]*$/.test(t.id))
    throw Error('Unknown Mathlib target.')
  assertPinned()
  const name = 'proofswarm-' + randomUUID()
  let result
  try {
    result = await execute('docker', [...dockerArgs(name), t.id], timeout, undefined, code)
  } catch (e) {
    await execute('docker', ['rm', '--force', name], 5000).catch(() => {})
    throw e
  }
  const line = result.out.split('\n')[0]
  if (!line.startsWith('{'))
    throw Error(
      'Mathlib worker unavailable. Check Docker and the pinned installation. ' +
        result.out.slice(-500),
    )
  return inspectOfficial(t, code, result.code, JSON.parse(line))
}
