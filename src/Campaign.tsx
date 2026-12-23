import type { report as directorReport } from '../server/campaign/director.ts'
import type { recoveredProof } from '../server/campaign/recover.ts'
import type { summary as transferSummary } from '../server/campaign/transfer-evidence.ts'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  Clock3,
  Download,
  FlaskConical,
  GitFork,
  Layers,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Waypoints,
} from 'lucide-react'
import { api, download } from './common.tsx'
import type { State } from '../shared.ts'
import type { View } from '../server/campaign/store.ts'
import type { Manifest } from '../server/campaign/manifest.ts'
import './campaign.css'

type Transfer = NonNullable<ReturnType<typeof transferSummary>>
type Recovery = NonNullable<ReturnType<typeof recoveredProof>>
type DirectorReport = ReturnType<typeof directorReport>
type Data = {
  director?: DirectorReport
  narrow?: DirectorReport
  exact?: DirectorReport
  families?: DirectorReport
  branches?: DirectorReport
  symbolic?: DirectorReport
  structural?: DirectorReport
  continuation?: DirectorReport
  recovered?: Recovery | null
  run: View | null
  owner: string | null
  transfer?: Transfer | null
}
const count = (n: number | null) => (n === null ? 'Unknown' : n.toLocaleString('en-US'))
const duration = (s: number) => Math.floor(Math.round(s) / 60) + 'm ' + (Math.round(s) % 60) + 's'
const words = (s: string) => s.replaceAll('_', ' ')
function DirectorPanel({
  r,
  active,
  narrow = false,
  exact = false,
  families = false,
  branches = false,
  symbolic = false,
  structural = false,
  continuation = false,
}: {
  r: DirectorReport
  active: boolean
  narrow?: boolean
  exact?: boolean
  families?: boolean
  branches?: boolean
  symbolic?: boolean
  structural?: boolean
  continuation?: boolean
}) {
  const label = r.fault
    ? words(r.fault)
    : r.closed
      ? 'Closed'
      : active
        ? r.pending
          ? 'Model active'
          : 'Verifying'
        : 'Interrupted'
  return (
    <section className="panel cPanel">
      <div className="pageHead">
        <div className="cKicker">
          <Waypoints />
          ProofSwarm v2 · Development
        </div>
        <div className="cPill">{label}</div>
      </div>
      <h2>
        Research director
        {narrow
          ? ' · Narrow region'
          : exact
            ? ' · Divisor identities'
            : families
              ? ' · General exclusion arguments'
              : branches
                ? ' · Unresolved branches'
                : symbolic
                  ? ' · Symbolic investigation'
                  : structural
                    ? ' · Structural investigation'
                    : continuation
                      ? ' · Continuation'
                      : ''}
      </h2>
      {continuation && r.rejections.length > 0 && (
        <p>Rejected before Lean · {r.rejections.map(words).join(', ')}</p>
      )}
      <p>
        Recovery from archived failures. Each assignment includes the cost of direction and every
        writer. Historical scores stay separate.
      </p>
      <div className="cLine">
        <span>
          {r.results.filter((x) => x.reason === 'verified').length} verified · {r.results.length}{' '}
          finished
        </span>
        <span>
          {r.directors} director calls · {r.calls - r.directors} writer calls
        </span>
        <span>{count(r.tokens)} tokens</span>
        <span>{duration(r.elapsedMs / 1000)} through last event</span>
      </div>
      {(r.experiments.completed > 0 ||
        r.experiments.incomplete > 0 ||
        r.experiments.denied > 0) && (
        <p>
          Numerical experiments · {r.experiments.completed} completed · {r.experiments.incomplete}{' '}
          incomplete · {r.experiments.denied} denied · {count(r.experiments.steps)} steps ·{' '}
          {count(r.experiments.elapsedMs)} ms
        </p>
      )}
      {r.experiments.unsupported > 0 && (
        <p>Unsupported requests · {count(r.experiments.unsupported)} included in incomplete</p>
      )}
      {r.experiments.comparisons > 0 && (
        <p>
          Search comparisons · {count(r.experiments.comparisons)} · {count(r.experiments.residue)}{' '}
          residue filters · {count(r.experiments.pairs)} divisor-pair filters
        </p>
      )}
      {symbolic && (
        <p>
          Conditional lemmas · {r.symbolic.verified} verified · {r.symbolic.rejected} rejected ·{' '}
          {r.symbolic.unsupported} unsupported · {r.symbolic.denied} denied
        </p>
      )}
      {r.assignments.map((a) => {
        const result = r.results.find((x) => x.id === a.id)
        return (
          <details key={a.id}>
            <summary>
              {a.id.split('.')[0]} · {result ? words(result.reason) : label} · {a.calls} calls
            </summary>
            <p>
              {count(a.tokens)} tokens · {duration(a.elapsedMs / 1000)} elapsed ·{' '}
              {duration(a.verifierMs / 1000)} in Lean
            </p>
            {r.decisions
              .filter((d) => d.id === a.id)
              .map((d, i) => (
                <p key={i}>
                  <strong>{d.modes.join(' + ') || 'Stop'}</strong> · {d.reason}
                </p>
              ))}
            {result?.source && (
              <>
                <p>
                  {result.cooperation
                    ? 'Shared lemma required by the verified proof'
                    : 'No verified cross-writer dependency established'}
                </p>
                <code>SHA-256 {result.source}</code>
              </>
            )}
          </details>
        )
      })}
    </section>
  )
}
function RecoveredProof({ r }: { r: Recovery }) {
  const label = r.id.replace(
    /^putnam_(\d+)_(\w\d)$/,
    (_, year: string, slot: string) => 'Putnam ' + year + ' · ' + slot.toUpperCase(),
  )
  return (
    <section className="panel cPanel" aria-label="Recovered proof">
      <div className="pageHead">
        <div className="cKicker">
          <Layers /> M1 · Proof recovery
        </div>
        <div className="cPill positive">
          <ShieldCheck /> Verified
        </div>
      </div>
      <h2>{label}</h2>
      <p>
        ProofSwarm repaired an archived {r.effort === 'xhigh' ? 'extra-high' : 'medium'} effort
        attempt. Three isolated Lean checks accepted the proof. Removing it failed as expected.
      </p>
      <div className="cLine">
        <span>
          {r.priorCalls} earlier calls · {count(r.priorTokens)} tokens
        </span>
        <span>
          <Clock3 />
          {duration(r.elapsedMs / 1000)} recovery · 0 new calls
        </span>
      </div>
      <details>
        <summary>Inspect verified proof</summary>
        <pre>{r.code}</pre>
        <code>{r.axioms}</code>
        <code>SHA-256 {r.source}</code>
      </details>
      <div className="actions">
        <button onClick={() => download(r.id + '.lean', r.code)}>
          <Download /> Download Lean proof
        </button>
        <small>Retrospective repair · Development problem</small>
      </div>
    </section>
  )
}
function TransferPanel({ result: r, owner }: { result: Transfer; owner: string | null }) {
  const running = !r.ended && owner === r.id
  const disposition = running
    ? r.pending
      ? 'Writer active'
      : 'Verifying'
    : !r.ended
      ? 'Interrupted'
      : !r.audited
        ? 'Audit pending'
        : r.status === 'invalid_run' && r.formatFailure
          ? 'Invalid format'
          : words(r.status)
  const failure = r.formatFailure
  const explanation = failure
    ? [
        failure.reason === 'leading_by'
          ? 'The proof started with “by”. The checker already supplies it.'
          : 'The response failed the submission check (' + words(failure.reason) + ').',
        failure.role === 'helper'
          ? 'Lean never received a helper proof. The second writer was never called.'
          : 'The helper passed. Lean never received the second writer’s proof.',
      ].join(' ')
    : r.credit
      ? 'The original passed twice. Deleting the checked fact caused the expected missing-name error.'
      : r.status === 'helper_rejected'
        ? 'Lean rejected the prerequisite. The second writer was never called.'
        : r.status === 'original_rejected'
          ? 'The second writer received a checked fact. Lean rejected the complete proof.'
          : r.verified
            ? 'The original passed twice. A necessary dependency was not established.'
            : running
              ? 'Only an accepted prerequisite can unlock the second writer.'
              : 'No transfer credit. Inspect the local audit before planning another experiment.'
  return (
    <section className="panel cPanel transferPanel" aria-label="C2 helper transfer">
      <div className="pageHead">
        <div className="cKicker">
          <GitFork /> C2 · Helper transfer
        </div>
        <div className={r.credit ? 'cPill positive' : 'cPill'}>{disposition}</div>
      </div>
      <h2>{r.target}</h2>
      <div className="cLine">
        <span>First prerequisite</span>
        <code>{r.helper}</code>
      </div>
      <p>{explanation}</p>
      <div className="cLine">
        <span>
          <Layers />
          {r.calls} / {r.limits.calls} calls
        </span>
        <span>
          <Waypoints />
          {r.pending && running ? 'Metering' : count(r.tokens)} / {count(r.limits.tokens)} tokens
        </span>
        <span>
          <Clock3 />
          {duration(((r.ended ?? Date.now()) - r.started) / 1000)} / 20m
        </span>
        {r.audited && (
          <span>
            <ShieldCheck />
            Ledger reconciled
          </span>
        )}
      </div>
      {r.checks.map((c) => (
        <details key={c.role}>
          <summary>
            {c.role === 'delete'
              ? 'Without the helper'
              : c.role === 'consumer'
                ? 'Original proof'
                : c.role === 'replay'
                  ? 'Independent replay'
                  : 'Helper proof'}{' '}
            · {c.ok ? 'accepted' : 'rejected'} · {c.source.slice(0, 10)}
          </summary>
          {c.diagnostic && <pre>{c.diagnostic}</pre>}
          <code>SHA-256 {c.source}</code>
        </details>
      ))}
    </section>
  )
}
function Plan({ plan, run }: { plan: Manifest; run?: View | null }) {
  const target = run?.target ?? plan.candidates[0]
  const graph = run?.outcome.graph
  return (
    <section className="panel cPanel">
      <div className="cKicker">
        <FlaskConical /> {run?.target ? 'Locked theorem' : 'Provisional selection'} ·{' '}
        {target?.cohort ?? 'No candidate'}
      </div>
      {target && (
        <>
          <h2>
            {target.id.split('.').map((x, i) => (
              <span key={i} style={{ display: 'inline', lineHeight: 'inherit', color: 'inherit' }}>
                {i ? '.' : ''}
                <wbr />
                {x}
              </span>
            ))}
          </h2>
          <pre>{target.statement}</pre>
        </>
      )}
      <p>
        {run?.target
          ? run.outcome.graph
            ? 'The original type and both subgoal types match the pinned declaration.'
            : 'Direct route only. The goal did not pass the split check.'
          : 'The first eligible family with two type-checked prerequisites wins. Otherwise the first feasible direct proof takes priority.'}
      </p>
      {graph && (
        <div className="cGraph">
          {graph.steps.map((step) => (
            <div key={step.key}>
              <b>
                {step.key} · {run!.outcome.helpers.includes(step.key) ? 'Checked' : 'Unproved'}
              </b>
              <code>{step.statement}</code>
            </div>
          ))}
          <div>
            <b>Original goal</b>
            {run!.outcome.composition
              ? 'Composition attempted'
              : run!.ended
                ? run!.outcome.mathematics
                : 'Direct route available'}
          </div>
        </div>
      )}
      <details>
        <summary>
          Selection and alternatives · {count(plan.eligible)} of {count(plan.offered)} passed static
          review
        </summary>
        {plan.candidates.map((c) => (
          <div className="cLine" key={c.id}>
            <code>{c.id}</code>
            <span>
              {run?.probes.find((p) => p.id === c.id)?.reason ??
                (c.split ? 'Proposed split' : 'Direct only')}
            </span>
          </div>
        ))}
        <p>
          {Object.entries(plan.exclusions)
            .map(([reason, n]) => count(n) + ' ' + words(reason))
            .join(' · ')}
        </p>
        <small>
          Formal Conjectures {plan.pins.formalConjectures.slice(0, 10)} · {plan.environment.model} ·{' '}
          {plan.effort} effort
        </small>
        <code>Manifest {plan.digest}</code>
      </details>
    </section>
  )
}
function Fork({ run }: { run: View }) {
  const [draft, edit] = useState(run.checks.at(-1)?.code ?? '')
  const [author, identify] = useState('')
  return (
    <details>
      <summary>Make a separate manual fork</summary>
      <p>Download a local, unverified draft with your attribution. The campaign stays sealed.</p>
      <input
        aria-label="Author"
        placeholder="Author"
        value={author}
        onChange={(e) => identify(e.target.value)}
      />
      <textarea
        aria-label="Manual draft"
        rows={7}
        value={draft}
        onChange={(e) => edit(e.target.value)}
      />
      <button
        className="outline"
        disabled={!author.trim() || !draft.trim()}
        onClick={() =>
          download('manual-fork.json', {
            kind: 'manual',
            author: author.trim(),
            parent: run.digest,
            target: run.target?.id,
            draft,
            verified: false,
          })
        }
      >
        <GitFork /> Download fork
      </button>
    </details>
  )
}
function Trace({ run }: { run: View }) {
  const checks = run.checks
  const latest = checks.at(-1)
  return (
    <>
      <section className="panel cPanel">
        <h2>Writers and evidence</h2>
        {!run.calls && !run.ended && (
          <p>Checking the pinned statement, imports and proposed prerequisites before dispatch.</p>
        )}
        {[
          ...run.attempts.map((a) => ({ ...a, settled: true as const })),
          ...run.outstanding.map((a) => ({ ...a, settled: false as const })),
        ].map((a) => (
          <div className="cLine" key={a.slot}>
            <b>
              #{a.slot} · {a.role} / {a.key}
            </b>
            <span>
              Wave {a.wave}
              {a.settled && a.parents.length
                ? ' · from ' + a.parents.map((x) => '#' + x).join(', ')
                : ''}
            </span>
            <span>
              {a.settled
                ? (a.issue ||
                    a.error ||
                    (checks.some((c) => c.slot === a.slot)
                      ? checks.some((c) => c.slot === a.slot && c.ok)
                        ? 'Accepted'
                        : 'Rejected'
                      : run.ended
                        ? 'Unused'
                        : 'Queued')) +
                  ' · ' +
                  count(a.tokens) +
                  ' tokens'
                : run.complete.includes(a.slot)
                  ? 'Returned'
                  : run.ended
                    ? 'Unresolved'
                    : 'Writing'}
            </span>
          </div>
        ))}
        {latest && (
          <>
            <h3>Last observation</h3>
            <p>
              {latest.role} · {latest.key} · {latest.ok ? 'Accepted' : 'Rejected'} ·{' '}
              {latest.sourceHash.slice(0, 12)}
            </p>
            {latest.diagnostic && <pre>{latest.diagnostic}</pre>}
          </>
        )}
        {checks.map((c, i) => (
          <details key={i} id={'evidence-' + i}>
            <summary>
              {c.role === 'compose'
                ? 'Composition'
                : c.role === 'replay'
                  ? 'Independent replay'
                  : '#' + c.slot + ' · ' + c.key}{' '}
              · {c.ok ? 'accepted' : 'rejected'} · {c.sourceHash.slice(0, 10)}
            </summary>
            <pre>{c.code}</pre>
            {c.diagnostic && <pre>{c.diagnostic}</pre>}
            {c.dependencies.length > 0 && <p>Checked dependencies {c.dependencies.join(', ')}</p>}
          </details>
        ))}
      </section>
      <section className="panel cPanel">
        <h2>Decisions</h2>
        {run.decisions.length === 0 && <p>{run.reason}</p>}
        {run.decisions.map((d, i) => (
          <div className="cDecision" key={i}>
            <b>
              {i + 1}. {d.reason}
            </b>
            <p>
              Alternative · {d.alternative} {d.protectedCalls ? 'One future call protected.' : ''}
            </p>
            <small>
              {duration(d.remaining.seconds)} left · {count(d.remaining.tokens)} tokens available
            </small>
            <div className="actions">
              {d.visible.map((h, j) => (
                <a
                  href={'#evidence-' + j}
                  key={j}
                  onClick={(e) => {
                    e.preventDefault()
                    const item = document.getElementById('evidence-' + j) as HTMLDetailsElement
                    item.open = true
                    item.scrollIntoView()
                  }}
                >
                  {h.slice(0, 8)}
                </a>
              ))}
            </div>
          </div>
        ))}
      </section>
    </>
  )
}
export function CampaignPage({ state, settings }: { state: State; settings: () => void }) {
  const [data, set] = useState<Data>()
  const [preview, show] = useState<Manifest>()
  const [pending, working] = useState('')
  const [error, fail] = useState('')
  const [ack, accept] = useState(false)
  const [recheck, match] = useState('')
  const [fault, offline] = useState('')
  useEffect(() => {
    let stopped = false
    let timer: number
    async function refresh() {
      try {
        const next = await api<Data>('campaigns')
        if (!stopped) {
          set((prev) => ((prev?.run?.sequence ?? 0) > (next.run?.sequence ?? 0) ? prev : next))
          offline('')
        }
      } catch (e) {
        if (!stopped) offline((e as Error).message)
      }
      if (!stopped) timer = window.setTimeout(refresh, 1500)
    }
    void refresh()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])
  const run = data?.run
  const plan = run?.plan ?? preview
  const ended = !!run?.ended
  const owner = data?.owner
  const live = owner === 'campaign'
  const ready = state.codex && state.mathlib
  const disabled = !!pending || !!fault || !data
  const audited = !!run?.audited && !fault
  async function act(action: string) {
    working(action)
    fail('')
    try {
      if (action === 'preview') {
        show(await api<Manifest>('campaigns/preview', { preset: 'first' }))
        accept(false)
      } else if (action === 'start' && plan && ack)
        await api('campaigns', {
          digest: plan.digest,
          key: 'first',
          live: true,
          acceptReportedMetering: ack,
        })
      else if (action === 'export')
        download('campaign-review.json', await api('campaigns/first/export'))
      else if (action === 'replay') {
        match('pending')
        await api('campaigns/first/replay', {})
        match('matched')
      } else await api('campaigns/first/' + action, {})
      set(await api<Data>('campaigns'))
    } catch (e) {
      if (action === 'replay') match('failed')
      fail((e as Error).message)
    } finally {
      working('')
    }
  }
  const obstruction = run?.checks.at(-1)?.diagnostic.match(/error[^:]*: (.+)/)?.[1]
  const verified =
    audited &&
    run?.status === 'verified_in_budget' &&
    !['failed', 'pending'].includes(recheck) &&
    owner !== 'replay'
  const title = !run
    ? 'New campaign'
    : ended
      ? verified
        ? 'Verified in budget'
        : run.outcome.solved
          ? 'Review pending'
          : words(run.status)
      : run.requested
        ? 'Draining work'
        : live
          ? 'In progress'
          : run.status === 'paused'
            ? 'Paused'
            : 'Awaiting resume'
  return (
    <div className="campaign">
      {(data?.director?.ledger || data?.transfer || data?.recovered) && !fault && (
        <>
          <h1>Research campaigns</h1>
          {data.narrow?.ledger && (
            <DirectorPanel r={data.narrow} active={data.owner === data.narrow.key} narrow />
          )}
          {data.exact?.ledger && (
            <DirectorPanel r={data.exact} active={data.owner === data.exact.key} exact symbolic />
          )}
          {data.families?.ledger && (
            <DirectorPanel
              r={data.families}
              active={data.owner === data.families.key}
              families
              symbolic
            />
          )}
          {data.branches?.ledger && (
            <DirectorPanel
              r={data.branches}
              active={data.owner === data.branches.key}
              branches
              symbolic
            />
          )}
          {data.symbolic?.ledger && (
            <DirectorPanel r={data.symbolic} active={data.owner === data.symbolic.key} symbolic />
          )}
          {data.structural?.ledger && (
            <DirectorPanel
              r={data.structural}
              active={data.owner === data.structural.key}
              structural
            />
          )}
          {data.continuation?.ledger && (
            <DirectorPanel
              r={data.continuation}
              active={data.owner === data.continuation.key}
              continuation
            />
          )}
          {data.director?.ledger && (
            <DirectorPanel r={data.director} active={data.owner === data.director.key} />
          )}
          {data.recovered && <RecoveredProof r={data.recovered} />}
          {data.transfer && <TransferPanel result={data.transfer} owner={owner ?? null} />}
        </>
      )}
      <div className="pageHead">
        {(data?.director?.ledger || data?.transfer || data?.recovered) && !fault ? (
          <h2>C1 · Original campaign</h2>
        ) : (
          <h1>Research campaign</h1>
        )}
        <div className={verified ? 'cPill positive' : 'cPill'}>
          {verified ? <Check /> : <Waypoints />} {title}
        </div>
      </div>
      {(fault || error) && (
        <div className="notice" role="alert">
          {fault || error}
        </div>
      )}
      <div className="cLayout">
        <div className="cStack">
          {plan ? (
            <Plan plan={plan} run={run} />
          ) : (
            <section className="panel cPanel">
              <div className="cKicker">
                <FlaskConical /> C1 · Development
              </div>
              <h2>One theorem, from selection to replay</h2>
              <p>
                ProofSwarm selects one public Known or Warmup statement from the pinned catalogue.
                It excludes reference proofs, prior work and reserved families.
              </p>
              <ol>
                {[
                  'Check the exact Lean type and up to two prerequisites.',
                  'Try a direct proof and complementary approaches. Share only checked facts and bounded diagnostics.',
                  'Replay the exact proof or the decisive rejection in a fresh worker.',
                ].map((x, i) => (
                  <li key={i}>
                    <b>{i + 1}</b>
                    {x}
                  </li>
                ))}
              </ol>
              <div className="actions">
                <button
                  className="primary"
                  disabled={disabled || state.mathlibTargets <= 2}
                  onClick={() => act('preview')}
                >
                  {pending ? 'Preparing…' : 'Preview campaign'}
                  <ArrowRight />
                </button>
                <span>Zero model calls</span>
              </div>
              <small>
                {state.mathlibTargets > 2
                  ? count(state.mathlibTargets) + ' pinned entries'
                  : 'Pinned catalogue unavailable. Check Mathlib setup.'}
              </small>
            </section>
          )}
          {!run && plan && (
            <section className="panel cPanel">
              <h2>Authorize one campaign</h2>
              <p>
                ChatGPT receives the public statement, relevant proof attempts, checked facts and
                Lean errors. No private notebooks, paid fallback or submissions.
              </p>
              <label>
                <input type="checkbox" checked={ack} onChange={(e) => accept(e.target.checked)} />I
                accept post-call metering. The last wave can exceed 120,000 tokens. The theorem may
                remain unsolved.
              </label>
              <div className="actions">
                <button
                  className="primary"
                  disabled={
                    disabled || !!owner || state.busy || !ready || !ack || !plan.candidates.length
                  }
                  onClick={() => act('start')}
                >
                  <Play />
                  Start campaign
                </button>
                <button className="outline" disabled={disabled} onClick={() => act('preview')}>
                  Refresh preview
                </button>
              </div>
            </section>
          )}
          {run && <Trace run={run} />}
        </div>
        <aside className="cStack">
          <section className="panel cPanel">
            <h2>{run ? 'Resource use' : 'One-time allowance'}</h2>
            {[
              [Layers, 'Model calls', run ? run.calls + ' / 6' : '6 total'],
              [
                Waypoints,
                'Reported tokens',
                run ? (run.pending ? 'Metering' : count(run.tokens)) + ' / 120,000' : '120,000',
              ],
              [Clock3, 'Wall time', run ? duration(run.wallMs / 1000) + ' / 20m' : '20 minutes'],
              [ShieldCheck, 'Isolated Lean', '1 worker'],
            ].map(([Icon, label, value]) => {
              const Glyph = Icon as typeof Layers
              return (
                <div className="cLine" key={String(label)}>
                  <span>
                    <Glyph />
                    {String(label)}
                  </span>
                  <b>{String(value)}</b>
                </div>
              )
            })}
            {run && !ended && (
              <>
                <p>
                  {duration(run.remaining.seconds)} left · Deadline{' '}
                  {new Date(run.deadline).toLocaleTimeString()}
                </p>
                <p>
                  {run.pending
                    ? count(run.outstanding.length * 20000) + ' tokens reserved for this wave.'
                    : (run.decisions.at(-1)?.reason ?? run.reason)}
                </p>
              </>
            )}
            {!ended && (
              <>
                <p>
                  Up to three writers. Each call reserves 20,000 tokens. Final verification and
                  replay reserve six minutes. Pausing keeps the clock running.
                </p>
                <p>Time and success forecast · insufficient_evidence</p>
              </>
            )}
            {run && (
              <details>
                <summary>Cost by role</summary>
                {Object.entries(run.roles).map(([k, v]) => (
                  <div className="cLine" key={k}>
                    {k} × {v.calls}
                    <b>{count(v.tokens)} tokens</b>
                  </div>
                ))}
                <p>
                  Summed work {duration(run.workerMs / 1000)} · {run.outcome.compliance}
                </p>
              </details>
            )}
          </section>
          {!ended && !ready && (
            <section className="panel cPanel">
              <h3>Setup needed</h3>
              <p>
                {!state.codex ? 'ChatGPT login required. ' : ''}
                {!state.mathlib ? 'Pinned Mathlib worker unavailable.' : ''}
              </p>
              <button className="outline" onClick={settings}>
                Runner settings
              </button>
            </section>
          )}
          {run && !ended && (
            <section className="panel cPanel">
              <h2>Controls</h2>
              <p>
                {run.requested && live
                  ? 'Waiting for the current work to finish.'
                  : 'Closing this tab leaves the controller running.'}
              </p>
              <div className="actions">
                {live ? (
                  <button
                    className="outline"
                    disabled={disabled || !!run.requested}
                    onClick={() => act('pause')}
                  >
                    <Pause />
                    Pause
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={disabled || !!owner || !ready}
                    onClick={() => act('resume')}
                  >
                    <Play />
                    Resume
                  </button>
                )}
                <button
                  className="outline"
                  disabled={disabled || run.requested === 'stop'}
                  onClick={() => act('stop')}
                >
                  <Square />
                  Stop
                </button>
              </div>
            </section>
          )}
          {run && ended && (
            <section className="panel cPanel">
              <h2>Campaign report</h2>
              <p>{run.reason}</p>
              {run.checks.at(-1)?.role === 'replay' && (
                <p>Independent replay · {run.checks.at(-1)?.ok ? 'Accepted' : 'Rejected'}</p>
              )}
              {obstruction && <code>{obstruction}</code>}
              <p>{run.outcome.solved} / 1 original proofs verified</p>
              <p>
                {run.outcome.transfers.length} handoffs · {run.outcome.helpers.length} checked
                helpers · {run.outcome.composition ? 'Composed' : 'No composition'}
              </p>
              <p>{run.outcome.next}</p>
              <small>
                {audited ? 'Ledger reconciled' : 'Audit incomplete'} · Novelty unreviewed
              </small>
              {recheck && <p role="status">Fresh replay · {recheck}</p>}
              <div className="actions">
                {run.checks.at(-1)?.role === 'replay' && (
                  <button
                    className="outline"
                    disabled={disabled || !audited || !!owner}
                    onClick={() => act('replay')}
                  >
                    <RefreshCw />
                    Replay
                  </button>
                )}
                <button
                  className="outline"
                  disabled={disabled || !audited}
                  onClick={() => act('export')}
                >
                  <Download />
                  Export review
                </button>
              </div>
              <Fork run={run} />
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
