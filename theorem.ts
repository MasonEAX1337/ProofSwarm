import { examples, statement, type Example } from './workspace.ts'

export type Target = Example | { declaration: string }
export type Submission = { id: Target; proof: string }
export const starter = 'first | rfl | omega | simp'
const invalid =
  'Use one theorem with a simple name, explicit numeric binders and an arithmetic proposition.'
const numeric = /^(?:ℕ|ℤ|ℚ|ℝ|Nat|Int|Rat|Real)$/
const reserved =
  /^(?:import|prelude|theorem|lemma|private|instance|opaque|axiom|def|example|open|namespace|variable|end|by|where|do|sorry|admit|fun|let|have|show|if|then|else|match|in|mutual|section|unsafe|set_option|ps_fit|PSFit|PS_FIT|Prop|Type|True|False|Nat|Int|Rat|Real)$/
const simple = (s: string) => /^[A-Za-z][A-Za-z0-9_']{0,79}$/.test(s) && !reserved.test(s)

// An intentionally small statement language. Names in propositions must be
// explicit earlier binders. Lean remains responsible for elaboration and typing.
function expression(text: string, names: Set<string>) {
  if (!text.trim() || /--|\/-|-\//.test(text)) throw Error(invalid)
  let nesting = 0
  for (const token of text.match(/[A-Za-z][A-Za-z0-9_']*|\d+|<=|>=|!=|->|<->|./gu) ?? []) {
    if (token === '(') nesting++
    else if (token === ')') nesting--
    else if (
      !names.has(token) &&
      !/^(?:\d+|True|False|<=|>=|!=|->|<->|[ +*/%^=<>≤≥≠∧∨¬→↔∣-])$/.test(token)
    )
      throw Error(
        'Unsupported term “' +
          token +
          '”. Use explicit variables and arithmetic or logical operators.',
      )
    if (nesting < 0 || nesting > 24) throw Error('Check the parentheses in the statement.')
  }
  if (nesting !== 0) throw Error('Check the parentheses in the statement.')
}

export function describe(id: Target) {
  if (typeof id === 'string') {
    if (!Object.hasOwn(examples, id)) throw Error('Unknown example.')
    return {
      symbol: id,
      statement: statement(id),
      proposition: '∀ (a b : ℕ), ' + examples[id].goal,
    }
  }
  const line = id.declaration
  if (line.length > 1000 || /[\r\n\t]/.test(line))
    throw Error('Keep the declaration on one line, up to 1,000 characters.')
  const header = /^theorem ([A-Za-z][A-Za-z0-9_']*) (.+)$/.exec(line)
  if (!header || !simple(header[1])) throw Error(invalid)
  const [, symbol, signature] = header
  const names = new Set<string>()
  let rest = signature
  while (rest.startsWith('(')) {
    let depth = 1,
      i = 1
    for (; i < rest.length && depth; i++) depth += Number(rest[i] === '(') - Number(rest[i] === ')')
    const group = rest.slice(1, i - 1).split(':')
    if (depth || group.length !== 2) throw Error(invalid)
    const type = group[1].trim()
    if (!numeric.test(type)) expression(type, names)
    for (const name of group[0].trim().split(/ +/)) {
      if (!simple(name) || names.has(name)) throw Error('Give each variable a unique, simple name.')
      names.add(name)
    }
    rest = rest.slice(i).trimStart()
  }
  if (!rest.startsWith(':')) throw Error(invalid)
  const binders = signature.slice(0, -rest.length).trim()
  const goal = rest.slice(1).trim()
  expression(goal, names)
  return {
    symbol,
    statement: signature,
    proposition: (binders ? '∀ ' + binders + ', ' : '') + goal,
  }
}

export function declaration(id: Target) {
  const t = describe(id)
  return 'theorem ' + t.symbol + ' ' + t.statement
}
// Accept only our own exact type check and axiom commands. Reopening never
// imports evidence. The worker regenerates both commands from the statement.
export function auditSuffix(id: Target) {
  const { proposition, symbol } = describe(id)
  return '\n\nexample : ' + proposition + ' := @' + symbol + '\n#print axioms ' + symbol
}
export function parseTheorem(raw: string): Submission {
  let source = raw.replaceAll('\r\n', '\n').trim()
  if (source.length > 10000) throw Error('The theorem and tactics exceed the import limit.')
  if (/^import Mathlib *\n/.test(source))
    source = source.slice(source.indexOf('\n') + 1).trimStart()
  if (/^import\b/.test(source))
    throw Error('Only import Mathlib is supported. Remove other imports before opening.')
  const parts = source.match(/^(theorem [^\n]+?)(?: *:= *by\b(.*))?$/s)
  if (!parts)
    throw Error('Paste a one-line theorem declaration, optionally followed by := by and tactics.')
  const id = { declaration: parts[1].trimEnd() }
  const suffix = auditSuffix(id)
  const submitted = parts[2] ?? ''
  const tactic = submitted.endsWith(suffix) ? submitted.slice(0, -suffix.length) : submitted
  const lines = tactic.trimEnd().replace(/^ *\n/, '').split('\n')
  const indent = lines[0].match(/^ */)![0].length
  const proof = lines.map((s) => s.slice(Math.min(indent, s.match(/^ */)![0].length))).join('\n')
  if (proof.length > 6000 || lines.length > 100)
    throw Error('Use at most 100 tactic lines and 6,000 characters.')
  if (
    /[#@"`\\«»\t]|--|\/-|-\//.test(proof) ||
    /\b(?:import|theorem|axiom|lemma|example|sorry|admit|def|set_option|namespace|native_decide|run_tac)\b/.test(
      proof,
    )
  )
    throw Error(
      'Use plain tactics only. Remove other commands, comments and placeholders, or omit the body.',
    )
  return { id, proof }
}
