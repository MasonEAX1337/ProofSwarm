import { direct, type Target } from './assembly.ts'
import { reserveSeconds } from './erdos358.ts'
import { errorCount } from './ladder-recovery.ts'
import type { Limits } from '../forecast/policy.ts'

export const soloFirst = {
  key: 'solo-first-01',
  target: {
    id: 'Erdos727.erdos_727.variants.k_1',
    decl: 'Erdos727.erdos_727.variants.k_1',
    module: 'FormalConjectures.ErdosProblems.«727»',
    goal: 'Set.Infinite {n : ℕ | Nat.factorial (n + 1) ^ 2 ∣ Nat.factorial (2 * n)}',
    context: '',
    difficulty: 32,
  },
  total: { calls: 36, tokens: 1170000, seconds: 21600 },
} as const

export type Attempt = { source: string; errors?: number }
// A repair can turn a failed check into a new full candidate needing four checks.
export function repairReserve(width: number) {
  return Math.max(reserveSeconds('direct', width), 900 + 120 + 5 * width * 380)
}

export function route(history: Attempt[], available: Limits) {
  const last = history.at(-1),
    prev = history.at(-2)
  if (!prev?.errors || !last?.errors) return 'unmeasured'
  if (last.source === prev.source) return 'duplicate'
  if (last.errors < prev.errors) return 'improving'
  // A late split has room for just one helper before call six. The dispatcher
  // checks again after every settlement before any of those calls is made.
  const width = history.length === 4 ? 1 : 2
  if (
    history.length > 4 ||
    available.calls < 1 + width ||
    available.tokens < 65000 * (1 + width) ||
    available.seconds < reserveSeconds('helper', width)
  )
    return 'reserve'
  return 'split'
}

function oneEdit(x: string, y: string) {
  if (Math.abs(x.length - y.length) > 1 || x === y) return false
  if (x.length > y.length) return oneEdit(y, x)
  let i = 0
  while (i < x.length && x[i] === y[i]) i++
  return x.slice(i + Number(x.length === y.length)) === y.slice(i + 1)
}
export function replacement(missing: string, names: readonly string[]) {
  if (!/^(?:[A-Z][a-zA-Z0-9_']*\.)+[a-zA-Z][a-zA-Z0-9_']*$/.test(missing) || missing.length > 180)
    return null
  const dot = missing.lastIndexOf('.'),
    ns = missing.slice(0, dot + 1),
    field = missing.slice(dot + 1)
  const canonical = (s: string) => s.replaceAll('_', '').toLowerCase()
  const expected = canonical(field)
  const projection = field[0].toUpperCase() + field.slice(1) + '.' + field
  const exact: string[] = [],
    near: string[] = []
  for (const n of names) {
    if (n === missing) return null
    if (n === projection) exact.push(n)
    else if (n.startsWith(ns)) {
      const tail = n.slice(ns.length)
      if (!/^[a-zA-Z][a-zA-Z0-9_']*$/.test(tail)) continue
      if (canonical(tail) === expected) exact.push(n)
      else if (field.length >= 5 && oneEdit(field, tail)) near.push(n)
    }
  }
  const best = exact.length ? exact : near
  return best.length === 1 ? best[0] : null
}

// Work only on a canonical direct submission with one exact source location.
// Never edit the wrapper, substitute a second name or credit an unchecked patch.
export function repairCandidate(
  t: Target,
  code: string,
  log: string,
  names: readonly string[],
  project = false,
) {
  if (!errorCount(log, true)) return null
  const refs = [
    ...log.matchAll(
      /^OMASubmission_\d+\.lean:(\d+):(\d+): error: Unknown (?:constant|identifier) `([^`\n]+)`\s*$/gm,
    ),
  ]
  if (refs.length !== 1) return null
  const [, line, col, from] = refs[0]
  const lines = code.split('\n')
  const start = direct(t, 'skip').split('\n').length - 2
  const pos = Number(line) - 1
  if (pos < start || !lines[pos] || lines.at(-1) !== '') return null
  const chars = Array.from(lines[pos]),
    index = Number(col)
  const identifier = /[\p{L}\p{M}\p{N}_.']/u
  if (
    chars.slice(index, index + from.length).join('') !== from ||
    identifier.test(chars[index - 1] ?? '') ||
    identifier.test(chars[index + from.length] ?? '')
  )
    return null
  const body = lines
    .slice(start, -1)
    .map((s) => s.slice(2))
    .join('\n')
  if (body.split(from).length !== 2) return null
  try {
    if (code !== direct(t, body)) return null
    const base = project ? from.replace(/\.(mp|mpr)$/, '') : from
    const found = replacement(base, names)
    const to = found && found + from.slice(base.length)
    if (!to) return null
    const patched = direct(t, body.replace(from, to))
    if (patched !== code.replace(from, to)) return null
    return { code: patched, from, to, line: Number(line), column: index }
  } catch {
    return null
  }
}
