import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  renameSync,
  copyFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import {
  sha,
  root,
  dir,
  oma,
  fc,
  linuxVolume,
  assertPinned,
  sources,
  versions as pins,
  targets,
} from './pins.ts'

function run(cwd: string, cmd: string, ...args: string[]) {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' })
}
// Fetch the pinned tree without blobs. Materialize only the listed paths in a
// temporary checkout, then verify each file before it reaches the checker.
function pinnedSources(download: boolean) {
  const missing = download ? sources().filter(({ output }) => !existsSync(output)) : []
  const repo =
    missing.length && process.env.PROOFSWARM_CHECKER_GIT === '1'
      ? mkdtempSync(resolve(tmpdir(), 'proofswarm-sources-'))
      : undefined
  try {
    if (repo) {
      run(repo, 'git', 'init', '-q')
      run(
        repo,
        'git',
        'remote',
        'add',
        'origin',
        'https://github.com/lefttosolve2/open-math-agents.git',
      )
      run(
        repo,
        'git',
        'fetch',
        '--quiet',
        '--depth=1',
        '--filter=blob:none',
        '--no-tags',
        'origin',
        pins.checker,
      )
      run(repo, 'git', 'checkout', pins.checker, '--', ...missing.map(({ file }) => file))
    }
    for (const { digest, file, output } of missing) {
      const temp = output + '.tmp'
      if (repo) {
        mkdirSync(dirname(output), { recursive: true })
        copyFileSync(resolve(repo, file), temp)
      } else {
        run(
          oma,
          'curl',
          '-fsSL',
          '--retry',
          '4',
          '--create-dirs',
          '-o',
          temp,
          'https://raw.githubusercontent.com/lefttosolve2/open-math-agents/' +
            pins.checker +
            '/' +
            file,
        )
      }
      if (sha(readFileSync(temp)) !== digest) throw Error('Unexpected download for ' + file)
      renameSync(temp, output)
    }
    assertPinned()
  } finally {
    if (repo) rmSync(repo, { recursive: true, force: true })
  }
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
function setupDocker(volume: string) {
  const image = 'proofswarm-mathlib-setup:4.33.1'
  run(dir, 'docker', 'build', '-f', '../linux/Dockerfile', '--target', 'setup', '-t', image, '..')
  run(
    dir,
    'docker',
    'run',
    '--rm',
    '--pull',
    'never',
    '--mount',
    'type=volume,src=' + volume + ',dst=/app/.data/mathlib',
    image,
  )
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
  // Keep the source checkout for moduleContext. The Linux setup container runs
  // this same script against a fresh checkout and toolchain in the volume.
  if (linuxVolume) {
    if (download) setupDocker(linuxVolume)
    return
  }
  for (const p of packages) checkout(resolve(fc, '.lake/packages', p.name), p.url, p.rev, download)
  if (download) {
    run(fc, 'lean', '--version')
    run(fc, 'lake', 'exe', 'cache', 'get')
    run(fc, 'lake', 'build', 'FormalConjecturesUtil')
    const prefix = execFileSync('lean', ['--print-prefix'], { cwd: fc, encoding: 'utf8' }).trim()
    writeFileSync(resolve(root, 'lean-prefix'), prefix)
  }
}
const mode = process.argv[2]
if (!['setup', 'lint', 'check'].includes(mode)) throw Error('Expected setup, lint or check')
for (const name of ['proofs', 'statements']) mkdirSync(resolve(oma, name), { recursive: true })
pinnedSources(mode !== 'check')
if (mode === 'setup') environment(true)
else {
  if (mode === 'check') environment(false)
  for (const t of targets) {
    const file = 'proofs/' + t.id + '.lean'
    copyFileSync(resolve(dir, file), resolve(oma, file))
    run(oma, 'python3', '-I', 'tools/lint.py', file, 'data/catalog.json')
  }
  if (mode === 'check') await import('./check.ts')
}
