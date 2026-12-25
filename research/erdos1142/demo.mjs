import { check, bands, survivors, limit } from './math.mjs'
const el = (id) => document.getElementById(id)
const number = (n) => n.toLocaleString('en-US')
const button = (name, action) => {
  const b = document.createElement('button')
  b.textContent = name
  b.onclick = action
  return b
}
function diagram() {
  const svg = el('sieve')
  function draw(type, attrs, content = '') {
    const s = document.createElementNS(svg.namespaceURI, type)
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v)
    s.textContent = content
    svg.append(s)
  }
  let seed = 1142
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const line = (d, stroke = '#638a66', opacity = 1, width = 1) =>
    draw('path', { d, stroke, opacity, 'stroke-width': width, fill: 'none' })
  const label = (x, y, s) =>
    draw(
      'text',
      { x, y, class: 'math', fill: 'currentColor', 'font-size': 20, 'font-style': 'italic' },
      s,
    )
  for (let i = -12; i <= 12; i++) {
    const y = 178 + i * 9
    for (let j = 0; j < 14; j++) {
      const x = 16 + j * 10 + random() * 5
      if (random() < 0.78)
        draw('circle', {
          cx: x,
          cy: y + random() * 6,
          r: random() * 0.7 + 0.6,
          fill: '#194a29',
          opacity: 1 - j / 17,
        })
    }
    line(
      'M ' +
        (55 + random() * 65) +
        ' ' +
        y +
        ' C 245 ' +
        y +
        ',335 ' +
        (178 + i * 0.65) +
        ',460 ' +
        (178 + i * 0.65),
      '#658563',
      0.34 + random() * 0.22,
      1.2,
    )
  }
  for (const x of [192, 655])
    draw('path', {
      d: 'M' + x + ' 62v245',
      stroke: '#6e806d',
      'stroke-dasharray': '6 6',
      opacity: 0.65,
    })
  survivors.forEach((n, i) => {
    const y = 178 + (i - 3) * 31
    line(
      'M 460 ' +
        (178 + (i - 3) * 2.6) +
        ' C 551 ' +
        (178 + (i - 3) * 2.6) +
        ',570 ' +
        y +
        ',725 ' +
        y,
      '#4f8056',
      0.92,
      1.45,
    )
    draw('circle', { cx: 725, cy: y, r: 6, fill: '#11391b' })
    draw(
      'text',
      { x: 746, y: y + 7, fill: 'currentColor', 'font-size': 21, 'font-family': 'monospace' },
      n,
    )
  })
  line('M60 84 L92 36H128M617 41H668L696 76')
  label(84, 25, '2 < n ≤ 2⁴⁴')
  label(520, 28, 'n − 2ᵏ is prime')
  line('M200 305H648 m-6 -4 6 4 -6 4 M206 301l-6 4 6 4', '#243d2c')
  label(356, 338, 'k ≥ 1,  2ᵏ < n')
}
diagram()
const input = el('n')
const presets = [
  ...survivors.map((n) => {
    const b = button(n, () => choose(n))
    el('choices').append(b)
    return b
  }),
  el('reject'),
]
el('reject').onclick = () => choose(1142)
function choose(n) {
  input.value = n
  render()
}
function render() {
  const n = /^\d+$/.test(input.value) ? Number(input.value) : NaN
  const valid = Number.isSafeInteger(n) && n >= 3 && n <= limit
  el('minus').disabled = !valid || n === 3
  el('plus').disabled = !valid || n === limit
  input.setAttribute('aria-invalid', String(!valid))
  input.style.fontSize = input.value.length > 9 ? '15px' : input.value.length > 6 ? '20px' : ''
  for (const p of presets) p.setAttribute('aria-pressed', String(n === Number(p.textContent)))
  const answer = el('answer')
  answer.classList.toggle('long', n > 99999)
  if (!valid) {
    answer.innerHTML =
      '<h3>Outside the range</h3><p>Enter a whole number from 3 through 17,592,186,044,416 without commas.</p>'
    return
  }
  const steps = check(n)
  const { factor, diff } = steps.at(-1)
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six']
  const heading = factor
    ? 'A difference fails'
    : steps.length === 1
      ? 'The difference is prime'
      : 'All ' + words[steps.length] + ' differences are prime'
  const why =
    factor === 1
      ? '1 is not prime.'
      : factor
        ? number(diff) + ' = ' + number(factor) + ' × ' + number(diff / factor) + '.'
        : ''
  answer.innerHTML =
    '<h3>' +
    heading +
    '</h3>' +
    steps
      .map(
        (x) =>
          '<div class="equation ' +
          (x.factor ? 'fail' : '') +
          '"><span>' +
          number(n) +
          ' − 2<sup>' +
          x.k +
          '</sup> = ' +
          number(x.diff) +
          '</span><b aria-label="' +
          (x.factor ? 'not prime' : 'prime') +
          '">' +
          (x.factor ? '×' : '✓') +
          '</b></div>',
      )
      .join('') +
    (why ? '<p>' + why + '</p>' : '')
}
input.oninput = render
el('minus').onclick = () => choose(Number(input.value) - 1)
el('plus').onclick = () => choose(Number(input.value) + 1)
render()
el('bands').innerHTML = bands
  .map(
    ([d, l, h]) =>
      '<tr><td>' + number(d) + '</td><td>' + number(l) + ' – ' + number(h) + '</td></tr>',
  )
  .join('')

const rounds = [
  [
    'Find a pattern',
    'Three writers spot the same shortcut',
    'Powers of two hit every nonzero remainder modulo 3, 5 and several other primes. This forces large solutions to be multiples of those primes. The first Lean draft for small numbers fails.',
    ['Experiment', 'Experiment', 'Experiment', 'Rejected'],
  ],
  [
    'Check the idea',
    'Two reductions pass',
    'The structure writer proves the divisibility rule under the remaining obligations. The formalization writer checks a separate reduction for the small cases. Both results are conditional.',
    ['Conditional', 'Experiment', 'Experiment', 'Conditional'],
  ],
  [
    'Hit a limit',
    'The first assembly runs out of memory',
    'The 4 GiB worker stops the larger proof. Two writers investigate which exponents are enough to rule out the remaining candidates. A memory stop gives no mathematical verdict.',
    ['Memory limit', 'Challenge', 'Challenge', 'Rejected'],
  ],
  [
    'Divide the work',
    'A bridge from remainders to divisors',
    'Two more attempts run out of memory. The formalization writer connects a remainder match to a divisor of the difference. The alternative writer tests the largest range separately.',
    ['Memory limit', 'Memory limit', 'Experiment', 'Conditional'],
  ],
  [
    'Compress the test',
    'A smaller way to store witnesses',
    'Instead of trying every exponent inside Lean for every candidate, the writers test tables of remainders. A set bit can point to a power of two with the required remainder. The largest range still hits the memory limit.',
    ['Rejected', 'Experiment', 'Memory limit', 'Experiment'],
  ],
  [
    'Split the proof',
    'Six ranges become two lemmas',
    'The structure writer’s reduction passes Lean with two obligations. One covers four smaller ranges of odd multipliers. The other covers the two largest ranges. Together these contain 232,707 candidates.',
    ['Conditional', 'Rejected', 'Memory limit', 'Rejected'],
  ],
  [
    'Verify in Lean',
    'Both lemmas complete the proof',
    'The structure writer handles four ranges in blocks of 128. The formalization writer proves the remaining two using bit masks and a balanced scan. Lean accepts the assembly. Removing either lemma breaks it.',
    ['Lemma 1 verified', 'Duplicate', 'Memory limit', 'Lemma 2 verified'],
  ],
]
let current = 0,
  timer
const stops = rounds.map(([name], i) => {
  const b = button('', () => {
    pause()
    show(i)
  })
  b.innerHTML = '<b>' + (i + 1) + '</b><span>' + name + '</span>'
  b.setAttribute('aria-label', 'Round ' + (i + 1) + ', ' + name)
  el('timeline').append(b)
  return b
})
function pause() {
  clearInterval(timer)
  timer = null
  el('play').textContent = current === 6 ? 'Restart' : 'Play'
}
function show(i) {
  current = i
  if (i === 6) pause()
  stops.forEach((b, j) => {
    b.classList.toggle('past', j < i)
    if (j === i) b.setAttribute('aria-current', 'step')
    else b.removeAttribute('aria-current')
  })
  el('round').textContent = 'Round ' + (i + 1) + ' / 7  ·  Calls ' + (4 * i + 1) + '–' + (4 * i + 4)
  el('title').textContent = rounds[i][1]
  el('story').textContent = rounds[i][2]
  el('writers').innerHTML = rounds[i][3]
    .map(
      (s, j) =>
        '<div>' +
        ['Structure', 'Computation', 'Alternative', 'Formalization'][j] +
        '<span>' +
        s +
        '</span></div>',
    )
    .join('')
  el('prev').disabled = i === 0
  el('next').disabled = i === 6
  if (!timer) pause()
}
function play() {
  if (timer) return pause()
  if (current === 6) show(0)
  el('play').textContent = 'Pause'
  timer = setInterval(() => show(current + 1), 9000)
}
el('play').onclick = play
el('start').onclick = () => {
  pause()
  show(0)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play()
}
el('prev').onclick = () => {
  pause()
  show(current - 1)
}
el('next').onclick = () => {
  pause()
  show(current + 1)
}
show(0)

async function benchmark() {
  const response = await fetch('panel.csv')
  if (!response.ok) throw Error('Missing data')
  const [header, ...body] = (await response.text()).trim().split(/\r?\n/)
  const rows = body.map((row) => {
    const values = row.split(',')
    return Object.fromEntries(header.split(',').map((k, i) => [k, values[i]]))
  })
  const selector = el('problem')
  const all = 'All six problems'
  for (const name of [all, ...new Set(rows.map((r) => r.problem))])
    selector.add(new Option(name, name))
  selector.value = 'Erdős 1142'
  selector.onchange = () => {
    const combined = selector.value === all
    const selected = rows.filter((r) => combined || r.problem === selector.value)
    const comp = el('comparison')
    comp.innerHTML =
      '<div class="row"><small>Method</small><small>Result</small><small>Reported tokens</small><small>Elapsed</small></div>'
    for (const [key, label] of [
      ['swarm', 'ProofSwarm'],
      ['solo', 'Solo'],
      ['independent', 'Independent'],
    ]) {
      const data = selected.filter((r) => r.method === key)
      const sum = (k) => data.reduce((s, r) => s + Number(r[k]), 0)
      const solved = data.filter((r) => r.result === 'verified').length
      const tokens = sum('total_tokens'),
        secs = Math.round(sum('elapsed_ms') / 1000)
      const result = combined
        ? solved + ' of 6 verified'
        : solved
          ? '<strong>Verified</strong>'
          : 'Reserve stop'
      const time =
        (secs >= 3600 ? Math.floor(secs / 3600) + 'h ' : '') +
        (Math.floor(secs / 60) % 60) +
        'm ' +
        (secs % 60) +
        's'
      comp.insertAdjacentHTML(
        'beforeend',
        '<div class="row"><span>' +
          label +
          '</span><span>' +
          result +
          '</span><div class="bar"><i style="width:' +
          tokens / (combined ? 60000 : 10000) +
          '%"></i><span>' +
          number(tokens) +
          ' tokens</span></div><span>' +
          time +
          '</span></div>',
      )
    }
    el('takeaway').textContent = combined
      ? 'Only Erdős 1142 separated the methods. Solo used fewer tokens on all four shared successes.'
      : selector.value === 'Erdős 1142'
        ? 'Only ProofSwarm finished. All three methods hit the verifier’s memory limit at least once.'
        : selector.value === 'Erdős 867'
          ? 'All three stopped without a verified proof.'
          : 'All three finished. Solo used the fewest tokens.'
  }
  selector.onchange()
}
benchmark().catch(() => {
  el('comparison').textContent = 'Could not load the comparison. Download all 18 runs below.'
})
