import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import pins from './targets.json' with { type: 'json' }

export const { targets, ...versions } = pins
export const dir = import.meta.dirname
export const root = resolve(dir, '../../.data/mathlib')
export const fc = resolve(root, 'fc')
export const oma = resolve(root, 'oma')
export const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
// Docker Desktop keeps Linux binaries and the compiled project off the Mac filesystem.
export const linuxVolume =
  process.platform === 'darwin'
    ? 'proofswarm-mathlib-' + process.arch + '-' + sha(JSON.stringify(versions)).slice(0, 16)
    : undefined
export function sources() {
  return readFileSync(resolve(dir, 'SHA256SUMS'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const [digest, file] = line.split('  ')
      return { digest, file, output: resolve(oma, file) }
    })
}
export function assertPinned() {
  for (const { output, digest, file } of sources()) {
    if (!existsSync(output) || sha(readFileSync(output)) !== digest)
      throw Error(
        'Missing or changed ' + file + '. Check .data/mathlib and run npm run mathlib:setup.',
      )
  }
  const { meta } = JSON.parse(readFileSync(resolve(oma, 'data/catalog.json'), 'utf8'))
  if (meta.upstreamCommit !== versions.formalConjectures) throw Error('Catalogue pin mismatch')
}
