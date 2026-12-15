import { useRef, useState } from 'react'
import { CircleCheck, X } from 'lucide-react'
import { measure, type Step, type Journey } from '../demo.ts'
import { download } from './common.tsx'
const logKey = 'proofswarm.demo.1'
type Session = { key: string; start: number; journey: Journey }
export function useDemo(active: string) {
  const [session, set] = useState<Session>()
  const latest = useRef<Session | undefined>(undefined)
  function store(next: Session) {
    latest.current = next
    set(next)
    try {
      localStorage.setItem(logKey, JSON.stringify(next.journey))
    } catch {
      /* The in-memory timing remains available. */
    }
  }
  function start(key: string, ready: boolean) {
    const opened = measure({ events: [] }, 'opened', 0)
    store({
      key,
      start: performance.now(),
      journey: ready ? opened : measure(opened, 'setup needed', 0),
    })
  }
  const current = session?.key === active ? session : undefined
  function mark(step: Step) {
    const current = latest.current
    if (!current || current.key !== active) return
    store({
      ...current,
      journey: measure(current.journey, step, performance.now() - current.start),
    })
    if (step === 'closed' || step === 'edited') {
      latest.current = undefined
      set(undefined)
    }
  }
  return { start, mark, journey: current?.journey }
}

export function DemoGuide({
  journey,
  close,
  ready,
  pending,
  verified,
  applied,
}: {
  journey: Journey
  close: () => void
  ready: boolean
  pending: boolean
  verified: boolean
  applied: boolean
}) {
  const ms = journey.firstExportMs
  const directions = !ready
    ? 'Start Docker and follow the setup instructions below.'
    : pending
      ? 'Lean is checking the example. You can watch the current step below.'
      : !verified
        ? 'Select Repair. Lean will identify a misspelled multiplication theorem.'
        : !applied
          ? 'Compare the two lines, then select Apply repair. The original stays available.'
          : 'Select Export .lean to save the proof and both audit commands.'
  return (
    <div className="ws-guide">
      <div>
        <strong>
          {ms !== undefined ? (
            <>
              <CircleCheck />
              Export requested in {(ms / 1000).toFixed(1)} s
            </>
          ) : (
            'Guided demo · ' + (!verified ? '1 of 3' : !applied ? '2 of 3' : '3 of 3')
          )}
        </strong>
        <p>
          {ms !== undefined
            ? 'Independently check the downloaded file with npm run demo:check -- path/to/rectangle_area.lean'
            : directions}
        </p>
      </div>
      <button onClick={() => download('local-demo-timing.json', journey)}>Save timing</button>
      <button aria-label="End demo" onClick={close}>
        <X />
      </button>
    </div>
  )
}
