// The historical benchmark consumes shape metadata only. Do not feed
// findings, solution bytes, a desired inequality or tactics to the solver.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { shape } from '../../server/campaign/structure.ts'
import { derive, certify } from '../../server/campaign/symbolic.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { retain } from '../../server/campaign/store.ts'
import type { Target } from '../../server/campaign/assembly.ts'
import type { Check } from '../../server/campaign/director-verify.ts'

export function fromShapes(records: unknown[]) {
  const eligible = records.flatMap((entry) => {
    const row = entry as { request?: unknown; owner?: string; result?: { status?: string } }
    if (row?.owner !== 'director' || row.result?.status !== 'no_witness') return []
    const parsed = shape.safeParse(row.request)
    if (!parsed.success) return []
    const { powers } = parsed.data
    return powers.length === 2 && powers[1] === 1 ? [powers[0]] : []
  })
  assert.equal(eligible.length, 1, 'Expected a unique completed two-base shape')
  const [e] = eligible
  // n=3^a p^e q. Let y=3^(a+1), p=y+x. Generate the two
  // coefficients of q by multiplicativity. q is a prime above 3.
  const sum = Array.from({ length: e + 1 }, (_, i) => (i ? '(x+y)^' + i : '1')).join('+')
  const b = '(y-1)*(' + sum + ')'
  // sigma(n)=2 mod 3, sigma(3^a)=1 mod 3. Enumerate the possible
  // nonzero prime residues and require a unique positive offset class.
  const offsets = [1, 5]
    .filter((p) =>
      [1, 5].some((q) => {
        let sigma = 1
        for (let i = 0; i < e; i++) sigma = (sigma * p + 1) % 3
        return (sigma * (1 + q)) % 3 === 2
      }),
    )
    .map((p) => (p + 6 - 3) % 6)
  assert(offsets.length === 1 && offsets[0] > 0)
  return {
    numerator: b + '-1',
    denominator: 'y*(x+y)^' + e + '-' + b,
    residues: [6, offsets[0], 3],
  }
}
export async function verifyOffline(
  target: Target,
  input: unknown,
  check: Check,
  folder: string,
  ledger: string,
) {
  const start = Date.now()
  const r = derive(input)
  const receipts: string[] = []
  const outcome = await certify(target, r, async (q, fresh) => {
    const v = await check(q, fresh)
    const data = { ledger, input, q, fresh, v }
    const receipt = hash(data)
    retain(join(folder, 'symbolic-check-' + receipt + '.json'), data)
    receipts.push(receipt)
    return v
  })
  const record = {
    ledger,
    scope: 'conditional integer implication only',
    input,
    derivation: r,
    outcome,
    receipts,
    elapsedMs: Date.now() - start,
    calls: 0,
  }
  const digest = hash(record)
  retain(join(folder, 'symbolic-' + digest + '.json'), record)
  assert.equal(outcome.status, 'verified', JSON.stringify(outcome))
  return {
    status: outcome.status,
    kind: r.kind,
    digest,
    receipts,
    elapsedMs: record.elapsedMs,
    calls: 0,
  }
}
