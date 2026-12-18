// One exposed follow-up. Select declarations from the pinned Mathlib inventory,
// never from text supplied by a writer.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { type Target } from './assembly.ts'
import { query, type Query, type Checked } from './ladder-lean.ts'

export const hindman = {
  key: 'hindman-01',
  id: 'Erdos1198.erdos_1198.variants.hindman',
  limits: { calls: 3, tokens: 195000, seconds: 7200 },
  parent: '742cc6f48c002717026f851f69379ec85408cd38ba26be0ba53d65abc2d9b737',
  split: '2570d4b0a9e4486b87f9b8e643161c6c08750986441affbabb01e64664bd82de',
} as const

export const signatureNames = [
  'Hindman.FS_partition_regular',
  'Hindman.exists_FS_of_finite_cover',
  'Hindman.FS',
  'Hindman.FS.finsetSum',
  'Hindman.FS.finset_sum',
  'Hindman.FS.singleton',
  'Hindman.FS.head',
  "Hindman.FS.head'",
  'Hindman.FS.cons',
  "Hindman.FS.cons'",
  'Hindman.FS.tail',
  "Hindman.FS.tail'",
  'Hindman.FS.add',
  'Hindman.FS.add_two',
  'Hindman.FS_iter_tail_sub_FS',
  "Stream'.get",
  "Stream'.drop",
  "Stream'.get_drop",
  "Stream'.get_tail",
  "Stream'.tail_eq_drop",
  "Stream'.get_succ",
  "Stream'.head_drop",
] as const
export const signatureSource = (module: string) =>
  'import ' + module + '\n\n' + signatureNames.map((n) => '#check ' + n + '\n').join('')
export function signatureQuery(t: Target) {
  return query(t, signatureSource(t.module), 'signatures')
}
export function signatureText(status: number, out: string) {
  assert.equal(status, 0, 'Signature inventory failed')
  const messages = out
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
  assert(messages.every((m) => m.severity === 'warning' || m.severity === 'information'))
  const info = messages.filter((m) => m.severity === 'information')
  assert.equal(info.length, signatureNames.length)
  return signatureNames
    .map((name, i) => {
      const match = info.filter(
        (m) => m.fileName === 'Helper.lean' && m.pos?.line === i + 3 && m.pos.column === 0,
      )
      assert.equal(match.length, 1)
      const text = match[0].data
      assert(
        typeof text === 'string' &&
          text.length < 1500 &&
          (text.startsWith(name + ' ') || text.startsWith(name + '.{')),
      )
      return text
    })
    .join('\n')
}
export function packet(log: string) {
  return [
    'The following declarations were checked in your exact import. Only their types are provided. Check argument order and hypotheses. Do not guess names or enumerate speculative alternatives.',
    'The lowercase identifier hindman is reserved, including as the last component of a qualified name. The capitalized Mathlib namespace Hindman is available.',
    log,
  ].join('\n')
}
export async function support(t: Target, check: (q: Query, fresh: true) => Promise<Checked>) {
  const q = signatureQuery(t)
  const v = await check(q, true)
  if (!v.ok || v.source !== sha(q.code) || !v.log) return null
  return packet(v.log)
}
