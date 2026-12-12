// A portable certificate contains no model, branch, study position or provider output.
import { z } from 'zod'
import { byId } from './official.ts'
import { proofBody } from './proofs.ts'
import { checkMathlib, inspectOfficial } from './mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { directModule } from './lemmas.ts'
import type { Problem } from '../shared.ts'

const hash = z.string().regex(/^[a-f0-9]{64}$/)
const pins = z
  .object({
    checker: z.literal(versions.checker),
    formalConjectures: z.literal(versions.formalConjectures),
    mathlib: z.literal(versions.mathlib),
    toolchain: z.literal(versions.toolchain),
  })
  .strict()
const certificate = z
  .object({
    problem: z.string(),
    sha256: hash,
    pins,
    code: z.string().max(12000),
  })
  .strict()
export type Certificate = z.infer<typeof certificate>

export function readCertificate(input: unknown) {
  const item = certificate.parse(input)
  const target = byId(item.problem)
  if (!target || sha(item.code) !== item.sha256) throw Error('Unknown target or changed source')
  const prefix =
    'import ' +
    directModule(target) +
    '\n\nset_option maxHeartbeats 4000000 in\ntheorem OMA.solution : ' +
    target.official!.target +
    ' := by\n'
  if (!item.code.startsWith(prefix) || !item.code.endsWith('\n'))
    throw Error('Invalid evaluation wrapper')
  const body = item.code
    .slice(prefix.length, -1)
    .split('\n')
    .map((line) => {
      if (!line.startsWith('  ')) throw Error('Unindented tactic')
      return line.slice(2)
    })
    .join('\n')
  if (proofBody(body) !== body) throw Error('Noncanonical proof')
  return { item, target }
}

function receiptMatches(target: Problem, item: Certificate, raw: unknown) {
  const r = z.object({ sha256: hash, verdict: z.unknown(), ...pins.shape }).parse(raw)
  if (r.sha256 !== item.sha256 || !inspectOfficial(target, item.code, 0, r.verdict).ok)
    throw Error('Receipt does not match the proof')
}
export function packageAccepted(problem: string, code: string, receipt: unknown) {
  const { item, target } = readCertificate({ problem, sha256: sha(code), pins: versions, code })
  receiptMatches(target, item, receipt)
  return item
}
export async function recheck(raw: unknown) {
  const { item, target } = readCertificate(raw)
  const started = Date.now()
  const result = await checkMathlib(target, item.code, 300000)
  if (!result.ok) throw Error('Reproduction failed: ' + result.log)
  receiptMatches(target, item, result.receipt)
  return {
    problem: item.problem,
    sha256: item.sha256,
    started,
    ended: Date.now(),
    receipt: result.receipt,
  }
}
