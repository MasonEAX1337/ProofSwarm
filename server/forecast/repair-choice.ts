// Development-only comparison. Never export model odds to a deployment
// profile. Inputs contain no raw script, note, target identity or repair result.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { logistic, quantile } from './statistics.ts'

export const methods = ['transfer', 'length'] as const
export type Method = (typeof methods)[number]
const signal = z
  .object({
    size: z.int().min(1).max(4000),
    goals: z.int().min(0).max(3),
    reference: z.boolean(),
  })
  .strict()
export type Signal = z.infer<typeof signal>
export function diagnostic(log: string): Signal {
  assert(log.trim().length && log.length <= 4000)
  return signal.parse({
    size: log.length,
    goals: Math.min(3, log.match(/⊢/g)?.length ?? 0),
    reference:
      /\b(?:unknown (?:identifier|constant|namespace|declaration)|(?:application )?type mismatch)\b/i.test(
        log,
      ),
  })
}
const example = z.object({ family: z.string().min(1), solved: z.boolean(), signal }).strict()
export type Example = z.infer<typeof example>
export type Domain = { repairs: Example[]; attempts: number; direct: number }
const features = (x: Signal) => [Math.log1p(x.size), x.goals, Number(x.reference)]
const support = (rows: Example[]) => {
  const wins = rows.filter((x) => x.solved).length
  return { wins, losses: rows.length - wins }
}
export function fitDiagnostics(input: Example[]) {
  const train = example.array().min(1).parse(input)
  const families = new Set(train.map((x) => x.family))
  assert.equal(families.size, train.length, 'Repeated source family')
  const { wins, losses } = support(train)
  const model = wins >= 10 && losses >= 10 ? logistic(train, (x) => features(x.signal)) : null
  const median = quantile(train, (x) => x.signal.size, 0.5)!
  const short = (x: Signal) => x.size <= median
  function adapt(domain: Domain) {
    const rows = example.array().parse(domain.repairs)
    const seen = new Set(families)
    for (const r of rows) {
      assert(!seen.has(r.family), 'Repeated training family')
      seen.add(r.family)
    }
    const n = z.int().positive().parse(domain.attempts)
    const direct = z.int().nonnegative().parse(domain.direct)
    assert(direct + rows.length <= n)
    const fresh = (direct + 1) / (n + 2)
    const base = (support(rows).wins + 1) / (rows.length + 2)
    function estimate(method: Method, x: Signal) {
      if (!rows.length) return null
      if (method === 'length') {
        const cell = rows.filter((r) => short(r.signal) === short(x))
        return cell.length ? (support(cell).wins + 4 * base) / (cell.length + 4) : null
      }
      const q = model?.(features(x))
      if (!q || q >= 1) return null
      // The transferred likelihood ratio is a hypothesis, not a calibrated
      // estimate of success on the target distribution.
      const odds = (q / (1 - q)) * (losses / wins) * (base / (1 - base))
      return odds / (1 + odds)
    }
    function propose(method: Method, inputs: Signal[], balance: number) {
      assert(methods.includes(method))
      z.int().min(0).max(6).parse(balance)
      const scores = signal
        .array()
        .max(6)
        .parse(inputs)
        .map((s) => estimate(method, s))
      const selected = scores
        .flatMap((score, index) => (score !== null && score > fresh ? [{ score, index }] : []))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, balance)
        .map((x) => x.index)
      return { selected, scores }
    }
    // Scores are internal to offline loss accounting. Only the selected
    // positions and aggregate evaluation can leave the experiment.
    return { propose, base, fresh }
  }
  return { support: { wins, losses, median, fit: !!model }, adapt, enabled: false as const }
}
