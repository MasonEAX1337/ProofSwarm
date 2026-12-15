import { fresh, leanFailure } from '../../server/campaign/official.ts'
import assert from 'node:assert/strict'
import { byId } from '../../server/official.ts'
import { checkMathlib } from '../../server/mathlib.ts'
import { packageAccepted, readCertificate } from '../../server/evaluation.ts'
import { sha } from '../../verifier/official/pins.ts'

// A known control only. These bytes are never available to the campaign policy.
export async function rehearse() {
  const target = byId('OeisA158110.a_0')!
  const wrap = (body: string) =>
    'import ' +
    target.official!.module +
    '\n\nset_option maxHeartbeats 4000000 in\ntheorem OMA.solution : ' +
    target.official!.target +
    ' := by\n  ' +
    body.replaceAll('\n', '\n  ') +
    '\n'
  const code = wrap(
    [
      'have h : PowerSeries.constantCoeff (OeisA158110.logSeries 2 3) = 0 := by',
      '  simp [OeisA158110.logSeries, PowerSeries.constantCoeff_mk]',
      'unfold OeisA158110.a',
      "rw [PowerSeries.coeff_subst' (PowerSeries.HasSubst.of_constantCoeff_zero h), finsum_eq_single _ 0]",
      '· simp',
      '· intro d hd',
      '  rw [PowerSeries.coeff_zero_eq_constantCoeff_apply, map_pow, h, zero_pow hd, smul_zero]',
    ].join('\n'),
  )
  const check = (value: string) => checkMathlib(target, value, 240000)
  const incomplete = await check(wrap('skip'))
  assert(!incomplete.ok && /unsolved goals/i.test(incomplete.log), incomplete.log)
  for (const bad of [
    code.replace(target.official!.target, 'True'),
    wrap('trivial\naxiom forged : False'),
  ]) {
    const rejected = await check(bad)
    assert(!rejected.ok && /lint|forbidden|target|statement/i.test(rejected.log), rejected.log)
  }
  const accepted = await check(code)
  assert(accepted.ok, accepted.log)
  const cert = packageAccepted(target.id, code, accepted.receipt)
  assert.throws(() => readCertificate({ ...cert, code: code + ' ' }))
  const replay = await fresh(target.id, code, 180000)
  assert(replay.ok && sha(replay.code) === cert.sha256)
  const negative = await fresh(target.id, wrap('skip'), 180000)
  assert(!negative.ok && leanFailure(negative.log) && negative.log.includes('unsolved goals'))
  assert.notEqual(negative.worker, replay.worker)
  return {
    control: target.id,
    sha256: sha(code),
    calls: 0,
    officialChecks: 2,
    incomplete: 'unsolved goals',
    weaker: 'rejected',
    axiom: 'rejected',
    tamper: 'rejected',
  }
}
if (import.meta.main) console.log(await rehearse())
