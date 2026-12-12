// Blinded, offline certificate sets. The owner keeps the assignment index separate.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  packageAccepted,
  readCertificate,
  recheck,
  type Certificate,
} from '../../server/evaluation.ts'
import { sha, assertPinned } from '../../verifier/official/pins.ts'

const format = (item: unknown) => JSON.stringify(item, null, 2) + '\n'
const save = (path: string, data: string) =>
  writeFileSync(path, data, { flag: 'wx', mode: 0o600, flush: true })
const protocol = 'proofswarm-review-v1'
export function pack(items: unknown[]) {
  assert.ok(items.length > 0, 'No accepted sources to replay')
  const proofs = items
    .map((raw) => readCertificate(raw).item)
    .sort((a, b) => a.sha256.localeCompare(b.sha256))
  assert.equal(new Set(proofs.map((p) => p.sha256)).size, proofs.length, 'Duplicate proof')
  return format({ protocol, proofs })
}
export function inspectBatch(body: string, digest: string): Certificate[] {
  assert.equal(sha(body), digest, 'Review file digest mismatch')
  const { proofs } = JSON.parse(body)
  assert.ok(Array.isArray(proofs))
  assert.equal(pack(proofs), body, 'Noncanonical review file')
  return proofs
}
export function fromDirectory(source: string) {
  const items = readdirSync(source, { withFileTypes: true }).map((entry) => {
    assert.ok(
      entry.isFile() && /^[a-f0-9]{64}\.json$/.test(entry.name),
      'Expected only certificate files',
    )
    const raw = readFileSync(resolve(source, entry.name), 'utf8')
    const { item } = readCertificate(JSON.parse(raw))
    assert.equal(entry.name, item.sha256 + '.json', 'Certificate name mismatch')
    assert.equal(raw, format(item), 'Changed certificate encoding')
    return item
  })
  return pack(items)
}

type Worker = { revision: string; docker: string }
export async function replayBatch(
  body: string,
  digest: string,
  dir: string,
  environment: () => Worker,
  run: typeof recheck,
) {
  const items = inspectBatch(body, digest)
  const worker = environment()
  assert.match(worker.revision, /^[a-f0-9]{40}$/)
  assert.match(worker.docker, /^sha256:[a-f0-9]{64}$/)
  mkdirSync(dir, { mode: 0o700 })
  const file = resolve(dir, 'replay.jsonl')
  const record = (e: object) =>
    appendFileSync(file, JSON.stringify(e) + '\n', { mode: 0o600, flush: true })
  record({ type: 'start', digest, count: items.length, ...worker, started: Date.now() })
  for (const item of items) {
    const source = item.sha256
    record({ type: 'check', source, started: Date.now() })
    try {
      assert.deepEqual(environment(), worker, 'Worker changed')
      const result = await run(item)
      assert.deepEqual(environment(), worker, 'Worker changed')
      assert.equal(result.sha256, source)
      assert.equal(result.problem, item.problem)
      assert.ok(
        Number.isSafeInteger(result.started) &&
          Number.isSafeInteger(result.ended) &&
          result.started > 0 &&
          result.ended >= result.started,
        'Invalid replay time',
      )
      assert.deepEqual(packageAccepted(item.problem, item.code, result.receipt), item)
      const receipt = format({ ...worker, certificate: sha(format(item)), ...result })
      save(resolve(dir, source + '.recheck.json'), receipt)
      record({ type: 'accepted', source, receipt: sha(receipt), ended: Date.now() })
    } catch (err) {
      record({
        type: 'stopped',
        source,
        reason: err instanceof Error ? err.message : 'Worker fault',
        ended: Date.now(),
      })
      throw err
    }
  }
  record({ type: 'end', digest, count: items.length, ended: Date.now() })
}

if (import.meta.main) {
  const [mode, path, expected, ...extra] = process.argv.slice(2)
  assert.ok(path && !extra.length, 'Expected pack <proofs-dir> or inspect|recheck <batch> <sha256>')
  const base = resolve('.data/review')
  if (mode === 'pack') {
    assert.ok(expected === undefined)
    const body = fromDirectory(path)
    const digest = sha(body)
    mkdirSync(base, { recursive: true, mode: 0o700 })
    const file = resolve(base, digest + '.batch.json')
    save(file, body)
    console.log('Prepared', inspectBatch(body, digest).length, 'proofs', file, digest)
  } else {
    assert.ok(expected && (mode === 'inspect' || mode === 'recheck'))
    const body = readFileSync(path, 'utf8')
    const items = inspectBatch(body, expected)
    console.log('Validated', items.length, 'files', expected)
    if (mode === 'recheck') {
      const command = (program: string, ...args: string[]) =>
        execFileSync(program, args, { encoding: 'utf8' }).trim()
      const environment = () => {
        assertPinned()
        assert.equal(
          command(
            'git',
            'status',
            '--porcelain',
            '--',
            'server',
            'shared.ts',
            'verifier/official',
            'benchmarks/review',
            'package.json',
            'package-lock.json',
          ),
          '',
          'Uncommitted runner changes',
        )
        return {
          revision: command('git', 'rev-parse', 'HEAD'),
          docker: command(
            'docker',
            'image',
            'inspect',
            'proofswarm-mathlib:4.33.1',
            '--format',
            '{{.Id}}',
          ),
        }
      }
      mkdirSync(base, { recursive: true, mode: 0o700 })
      const dir = resolve(base, 'rechecks-' + expected)
      await replayBatch(body, expected, dir, environment, recheck)
      console.log('Replayed', items.length, 'proofs', dir)
    }
  }
}
