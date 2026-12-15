import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowDown, X, Download, Pause, Play, Square } from 'lucide-react'
import type { SearchReport } from '../server/workspace/jobs.ts'
import type { State } from '../shared.ts'
import { describe, declaration, type Submission } from '../theorem.ts'
import type { Reviewed } from './notebook.ts'
import type { WorkspaceResult } from '../workspace.ts'
import { api, download, Modal } from './common.tsx'

const historyKey = 'proofswarm.searches.1'
const path = 'workspace/jobs'
const count = (n: number | null) => (n === null ? 'Unknown' : n.toLocaleString())
function savedIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    return ids.filter((id: string) => /^[a-f0-9-]{36}$/.test(id)).slice(0, 20)
  } catch {
    return []
  }
}
type Props = {
  state: State
  close: () => void
  active: string
  pages: Record<string, { id: Submission['id']; body: string }>
  review: (entry: Submission, result: Reviewed) => void
}
export function SearchPanel({ state, close, active, pages, review }: Props) {
  // A dismissed review must never reopen an older draft over newer edits.
  const dismissed = useRef(false)
  function dismiss() {
    dismissed.current = true
    close()
  }
  const [order, reorder] = useState([active])
  const entries = order.map((key) => ({ id: pages[key].id, proof: pages[key].body }))
  function change(next: string[]) {
    allow(false)
    reorder(next)
  }
  function move(i: number, offset: number) {
    const next = [...order]
    next.splice(i + offset, 0, ...next.splice(i, 1))
    change(next)
  }
  const [recent, setRecent] = useState(savedIds)
  const [id, select] = useState(recent[0] ?? '')
  const [report, set] = useState<SearchReport>()
  const [error, fail] = useState('')
  const [waiting, wait] = useState(false)
  const [strategy, choose] = useState('local')
  const [seconds, setSeconds] = useState(600)
  const [calls, setCalls] = useState(2)
  const [tokens, setTokens] = useState(50000)
  const [consent, allow] = useState(false)
  const ai = strategy !== 'local'
  const job = report?.job
  const running = job?.state === 'running'
  const canStart =
    !state.busy &&
    state.mathlib &&
    !waiting &&
    (!ai || (state.codex && !state.authIssue && consent))
  useEffect(() => {
    if (!id || waiting || (job && !running && job.state !== 'paused')) return
    let ignore = false
    let timer: number
    async function refresh() {
      try {
        const next = await api<SearchReport>(path + '/' + id)
        if (!ignore) {
          set(next)
          fail('')
        }
      } catch {
        if (!ignore) fail('Unable to reach this search. Reconnect to the original local runner.')
      }
      if (!ignore) timer = window.setTimeout(refresh, 1250)
    }
    refresh()
    return () => {
      ignore = true
      clearTimeout(timer)
    }
  }, [id, waiting, job?.state, running])
  async function act(action?: string) {
    fail('')
    wait(true)
    try {
      const next = action
        ? await api<SearchReport>(path + '/' + id + '/' + action, {})
        : await api<SearchReport>(path, {
            entries,
            strategy,
            seconds,
            calls: ai ? calls : 0,
            tokens: ai ? tokens : 0,
            consent: ai && consent,
          })
      select(next.job.id)
      set(next)
      if (!action) {
        allow(false)
        const list = [next.job.id, ...new Set([...savedIds(), ...recent])].slice(0, 20)
        setRecent(list)
        try {
          localStorage.setItem(historyKey, JSON.stringify(list))
        } catch {
          fail(
            'Cannot remember this job in browser storage. Save the search record before closing.',
          )
        }
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function verify(index: number) {
    const entry = job!.items[index]
    wait(true)
    fail('')
    try {
      const result = await api<WorkspaceResult>('workspace/repair', {
        id: entry.id,
        proof: entry.verified!.proof,
      })
      if (
        result.status !== 'verified' ||
        result.verified.file !== entry.verified!.file ||
        result.verified.sha256 !== entry.verified!.sha256
      )
        throw Error('The recorded file did not pass a fresh check. The draft is unchanged.')
      if (dismissed.current) return
      review(
        { id: entry.id, proof: entry.proof },
        { ...result, diagnostic: entry.diagnostic, searchUsage: report!.spent[index] },
      )
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Budgeted search" close={dismiss} wide>
      {recent.length > 0 && (
        <div className="actions ws-job-picker">
          <select
            aria-label="Search record"
            value={id}
            disabled={waiting}
            onChange={(e) => {
              select(e.target.value)
              set(undefined)
              fail('')
            }}
          >
            <option value="">New search</option>
            {recent.map((key, index) => (
              <option key={key} value={key}>
                {index === 0 ? 'Latest' : 'Search'} · {key.slice(0, 8)}
              </option>
            ))}
          </select>
          {id && (
            <button
              disabled={waiting || running}
              className="outline"
              onClick={() => {
                select('')
                set(undefined)
                allow(false)
                fail('')
              }}
            >
              New search
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      {!id ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (canStart) void act()
          }}
        >
          <div className="ws-queue">
            <h3>Theorem queue · {order.length} of 12</h3>
            {order.map((key, i) => {
              const target = pages[key].id,
                name = describe(target).symbol
              return (
                <div key={key} className="ws-queued">
                  <span>{i + 1}</span>
                  <details>
                    <summary>{name}</summary>
                    <pre>
                      {declaration(target) +
                        ' := by\n  ' +
                        (pages[key].body || 'Try local tactics')}
                    </pre>
                  </details>
                  <button
                    type="button"
                    aria-label={'Move ' + name + ' up'}
                    disabled={!i || waiting}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + name + ' down'}
                    disabled={i === order.length - 1 || waiting}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    type="button"
                    aria-label={'Remove ' + name}
                    disabled={order.length === 1 || waiting}
                    onClick={() => change(order.filter((x) => x !== key))}
                  >
                    <X />
                  </button>
                </div>
              )
            })}
            <select
              aria-label="Add saved theorem"
              value=""
              disabled={waiting || order.length >= Math.min(12, Object.keys(pages).length)}
              onChange={(e) => change([...order, e.target.value])}
            >
              <option value="" disabled>
                + Add saved theorem
              </option>
              {Object.entries(pages)
                .filter(([key]) => !order.includes(key))
                .map(([key, draft], i) => (
                  <option key={key} value={key}>
                    {describe(draft.id).symbol} · {draft.body.slice(0, 34) || 'New proof'} · {i + 1}
                  </option>
                ))}
            </select>
            {order.length > 1 && (
              <p>
                One shared budget. Local checks run in your order. The writer takes turns across
                eligible drafts, starting with the fewest attempts.
              </p>
            )}
          </div>
          <label>
            Strategy
            <select
              aria-label="Search strategy"
              value={strategy}
              onChange={(e) => {
                choose(e.target.value)
                allow(false)
              }}
            >
              <option value="local">Local check and reference repair</option>
              <option value="repair">Local first, then one writer repair per theorem</option>
              <option value="search">Local first, then try alternative proofs</option>
            </select>
          </label>
          <div className="ws-limits">
            <label>
              Seconds
              <input
                type="number"
                min={ai ? 31 : 1}
                max={3600}
                required
                value={seconds || ''}
                onChange={(e) => {
                  allow(false)
                  setSeconds(Number(e.target.value))
                }}
              />
            </label>
            <label>
              AI calls
              <input
                type="number"
                disabled={!ai}
                min={1}
                max={12}
                required
                value={ai ? calls || '' : 0}
                onChange={(e) => {
                  allow(false)
                  setCalls(Number(e.target.value))
                }}
              />
            </label>
            <label>
              Tokens
              <input
                type="number"
                disabled={!ai}
                min={20000}
                max={1000000}
                required
                value={ai ? tokens || '' : 0}
                onChange={(e) => {
                  allow(false)
                  setTokens(Number(e.target.value))
                }}
              />
            </label>
          </div>
          <p>
            Next, check the draft locally. Pausing lets the current step finish and keeps the clock
            running. Drafts and charges stay in a local search record.
          </p>
          <p>Success probability and expected cost are unknown for these drafts.</p>
          {ai && (
            <>
              <p>
                Each writer call reserves 20,000 tokens and leaves 30 seconds for verification.
                Usage is measured afterward and may exceed the limit. Missing usage stops the
                search. No API fallback.
              </p>
              <label className="ws-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => allow(e.target.checked)}
                />{' '}
                Allow up to {calls} calls through ChatGPT ({state.model}) with my selected
                statements, proofs and Lean errors.
              </label>
              {(!state.codex || state.authIssue) && (
                <p>Sign in to Codex with ChatGPT and refresh Settings to enable the writer.</p>
              )}
            </>
          )}
          <button className="primary" disabled={!canStart}>
            <Play />
            Start search
          </button>
        </form>
      ) : job && report ? (
        <>
          <div className="ws-job-head">
            <h3>{job.state[0].toUpperCase() + job.state.slice(1)}</h3>
            <span>
              {job.items.filter((x) => x.verified).length} of {job.items.length} verified
            </span>
          </div>
          <div className="ws-limits ws-totals">
            <span>
              Calls left
              <strong>
                {report.remaining.calls} / {job.caps.calls}
              </strong>
            </span>
            <span>
              Tokens left<strong>{count(report.remaining.tokens)}</strong>
            </span>
            <span>
              Seconds left<strong>{Math.ceil(report.remaining.seconds)}</strong>
            </span>
          </div>
          <p role="status">
            {report.requested
              ? 'Finishing this step before ' + report.requested + '…'
              : running
                ? state.workspaceStage || job.reason
                : job.reason}
          </p>
          {report.action && (
            <p>
              {running ? 'Current' : 'Next'} step ·{' '}
              {describe(job.items[report.action.index].id).symbol} ·{' '}
              {
                { check: 'Local check', repair: 'Writer repair', alternative: 'Alternative proof' }[
                  report.action.kind
                ]
              }
            </p>
          )}
          <p>
            {report.calls} calls reserved · {count(report.tokens)} tokens reported ·{' '}
            {job.ended !== undefined
              ? ((job.ended - job.started) / 1000).toFixed(1) +
                ' s elapsed of ' +
                job.caps.seconds +
                ' s allowed.'
              : job.caps.seconds + ' s allowed. The clock continues while paused.'}
          </p>
          <div className="actions">
            {running && (
              <button
                className="outline"
                disabled={waiting || !!report.requested}
                onClick={() => act('pause')}
              >
                <Pause />
                Pause
              </button>
            )}
            {job.state === 'paused' && (
              <button
                className="primary"
                disabled={waiting || state.busy || !state.mathlib}
                onClick={() => act('resume')}
              >
                <Play />
                Resume
              </button>
            )}
            {!job.ended && (
              <button
                className="outline"
                disabled={waiting || report.requested === 'stop'}
                onClick={() => act('stop')}
              >
                <Square />
                Stop
              </button>
            )}
            <button
              disabled={waiting}
              className="outline"
              onClick={() => download('search-' + job.id + '.json', report)}
            >
              <Download />
              Export record
            </button>
          </div>
          {job.items.map((entry, i) => (
            <div className="ws-entry" key={entry.source}>
              <strong>
                {i + 1}. {describe(entry.id).symbol} ·{' '}
                {entry.verified ? 'Verified twice' : !entry.checked ? 'Pending' : 'Unverified'}
              </strong>
              <p>
                {entry.reason} · {report.spent[i].calls} calls · {count(report.spent[i].tokens)}{' '}
                tokens
              </p>
              {entry.verified && !report.stale && (
                <button
                  disabled={running || state.busy || waiting || !state.mathlib}
                  onClick={() => verify(i)}
                >
                  Recheck and review
                </button>
              )}
            </div>
          ))}
          {waiting && <p>Waiting for the local runner…</p>}
        </>
      ) : (
        <p>Loading search…</p>
      )}
    </Modal>
  )
}
