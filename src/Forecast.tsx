import { useEffect, useState } from 'react'
import { Activity, ArrowUpDown, Pause, Play, ShieldCheck, Square } from 'lucide-react'
import { api, Select, download } from './common.tsx'
import type { Run, State } from '../shared.ts'
import type { forecastAt } from '../server/forecast/profile.ts'
import type { queueOrder } from '../server/forecast/queue.ts'

type Forecast = ReturnType<typeof forecastAt>
type QueuePreview = {
  order: ReturnType<typeof queueOrder>
  reason?: string
  forecasts: { problem: string; name: string; forecast: Forecast }[]
}
const number = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 1 })
const label = (s: string) => s.replaceAll('_', ' ')
function range(f: Forecast, resource: 'tokens' | 'seconds' | 'calls') {
  const c = f.costs[resource]
  return c.p50 === null || c.p90 === null ? 'Unknown' : number(c.p50) + ' – ' + number(c.p90)
}
function odds(f: Forecast) {
  return f.probability === null ? 'Unknown' : number(100 * f.probability) + '%'
}
function support(f: Forecast) {
  return (
    f.support.holdout.groups +
    ' validation groups · ' +
    f.support.development.groups +
    ' development groups'
  )
}
function Confidence({ f }: { f: Forecast }) {
  return (
    <div className="soft">
      {support(f)}
      {f.interval95
        ? ' · 95% band interval ' + f.interval95.map((n) => number(n * 100) + '%').join(' – ')
        : ' · No supported probability interval'}
      {f.reasons.includes('no_reviewed_profile') ? (
        <div>There is no reviewed history for this solver and budget.</div>
      ) : (
        f.reasons.length > 0 && <div>{f.reasons.map(label).join(' · ')}</div>
      )}
    </div>
  )
}

function usePreview<T>(url: string, body: string) {
  const [data, set] = useState<{ body: string; value?: T; error?: string }>()
  useEffect(() => {
    let current = true
    const timer = setTimeout(
      () =>
        api<T>(url, JSON.parse(body))
          .then((value) => {
            if (current) set({ body, value })
          })
          .catch((err: Error) => {
            if (current) set({ body, error: err.message })
          }),
      180,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [url, body])
  return data?.body === body ? data : undefined
}
export function Assessment({ config }: { config: object }) {
  const data = usePreview<{
    forecast: Forecast
    assessment: { status: string; route: string | null; reasons: string[] }
    obstacle?: string
    slot: { tokens: number; seconds: number }
  }>('forecast', JSON.stringify(config))
  const f = data?.value?.forecast
  return (
    <section className="forecastBox" aria-live="polite">
      <b>
        <Activity size={17} /> Before launch
      </b>
      {f && data?.value ? (
        <>
          <div className="soft">
            {data.value.obstacle
              ? 'Launch blocked'
              : data.value.assessment.reasons.includes('engineering_only')
                ? 'Reference control · Excluded from research results'
                : data.value.assessment.route === 'single'
                  ? 'Direct search is available'
                  : label(data.value.assessment.status)}
          </div>
          <div>
            Verified proof <strong>{odds(f)}</strong> · Time in seconds{' '}
            <strong>{range(f, 'seconds')}</strong> · Tokens <strong>{range(f, 'tokens')}</strong>
          </div>
          <Confidence f={f} />
          <div className="soft">
            {data.value.obstacle ||
              'Reserve per attempt · ' +
                data.value.slot.seconds +
                's' +
                (data.value.slot.tokens
                  ? ' and ' + number(data.value.slot.tokens) + ' tokens'
                  : '')}{' '}
            · Median to p90 costs
          </div>
        </>
      ) : (
        <span>{data?.error ?? 'Checking scope…'}</span>
      )}
    </section>
  )
}

type Props = { state: State; action: (r: Run, act: string) => void; refresh: () => Promise<void> }
export function ForecastPage({ state, action, refresh }: Props) {
  const suite = state.problems.filter((p) => !p.official)
  const [ids, select] = useState(['PS101', 'PS102', 'PS103'])
  const [budget, setBudget] = useState(3)
  const [calls, setCalls] = useState(6)
  const [minutes, setMinutes] = useState(3)
  const [sort, setSort] = useState('order')
  const [starting, start] = useState(false)
  const [error, report] = useState('')
  const [campaign, view] = useState('')
  const body = JSON.stringify({ ids, engine: 'local', seed: 'dashboard-1', budget, calls, minutes })
  const preview = usePreview<QueuePreview>('queue/preview', body)
  const data = preview?.value
  const ranking = data?.order.actual ?? []
  const rows = [...ranking].map((r, i) => ({
    ...r,
    position: i + 1,
    ...data!.forecasts.find((f) => f.problem === r.problem)!,
  }))
  if (sort === 'target') rows.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'probability')
    rows.sort((a, b) => (b.forecast.probability ?? -1) - (a.forecast.probability ?? -1))
  if (sort === 'time')
    rows.sort(
      (a, b) =>
        (a.forecast.costs.seconds.p90 ?? Infinity) - (b.forecast.costs.seconds.p90 ?? Infinity),
    )
  const tracked = state.runs.filter((r) => r.control)
  const active = campaign || tracked[0]?.control?.campaign
  const recent = tracked.filter((r) => r.control?.campaign === active)
  const focus =
    recent.find((r) => r.status === 'Running') ??
    recent.find((r) => r.status === 'Paused' && r.reason !== 'Queued') ??
    recent.find((r) => r.status === 'Paused') ??
    recent[0]
  const attempts = recent.flatMap((r) => r.attempts)
  const used = attempts.reduce((n, a) => n + (a.tokens ?? 0), 0)
  const missing =
    attempts.some((a) => a.state !== 'active' && a.tokens == null) && !!focus?.control?.caps.tokens
  const groups = Object.fromEntries(
    tracked.map((r) => [
      r.control!.campaign,
      (r.queue ? 'Queue' : r.problem) + ' · ' + new Date(r.created).toLocaleString(),
    ]),
  )
  const caps = focus?.control?.caps
  async function launch() {
    report('')
    start(true)
    try {
      const response = await api<{ campaign: string }>('queue/start', JSON.parse(body))
      view(response.campaign)
      await refresh()
    } catch (e) {
      report((e as Error).message)
    } finally {
      start(false)
    }
  }
  async function receipt() {
    try {
      download('campaign-receipts.json', await api('forecast/' + focus.id))
    } catch (e) {
      report((e as Error).message)
    }
  }
  return (
    <div className="forecastPage">
      <section className="panel forecastPanel">
        <div className="forecastHeading">
          <div>
            <h2>Proof queue</h2>
            <div className="soft">One writer per target · Local Lean · No model calls</div>
          </div>
          <span className="forecastMode">
            <ShieldCheck size={17} /> Shadow mode
          </span>
        </div>
        <div className="forecastTargets">
          {suite.map((t) => (
            <button
              key={t.id}
              title={t.name}
              aria-pressed={ids.includes(t.id)}
              onClick={() =>
                select(ids.includes(t.id) ? ids.filter((x) => x !== t.id) : [...ids, t.id])
              }
            >
              {t.id}
            </button>
          ))}
        </div>
        <div className="forecastControls">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void launch()
            }}
            className="fields"
          >
            <label>
              Target limit
              <input
                type="number"
                min="1"
                max="30"
                required
                value={budget || ''}
                onChange={(e) => setBudget(+e.target.value)}
              />
            </label>
            <label>
              Total attempts
              <input
                type="number"
                min="1"
                max="500"
                required
                value={calls || ''}
                onChange={(e) => setCalls(+e.target.value)}
              />
            </label>
            <label>
              Total minutes
              <input
                type="number"
                min="1"
                max="120"
                required
                value={minutes || ''}
                onChange={(e) => setMinutes(+e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={
                !data || !!data.reason || state.busy || starting || !rows.some((r) => r.eligible)
              }
            >
              <Play />
              Run queue
            </button>
          </form>
          <div className="actions">
            <ArrowUpDown size={17} />
            <Select
              label="Sort forecast"
              options={{
                order: 'Queue order',
                target: 'Target',
                time: 'Time',
                probability: 'Probability',
              }}
              value={sort}
              onChange={setSort}
            />
          </div>
        </div>
        {(error || preview?.error || data?.reason) && (
          <div className="notice" role="alert">
            {error || (!ids.length ? 'Select a target to assess.' : preview?.error) || data?.reason}
          </div>
        )}
        <div className="tableScroll">
          <table>
            <thead>
              <tr>
                {[
                  'Rank',
                  'Target',
                  'Proof chance',
                  'Seconds · p50–p90',
                  'Tokens · p50–p90',
                  'Next action',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.problem}>
                  <td>{r.position}</td>
                  <td>
                    <strong>{r.name}</strong>
                    <div className="soft">{r.problem}</div>
                  </td>
                  <td>{odds(r.forecast)}</td>
                  <td>{range(r.forecast, 'seconds')}</td>
                  <td>0 · Local</td>
                  <td>
                    {r.eligible ? 'Try local search' : 'Defer'}
                    <div className="soft">{label(r.reason)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows[0] && (
          <>
            <Confidence f={rows[0].forecast} />
            <p className="soft">
              Unknown odds keep the seeded order. Sorting changes the view only. Forecasts describe
              a verified proof within the chosen limits.
            </p>
          </>
        )}
      </section>
      <section className="panel forecastPanel">
        <div className="forecastHeading">
          <h2>Campaign ledger</h2>
          {focus && <Select label="Campaign" value={active!} options={groups} onChange={view} />}
        </div>
        {focus && caps ? (
          <>
            <div className="forecastSummary">
              <div>
                <b>
                  {attempts.length} / {caps.calls}
                </b>{' '}
                Reserved attempts
              </div>
              <div>
                <b>{attempts.filter((a) => a.stage === 'goal' && a.checking).length}</b> Final
                checks
              </div>
              <div>
                <b>
                  {attempts.filter((a) => a.stage === 'lemma' && a.state === 'verified').length}
                </b>{' '}
                Checked helpers
              </div>
              <div>
                <b>
                  {number(used)}
                  {missing ? ' + unknown' : ''} / {number(caps.tokens)}
                </b>{' '}
                Tokens
              </div>
              <div>
                <b>
                  {number(
                    recent.reduce(
                      (n, r) => n + (r.elapsed + (r.since ? Date.now() - r.since : 0)),
                      0,
                    ) / 1000,
                  )}{' '}
                  / {caps.seconds}s
                </b>{' '}
                Active time
              </div>
            </div>
            {recent.map((r) => (
              <div className="forecastRun" key={r.id}>
                <strong>{r.problem}</strong>
                <span>{r.status}</span>
                <span>
                  {r.attempts.length} / {r.budget} attempts
                </span>
                <span>
                  {r.reason
                    ? label(r.reason)
                    : r.forecast
                      ? label(r.forecast.decision.actual) +
                        ' · ' +
                        label(r.forecast.decision.reason)
                      : ''}
                  {r.forecast && r.forecast.decision.recommended !== r.forecast.decision.actual && (
                    <div className="soft">Suggested {label(r.forecast.decision.recommended)}</div>
                  )}
                </span>
              </div>
            ))}
            {focus.forecast?.forecast && <Confidence f={focus.forecast.forecast} />}
            <div className="actions">
              {focus.status === 'Running' && (
                <button className="outline" onClick={() => action(focus, 'pause')}>
                  <Pause />
                  Pause
                </button>
              )}
              {focus.status === 'Paused' && (
                <>
                  <button
                    className="outline"
                    disabled={state.busy || !!focus.forecast?.problem}
                    onClick={() => action(focus, 'resume')}
                  >
                    <Play />
                    Resume
                  </button>
                  <button
                    className="outline"
                    disabled={state.busy || focus.control?.mode === 'baseline'}
                    onClick={() => action(focus, 'baseline')}
                  >
                    Use baseline
                  </button>
                </>
              )}
              {['Running', 'Paused'].includes(focus.status) && (
                <button className="outline" onClick={() => action(focus, 'stop')}>
                  <Square />
                  Stop
                </button>
              )}
              <button className="outline" onClick={receipt}>
                Download receipts
              </button>
            </div>
          </>
        ) : (
          <div className="soft">
            No bounded runs yet. Start a queue above or assess an individual target in New run.
          </div>
        )}
      </section>
    </div>
  )
}
