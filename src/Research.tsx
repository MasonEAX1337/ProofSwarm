import { Assessment } from './Forecast.tsx'
import { MathlibBrowser } from './Mathlib.tsx'
import { useState, useEffect } from 'react'
import { Search, ArrowUpRight, ArrowRight, ChevronRight, Plus } from 'lucide-react'
import {
  type Problem,
  type Run,
  type State,
  type CatalogItem,
  type Attempt,
  engines,
  availableEngines,
  generates,
  usesCodex,
  policies,
  strategy,
  summary,
} from '../shared.ts'
import { api, Export, Modal, Statement, Select, Status, elapsed } from './common.tsx'
import { Runs } from './Overview.tsx'

export function Problems({
  mathlibTargets,
  problems,
  create,
}: {
  mathlibTargets: number
  problems: Problem[]
  create: (id: string | Problem) => void
}) {
  const [source, setSource] = useState('suite'),
    [q, search] = useState(''),
    [items, setItems] = useState<CatalogItem[]>([]),
    [error, err] = useState(''),
    [busy, loading] = useState(false)
  const [target, view] = useState<Problem | CatalogItem>(),
    [reload, retry] = useState(0)
  const remote = source === 'lts'
  const [kind, filter] = useState('All')
  const mathlib = source === 'mathlib'
  useEffect(() => {
    if (!remote) return
    let current = true
    loading(true)
    err('')
    const timer = setTimeout(
      () =>
        api<{ items: CatalogItem[] }>('catalog?q=' + encodeURIComponent(q))
          .then((d) => {
            if (current) setItems(d.items)
          })
          .catch((e) => {
            if (current) err(e.message)
          })
          .finally(() => {
            if (current) loading(false)
          }),
      300,
    )
    return () => {
      clearTimeout(timer)
      current = false
    }
  }, [q, remote, reload])
  const list = remote
    ? items
    : problems.filter(
        (p) =>
          !p.official &&
          [p.id, p.source, p.name, p.field].join(' ').toLowerCase().includes(q.toLowerCase()),
      )
  async function detail(p: Problem | CatalogItem) {
    if ('goal' in p) {
      view(p)
      return
    }
    loading(true)
    try {
      view(await api<CatalogItem>('catalog?id=' + encodeURIComponent(p.id)))
    } catch (e) {
      err((e as Error).message)
    } finally {
      loading(false)
    }
  }
  return (
    <>
      <div className="toolbar">
        <Select
          label="Problem source"
          value={source}
          options={{
            suite: 'Local Lean suite',
            mathlib: 'Mathlib · Left to Solve',
            lts: 'Left to Solve',
          }}
          onChange={(v) => {
            setSource(v)
            search('')
            err('')
            loading(false)
          }}
        />
        {mathlib && (
          <Select
            label="Target type"
            value={kind}
            options={{
              All: 'All targets',
              Reference: 'Reference proofs',
              Open: 'Open',
              Known: 'Known',
              Warmup: 'Warmups',
            }}
            onChange={filter}
          />
        )}
        <label className="search">
          <Search />
          <input
            aria-label="Search problems"
            placeholder="Search problems"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      {mathlib ? (
        <MathlibBrowser
          key={JSON.stringify([q, kind, mathlibTargets])}
          query={q}
          kind={kind}
          create={create}
        />
      ) : (
        <>
          {remote && (
            <p className="soft">
              Live catalogue · Browse open problems and export research packets. Select Mathlib to
              run pinned targets.
            </p>
          )}
          <section className="panel list">
            {busy ? (
              <p>Loading catalogue…</p>
            ) : error ? (
              <p>
                {error}{' '}
                <button className="link" onClick={() => retry(reload + 1)}>
                  Retry
                </button>
              </p>
            ) : list.length ? (
              list.map((p) => (
                <button key={p.id} onClick={() => detail(p)}>
                  <div>
                    <b>{'goal' in p ? p.name : p.title}</b>
                    <span>
                      {p.id} · {'goal' in p ? p.field : p.fields.join(', ')}
                      {'scope' in p && p.scope ? ' · Left to Solve subproblem' : ''}
                    </span>
                  </div>
                  <ChevronRight className="end" />
                </button>
              ))
            ) : (
              <p>No problems found.</p>
            )}
          </section>
          {target && (
            <Modal
              title={'goal' in target ? 'Local theorem' : 'Left to Solve'}
              close={() => view(undefined)}
            >
              {'goal' in target ? (
                <>
                  <Statement p={target} />
                  <button
                    className="primary"
                    onClick={() => {
                      view(undefined)
                      create(target.id)
                    }}
                  >
                    <Plus />
                    New run
                  </button>
                </>
              ) : (
                <>
                  <h3>{target.title}</h3>
                  <p>{target.statement?.replaceAll('**', '') || target.id}</p>
                  {target.lean ? (
                    <pre>{target.lean}</pre>
                  ) : (
                    <p>There is no Lean declaration in this record.</p>
                  )}
                  <p className="soft">
                    {target.source} · Read-only. Export includes the source link and any pinned
                    declaration available.
                  </p>
                  {problems
                    .filter((p) => !p.official && p.source === target.id)
                    .map((p) => (
                      <button key={p.id} className="outline" onClick={() => view(p)}>
                        Local target · {p.name}
                        <ArrowRight />
                      </button>
                    ))}
                  <button
                    className="outline"
                    onClick={() => {
                      view(undefined)
                      setSource('mathlib')
                      filter('All')
                      search(target.id)
                    }}
                  >
                    Find pinned targets <ArrowRight />
                  </button>
                  <div className="actions">
                    <a
                      className="outline"
                      href={'https://lefttosolve.com/p/' + encodeURIComponent(target.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View original <ArrowUpRight />
                    </a>
                    <Export
                      label="Research packet"
                      name={target.id + '.json'}
                      data={{
                        ...target,
                        url: 'https://lefttosolve.com/p/' + encodeURIComponent(target.id),
                      }}
                    />
                  </div>
                </>
              )}
            </Modal>
          )}
        </>
      )}
    </>
  )
}

export function Experiments({
  runs,
  demo,
  library,
  open,
}: {
  runs: Run[]
  demo: boolean
  library: boolean
  open: (r: Run) => void
}) {
  const [q, search] = useState(''),
    [filter, set] = useState('all')
  const list = runs.filter(
    (r) =>
      (!library || r.status === 'Verified') &&
      (filter === 'all' || r.policy === filter) &&
      (r.problem + ' ' + r.target.name).toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <>
      {!library && !demo && (
        <section className="panel tableScroll">
          <table>
            <thead>
              <tr>
                {['Policy', 'Solved', 'Attempts', 'Duplicates', 'Shared uses', 'Tokens'].map(
                  (h) => (
                    <th key={h}>{h}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {Object.entries(policies).map(([key, title]) => {
                const s = summary(
                  runs.filter(
                    (r) =>
                      r.engine !== 'reference' &&
                      r.policy === key &&
                      ['Verified', 'Exhausted'].includes(r.status),
                  ),
                )
                return (
                  <tr key={key}>
                    <td>{title}</td>
                    <td>
                      {s.verified} / {s.completed}
                    </td>
                    <td>{s.attempts}</td>
                    <td>{s.duplicates}</td>
                    <td>{s.reused}</td>
                    <td>
                      {s.tokens}
                      {s.missingUsage ? '+' : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
      {!demo && !library && (
        <div className="soft">
          Completed search runs in this session, excluding reference replays. Shared uses count
          attempts supplied with a lemma from another branch. Compare matching budgets and engines
          in the export.
        </div>
      )}
      <div className="toolbar">
        <label className="search">
          <Search />
          <input
            aria-label="Search runs"
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder="Search by problem"
          />
        </label>
        <Select
          label="Policy"
          value={filter}
          onChange={set}
          options={{ all: 'All policies', ...policies }}
        />
        {!demo && list.length > 0 && <Export data={list} name="proofswarm.json" />}
      </div>
      <Runs runs={list} demo={demo} open={open} />
    </>
  )
}

type NewProps = {
  wholeProof?: boolean
  state: State
  initial: string
  launch: (data: object) => Promise<void>
  close: () => void
}
export function NewRun({ state, initial, launch, close, wholeProof }: NewProps) {
  const starting = state.problems.find((p) => p.id === initial)
  const [policy, setPolicy] = useState(wholeProof || starting?.official ? 'single' : 'adaptive'),
    [problem, setProblem] = useState(initial || (state.docker ? 'PS105' : state.problems[0].id)),
    [engine, setEngine] = useState(
      wholeProof
        ? 'proof'
        : starting?.official
          ? starting.official.reference
            ? 'reference'
            : 'proof'
          : state.docker && !initial
            ? 'repair'
            : 'local',
    )
  const [agents, count] = useState(3),
    [budget, change] = useState(
      wholeProof ? 1 : starting?.official ? (starting.official.reference ? 1 : 2) : 9,
    ),
    [minutes, limit] = useState(10),
    [tokenLimit, setTokens] = useState(250000),
    [mode, setMode] = useState('shadow'),
    [sending, send] = useState(false),
    [error, err] = useState('')
  const target = state.problems.find((p) => p.id === problem)!
  const generated = generates(engine)
  const replay = engine === 'reference'
  const official = target.official
  function chooseEngine(v: string) {
    if (v === 'reference' || usesCodex(v)) {
      setPolicy('single')
      change(v === 'reference' ? 1 : 2)
    } else if (v === 'repair' && official) {
      change(4)
    }
    setEngine(v)
  }
  const blocked =
    sending ||
    (usesCodex(engine) &&
      tokenLimit < 20000 * Math.min(policy === 'single' ? 1 : agents, budget)) ||
    (official ? !state.mathlib : generated ? !state.docker : !state.lean) ||
    state.busy ||
    (usesCodex(engine) && (!state.codex || !!state.authIssue))
  return (
    <Modal title="New run" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          send(true)
          try {
            await launch({
              problem,
              engine,
              policy: policy === 'paired' ? 'independent' : policy,
              guard: { mode, tokenLimit },
              paired: policy === 'paired',
              agents,
              budget,
              minutes,
            })
          } catch (e) {
            err((e as Error).message)
            send(false)
          }
        }}
      >
        <label>
          Research target
          <Select
            label="Research target"
            value={problem}
            options={Object.fromEntries(state.problems.map((p) => [p.id, p.id + ' · ' + p.name]))}
            onChange={(v) => {
              const next = state.problems.find((p) => p.id === v)!
              if (next.official) chooseEngine(next.official.reference ? 'reference' : 'proof')
              else if (official) {
                chooseEngine(state.docker ? 'repair' : 'local')
                change(9)
              }
              setProblem(v)
            }}
          />
        </label>
        {target.scope && (
          <div className="soft">
            {official ? target.goal : target.scope + ' This does not settle the source problem.'}
          </div>
        )}
        <label>
          Engine
          <Select
            label="Engine"
            value={engine}
            options={availableEngines(target)}
            onChange={chooseEngine}
          />
        </label>
        <label>
          Search policy
          <Select
            label="Search policy"
            value={policy}
            options={
              replay
                ? { single: 'Single agent' }
                : { ...policies, paired: 'Compare independent vs. adaptive' }
            }
            onChange={setPolicy}
          />
        </label>
        <div className="soft">
          {
            {
              single: 'One worker with private memory.',
              independent: 'Round-robin strategies with separate attempt histories.',
              adaptive: 'Share verified lemmas and failures. Favor branches that prove a lemma.',
              paired:
                'Two sequential runs with the same limits per policy. Each starts with empty memory.',
            }[policy]
          }
        </div>
        <div className="fields">
          <label>
            Agents
            <input
              type="number"
              min="1"
              max="5"
              required
              disabled={policy === 'single'}
              value={policy === 'single' ? 1 : agents || ''}
              onChange={(e) => count(+e.target.value)}
            />
          </label>
          <label>
            Attempts
            <input
              type="number"
              min="1"
              disabled={replay}
              max="30"
              required
              value={budget || ''}
              onChange={(e) => change(+e.target.value)}
            />
          </label>
          <label>
            Minutes
            <input
              type="number"
              min="1"
              max="120"
              required
              value={minutes || ''}
              onChange={(e) => limit(+e.target.value)}
            />
          </label>
        </div>
        {!replay && (
          <>
            <label>
              Decision mode
              <Select
                label="Decision mode"
                value={mode}
                onChange={setMode}
                options={{
                  shadow: 'Shadow · Record recommendations',
                  guarded: 'Guarded · Stop identical failures',
                  baseline: 'Baseline · Limits only',
                }}
              />
            </label>
            {usesCodex(engine) && (
              <label>
                Token ceiling per run
                <input
                  type="number"
                  min="20000"
                  max="10000000"
                  required
                  value={tokenLimit || ''}
                  onChange={(e) => setTokens(+e.target.value)}
                />
              </label>
            )}
            <Assessment
              config={{
                problem,
                engine,
                policy: policy === 'paired' ? 'independent' : policy,
                paired: policy === 'paired',
                agents,
                budget,
                minutes,
                guard: { mode, tokenLimit },
              }}
            />
          </>
        )}
        {official ? (
          <div className={state.mathlib ? 'soft' : 'notice'}>
            {state.mathlib ? (
              replay ? (
                'Recheck the reference proof once with the official checker.'
              ) : engine === 'repair' ? (
                'Search bounded exponents and let Mathlib check each prime witness.'
              ) : (
                'Codex writes a tactic proof for the pinned declaration. Each attempt runs in a separate Mathlib container.'
              )
            ) : (
              <>
                Set up Mathlib on this runner with <code>npm run mathlib:setup</code> and{' '}
                <code>npm run mathlib:build</code>, then refresh Settings.
              </>
            )}
          </div>
        ) : (
          generated && (
            <div className={state.docker ? 'soft' : 'notice'}>
              {!state.docker
                ? 'Run npm run verifier:build and refresh Settings to enable Docker checks.'
                : engine === 'proof'
                  ? 'Codex writes Lean tactics and receives compiler diagnostics after failed checks.'
                  : 'Lean suggests rewrites. The local worker revises failed proofs and rechecks them in Docker.'}
            </div>
          )
        )}
        {usesCodex(engine) ? (
          <div className="notice">
            {state.authIssue ||
              (state.codex
                ? 'Uses your signed-in ChatGPT allowance. Up to ' +
                  budget * (policy === 'paired' ? 2 : 1) +
                  ' Codex calls. Tokens are checked between waves. The last wave can exceed the ceiling. Model · ' +
                  state.model
                : 'Sign in using codex login, then refresh Settings.')}
          </div>
        ) : (
          <div className="soft">Deterministic search. No model usage.</div>
        )}
        {state.busy && <p>Another run is active. Wait for it to finish or pause it.</p>}
        {!official && !generated && !state.lean && <p>Lean 4.19.0 is required. Check Settings.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="actions end">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button disabled={blocked} className="primary">
            {sending ? 'Starting…' : policy === 'paired' ? 'Start comparison' : 'Start run'}
            <ArrowRight />
          </button>
        </div>
      </form>
    </Modal>
  )
}

export type Selection = { r: Run; a?: Attempt; branch?: number }
export function Detail({
  item,
  demo,
  close,
  action,
  focus,
}: {
  item: Selection
  demo: boolean
  close: () => void
  action: (r: Run, act: string) => void
  focus: () => void
}) {
  const { r, a, branch } = item
  const list = r.attempts.filter((m) => branch == null || m.branch === branch)
  const proof = r.attempts.find((m) => m.stage === 'goal' && m.state === 'verified')
  return (
    <Modal title={branch == null ? r.problem : strategy(r, branch)} close={close} wide>
      {demo ? (
        <>
          <div className="notice">
            Demo session · Illustrative data only. No theorem or model result is claimed.
          </div>
          <h3>{r.target.name}</h3>
          <p className="math">{r.target.goal}</p>
          <p>
            {a
              ? strategy(r, a.branch) + ' · Attempt ' + a.index + ' · ' + a.state
              : branch != null
                ? list.length + ' example attempts'
                : policies[r.policy] + ' · ' + r.agents + ' agents · ' + elapsed(r)}
          </p>
        </>
      ) : (
        <>
          <div className="actions">
            <Status status={r.status} />
            {policies[r.policy]} ·{' '}
            {r.target.official && r.engine === 'repair'
              ? 'Witness search · Mathlib'
              : engines[r.engine]}{' '}
            · {r.model} · {elapsed(r)}
          </div>
          <Statement p={r.target} />
          <div className="soft">
            {r.attempts.length} / {r.budget} attempts · {r.agents}{' '}
            {r.agents === 1 ? 'agent' : 'agents'} · {r.minutes} min limit ·{' '}
            {new Date(r.created).toLocaleString()}
          </div>
          {r.reason && <div className="notice">{r.reason}</div>}
          <div className="actions">
            <button className="outline" onClick={focus}>
              View graph
            </button>
            {['Running', 'Paused'].includes(r.status) && (
              <>
                <button
                  className="outline"
                  disabled={r.status === 'Paused' && (!!r.since || r.attempts.length >= r.budget)}
                  onClick={() => action(r, r.status === 'Paused' ? 'resume' : 'pause')}
                >
                  {r.status === 'Paused' ? 'Resume' : 'Pause'}
                </button>
                <button className="outline" onClick={() => action(r, 'stop')}>
                  Stop
                </button>
              </>
            )}
            {proof && (
              <Export name={r.problem + '.lean'} label="Save Lean proof" data={proof.code} />
            )}
            <Export name={r.problem + '.json'} data={r} />
          </div>
          <h3>Attempts</h3>
          {list
            .slice()
            .reverse()
            .map((m) => (
              <details key={m.index} open={a?.index === m.index || (!a && m === proof)}>
                <summary>
                  #{m.index} · {strategy(r, m.branch)} · {m.stage} · {m.state}
                </summary>
                {m.revisionOf != null && <p>Revision of attempt #{m.revisionOf}</p>}
                {m.verifier && (
                  <p>
                    {m.verifier === 'mathlib'
                      ? 'Docker · Left to Solve · Lean 4.33.1'
                      : m.verifier === 'docker'
                        ? 'Docker · isolated Lean 4.19'
                        : 'Local Lean 4.19'}
                    {m.ended && m.checking
                      ? ' · ' + ((m.ended - m.checking) / 1000).toFixed(2) + 's verification'
                      : ''}
                  </p>
                )}
                {m.sharedFrom != null && <p>Lemma from {strategy(r, m.sharedFrom)}</p>}
                {m.notes && <p>{m.notes}</p>}
                <pre>
                  {m.code || m.tactic || (m.ended ? 'No proof submitted' : 'Waiting for proposal')}
                </pre>
                <pre>{m.log || 'Running…'}</pre>
                {m.tokens != null && (
                  <p>
                    {m.tokens} tokens · {m.output} output · {m.cached} cached input
                  </p>
                )}
              </details>
            ))}
        </>
      )}
    </Modal>
  )
}
