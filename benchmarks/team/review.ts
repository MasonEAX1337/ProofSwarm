// All output stays in the ignored data directory. No uploads or model calls.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { packageAccepted, readCertificate, recheck } from '../../server/evaluation.ts'
import { sha } from '../../verifier/official/pins.ts'

const dir = resolve('.data/review')
mkdirSync(dir, { recursive: true })
const save = (name: string, data: object) =>
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
const [mode, arg] = process.argv.slice(2)
if (mode === 'prepare') {
  const name = z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .parse(arg)
  const events = readFileSync(resolve('.data/team', name + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const problem = events.find((e) => e.type === 'start')?.problem
  const wins = events.filter((e) => e.type === 'trial' && e.trial.outcome === 'goal')
  if (!events.at(-1)?.solved || wins.length !== 1)
    throw Error('Requires one complete accepted team proof')
  const { code, receipt } = wins[0].trial.final
  const item = packageAccepted(problem, code, receipt)
  save(item.sha256, item)
  console.log('Prepared local certificate', item.sha256)
} else if (mode === 'recheck') {
  const raw = readFileSync(resolve(arg), 'utf8')
  const { item } = readCertificate(JSON.parse(raw))
  const command = (bin: string, ...args: string[]) =>
    execFileSync(bin, args, { encoding: 'utf8' }).trim()
  const revision = command('git', 'rev-parse', 'HEAD')
  const docker = command(
    'docker',
    'image',
    'inspect',
    'proofswarm-mathlib:4.33.1',
    '--format',
    '{{.Id}}',
  )
  const report = await recheck(item)
  save(item.sha256 + '.recheck', { revision, docker, certificate: sha(raw), ...report })
  console.log('Reproduced kernel acceptance', item.sha256)
} else throw Error('Expected prepare <run name> or recheck <certificate path>')
