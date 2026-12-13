// Offline acceptance test against the real pinned source. No Docker or model required.
import assert from 'node:assert/strict'
import { lockedPanel, hash, conflict, sources } from './panel.ts'
import { main, packet } from './cli.ts'
import { verify } from './verify.ts'
import { schedule } from './calibration.ts'

async function boundaries() {
  const { seal, records, chosen } = lockedPanel()
  const dev = chosen.filter((x) => x.split === 'Valid'),
    hold = chosen.filter((x) => x.split === 'Test')
  assert.equal(dev.length, 32)
  assert.equal(hold.length, 48)
  assert.equal(hash(records.filter((r) => r.split === 'Test')), seal.holdout)
  assert.deepEqual(
    ((await main(['development'])) as { id: string }[]).map((x) => x.id),
    dev.map((t) => t.id),
  )
  const stage = { Valid: 0, Test: 0 },
    adapted = { Valid: 0, Test: 0 }
  const raw = sources()
  const lines = { Valid: raw.Valid.split('\n'), Test: raw.Test.split('\n') }
  let pairs = 0
  for (const [i, t] of chosen.entries()) {
    // Compare to the physical source line independently of extract(). Changes
    // beyond whitespace and removal of the answer annotation fail this check.
    const file = lines[t.split]
    let original = file[t.line - 1],
      j = t.line
    while (/^\s/.test(file[j])) original += ' ' + file[j++]
    original = original.replace(/\s+/g, ' ').trim()
    const prefix = 'theorem ' + t.id + ' '
    assert(original.startsWith(prefix) && original.endsWith(':= by sorry'))
    const header = original.slice(prefix.length, -':= by sorry'.length).trim()
    if (header.includes('answer(')) adapted[t.split]++
    assert.equal(header.replaceAll('answer(', '('), t.statement)
    if (t.induction) stage[t.split]++
    for (const u of chosen.slice(i + 1)) {
      assert(!conflict(t, u))
      pairs++
    }
  }
  for (const t of dev) {
    const p = await main(['packet', t.id])
    assert.deepEqual(p, packet(t))
    assert(!JSON.stringify(p).includes(t.id))
  }
  for (const t of hold) {
    assert.throws(() => packet(t), /Holdout sealed/)
    await assert.rejects(main(['packet', t.id]), /development ID/)
    await assert.rejects(main(['verify', t.id, 'nonexistent.json']), /development ID/)
    // The invalid body prevents worker execution even if the split guard regresses.
    await assert.rejects(verify(t, { kind: 'direct', proof: 'sorry' }), /Holdout sealed/)
  }
  await assert.rejects(
    verify({ ...dev[0], statement: ': True' }, { kind: 'direct', proof: 'sorry' }),
    /differs/,
  )
  assert(
    schedule().every(
      (t) => t.split === 'Valid' && dev.some((x) => x.statementHash === t.statementHash),
    ),
  )
  assert.deepEqual(stage, { Valid: 4, Test: 6 })
  return {
    acceptedPackets: dev.length,
    blockedHoldout: hold.length,
    pairs,
    stage,
    adapted,
    digest: seal.digest,
  }
}
if (import.meta.main) {
  if (process.argv.length !== 2) throw Error('No options accepted')
  console.log(JSON.stringify(await boundaries(), null, 2))
}
