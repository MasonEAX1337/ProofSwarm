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
  let pending: { run: string; index: number; tokens: number } | undefined
  let checkpoint = false
  let reviewedFaults = 0
  let missingUsage = 0
  let replayDue = 0
  let reserved = 0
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
    // A proposal already consumed usage, even if its verifier is still working.
    // Keep pending usage separate until its matching terminal event arrives.
    if (pending && e.type !== 'slot') throw Error('Missing proposal verdict')
    if (checkpoint && e.type !== 'resume') throw Error('Missing continuation')
    if (e.type === 'adjudication') {
      if (
        stage !== 'study' ||
        !fault ||
        replayDue ||
        reserved ||
        !['retain-checker-oom', 'retain-unmetered-event'].includes(e.decision)
      )
        throw Error('Unexpected adjudication')
      if (e.decision === 'retain-unmetered-event') {
        const next = tokens + count(e.remaining)
        if (!missingUsage || next <= tokens || next > limit)
          throw Error('Invalid continuation limit')
        limit = next
      }
      reviewedFaults++
      fault = false
    }
    if (e.type === 'checkpoint') {
      if (stage !== 'study' || replayDue || fault) throw Error('Invalid checkpoint')
      checkpoint = true
    }
    if (e.type === 'resume') {
      if (!checkpoint) throw Error('Missing checkpoint')
      checkpoint = false
    }
    if (e.type === 'reserve') reserved += count(e.slots.length)
    if (e.type === 'proposal') {
      pending = { run: e.run, index: count(e.slot.index), tokens: count(e.slot.tokens) }
    }
    if (e.type === 'slot') {
      if (reserved) reserved--
      if (pending) {
        if (
          pending.run !== e.run ||
          pending.index !== e.slot.index ||
          pending.tokens !== e.slot.tokens ||
          e.slot.result === 'unspent'
        )
          throw Error('Proposal mismatch')
        pending = undefined
      }
      if (e.slot.result === 'accepted') replayDue++
      if (e.slot.result === 'unspent') continue
      slots++
      rejected += Number(e.slot.result === 'rejected')
      malformed += Number(e.slot.result === 'malformed')
      fault ||= e.slot.result === 'fault'
      if (e.slot.tokens == null) missingUsage++
      else tokens += count(e.slot.tokens)
    }
    if (e.type === 'outcome') {
      runs++
      fault ||= Boolean(e.fault)
    }
    if (e.type === 'replay') {
      if (!replayDue) throw Error('Unexpected replay')
      replayDue--
      if (e.ok === true) verified++
      else fault = true
    }
    if (e.type === 'end') {
      if (replayDue) throw Error('Missing replay')
      ended = true
    }
  }
  return {
    stage,
    slots: slots + Number(!!pending),
    tokens: tokens + (pending?.tokens ?? 0),
    rejected,
    malformed,
    verified,
    runs,
    limit,
    ended,
    fault,
    reviewedFaults,
    missingUsage,
    checkpoint,
    reserved,
    awaitingVerdict: !!pending,
    replayDue,
  }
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
