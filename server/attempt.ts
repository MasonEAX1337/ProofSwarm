// The live proof writer and the revised benchmark share a single prompt.
// Callers can omit the statement to reproduce the initial qualification.
const directions = [
  'Submit a concrete Lean tactic proof for this exact goal, even when uncertain. The checker will test your best attempt.',
  'Never leave proof empty or fill it with prose, skip, done, sorry, admit or a placeholder. Put only a short technique description in note.',
  'Prefer a short, targeted proof. Aim for under 80 lines. Keep within 100 lines, 6000 characters, and 1000 characters for note.',
  'Do not use backslashes, backticks, comments, quoted strings, @, # or commands. Use explicit library names and spaces for indentation.',
].join('\n')
export function guideAttempt(request: string, statement = '') {
  const packet = directions + '\n' + request
  if (!/\.(?:trace|eval)\b/.test(statement)) return packet
  return (
    'For polynomial evaluation or matrix trace use fully qualified Polynomial.eval x f (avoid f.eval x), MvPolynomial.eval or Matrix.trace. Other eval and trace names may be blocked.\n' +
    packet
  )
}
