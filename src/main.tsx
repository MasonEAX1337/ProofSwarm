import { Waypoints } from 'lucide-react'
import { ForecastPage } from './Forecast.tsx'
import { StudyProgress } from './StudyStatus.tsx'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CodeXml,
  House,
  FileText,
  FlaskConical,
  Layers,
  Activity,
  Settings,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import { Workspace } from './Workspace.tsx'
import { CampaignPage } from './Campaign.tsx'
import type { State, Run, Attempt, Problem } from '../shared.ts'
import { api, Select, Modal } from './common.tsx'
import { demoRuns, demoGraph } from './demo.ts'
import { Overview } from './Overview.tsx'
import { Detail, Experiments, NewRun, Problems, type Selection } from './Research.tsx'

const tabs = [
  'Overview',
  'Problems',
  'Experiments',
  'Proof library',
  'Forecast',
  'Workspace',
  'Campaign',
]
const getTab = () =>
  !location.hash
    ? 6
    : Math.max(
        0,
        tabs.findIndex((t) => t.toLowerCase().replace(' ', '-') === location.hash.slice(1)),
      )
function App() {
  const [tab, navigate] = useState(getTab),
    [session, change] = useState(localStorage.getItem('session') || 'demo')
  const [state, set] = useState<State>(),
    [benchmark, record] = useState<Run[]>([]),
    [repairs, recordRepairs] = useState<Run[]>([]),
    [error, err] = useState('')
  const [paused, pause] = useState(false),
    [dialog, show] = useState(''),
    [selected, select] = useState<Selection>(),
    [id, focus] = useState('')
  const [checking, check] = useState(false)
  const demo = session === 'demo'
  const refresh = () => api<State>('state').then(set)
  useEffect(() => {
    const nav = () => {
      navigate(getTab())
      show('')
      select(undefined)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', nav)
    const init = () => refresh().catch((e) => err(e.message))
    init()
    api<Run[]>('benchmark')
      .then(record)
      .catch((e) => err(e.message))
    api<Run[]>('benchmark/repair')
      .then(recordRepairs)
      .catch((e) => err(e.message))
    const t = setInterval(() => {
      if (!document.hidden) init()
    }, 1500)
    return () => {
      clearInterval(t)
      window.removeEventListener('hashchange', nav)
    }
  }, [])
  useEffect(() => {
    document.title = tabs[tab] + ' · ProofSwarm'
  }, [tab])
  const runs = demo
    ? demoRuns
    : session === 'benchmark'
      ? benchmark
      : session === 'repairs'
        ? repairs
        : state?.runs || []
  const active = runs.find((r) => r.status === 'Running')
  const current = demo ? demoGraph : runs.find((r) => r.id === id) || active || runs[0]
  const open = (r: Run, a?: Attempt, branch?: number) => select({ r, a, branch })
  function switchSession(v: string) {
    change(v)
    localStorage.setItem('session', v)
    focus('')
  }
  const [extra, choose] = useState<Problem>()
  function create(problem: string | Problem = '') {
    choose(typeof problem === 'string' ? undefined : problem)
    show('new:' + (typeof problem === 'string' ? problem : problem.id))
  }
  async function action(r: Run, act: string) {
    try {
      await api('runs/' + r.id + '/' + act, {})
      await refresh()
    } catch (e) {
      err((e as Error).message)
      select(undefined)
    }
  }
  if (!state) return <div className="empty">{error || 'Connecting to local runner…'}</div>
  return (
    <>
      <header>
        <div className="bar">
          <a className="brand" href="#campaign">
            <svg
              width="42"
              height="36"
              viewBox="0 0 42 36"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
            >
              <path d="M18 10 9 24m15-14 9 14" />
              <circle cx="21" cy="7" r="5.5" />
              <circle cx="7" cy="28" r="5.5" />
              <circle cx="35" cy="28" r="5.5" />
            </svg>
            ProofSwarm
          </a>
          <nav>
            {[6, 0, 1, 2, 3, 4, 5].map((i) => {
              const Icon = [House, FileText, FlaskConical, Layers, Activity, CodeXml, Waypoints][i]
              return (
                <a
                  key={i}
                  aria-current={tab === i ? 'page' : undefined}
                  href={'#' + tabs[i].toLowerCase().replace(' ', '-')}
                >
                  <Icon />
                  {tabs[i]}
                </a>
              )
            })}
          </nav>
          <div className="runner">
            <i className={(tab >= 5 ? state.mathlib : state.lean) ? '' : 'off'} />
            Local runner
          </div>
          <button aria-label="Settings" onClick={() => show('settings')}>
            <Settings />
          </button>
        </div>
      </header>
      <main>
        <div hidden={tab !== 5}>
          <Workspace
            refresh={refresh}
            state={state}
            settings={() => show('settings')}
            create={() => create()}
          />
        </div>
        {tab === 6 && <CampaignPage state={state} settings={() => show('settings')} />}
        {tab < 5 && (
          <div className="pageHead">
            <h1>{tab ? tabs[tab] : 'Research overview'}</h1>
            <div className="actions">
              {tab !== 1 && tab !== 4 && (
                <Select
                  label="Session"
                  options={{
                    demo: 'Demo session',
                    benchmark: 'Benchmark',
                    repairs: 'Repair study',
                    local: 'Local session',
                  }}
                  value={session}
                  onChange={switchSession}
                />
              )}
              <button className="primary" onClick={() => create()}>
                <Plus />
                New run
              </button>
            </div>
          </div>
        )}
        {error && (
          <div className="notice actions">
            {error}
            <button className="end" onClick={() => err('')}>
              <X />
            </button>
          </div>
        )}
        {tab >= 5 ? null : tab === 4 ? (
          <ForecastPage {...{ state, action, refresh }} />
        ) : tab === 0 ? (
          <Overview
            {...{ runs, demo, current, open, action, paused }}
            pause={() => pause(!paused)}
            all={() => (location.hash = 'experiments')}
            create={() => create()}
          />
        ) : tab === 1 ? (
          <Problems
            problems={state.problems}
            create={create}
            mathlibTargets={state.mathlibTargets}
          />
        ) : (
          <Experiments
            key={session + tab}
            runs={runs}
            demo={demo}
            library={tab === 3}
            open={open}
          />
        )}
        {tab === 2 && session === 'local' && <StudyProgress />}
      </main>
      {dialog === 'settings' && (
        <Modal title="Runner settings" close={() => show('')}>
          <h3>{state.lean || 'Lean missing'}</h3>
          <p>
            Local proofs use Lean 4.19.0 and the standard library. The verifier checks the theorem’s
            axiom list.
          </p>
          <h3>Mathlib 4.33.1 · {state.mathlib ? 'Ready' : 'Setup required'}</h3>
          <p>
            Official targets use Left to Solve’s pinned checker. Run{' '}
            <code>npm run mathlib:setup</code> and <code>npm run mathlib:build</code>, then refresh.
            The two reference proofs can be inspected offline.
          </p>
          <h3>Docker verifier · {state.docker ? 'Ready' : 'Unavailable'}</h3>
          <p>
            Generated proofs require a read-only container with networking disabled. Build the image
            with <code>npm run verifier:build</code>.
          </p>
          <h3>
            Codex ·{' '}
            {state.authIssue
              ? 'Sign-in required'
              : state.codex
                ? 'Saved login detected'
                : 'Not signed in'}
          </h3>
          {state.authIssue && <div className="notice">{state.authIssue}</div>}
          <p>
            {state.model} · A saved login does not confirm live access. The CLI uses your local
            login. No API key fallback. Sign in with <code>codex login</code> on the runner. Set
            PROOFSWARM_MODEL before starting the server to pin a model.
          </p>
          <h3>Sessions</h3>
          <p>
            Demo data is fictional. Benchmark and Repair study show recorded Lean runs with
            different engines. Local runs are saved in SQLite. Pausing or stopping lets the current
            batch finish.
          </p>
          <button
            className="outline"
            disabled={checking}
            onClick={async () => {
              check(true)
              try {
                await api('check', {})
                await refresh()
              } finally {
                check(false)
              }
            }}
          >
            <RefreshCw />
            {checking ? 'Checking…' : 'Refresh connections'}
          </button>
        </Modal>
      )}
      {dialog.startsWith('new:') && (
        <NewRun
          state={
            extra && !state.problems.some((p) => p.id === extra.id)
              ? { ...state, problems: [...state.problems, extra] }
              : state
          }
          wholeProof={tab === 5}
          initial={dialog.slice(4)}
          close={() => show('')}
          launch={async (data) => {
            await api<Run>('runs', data)
            await refresh()
            switchSession('local')
            show('')
            location.hash = 'overview'
          }}
        />
      )}
      {selected && (
        <Detail
          demo={demo}
          close={() => select(undefined)}
          action={action}
          item={{
            ...selected,
            r: demo ? selected.r : runs.find((r) => r.id === selected.r.id) || selected.r,
          }}
          focus={() => {
            focus(selected.r.id)
            select(undefined)
            location.hash = 'overview'
          }}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
