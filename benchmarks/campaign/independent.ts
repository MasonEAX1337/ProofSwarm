import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Query, Mode, Checked } from '../../server/campaign/ladder-lean.ts'
export function independent(q: Query, workerMode: Mode | undefined, bounded = false): Checked {
  const home = mkdtempSync(join(tmpdir(), 'proofswarm-lts-'))
  try {
    const host = execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { encoding: 'utf8' },
    ).trim()
    assert(host.startsWith('unix://'))
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          'benchmarks/campaign/ladder-worker.ts',
          ...(workerMode ? [workerMode] : []),
          ...(bounded ? ['bounded'] : []),
        ],
        {
          input: JSON.stringify(q),
          encoding: 'utf8',
          maxBuffer: 2 ** 22,
          timeout: 400000,
          env: {
            PATH: process.env.PATH,
            HOME: home,
            CODEX_HOME: join(home, 'codex'),
            DOCKER_HOST: host,
          },
        },
      ),
    )
  } finally {
    rmSync(home, { force: true, recursive: true })
  }
}
