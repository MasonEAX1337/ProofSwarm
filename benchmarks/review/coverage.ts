// Reconcile reviewer files only after assignments are unblinded by the owner.
// The existence of a receipt is not evidence of the reviewer's independence.
import assert from 'node:assert/strict'
import { certificateSet, packageAccepted } from '../../server/evaluation.ts'
import { sha } from '../../verifier/official/pins.ts'

const format = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
type JournalReport = Parameters<typeof certificateSet>[1] & { stage: string }
export function coverage(
  journal: string,
  report: JournalReport,
  files: {
    index: string
    names: string[]
    proof: (name: string) => string
    receipt: (name: string) => string | undefined
  },
) {
  const { proofs, records } = certificateSet(journal, report)
  const verifiedRuns = report.runs.filter((r) => r.verified).length
  const index = {
    stage: report.stage,
    journal: report.journal,
    report: sha(format(report)),
    runs: report.runs.length,
    verifiedRuns,
    acceptedSlots: records.length,
    distinctSources: proofs.length,
    records,
  }
  assert.deepEqual(JSON.parse(files.index), index, 'Private index differs from the journal')
  assert.deepEqual(
    [...files.names].sort(),
    proofs.map((p) => p.sha256 + '.json').sort(),
    'Unexpected or missing certificate',
  )
  const missing: string[] = []
  const checked = proofs.flatMap((item) => {
    const body = files.proof(item.sha256 + '.json')
    assert.equal(body, format(item), 'Changed certificate')
    const raw = files.receipt(item.sha256 + '.recheck.json')
    if (raw === undefined) {
      missing.push(item.sha256)
      return []
    }
    const replay = JSON.parse(raw)
    assert.equal(replay.certificate, sha(body))
    assert.equal(replay.sha256, item.sha256)
    assert.equal(replay.problem, item.problem)
    assert.match(replay.revision, /^[a-f0-9]{40}$/)
    assert.match(replay.docker, /^sha256:[a-f0-9]{64}$/)
    assert.ok(
      Number.isSafeInteger(replay.started) &&
        Number.isSafeInteger(replay.ended) &&
        replay.started > 0 &&
        replay.ended >= replay.started,
    )
    assert.deepEqual(packageAccepted(item.problem, item.code, replay.receipt), item)
    return [
      {
        source: item.sha256,
        file: sha(body),
        replay: sha(raw),
        revision: replay.revision,
        docker: replay.docker,
      },
    ]
  })
  const sources = new Set(checked.map((r) => r.source))
  const covered = records.filter((r) => sources.has(r.sha256))
  return {
    stage: index.stage,
    journal: index.journal,
    report: index.report,
    runs: index.runs,
    verifiedRuns,
    acceptedSlots: index.acceptedSlots,
    distinctSources: index.distinctSources,
    runsWithReplay: new Set(covered.map((r) => r.row)).size,
    slotsWithReplay: covered.length,
    receiptCoverage: !proofs.length
      ? 'no accepted proofs'
      : missing.length
        ? 'incomplete'
        : 'complete',
    missing,
    checked,
  }
}
