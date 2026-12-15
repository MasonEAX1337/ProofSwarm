import { execute, signedIn, version } from './adapters.ts'
import { verifierReady } from './container.ts'
import { contestWorker, mathlibReady } from './mathlib.ts'
import { inspectHelper } from './lemmas.ts'
import { versions } from '../verifier/official/pins.ts'
const [docker, lean, std, login] = await Promise.all([
  execute('docker', ['version', '--format', '{{.Server.Version}}'], 10000)
    .then((r) => (r.code === 0 ? r.out.trim() : ''))
    .catch(() => ''),
  version(),
  verifierReady(),
  signedIn(),
])
console.log('Docker daemon ·', docker || 'Start Docker Desktop or the Docker service')
console.log('Optional native Lean ·', lean || 'Unavailable for the separate Std suite')
console.log(
  'Optional Std container ·',
  std ? 'Ready' : 'Run npm run verifier:build for the Std suite',
)
console.log(
  'Optional Codex ·',
  login ? 'ChatGPT login detected. Model access untested.' : 'Local workflow only',
)
let ready = false
if (docker && (await mathlibReady())) {
  try {
    const file =
      'import Mathlib\ntheorem workspace_ready : True := by trivial\n#print axioms workspace_ready\n'
    const r = await contestWorker(file, 240000)
    ready = inspectHelper(file, 'workspace_ready', r.code, r.out).ok
  } catch {
    ready = false
  }
}
console.log(
  'Isolated Lean and Mathlib ·',
  versions.toolchain,
  versions.mathlib.slice(0, 12),
  ready ? 'Passed' : 'Unavailable',
)
if (!ready) {
  console.error(
    'Check Docker disk space and memory, then run npm run mathlib:setup and npm run mathlib:build.',
  )
  process.exitCode = 1
} else
  console.log('Ready for the local demo. Open http://127.0.0.1:3000/#workspace after npm run dev.')
