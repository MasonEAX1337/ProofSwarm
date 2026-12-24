import assert from 'node:assert/strict'
import {
  direct,
  assemble,
  conditional,
  helper,
  splitPlan,
  safe,
  name,
  type Target,
} from './assembly.ts'
import { query, term, type Checked, type Query } from './ladder-lean.ts'
import { feedback, hints, obligation, type Card } from './director-evidence.ts'
import { repairCandidate } from './solo-first.ts'
import { research, type Job } from './director-schema.ts'

import { z } from 'zod'
import { researchSubmission, submissionIssue } from '../proofs.ts'

export const rejection = z.enum([
  ...submissionIssue.options,
  'command_scope',
  'command_declaration',
  'command_option',
  'command_native',
  'command_suggestion',
  'command_restricted',
  'target_reference',
  'unbound_fact',
  'unexpected_facts',
  'invalid_split',
  'invalid_challenge',
])
type Rejection = z.infer<typeof rejection>
type Screening =
  { data: z.infer<typeof research>; issue?: never } | { issue: Rejection; data?: never }

// Remove a single outer tactic introducer only when its indentation is
// unambiguous. Recheck the entire body, including the original target rules.
function unwrap(s: string) {
  const text = s.trim().replaceAll('\r\n', '\n')
  if (/^by +[^ \n]/.test(text) && !text.includes('\n')) return text.slice(2).trimStart()
  const lines = text.split('\n')
  if (!/^by *$/.test(lines[0]) || lines.length < 2) return text
  const indent = lines[1].match(/^ +/)?.[0]
  if (!indent || !lines.slice(1).every((l) => !l.trim() || l.startsWith(indent))) return text
  return lines
    .slice(1)
    .map((l) => l.slice(indent.length))
    .join('\n')
}
export function screen(t: Target, job: Job, response: string, challengeLimit = 1200): Screening {
  let raw: unknown
  try {
    raw = JSON.parse(response)
  } catch {
    return { issue: 'json' }
  }
  const parsed = research.safeParse(raw)
  if (!parsed.success) return { issue: 'schema' }
  const data = parsed.data
  if (job.mode === 'challenge') {
    return data.finding.trim() &&
      data.finding.length <= challengeLimit &&
      !data.proof &&
      !data.facts.length
      ? { data }
      : { issue: 'invalid_challenge' }
  }
  if (data.finding.length > 1200) data.finding = ''
  const check = researchSubmission(JSON.stringify({ proof: unwrap(data.proof), note: '' }))
  if (!check.ok) {
    if ('restriction' in check) return { issue: rejection.parse('command_' + check.restriction) }
    return { issue: check.reason }
  }
  try {
    data.proof = safe(t, check.tactic)
  } catch {
    return { issue: 'target_reference' }
  }
  if (job.mode === 'decompose') {
    if (!splitPlan(t, data.proof, data.facts)) return { issue: 'invalid_split' }
  } else {
    if (data.facts.length) return { issue: 'unexpected_facts' }
    if (/\bpsFact\d+\b/.test(data.proof)) return { issue: 'unbound_fact' }
  }
  return { data }
}

export function candidate(t: Target, job: Job, response: string, challengeLimit = 1200) {
  try {
    const data = research.parse(JSON.parse(response))
    assert(data.finding.length <= (job.mode === 'challenge' ? challengeLimit : 1200))
    if (job.mode === 'challenge') {
      assert(data.finding.trim() && !data.proof && !data.facts.length)
    } else {
      data.proof = safe(t, data.proof)
      if (job.mode === 'decompose') assert(splitPlan(t, data.proof, data.facts))
      else assert(!data.facts.length && !/\bpsFact\d+\b/.test(data.proof))
    }
    return data
  } catch {
    return null
  }
}
export type Check = (q: Query, fresh?: boolean) => Promise<Checked>

export async function evaluate(
  t: Target,
  cards: Card[],
  job: Job,
  id: string,
  response: string,
  cost: number,
  names: readonly string[],
  check: Check,
  issue?: Rejection,
  challengeLimit = 1200,
) {
  const c: Card = { id, mode: job.mode, sources: job.sources, cost, status: 'invalid' }
  if (job.obligation) c.obligation = job.obligation
  cards.push(c)
  const data = candidate(t, job, response, challengeLimit)
  if (!data) {
    c.feedback = issue
      ? 'Submission rejected before Lean: ' +
        issue +
        '. Correct the submission format or restriction before retrying.'
      : 'Invalid proof format or disallowed tactic body. No Lean verdict.'
    return
  }
  const { proof, facts, finding } = data
  if (finding) c.finding = finding
  if (job.mode === 'challenge') {
    c.status = 'challenge'
    return
  }
  c.proof = proof
  if (facts.length) c.facts = facts
  const duplicate = cards.find(
    (x) =>
      x !== c &&
      x.proof === proof &&
      x.obligation === c.obligation &&
      JSON.stringify(x.facts) === JSON.stringify(c.facts) &&
      x.status === 'rejected',
  )
  if (duplicate) {
    c.status = 'duplicate'
    c.feedback = 'Same as ' + duplicate.id + ' ' + duplicate.feedback
    return
  }
  function rejected(r: Checked) {
    c.status = r.memory ? 'memory' : r.deadline ? 'timeout' : 'rejected'
    c.feedback = feedback(r)
    c.hints = hints(t, proof, c.feedback, names)
  }
  if (job.mode === 'decompose') {
    const split = splitPlan(t, proof, facts)!
    const r = await check(query(t, conditional(t, split), 'helper'))
    if (!r.ok) return rejected(r)
    c.status = 'conditional'
    return
  }
  let code: string,
    without: string[] = [],
    contributors: string[] = []
  if (job.mode === 'lemma') {
    const { split, parent, index } = obligation(cards, job.obligation, t)
    const q = query(t, helper(t, split, index, proof), 'helper')
    const v = await check(q)
    if (!v.ok) return rejected(v)
    assert((await check(q, true)).ok, 'Helper confirmation failed')
    c.status = 'checked'
    const helpers = split.facts.map((_, i) =>
      cards.find((x) => x.obligation === parent.id + '.' + (i + 1) && x.status === 'checked'),
    )
    if (helpers.some((x) => !x)) return
    contributors = [parent.id, ...helpers.map((x) => x!.id)]
    ;({ code, without } = assemble(
      t,
      split,
      helpers.map((x) => x!.proof!),
    ))
  } else code = direct(t, proof)
  let q = query(t, code)
  let v = await check(q)
  let owner = c
  if (!without.length && !v.ok && !v.probe && !v.memory && !v.deadline) {
    const fix = repairCandidate(t, code, v.log, names, true)
    if (fix) {
      rejected(v)
      owner = {
        id: id + '-patch',
        mode: 'repair',
        sources: [id],
        proof: proof.replace(fix.from, fix.to),
        status: 'rejected',
      }
      cards.push(owner)
      q = query(t, fix.code)
      v = await check(q)
      if (!v.ok) {
        owner.feedback = feedback(v)
        if (v.memory) owner.status = 'memory'
        if (v.deadline) owner.status = 'timeout'
        return
      }
    }
  }
  if (!v.ok) {
    if (!without.length) return rejected(v)
    cards.push({
      id: id + '-assembly',
      mode: 'integrate',
      sources: contributors,
      status: v.memory ? 'memory' : v.deadline ? 'timeout' : 'rejected',
      feedback: feedback(v),
    })
    return
  }
  for (const fresh of [false, true]) {
    const r = await check(q, fresh)
    assert(r.ok && r.log === v.log, 'Proof confirmation failed')
  }
  const blank = await check(query(t, direct(t, 'skip')), true)
  assert(!blank.ok && blank.log.includes('unsolved goals'), 'Deletion control failed')
  if (without.length) {
    const dep = await check(term(t, code, without.length), true)
    assert(dep.ok && dep.used, 'Unused lemma')
    for (const [i, d] of without.entries()) {
      const r = await check(query(t, d), true)
      assert(
        !r.ok && r.log.includes('Unknown identifier `' + name(i) + '`'),
        'Lemma deletion failed',
      )
    }
  } else owner.status = 'verified'
  return {
    source: v.source,
    contributors,
    cooperation: contributors.some((x) => x.startsWith('w')) && contributors.length > 1,
  }
}
