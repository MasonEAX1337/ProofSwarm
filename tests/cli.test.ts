import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, rm, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

// Exercise the CLI process boundary without ever reaching the user's Codex installation.
test('ChatGPT-only CLI contract with an offline test double', async (t) => {
  if (process.platform === 'win32') return t.skip('POSIX fixture')
  const dir = await mkdtemp(join(tmpdir(), 'cli-test-'))
  try {
    const fixture = `#!/usr/bin/env node
const fs=require('node:fs')
const args=process.argv.slice(2)
if(process.env.OPENAI_API_KEY||process.env.CODEX_API_KEY)process.exit(10)
if(args[0]==='login'&&args[1]==='status'){
 console.error('Logged in using '+process.env.TEST_LOGIN)
 process.exit(0)
}
for(const flag of ['exec','--json','--ephemeral','--ignore-user-config','read-only','forced_login_method="chatgpt"'])if(!args.includes(flag))process.exit(7)
if(!fs.readFileSync(0,'utf8').includes('fact n.val')||!fs.existsSync('schema.json'))process.exit(8)
console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:100,output_tokens:14,cached_input_tokens:20}}))
fs.writeFileSync('answer.json', JSON.stringify({actions:[3],note:'finite search'}))
`
    await writeFile(join(dir, 'codex'), fixture, { mode: 0o700 })
    for (const login of ['ChatGPT', 'API key']) {
      const result = execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
 import {createRun,drive} from './server/runner.ts'
 const r=createRun({problem:'E399',policy:'single',agents:1,engine:'codex',minutes:1,budget:1})
 await drive(r,()=>{},async code=>({ok:code.includes('decide'),log:'fixture'}))
 console.log(JSON.stringify(r))
 `,
        ],
        {
          env: {
            ...process.env,
            OPENAI_API_KEY: 'unused',
            CODEX_API_KEY: 'unused',
            TEST_LOGIN: login,
            PATH: dir + ':' + process.env.PATH,
          },
        },
      )
      const r = JSON.parse(result.toString())
      if (login === 'ChatGPT') {
        assert.equal(r.status, 'Verified')
        assert.equal(r.attempts[0].tokens, 114)
      } else {
        assert.equal(r.status, 'Paused')
        assert.match(r.reason, /ChatGPT login required/)
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
