// The legacy reviewer reads pinned project resources and logs on module import.
// Isolate it from CLI JSON output, and audit exactly the caller's journal bytes.
// No live entrypoint, verification, or write operation is invoked.
import { readFileSync } from 'node:fs'
import { review } from '../study/report.mjs'
import { sha } from '../../verifier/official/pins.ts'
const report = review(process.argv[2], readFileSync(0, 'utf8'))
process.stdout.write(sha(JSON.stringify(report, null, 2) + '\n'))
