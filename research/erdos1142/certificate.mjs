import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
export const digest = '33923297774aacdba1a8a8d4312d7ce1217e99f86131765cc45196b499b8f447'
export const id = 'Erdos1142.erdos_1142.variants.mientka_weitzenkamp'
export const goal =
  '{ n : ℕ | n ≤ 2 ^ 44 ∧ Erdos1142.Erdos1142Prop n } = {4, 7, 15, 21, 45, 75, 105}'
export function certificate(
  source = readFileSync(new URL('Erdos1142.lean', import.meta.url), 'utf8'),
) {
  const code = source
    .replace(/^-- .*\n/gm, '')
    .replaceAll('smallBandWitness', 'psFact1')
    .replaceAll('largeBandWitness', 'psFact2')
    .replace('proofSwarmBounded : ' + goal, 'OMA.solution : type_of% @' + id)
  assert.equal(createHash('sha256').update(code).digest('hex'), digest, 'Unexpected proof bytes')
  return code
}
