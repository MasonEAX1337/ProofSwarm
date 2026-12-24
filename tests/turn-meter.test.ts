import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { writerProcess, SessionFault } from '../benchmarks/minif2f/threads.ts'

// Use a local stdio fixture. Never start the installed CLI or contact a model.
const fixture = `#!/usr/bin/env node
const threadId='offline-writer-01'
let i=0
const send=m=>console.log(JSON.stringify(m))
const event=(method,params)=>send({method,params:{threadId,...params}})
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const {method,params,id}=JSON.parse(line)
const ok=result=>send({result,id})
if (method==='account/read') return ok({account:{type:'chatgpt'}})
if (method==='thread/start' && process.env.TEST_PEER && (params.baseInstructions!=='math' || params.developerInstructions!=='contract')) return send({id,error:'missing instructions'})
if (method==='thread/start') return ok({...params,reasoningEffort:'xhigh',sandbox:{type:'readOnly'},thread:{id:threadId,ephemeral:true,turns:[]},instructionSources:[]})
if (method==='mcpServerStatus/list') return ok({data:[]})
const counts=n=>({inputTokens:7*n,outputTokens:3*n,reasoningOutputTokens:n,cachedInputTokens:2*n,totalTokens:10*n})
if (method==='turn/interrupt') {
 ok({})
 event('turn/completed',{turn:{id:params.turnId,status:'interrupted'}})
 return
}
if (method!=='turn/start') return ok({})
const turnId='turn'+(++i),mode=params.input[0].text
ok({turn:{id:turnId}})
event('item/completed',{turnId,item:{type:'userMessage',content:params.input}})
const usage=()=>event('thread/tokenUsage/updated',{turnId:mode==='wrong'?'other':turnId,tokenUsage:{last:counts(1),total:counts(mode==='bad'?99:i)}})
if(mode==='hang')return
if(mode==='interrupt'){usage();return}
const message=(phase,text)=>event('item/completed',{turnId,item:{type:'agentMessage',phase,text}})
if(mode.startsWith('progress')){
  message('commentary','discard commentary')
  message('partial_answer','discard partial answer')
}
if(mode!=='progressOnly')message('final_answer','test')
if(mode==='progressDuplicate')message('final_answer','discard second final')
if(mode==='progressUnknown')message(null,'discard unknown')
if(mode==='progressTool')event('item/completed',{turnId,item:{type:'commandExecution'}})
if(mode!=='late')usage()
event('turn/completed',{turn:{id:turnId,status:'completed'}})
if(mode==='late')setTimeout(usage,35)
})
`
test('writer joins delayed terminal usage, rejects foreign or inconsistent counts, and drains interruptions', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-fixture-'))
  const path = process.env.PATH
  t.after(() => {
    process.env.PATH = path
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'codex'), fixture, { mode: 0o700 })
  process.env.PATH = dir + ':' + path
  for (const mode of ['late', 'bad', 'wrong', 'interrupt', 'hang']) {
    const writer = writerProcess('xhigh', 'tactics')
    try {
      await writer.open()
      await writer.ask('normal', 1000)
      const result = writer.ask(mode, 150)
      if (mode === 'late') {
        const r = await result
        assert.equal(r.usage.totalTokens, 10)
        assert.equal(r.cumulative.totalTokens, 20)
      } else
        await assert.rejects(result, (err: SessionFault) => {
          assert(err instanceof SessionFault)
          assert.equal(err.usage?.totalTokens ?? null, mode === 'interrupt' ? 10 : null)
          if (['interrupt', 'hang'].includes(mode)) assert.equal(err.message, 'deadline')
          return true
        })
    } finally {
      writer.close()
    }
  }
})

test('director and researcher accept metered final responses after progress only in the continuation', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'phase-fixture-'))
  const path = process.env.PATH
  t.after(() => {
    process.env.PATH = path
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'codex'), fixture, { mode: 0o700 })
  process.env.PATH = dir + ':' + path
  for (const [mode, enabled, issue] of [
    ['progress', true, null],
    ['progress', false, 'unexpected_phase'],
    ['progressOnly', true, 'missing_answer'],
    ['progressDuplicate', true, 'multiple_answers'],
    ['progressUnknown', true, 'multiple_answers'],
    ['progressTool', true, 'unexpected_item'],
  ] as const) {
    const writer = writerProcess('xhigh', enabled ? 'researcher' : 'director', enabled)
    try {
      await writer.open()
      const response = writer.ask(mode, 2000)
      if (issue)
        await assert.rejects(
          response,
          (e: SessionFault) => e.issue === issue && e.usage?.totalTokens === 10,
        )
      else {
        const r = await response
        assert.deepEqual(r.progress, { commentary: 1, partial: 1 })
        assert.equal(r.response, 'test')
        assert.equal(r.usage.totalTokens, 10)
        assert(!JSON.stringify(r).includes('discard'))
      }
    } finally {
      writer.close()
    }
  }
})

test('peer installs the system and developer prompts once on thread start', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'peer-fixture-'))
  const path = process.env.PATH
  t.after(() => {
    process.env.PATH = path
    delete process.env.TEST_PEER
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'codex'), fixture, { mode: 0o700 })
  process.env.PATH = dir + ':' + path
  process.env.TEST_PEER = '1'
  const w = writerProcess('xhigh', 'peer', true, {
    baseInstructions: 'math',
    developerInstructions: 'contract',
  })
  try {
    await w.open()
    await w.ask('normal', 1000)
    await w.ask('normal', 1000)
  } finally {
    w.close()
  }
})
