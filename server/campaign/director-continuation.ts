import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from './manifest.ts'
import { audit, recoveryKey, report, type Plan } from './director.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'

export const continuationKey = 'director-continuation-01'
export const parent = {
  scope: 'ee00d827df1fe4dd8245938e33231f30969e23081f7a841ecd2e88c59eea4a8f',
  ledger: '80a9f41b562ef6e0c175b22150deb1c5d91be158107cb9afe71829e654b50a86',
  replay: 'de61e5c32b85a93855bf1587a973428164c83daf9b510ac42e45c869c7bb4ae7',
}
// The two possible scopes share one nonrenewable ledger and one local marker.
// Cases are always taken from the authenticated parent manifest in order.
export function continuation(all: Plan['cases'], scope: string) {
  assert(all.length === 4 && (scope === 'both' || scope === 'untouched'))
  const cases = all.slice(scope === 'both' ? 2 : 3)
  const limits = { calls: 5, tokens: 325000, seconds: 7200 }
  const n = cases.length
  const total = { calls: n * limits.calls, tokens: n * limits.tokens, seconds: n * limits.seconds }
  return { key: continuationKey, cases, limits, total, protocol: 'phase-aware-v1' as const }
}

export async function verifyParent(
  db: BudgetLedger,
  original: Plan,
  replay: { ledger: string; interruption: string; receipts: unknown[] },
  names: readonly string[],
) {
  assert.equal(hash(original), parent.scope)
  assert.equal(hash(replay), parent.replay)
  assert.equal(replay.ledger, parent.ledger)
  const status = report(db, recoveryKey)
  assert(status.ledger === parent.ledger && !status.closed && !status.pending)
  assert.equal(status.calls, 14)
  assert.equal(status.tokens, 310247)
  assert.deepEqual(
    status.assignments.map((x) => x.id),
    original.cases.slice(0, 3).map((c) => c.target.id),
  )
  assert.deepEqual(
    status.results.map((x) => x.reason),
    ['verified', 'reserve'],
  )
  const review = await audit(db, original, undefined, names, 'interrupted')
  assert(review.interruption === 'unexpected_phase' && replay.interruption === review.interruption)
  const events = db.events(recoveryKey)
  assert.equal(
    replay.receipts.length,
    events.filter((r) => r.kind === 'decision' && r.detail.check).length,
  )
  const ids = events.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.flatMap((c) => {
          const t = c.evidence?.turn as { thread: string } | undefined
          return t ? [sha(t.thread)] : []
        })
      : [],
  )
  return [...new Set([...(original.excludedThreads ?? []), ...ids])]
}

export const structuralKey = 'director-structural-01'
export const previous = {
  manifest: '6e23e1110005847064181eb3314241d96d10e6f9e4541bc56755c0497568b121',
  ledger: '7ee91eca7268d87812cfde52513db908e37e793e50fb475a9c7297e6dc65d89d',
  replay: 'ab72574ffe4e9724a218fff29f14342a43cfde34175354d63e6607968934ee4f',
  target: '7565719bbd37a1817b610327d3ff82e8a72851391b17fa78c9468399091f331f',
}
export async function structuralHistory(
  db: BudgetLedger,
  prior: Plan,
  replay: { ledger: string; receipts: unknown[] },
  names: readonly string[],
) {
  assert.equal(hash(prior), previous.manifest)
  assert.equal(hash(prior.cases[1].target), previous.target)
  assert.equal(prior.key, continuationKey)
  const rows = db.events(continuationKey)
  assert.equal(rows.at(-1)?.digest, previous.ledger)
  assert.equal(hash(replay), previous.replay)
  assert.equal(replay.ledger, previous.ledger)
  assert.equal(
    replay.receipts.length,
    rows.filter((r) => r.kind === 'decision' && r.detail.check).length,
  )
  await audit(db, prior, undefined, names)
  const ids = rows.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.map((c) => sha((c.evidence!.turn as { thread: string }).thread))
      : [],
  )
  return [...new Set([...(prior.excludedThreads ?? []), ...ids])]
}

export const symbolicKey = 'director-symbolic-01'
export const structuralLedger = 'fefab8a831c7663eaf61966c78bd4ae43eff2a6c0028564f6a7271ac7c5ca05e'
export async function symbolicHistory(
  db: BudgetLedger,
  prior: Plan,
  excluded: string[],
  names: readonly string[],
) {
  const rows = db.events(structuralKey)
  assert.equal(rows.at(-1)?.digest, structuralLedger)
  assert.equal(prior.key, structuralKey)
  assert.equal(prior.cases.length, 1)
  assert.equal(hash(prior.cases[0].target), previous.target)
  assert.deepEqual(prior.excludedThreads, excluded)
  await audit(db, prior, undefined, names)
  const ids = rows.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.map((c) => sha((c.evidence!.turn as { thread: string }).thread))
      : [],
  )
  return [...new Set([...excluded, ...ids])]
}

export const branchKey = 'director-branches-01'
export const symbolicParent = {
  manifest: '6c5997813bfa69ddcea9ac5ed2205aacfe4d2a8bf0b02d7706238f6e9253dc63',
  ledger: '6638adacc44c9d895a091584a44ad1f3091791383fb998de642f471e75e4a53a',
  replay: 'b7e17746ddbb0e6cbb3ed91ccccc74e886312206f964fa9f1ece57e6d2412679',
}
export const familyKey = 'director-families-01'
export const branchParent = {
  manifest: '0e54bebc735b11ecc637e82dbc369c9e7f5df4cc89c7c39a49857239b4852230',
  ledger: 'f5aa112ea0e5ef118c0fa6d31d2eda9b6a9757dd94e6ba2a16033c053203b009',
  replay: '6ce865c3730ac613fcd97fc489b244b9372eaaa72b22c9082c770f744c15f68a',
  review: '9ba25c96b9dccd2f2c71242ce46929d780d87a2e12d4e1e93923e8f7f88ec87e',
}
export const narrowKey = 'director-narrow-01'
export const exactParent = {
  manifest: 'a63f2a4728fc1407aea0b9fc2055ced732f5f5acea1f8f67f09d23688c0851f9',
  ledger: '2f5cbce3333910fa13a00f409993c7e2cc406170ea7cb4a7cbbd7f66910d20eb',
  replay: '38331ac5c18a12980b224320e12910c3161d22e2136a2d9dbe72f87d08c47fe4',
}
export const exactKey = 'director-exact-01'
export const familyParent = {
  manifest: 'ca5380a86f5e6b04d0a40d7422d2fa7ebe2cc757746a92e967f74665de718619',
  ledger: '167f65d8f263edb4793885e8f00756ed9d1f0ed974188e6af0a7b79dde4c9d73',
  replay: '05b14a6b1ec0c0e19d3381f454bd81f5e0615fcfcee2286a9c7f8f2cb3fabf10',
}
export async function branchHistory(
  db: BudgetLedger,
  prior: Plan,
  replay: { ledger: string; receipts: unknown[] },
  excluded: string[],
  names: readonly string[],
  key: typeof exactKey | typeof familyKey | typeof branchKey | typeof symbolicKey = symbolicKey,
) {
  assert.equal(prior.key, key)
  const source =
    key === exactKey
      ? exactParent
      : key === familyKey
        ? familyParent
        : key === branchKey
          ? branchParent
          : symbolicParent
  assert.equal(hash(prior), source.manifest)
  const rows = db.events(prior.key)
  assert.equal(rows.at(-1)?.digest, source.ledger)
  assert.deepEqual(prior.excludedThreads, excluded)
  assert.equal(hash(replay), source.replay)
  assert.equal(replay.ledger, source.ledger)
  assert.equal(
    replay.receipts.length,
    rows.filter((r) => r.kind === 'decision' && r.detail.check).length,
  )
  await audit(db, prior, undefined, names)
  const ids = rows.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.map((c) => sha((c.evidence!.turn as { thread: string }).thread))
      : [],
  )
  assert.equal(
    ids.length,
    source === exactParent || source === familyParent ? 8 : source === branchParent ? 6 : 4,
  )
  return [...new Set([...excluded, ...ids])]
}
