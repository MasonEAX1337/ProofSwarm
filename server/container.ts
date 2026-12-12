import { randomUUID } from 'node:crypto'
import { execute, audited } from './adapters.ts'
import { z } from 'zod'

const image = 'proofswarm-lean:4.19.0'
const base = [
  'run',
  '--rm',
  '--pull',
  'never',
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
  '768m',
  '--cpus',
  '1',
  '--pids-limit',
  '48',
]
const message = z.object({
  severity: z.string(),
  pos: z.object({ line: z.number(), column: z.number() }),
  data: z.string(),
})
export function inspectLean(out: string, status: number, name: string, line: number) {
  const messages = out.split('\n').flatMap((row) => {
    try {
      return [message.parse(JSON.parse(row))]
    } catch {
      return []
    }
  })
  if (!messages.length || status > 1)
    throw Error('Docker verifier failed. Run npm run verifier:build and check Docker resources.')
  const reports = messages.filter(
    (m) =>
      m.pos.line === line &&
      m.pos.column === 0 &&
      m.severity === 'information' &&
      m.data.startsWith("'" + name + "' "),
  )
  const allowed = reports.length === 1 && audited(reports[0].data, name)
  const ok = status === 0 && allowed && !messages.some((m) => m.severity === 'error')
  const diagnostics = messages
    .map((m) =>
      m.severity === 'information'
        ? m.data
        : m.severity + ' at ' + m.pos.line + ':' + m.pos.column + ' · ' + m.data,
    )
    .join('\n')
  return {
    ok,
    log:
      diagnostics.slice(0, 4500) +
      (!allowed && status === 0 ? '\nMissing or disallowed axiom report.' : ''),
  }
}
export async function isolated(code: string, name = 'candidate', timeout = 30000) {
  const id = 'proofswarm-' + randomUUID()
  const auditLine = code.trimEnd().split('\n').length
  if (!code.endsWith('#print axioms ' + name + '\n')) throw Error('Missing trusted audit directive')
  try {
    const result = await execute(
      'docker',
      [...base, '--name', id, '-i', image, '--json'],
      timeout,
      undefined,
      code,
    )
    return inspectLean(result.out, result.code, name, auditLine)
  } catch (err) {
    // Killing the CLI does not guarantee that its container stopped.
    await execute('docker', ['rm', '--force', id], 5000).catch(() => {})
    throw err
  }
}
export async function verifierReady() {
  try {
    const result = await execute('docker', [...base, image, '--version'], 15000)
    return result.code === 0 && result.out.includes('Lean (version 4.19.0,')
  } catch {
    return false
  }
}
