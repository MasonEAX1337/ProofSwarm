import { useEffect, useState } from 'react'
import { ArrowUpRight, Plus, ChevronRight, ShieldCheck } from 'lucide-react'
import type { Problem } from '../shared.ts'
import { api, Export, Modal, Statement } from './common.tsx'

type Reference = {
  code: string
  evidence?: { run: string; commit: string; sha256: string; verdict: { log: string } }
}
type Listing = { items: Problem[]; total: number; available: number }
function ReferenceProof({ target }: { target: Problem }) {
  const [result, set] = useState<Reference>()
  const [error, fail] = useState('')
  useEffect(() => {
    api<Reference>('mathlib/reference/' + encodeURIComponent(target.id))
      .then(set)
      .catch((e) => fail(e.message))
  }, [target.id])
  if (!result) return <p>{error || 'Loading proof…'}</p>
  const { evidence, code } = result
  return (
    <>
      {evidence ? (
        <div className="ciResult">
          <div>
            <ShieldCheck /> Verified in CI
            <a
              className="end"
              target="_blank"
              rel="noreferrer"
              href={'https://github.com/MasonEAX1337/ProofSwarm/actions/runs/' + evidence.run}
            >
              View run <ArrowUpRight size={14} />
            </a>
          </div>
          <p>Statement matched. Only standard axioms used. No upstream submission.</p>
          <details>
            <summary>Checker output</summary>
            <pre>{evidence.verdict.log}</pre>
            <p>Proof SHA-256 · {evidence.sha256}</p>
          </details>
        </div>
      ) : (
        <p>No matching CI record for this version.</p>
      )}
      <details>
        <summary>Reference proof · {code.trim().split('\n').length} lines</summary>
        <pre>{code}</pre>
      </details>
      <div className="actions">
        <Export label="Save Lean proof" data={code} name={target.id + '.lean'} />
        {evidence && <Export label="Save verdict" data={evidence} name={target.id + '.json'} />}
      </div>
    </>
  )
}
export function MathlibBrowser({
  query,
  kind,
  create,
}: {
  query: string
  kind: string
  create: (p: Problem) => void
}) {
  const [data, set] = useState<Listing>(),
    [page, go] = useState(0),
    [error, fail] = useState(''),
    [selected, view] = useState<Problem>()
  useEffect(() => {
    const c = new AbortController()
    set(undefined)
    fail('')
    const timer = setTimeout(
      () =>
        api<Listing>('mathlib?' + new URLSearchParams({ q: query, kind, page: String(page) }))
          .then((d) => {
            if (!c.signal.aborted) set(d)
          })
          .catch((e) => {
            if (!c.signal.aborted) fail(e.message)
          }),
      100,
    )
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [query, kind, page])
  if (!data) return <p className="soft">{error || 'Loading targets…'}</p>
  const t = selected?.official
  return (
    <>
      <p className="soft">
        Lean 4.33.1 ·{' '}
        {data.available > 2
          ? data.available.toLocaleString('en-US') +
            ' targets in the pinned snapshot. Open status reflects that revision.'
          : 'Two offline examples. Run npm run mathlib:lint and refresh Settings for the full index.'}
      </p>
      <section className="panel list">
        {!data.total && <p>No targets match this search.</p>}
        {data.items.map((p) => (
          <button key={p.id} onClick={() => view(p)}>
            <div>
              <b>{p.name}</b>
              <span>
                {p.id} · {p.field}
                {p.official?.reference ? ' · Reference proof' : ''}
              </span>
            </div>
            <ChevronRight className="end" />
          </button>
        ))}
      </section>
      {data.total > 20 && (
        <div className="actions">
          <span className="soft">
            {page * 20 + 1}–{Math.min(page * 20 + 20, data.total)} of {data.total}
          </span>
          <button className="outline end" disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </button>
          <button
            className="outline"
            disabled={(page + 1) * 20 >= data.total}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      {selected && t && (
        <Modal title="Mathlib target" close={() => view(undefined)} wide>
          <Statement p={selected} />
          {t.reference && <ReferenceProof target={selected} />}
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                view(undefined)
                create(selected)
              }}
            >
              <Plus /> New run
            </button>
            <a
              className="outline"
              href={
                'https://github.com/' +
                (t.path.startsWith('reductions/')
                  ? 'lefttosolve2/open-math-agents/blob/' + t.checker
                  : 'google-deepmind/formal-conjectures/blob/' + t.formalConjectures) +
                '/' +
                t.path
              }
              rel="noreferrer"
              target="_blank"
            >
              Pinned source <ArrowUpRight />
            </a>
            {!t.reference && (
              <Export
                name={selected.id + '.lean'}
                label="Proof template"
                data={
                  'import ' +
                  t.module +
                  '\n\ntheorem OMA.solution : ' +
                  t.target +
                  ' := by\n  skip\n'
                }
              />
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
