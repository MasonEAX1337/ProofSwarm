import { useEffect, useRef, type ReactNode } from 'react'
import {
  Sigma,
  ArrowUpRight,
  ArrowRight,
  Split,
  Braces,
  CheckCircle2,
  LoaderCircle,
  X,
  Pause,
  CircleStop,
  Download,
  ChevronDown,
  Equal,
} from 'lucide-react'
import { duration, type Run, type Problem } from '../shared.ts'

export async function api<T>(url: string, data?: object): Promise<T> {
  const res = await fetch(
    '/api/' + url,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-ProofSwarm': '1' },
          body: JSON.stringify(data),
        }
      : {},
  )
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || 'Runner unavailable')
  return res.json()
}
export function download(name: string, data: unknown) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], {
      type: 'text/plain',
    }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      className={wide ? 'wide' : ''}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="panelHead">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="modalBody">{children}</div>
      </div>
    </dialog>
  )
}
export const short = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n))
export const time = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour12: false })
export function elapsed(r: Run) {
  const n = duration(r) / 1000
  if (n < 60) return n.toFixed(1) + 's'
  return Math.floor(n / 60) + 'm ' + String(Math.floor(n % 60)).padStart(2, '0') + 's'
}
export const colors = ['#bf99ff', '#81ecae', '#89ccff', '#ffd689', '#abaaf8']
export function StrategyIcon({ i }: { i: number }) {
  const Icon = [Sigma, Equal, ArrowRight, Braces, Split][i]
  return i === 1 ? (
    <svg viewBox="0 0 24 24" fill="none" stroke={colors[i]} strokeWidth="2.2">
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  ) : (
    <Icon color={colors[i]} strokeWidth={2.3} />
  )
}
export function Status({ status }: { status: string }) {
  const Icon =
    (
      {
        Verified: CheckCircle2,
        Running: LoaderCircle,
        Paused: Pause,
        Stopped: CircleStop,
      } as Record<string, typeof X>
    )[status] || X
  return (
    <span className={'badge ' + status}>
      <Icon />
      {status}
    </span>
  )
}
export function Statement({ p }: { p: Problem }) {
  return (
    <>
      <div className="soft">
        {p.field} · {p.id}
      </div>
      <h3>{p.name}</h3>
      {p.scope && (
        <p>
          {p.scope}{' '}
          <a href={'https://lefttosolve.com/p/' + p.source} target="_blank" rel="noreferrer">
            Source problem <ArrowUpRight size={14} />
          </a>
        </p>
      )}
      {p.official ? (
        <>
          <pre>{p.goal}</pre>
          <details>
            <summary>Pinned statement · Lean 4.33.1</summary>
            <pre>
              {'import ' + p.official.module + '\n\ntheorem OMA.solution : ' + p.official.target}
            </pre>
            <p>
              Formal Conjectures · {p.official.formalConjectures.slice(0, 10)}
              <br />
              Mathlib · {p.official.mathlib.slice(0, 10)}
              <br />
              Left to Solve · {p.official.checker.slice(0, 10)}
            </p>
          </details>
        </>
      ) : (
        <pre>theorem candidate {p.goal}</pre>
      )}
      {p.definitions && (
        <details>
          <summary>Definitions</summary>
          <pre>{p.definitions}</pre>
        </details>
      )}
      {p.lemma && (
        <details>
          <summary>Supporting lemma</summary>
          <pre>theorem helper {p.lemma}</pre>
        </details>
      )}
    </>
  )
}
export function Export({
  name,
  data,
  label = 'Export JSON',
}: {
  name: string
  data: unknown
  label?: string
}) {
  return (
    <button className="outline" onClick={() => download(name, data)}>
      <Download />
      {label}
    </button>
  )
}
export function Select({
  value,
  options,
  onChange,
  label,
}: {
  value: string
  options: Record<string, string>
  onChange: (v: string) => void
  label: string
}) {
  return (
    <div className="select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown />
    </div>
  )
}
