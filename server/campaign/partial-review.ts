// Offline only. The live extractor and every historical verdict remain frozen.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { declaration, helper, importLine, name, safe, type Split, type Target } from './assembly.ts'
import { query, type Checked, type Query } from './ladder-lean.ts'
import { localSteps } from './partial-upper.ts'

type Gap = { local: string; statement: string; line: number; sites: number[] }
type Fact = Gap & { id: string; source: string; body: string }
type Block = { start: number; end: number; text: string; sites: number[] }
type ErrorSite = { line: number; message: string }

function locate(v: Checked) {
  const feedback = v.feedback ?? ''
  if (!v.errors || !feedback || feedback.length >= 5800) return null
  const sites: ErrorSite[] = []
  for (const chunk of feedback.split(/\n(?=Line \d+, column \d+: )/)) {
    const m = /^Line (\d+), column \d+: ([\s\S]+)$/.exec(chunk)
    if (!m || m[2].length >= 1400) return null
    sites.push({ line: Number(m[1]), message: m[2] })
  }
  return sites.length === v.errors ? sites : null
}

// Std.Symm is a structure. Its field takes both endpoints explicitly.
// Only use the binder names and relation projection from the source.
function expandSymmetry(line: string, diagnostic: string) {
  const pair = /fun ([a-zA-Z]\w*) ([a-zA-Z]\w*) => ⟨([a-zA-Z]\w*\.symm), \3⟩/.exec(line)
  if (!pair) return null
  const [, x, y, relation] = pair
  if (
    x === y ||
    !diagnostic.startsWith(
      'Application type mismatch: The argument\n  ' + relation + '\nhas type\n  Std.Symm ',
    ) ||
    !diagnostic.endsWith('in the application\n  Iff.intro ' + relation)
  )
    return null
  const project = (a: string, b: string) => relation + '.symm ' + a + ' ' + b
  return line.replace(
    pair[0],
    'fun ' + x + ' ' + y + ' => ⟨' + project(x, y) + ', ' + project(y, x) + '⟩',
  )
}

const flat = (x: string) => x.trim().replace(/\s+/g, ' ')
// Replay a restricted, explicit telescope from source. A closed proof of
// each resulting type must apply back at the original site, under Lean.
function lift(goal: string, blocks: Block[], at: Block, claim: string, negative: boolean) {
  const intro = blocks[0].text.match(/^intro (\w+(?: \w+)*)$/)
  const end = goal.lastIndexOf(' → ')
  if (!intro || !goal.startsWith('∀ (') || end < 0) return null
  const context = [goal.slice(0, end + 3)],
    args = [intro[1]]
  const cases = new Map<string, string>()
  for (const block of blocks) {
    if (block === at) break
    const text = block.text
    const branch = text.match(/^by_cases (\w+) : (.+)$/)
    if (branch) cases.set(branch[1], branch[2])
    if (text.startsWith('let ')) {
      if (!/^let \w+ : .+ := .+$/.test(text) || text.includes(';')) return null
      context.push(text + '; ')
    }
    if (text.startsWith('rcases ')) {
      const m = text.match(/^rcases (\w+) with ⟨([\w, ]+)⟩$/)
      const ex = m && cases.get(m[1])?.match(/^∃ (\w+(?: \w+)*) : ([^,]+), (.+)$/)
      if (!m || !ex) return null
      const vars = m[2].split(', ')
      if (vars.slice(0, -1).join(' ') !== ex[1]) return null
      context.push('∀ (' + ex[1] + ' : ' + ex[2] + '), ' + ex[3] + ' → ')
      args.push(...vars)
      cases.delete(m[1])
    }
  }
  if (cases.size !== Number(negative)) return null
  for (const [id, condition] of cases) {
    context.push('¬ (' + condition + ') → ')
    args.push(id)
  }
  return { statement: context.join('') + flat(claim), args: args.join(' ') }
}

function dependencies(t: Target, source: string, count: number, facts: Fact[]) {
  let pattern = 'body'
  const uses: string[] = []
  for (let i = 0; i < count; i++) {
    pattern = '.lam _ _ ' + (i ? '(' + pattern + ')' : pattern) + ' _'
    uses.push('body.hasLooseBVar ' + i)
  }
  for (const f of facts) uses.push('info.value.getUsedConstants.contains `' + f.id)
  const code =
    source
      .replace(importLine(t), importLine(t).trimEnd() + '\nimport Lean\n\n')
      .replace('#print axioms psConditional\n', '') +
    `run_cmd do
  let some (.thmInfo info) := (← Lean.getEnv).find? \`psConditional | throwError "missing conditional"
  let used := match info.value with
    | ${pattern} => ${uses.join(' && ')}
    | _ => false
  if used then
    Lean.logInfo "all dependencies present"
  else
    Lean.logInfo "dependency absent"
#print axioms psConditional
`
  return query(t, code, 'term')
}

export async function reviewGaps(
  t: Target,
  parent: Split,
  proof: string,
  rejection: Checked,
  check: (q: Query) => Checked,
) {
  assert(!rejection.ok && rejection.source === sha(helper(t, parent, 0, proof)))
  const workers = new Set([rejection.worker])
  function run(q: Query) {
    const v = check(q)
    assert(v.source === sha(q.code) && v.worker && !workers.has(v.worker))
    workers.add(v.worker)
    return v
  }
  const proved: Fact[] = [],
    obligations: Gap[] = [],
    repairs: number[] = []
  const stop = (reason: string) => ({
    qualified: false as const,
    reason,
    proved,
    repairs,
    obligations: [] as Gap[],
  })
  const goal = parent.facts[0],
    steps = localSteps({ ...t, goal }, proof)
  const sites = locate(rejection)
  if (!steps || !sites || /\bps(?:Fact|Gap)\d+\b/.test(proof)) return stop('unsupported')
  const lines = proof.split('\n')
  const header = helper(t, parent, 0, 'skip').split('\n').length - 3
  const heads = lines.flatMap((l, i) => (/^\S/.test(l) ? [i] : []))
  const blocks: Block[] = heads.map((start, i) => {
    const end = heads[i + 1] ?? lines.length
    return { start, end, text: lines.slice(start, end).join('\n').trimEnd(), sites: [] }
  })
  const tail = blocks.filter((b) => b.start >= steps.at(-1)!.end)
  const final = tail.findLast((b) => b.text.startsWith('suffices '))
  if (!final) return stop('no_final_claim')
  for (const { line, message } of sites) {
    const i = line - header - 1
    if (line === header && message.startsWith('unsolved goals\ncase neg\n')) {
      final.sites.push(line)
      continue
    }
    const b = blocks.find((b) => b.start <= i && i < b.end)
    if (!b || !b.text.startsWith('have ')) return stop('unlocated')
    if (b.start === i && !b.text.includes(' : ')) {
      const expanded = expandSymmetry(b.text, message)
      if (!expanded || repairs.length) return stop('unhandled_application')
      b.text = expanded
      repairs.push(line)
    } else b.sites.push(line)
  }
  if (final.sites.length !== 1) return stop('ambiguous_goal')
  const scope = lines[0] === 'classical' ? 'open scoped Classical\n\n' : ''
  const prefix = importLine(t) + scope
  const decl = (id: string, statement: string, body: string) =>
    'set_option autoImplicit false in\n' + declaration(t, id, statement, body)
  const blank = (id: string, type: string) => {
    const code = prefix + decl(id, type, 'skip') + '#print axioms ' + id + '\n'
    const v = run({ ...query(t, code, 'helper'), countErrors: true })
    return !v.ok && v.errors === 1 && v.log.includes('unsolved goals')
  }
  for (const [i, x] of steps.entries()) {
    const b = blocks.find((b) => b.start === x.start)!
    const id = name(i)
    const body = decl(id, x.fact, x.body)
    const q = {
      ...query(t, prefix + body + '#print axioms ' + id + '\n', 'helper'),
      countErrors: true as const,
    }
    const v = run(q)
    const item = { local: x.local, statement: x.fact, line: header + 1 + x.start, sites: b.sites }
    if (v.ok) {
      if (b.sites.length || !run(q).ok || !blank(id, x.fact)) return stop('local_control')
      proved.push({ ...item, id, source: v.source, body })
      b.text = 'have ' + x.local + ' := ' + id
    } else {
      if (!v.errors || !b.sites.length) return stop('unexplained_local_failure')
      obligations.push(item)
      b.text = 'have ' + x.local + ' := psGap' + obligations.length
    }
  }
  for (const b of tail) {
    if (!b.sites.length) continue
    const last = b === final
    const m = last
      ? /^suffices (\w+) : ([\s\S]+?) by\n/.exec(b.text)
      : /^have (\w+) : ([\s\S]+?) := by\n/.exec(b.text)
    if (!m || obligations.length >= 4) return stop('unsupported_block')
    const lifted = lift(goal, tail, b, m[2], last)
    if (!lifted) return stop('unsupported_context')
    const statement = safe(t, lifted.statement)
    if (statement.length > 2400 || /\b(?:False|True|by)\b/.test(statement) || statement === goal)
      return stop('unsafe_claim')
    obligations.push({ local: m[1], line: header + 1 + b.start, statement, sites: b.sites })
    const use = 'psGap' + obligations.length + ' ' + lifted.args
    if (last)
      blocks.push({ start: lines.length, end: lines.length, text: 'exact ' + use, sites: [] })
    else b.text = 'have ' + m[1] + ' : ' + flat(m[2]) + ' := ' + use
  }
  const binders = obligations.map((g, i) => ({
    id: 'psGap' + (i + 1),
    body: '(psGap' + (i + 1) + ' : ' + g.statement + ')',
  }))
  const code =
    prefix +
    proved.map((f) => f.body).join('') +
    decl(
      'psConditional ' + binders.map((b) => b.body).join(' '),
      '(' + goal + ')',
      blocks.map((b) => b.text).join('\n'),
    ) +
    '#print axioms psConditional\n'
  const q = query(t, code, 'helper')
  if (!run(q).ok || !run(q).ok) return stop('continuation')
  for (const [i, g] of obligations.entries()) {
    if (!blank(binders[i].id, g.statement)) return stop('gap_control')
  }
  for (const { id, body } of [...binders, ...proved]) {
    const cut = run(query(t, code.replace(body, ''), 'helper'))
    if (cut.ok || !cut.log.includes('Unknown identifier `' + id + '`')) return stop('deletion')
  }
  const use = run(dependencies(t, code, obligations.length, proved))
  if (!use.ok || use.used !== true) return stop('unused')
  return {
    qualified: true as const,
    reason: 'conditional',
    proved,
    obligations,
    repairs,
    source: sha(code),
  }
}
