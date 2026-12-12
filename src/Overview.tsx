import { useState } from 'react'
import {
  Users,
  Target,
  Layers,
  CheckCircle2,
  SlidersHorizontal,
  FlaskConical,
  Network,
  X,
  Play,
  ArrowRight,
} from 'lucide-react'
import { summary, strategy, branches, policies, type Run, type Attempt } from '../shared.ts'
import { short, time, StrategyIcon, elapsed, Status } from './common.tsx'
import { feed } from './demo.ts'
import { Graph } from './Graph.tsx'
const sparks = [
  [5, 7, 8, 11, 6, 15, 21, 14, 20, 24, 35, 30, 35],
  [0, 9, 11, 14, 9, 12, 10, 20, 17, 17, 28, 31, 29, 40],
  [1, 6, 6, 14, 9, 16, 10, 14, 15, 27, 24, 33, 28, 29, 38],
  [0, 7, 8, 14, 10, 19, 15, 24, 21, 25, 35, 37, 36, 30, 33, 43],
]
function Metrics({ runs, demo, paused }: { runs: Run[]; demo: boolean; paused: boolean }) {
  const s = summary(runs)
  const values = demo
    ? [paused ? 0 : 5, 18, '36%', '128.4k']
    : [
        s.active,
        s.verified,
        s.completed ? s.rate + '%' : '—',
        short(s.tokens) + (s.missingUsage ? '+' : ''),
      ]
  const series = runs
    .slice()
    .reverse()
    .map((_, i) => summary(runs.slice(-i - 1)))
  return (
    <section className="panel metrics">
      {[Users, CheckCircle2, Target, Layers].map((Icon, i) => {
        const color = ['#bf97fa', '#86edb0', '#8cc7ff', '#ffda7e'][i]
        const data = demo
          ? sparks[i]
          : [0, ...series.map((m) => [m.active, m.verified, m.rate, m.tokens][i])]
        const line = data
          .map(
            (n, j) =>
              (j * 155) / Math.max(data.length - 1, 1) +
              ',' +
              (41 - (37 * n) / Math.max(1, ...data)),
          )
          .join(' ')
        return (
          <div
            key={i}
            className="metric"
            title={
              [
                'Currently executing workers',
                'Runs with a Lean-checked goal',
                'Verified / (verified + exhausted)',
                'Reported input + output tokens. Local tactics use none. A plus indicates missing usage.',
              ][i]
            }
          >
            <div>
              <Icon />
              {['Active agents', 'Verified proofs', 'Solve rate', 'Tokens used'][i]}
            </div>
            <strong>{values[i]}</strong>
            <svg className="spark" viewBox="0 0 155 46" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id={'shade' + i} x2="0" y2="1">
                  <stop stopColor={color} stopOpacity=".32" />
                  <stop offset="1" stopColor={color} stopOpacity=".035" />
                </linearGradient>
              </defs>
              <polygon points={'0,46 ' + line + ' 155,46'} fill={'url(#shade' + i + ')'} />
              <polyline
                points={line}
                fill="none"
                stroke={color}
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )
      })}
    </section>
  )
}
type Open = (run: Run, a?: Attempt, branch?: number) => void
function Feed({ r, demo, open }: { r?: Run; demo: boolean; open: Open }) {
  const [filter, set] = useState('All'),
    [menu, show] = useState(false)
  const list = demo
    ? feed.map(([title, detail, t, i]) => ({ title, detail, t, i, a: undefined }))
    : r
      ? [
          ...[...r.attempts]
            .sort((a, b) => (b.ended || b.started) - (a.ended || a.started))
            .map((a) => ({
              title:
                a.state === 'verified'
                  ? a.stage === 'lemma'
                    ? 'Lemma verified'
                    : 'Proof verified'
                  : a.state === 'active'
                    ? a.checking
                      ? 'Checking ' + a.stage
                      : a.revisionOf
                        ? 'Revising attempt #' + a.revisionOf
                        : 'Generating ' + a.stage
                    : a.state === 'error'
                      ? 'Worker interrupted'
                      : 'Pruned branch',
              detail:
                (a.revisionOf ? 'Revision of #' + a.revisionOf : strategy(r, a.branch)) +
                ' · ' +
                (a.tactic || 'Attempt ' + a.index),
              t: time(a.ended || a.started),
              i: a.state === 'verified' ? 0 : a.state === 'active' ? 1 : 3,
              a,
            })),
          {
            title: 'Started proof search',
            detail: r.problem + ' · ' + policies[r.policy],
            t: time(r.created),
            i: 4,
            a: undefined,
          },
        ]
      : []
  const shown = list.filter((l) => filter === 'All' || l.i === (filter === 'Verified' ? 0 : 3))
  return (
    <section className="panel feed">
      <div className="panelHead">
        <h2>Activity feed</h2>
        <button className="end" aria-label="Filter activity" onClick={() => show(!menu)}>
          {filter !== 'All' && filter}
          <SlidersHorizontal />
        </button>
        {menu && (
          <div className="menu">
            {['All', 'Verified', 'Pruned'].map((f) => (
              <button
                key={f}
                className={filter === f ? 'selected' : ''}
                onClick={() => {
                  set(f)
                  show(false)
                }}
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="events">
        {shown.map(({ title, detail, t, i, a }, index) => {
          const Icon = [CheckCircle2, FlaskConical, Network, X, Play][i]
          return (
            <button key={index} onClick={() => r && open(r, a)} className="event">
              <span className={'eventIcon e' + i}>
                <Icon />
              </span>
              <div>
                <b>{title}</b>
                <span>{detail}</span>
              </div>
              <time>{t}</time>
            </button>
          )
        })}
        {!shown.length && <p className="quiet">No matching activity yet.</p>}
      </div>
    </section>
  )
}
export function Runs({
  runs,
  demo,
  open,
  all,
}: {
  runs: Run[]
  demo: boolean
  open: Open
  all?: () => void
}) {
  if (!runs.length) return <section className="panel empty">No runs in this view.</section>
  return (
    <section className="panel runs">
      {all && (
        <div className="panelHead">
          <h2>Recent runs</h2>
          <button className="end link" onClick={all}>
            View all <ArrowRight />
          </button>
        </div>
      )}
      <div className="tableScroll">
        <table>
          <thead>
            <tr>
              {['Problem', demo ? 'Strategy' : 'Policy', 'Agents', 'Duration', 'Status'].map(
                (n) => (
                  <th key={n}>{n}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {(all ? runs.slice(0, 5) : runs).map((r) => {
              const i = r.attempts[0]?.branch || 0
              return (
                <tr key={r.id} onClick={() => open(r)}>
                  <td>
                    <button className="titleButton">
                      <b>
                        {r.problem}
                        {demo ? ':' : ''}
                      </b>
                      <span className={demo ? 'math' : ''}>
                        {demo ? r.target.goal : r.target.name}
                      </span>
                    </button>
                  </td>
                  <td>
                    <span className="strategy">
                      <StrategyIcon
                        i={demo ? i : ['adaptive', 'independent', 'single'].indexOf(r.policy)}
                      />
                      {demo ? branches[i] : policies[r.policy]}
                    </span>
                  </td>
                  <td>{r.agents}</td>
                  <td>{elapsed(r)}</td>
                  <td>
                    <Status status={demo && r.status === 'Exhausted' ? 'Pruned' : r.status} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
type Props = {
  runs: Run[]
  current?: Run
  demo: boolean
  open: Open
  all: () => void
  create: () => void
  action: (r: Run, action: string) => void
  paused: boolean
  pause: () => void
}
export function Overview({
  runs,
  current: r,
  demo,
  open,
  all,
  create,
  action,
  paused,
  pause,
}: Props) {
  return (
    <>
      <Metrics runs={runs} demo={demo} paused={paused} />
      <div className="split">
        <Graph
          key={r?.id}
          run={r}
          demo={demo}
          paused={demo ? paused : r?.status === 'Paused'}
          toggle={() =>
            demo ? pause() : r && action(r, r.status === 'Paused' ? 'resume' : 'pause')
          }
          inspect={(a, i) => r && open(r, a, i)}
          create={create}
        />
        <Feed key={r?.id + 'feed'} r={r} open={open} demo={demo} />
      </div>
      <Runs runs={runs} demo={demo} open={open} all={all} />
    </>
  )
}
