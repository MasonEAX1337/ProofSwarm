import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { sha } from '../verifier/official/pins.ts'

export function counters(raw: string, stage: 'pilot' | 'revision' | 'study') {
  let prev: string | null = null
  let slots = 0,
    tokens = 0,
    rejected = 0,
    malformed = 0,
    verified = 0,
    runs = 0,
    limit = 0
  let ended = false,
    fault = false
  const count = (value: unknown) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
      throw Error('Invalid count')
    return value
  }
  for (const line of raw.trimEnd().split('\n')) {
    const e = JSON.parse(line)
    if (e.prev !== prev || ended) throw Error('Broken journal')
    if (prev === null) {
      if (e.type !== 'start' || e.stage !== stage) throw Error('Wrong stage')
      limit = count(e.approval.tokenLimit)
    }
    prev = sha(line)
    if (e.type === 'slot') {
      if (e.slot.result === 'unspent') continue
      slots++
      rejected += Number(e.slot.result === 'rejected')
      malformed += Number(e.slot.result === 'malformed')
      fault ||= e.slot.result === 'fault'
      tokens += count(e.slot.tokens ?? 0)
    }
    if (e.type === 'outcome') {
      runs++
      fault ||= Boolean(e.fault)
    }
    if (e.type === 'replay' && e.ok === true) verified++
    if (e.type === 'end') ended = true
  }
  return { stage, slots, tokens, rejected, malformed, verified, runs, limit, ended, fault }
}
export type StudyStatus = ReturnType<typeof counters>
const cache = new Map<string, { stamp: string; data: StudyStatus }>()
export function studyStatus() {
  const rows: StudyStatus[] = []
  for (const stage of ['pilot', 'revision', 'study'] as const) {
    const path = resolve('.data/v0.4', stage === 'revision' ? 'revision' : '.', stage + '.jsonl')
    if (!existsSync(path)) continue
    const stat = statSync(path)
    const stamp = stat.size + '-' + stat.mtimeMs
    const previous = cache.get(stage)
    const data =
      previous?.stamp === stamp ? previous.data : counters(readFileSync(path, 'utf8'), stage)
    cache.set(stage, { stamp, data })
    rows.push(data)
  }
  return rows
}
