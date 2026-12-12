// Offline only. No live runner, generation, or verification calls.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { byId, moduleContext, snapshotSize, official } from '../../server/official.ts'
import { problems } from '../../server/problems.ts'
import { assertPinned, fc, oma, sha, versions } from '../../verifier/official/pins.ts'

const here = resolve(import.meta.dirname, '../../.data/v0.4')
if (process.argv[2] === '--write') mkdirSync(here, { recursive: true })
const read = (path) => readFileSync(path, 'utf8')
const corpus = read(resolve(oma, 'data/catalog.json'))
const writer = read(resolve(here, '../../skills/proof-generation.md'))
const seed = 'ProofSwarm-0.4-paired-01'
const release = '093f09ef6c42f21e252bfac7d67540f252842494'
const pin = (mode) => sha(seed + '|' + mode)
const order = (list, key) =>
  [...list].sort((a, b) => {
    const x = pin(key(a)),
      y = pin(key(b))
    return x < y ? -1 : x > y ? 1 : 0
  })
const emit = (name, data) => {
  const file = resolve(here, name)
  const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n'
  if (process.argv[2] === '--write') writeFileSync(file, body, { flag: 'wx' })
  else assert.ok(read(file) === body, 'Frozen file differs: ' + name)
  console.log(name, sha(body))
}
assertPinned()
assert.equal(snapshotSize(), 3697)
const domains = ['Number Theory', 'Combinatorics']
const labels = ['Warmup', 'Known']
const excluded = new Set(
  [...problems, ...official].flatMap((p) =>
    [p.id, p.source].filter(Boolean).map((x) => x.split('.')[0]),
  ),
)
const blockedModules = new Set(official.map((t) => t.official.module))
const candidates = []
for (const row of JSON.parse(corpus).problems) {
  const t = byId(row.id)
  if (
    !t?.official ||
    t.official.reference ||
    !labels.includes(t.field) ||
    !Number.isInteger(row.difficulty) ||
    row.difficulty > 33
  )
    continue
  if (
    t.official.module.startsWith('FormalConjectures.OEIS.') ||
    excluded.has(t.id.split('.')[0]) ||
    blockedModules.has(t.official.module) ||
    !row.line
  )
    continue
  const fields = domains.filter((label) => row.fields.includes(label))
  if (fields.length !== 1 || /--|\/-|\bsorry\b|answer\(/.test(row.lean)) continue
  const source = read(resolve(fc, row.file))
  const decl = source
    .split('\n')
    .slice(row.line - 1)
    .join('\n')
  if (!decl.startsWith(row.lean) || !/^\s*:=\s*(by\s+)?sorry\b/.test(decl.slice(row.lean.length)))
    continue
  const prefix = moduleContext(t.id)
  if (!prefix || prefix.length >= 6000) continue
  // Conservative screening for a reviewable packet. Treat residual comment
  // delimiters, proof scripts and other proved declarations as ineligible.
  const text = prefix.replace(/\/-[\s\S]*?-\//g, '').replace(/--.*/g, '')
  if (/\/-|-\/|\bby\b(?!\s+sorry\b)|:=\s*(?:fun|show|rfl)\b|\b(?:lemma|example)\b/.test(text))
    continue
  const prior = text.split(/\btheorem\s+/).slice(1)
  if (prior.some((d) => !/^([^=]|=(?!\s*by\b))*?:=\s*(?:by\s+)?sorry\b/.test(d))) continue
  let definitions = text
    .replace(/\btheorem\s+[\s\S]*?:=\s*(?:by\s+)?sorry\b/g, '')
    .replace(/@\[[^\]]*\]/g, '')
    .replace(/^\s*import\b.*$/gm, '')
    .replace(/\n(?:\s*\n)+/g, '\n')
    .trim()
  definitions = definitions
    .split('\n')
    .filter((l) => !/^\s*(?:module|(?:public )?import|public section|set_option)\b/.test(l))
    .map((l) => l.replace(/^(open .+) in\s*$/, '$1'))
    .filter((l, i, a) => !l.startsWith('open ') || a.indexOf(l) === i)
    .join('\n')
    .trim()
  if (/\b(?:sorry|admit|axiom|theorem|example|lemma|by)\b|https?:|#/.test(definitions)) continue
  const packet = {
    lean: '4.33.1',
    imports: [t.official.module],
    statement: t.goal,
    definitions,
    theorem: 'OMA.solution : ' + t.official.target,
  }
  const item = {
    id: t.id,
    domain: fields[0],
    label: t.field,
    difficulty: row.difficulty,
    module: t.official.module,
    source: row.file,
    line: row.line,
    sourceSha256: sha(source),
    packetSha256: sha(JSON.stringify(packet)),
  }
  candidates.push({ item, packet })
}
const ids = new Set(),
  families = new Set(),
  modules = new Set(),
  statements = new Set()
const packets = {}
const selected = []
const counts = {}
for (const label of labels)
  for (const domain of domains) {
    const cell = label + ' / ' + domain
    const pool = candidates.filter(({ item: t }) => t.domain === domain && t.label === label)
    counts[cell] = new Set(pool.map((c) => c.item.module)).size
    const need = cell === 'Warmup / Number Theory' ? 4 : 3
    let n = 0
    for (const { item, packet } of order(pool, (c) => 'draw|' + c.item.id)) {
      const family = item.id.split('.')[0]
      const key = packet.statement.replace(/^theorem\s+\S+\s*/, '').replace(/\s+/g, '')
      if (
        ids.has(item.id) ||
        modules.has(item.module) ||
        families.has(family) ||
        statements.has(key)
      )
        continue
      ids.add(item.id)
      modules.add(item.module)
      families.add(family)
      statements.add(key)
      const stage = need === 4 && n === 0 ? 'pilot' : 'study'
      selected.push({ ...item, stage, cell })
      packets[item.id] = packet
      if (++n === need) break
    }
    assert.equal(n, need, cell + ' eligible modules')
  }
const arms = ['single', 'independent', 'adaptive']
const blocks = []
for (const cell of Object.keys(counts)) {
  const cellRows = selected.filter((t) => t.stage === 'study' && t.cell === cell)
  const base = order(arms, (a) => 'order|' + cell + '|' + a)
  for (const [index, t] of cellRows.entries()) {
    const first = base.slice(index).concat(base.slice(0, index))
    blocks.push(
      { target: t.id, cell, repetition: 1, order: first },
      { target: t.id, cell, repetition: 2, order: [...first].reverse() },
    )
  }
}
const pilot = selected.find((t) => t.stage === 'pilot')
const sequence = [
  { target: pilot.id, cell: pilot.cell, repetition: 0, order: order(arms, (a) => 'pilot|' + a) },
]
for (const rep of [1, 2]) {
  sequence.push(
    ...order(
      blocks.filter((b) => b.repetition === rep),
      (b) => 'schedule|' + rep + '|' + b.target,
    ),
  )
}
const schedule = sequence.flatMap((b, i) =>
  b.order.map((policy, j) => ({
    stage: b.repetition === 0 ? 'pilot' : 'study',
    block: i + 1,
    position: j + 1,
    target: b.target,
    cell: b.cell,
    repetition: b.repetition,
    engine: 'proof',
    policy,
    agents: policy === 'single' ? 1 : 3,
    budget: 6,
    minutes: 60,
  })),
)
assert.equal(schedule.length, 75)
for (const cell of Object.keys(counts)) {
  const group = blocks.filter((b) => b.cell === cell)
  assert.equal(new Set(group.map((b) => b.order.join(','))).size, 6)
}
const manifest = {
  design: '0.4.0-draft.1',
  release,
  seed,
  executionEnabled: false,
  model: null,
  reasoningEffort: null,
  pins: versions,
  catalogSha256: sha(corpus),
  writerSha256: sha(writer),
  screenedModuleCounts: counts,
  exclusions: [...excluded].sort(),
  targets: selected,
}
emit('manifest.json', manifest)
emit('packets.json', packets)
const columns = Object.keys(schedule[0])
const csv =
  [
    columns.join(','),
    ...schedule.map((r) =>
      columns
        .map((k) => {
          const v = String(r[k])
          assert.ok(!/[,"\n]/.test(v))
          return v
        })
        .join(','),
    ),
  ].join('\n') + '\n'
emit('schedule.csv', csv)
console.log(
  'Offline design only. One pilot block, 24 matched study blocks. Maximum 18 + 432 proposals.',
)
