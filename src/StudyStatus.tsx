import { useEffect, useState } from 'react'
import { api } from './common.tsx'
import type { StudyStatus } from '../server/study-status.ts'

export function StudyProgress() {
  const [rows, set] = useState<StudyStatus[] | null>([])
  useEffect(() => {
    let disposed = false
    const load = async () => {
      if (document.hidden) return
      const data = await api<StudyStatus[]>('studies').catch(() => null)
      if (!disposed) set(data)
    }
    void load()
    const id = setInterval(load, 5000)
    return () => {
      disposed = true
      clearInterval(id)
    }
  }, [])
  if (!rows) return <p className="notice">Study journal unavailable. Check the local files.</p>
  return rows.map((s) => {
    const pilot = s.stage !== 'study'
    const status = s.fault
      ? 'Review required'
      : s.ended
        ? 'Finished'
        : s.checkpoint
          ? 'Paused between blocks'
          : s.awaitingVerdict
            ? 'Awaiting Lean verdict'
            : s.reserved
              ? 'Awaiting proposal'
              : s.replayDue
                ? 'Replay pending'
                : 'Incomplete'
    return (
      <section key={s.stage} className="panel studyStatus">
        <div>
          <h2>
            {
              { pilot: 'Mathlib pilot', revision: 'Follow-up pilot', study: 'Held-out comparison' }[
                s.stage
              ]
            }
          </h2>
          <span className="soft">
            {status} · {s.runs} of {pilot ? 3 : 72} runs complete
          </span>
        </div>
        <dl>
          <div>
            <dt>Calls recorded</dt>
            <dd>
              {s.slots} / {pilot ? 18 : 432}
            </dd>
          </div>
          <div>
            <dt>Tokens reported</dt>
            <dd>
              {s.tokens.toLocaleString('en-US')} / {s.limit.toLocaleString('en-US')}
            </dd>
          </div>
          <div>
            <dt>Malformed</dt>
            <dd>{s.malformed}</dd>
          </div>
          <div>
            <dt>Rejected</dt>
            <dd>{s.rejected}</dd>
          </div>
          <div>
            <dt>Proofs replayed</dt>
            <dd>{s.verified}</dd>
          </div>
        </dl>
        <p className="soft">
          {pilot
            ? 'The pilot is excluded from the held-out comparison.'
            : 'The comparison uses 12 targets and two repetitions.'}{' '}
          {s.reviewedFaults > 0 && <strong>Reviewed faults · {s.reviewedFaults}. </strong>}
          {s.missingUsage > 0 && (
            <strong>
              Calls missing usage · {s.missingUsage}. The total excludes those calls.{' '}
            </strong>
          )}
          These counts are separate from the session export.
        </p>
      </section>
    )
  })
}
