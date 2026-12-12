import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, copyFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import pins from './targets.json' with { type: 'json' }

const dir = import.meta.dirname
const root = resolve(dir, '../../.data/mathlib')
const fc = resolve(root, 'fc')
const oma = resolve(root, 'oma')
const results = resolve(root, 'results')
function sha(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function run(cwd: string, cmd: string, ...args: string[]) {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' })
}
function pinnedSources(download: boolean) {
  for (const line of readFileSync(resolve(dir, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const [digest, file] = line.split('  ')
    const output = resolve(oma, file)
    if (download && !existsSync(output)) {
      run(
        oma,
        'curl',
        '-fsSL',
        '--retry',
        '4',
        '--create-dirs',
        '-o',
        output + '.tmp',
        'https://raw.githubusercontent.com/lefttosolve2/open-math-agents/' +
          pins.checker +
          '/' +
          file,
      )
      if (sha(output + '.tmp') !== digest) throw Error('Unexpected download for ' + file)
      run(oma, 'mv', output + '.tmp', output)
    }
    if (!existsSync(output) || sha(output) !== digest)
      throw Error(
        'Missing or changed ' + file + '. Check .data/mathlib and run npm run mathlib:setup.',
      )
  }
  const { meta } = JSON.parse(readFileSync(resolve(oma, 'data/catalog.json'), 'utf8'))
  if (meta.upstreamCommit !== pins.formalConjectures) throw Error('Catalogue pin mismatch')
}
function checkout(path: string, url: string, rev: string, download: boolean) {
  if (download && !existsSync(resolve(path, '.git'))) {
    mkdirSync(path, { recursive: true })
    run(path, 'git', 'init', '-q')
    run(path, 'git', 'remote', 'add', 'origin', url)
  }
  if (download && !existsSync(resolve(path, '.git/shallow'))) {
    run(path, 'git', 'fetch', '-q', '--depth=1', 'origin', rev)
    run(path, 'git', 'checkout', '-q', '--detach', rev)
  }
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path, encoding: 'utf8' }).trim()
  if (head !== rev) throw Error('Checkout mismatch at ' + path)
}
function environment(download: boolean) {
  checkout(
    fc,
    'https://github.com/google-deepmind/formal-conjectures',
    pins.formalConjectures,
    download,
  )
  const packages = JSON.parse(readFileSync(resolve(fc, 'lake-manifest.json'), 'utf8')).packages
  if (
    !packages.some(
      (p: { name: string; rev: string }) => p.name === 'mathlib' && p.rev === pins.mathlib,
    ) ||
    readFileSync(resolve(fc, 'lean-toolchain'), 'utf8').trim() !== pins.toolchain
  )
    throw Error('Toolchain pin mismatch')
  for (const p of packages) checkout(resolve(fc, '.lake/packages', p.name), p.url, p.rev, download)
  if (download) {
    run(fc, 'lean', '--version')
    run(fc, 'lake', 'exe', 'cache', 'get')
  }
}
const mode = process.argv[2]
if (!['setup', 'lint', 'check'].includes(mode)) throw Error('Expected setup, lint or check')
for (const name of ['proofs', 'statements']) mkdirSync(resolve(oma, name), { recursive: true })
pinnedSources(mode !== 'check')
if (mode === 'setup') environment(true)
else {
  if (mode === 'check') environment(false)
  mkdirSync(results, { recursive: true })
  for (const t of pins.targets) {
    const file = 'proofs/' + t.id + '.lean'
    const source = resolve(dir, file)
    copyFileSync(source, resolve(oma, file))
    if (mode === 'lint') {
      run(oma, 'python3', '-I', 'tools/lint.py', file, 'data/catalog.json')
      continue
    }
    const output = resolve(results, t.id + '.json')
    rmSync(output, { force: true })
    const proc = spawnSync('bash', ['tools/check.sh', file, output], {
      cwd: oma,
      stdio: 'inherit',
      env: { ...process.env, OMA_FC: fc },
    })
    if (proc.error) throw proc.error
    if (!existsSync(output)) throw Error('No verdict for ' + file)
    const verdict = JSON.parse(readFileSync(output, 'utf8'))
    console.log(verdict)
    if (
      proc.status !== 0 ||
      verdict.verdict !== 'accepted' ||
      verdict.ok !== true ||
      verdict.problem !== t.id ||
      verdict.imports !== t.module ||
      verdict.target !== t.target ||
      verdict.theorem !== 'OMA.solution' ||
      verdict.file !== file
    ) {
      process.exitCode = 1
      continue
    }
    const { targets: _, ...versions } = pins
    writeFileSync(
      output,
      JSON.stringify({ ...versions, sha256: sha(source), verdict }, null, 2) + '\n',
    )
  }
}
