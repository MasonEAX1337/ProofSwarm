// All values and products stay below 2^53. Avoid 32-bit bitwise operators.
export const limit = 2 ** 44
export const survivors = [4, 7, 15, 21, 45, 75, 105]
export const bands = [
  [15, 8, 69],
  [165, 7, 24],
  [2145, 2, 122],
  [40755, 7, 6586],
  [1181895, 228, 58143],
  [43730115, 1572, 402289],
]
function divisor(x) {
  if (x === 1) return 1
  if (x > 2 && x % 2 === 0) return 2
  for (let d = 3; d * d <= x; d += 2) if (x % d === 0) return d
  return null
}
export function check(n) {
  if (!Number.isSafeInteger(n) || n < 3 || n > limit) throw RangeError('Outside the theorem')
  const steps = []
  for (let k = 1; 2 ** k < n; k++) {
    const diff = n - 2 ** k,
      factor = divisor(diff)
    steps.push({ k, diff, factor })
    if (factor) break
  }
  return steps
}
