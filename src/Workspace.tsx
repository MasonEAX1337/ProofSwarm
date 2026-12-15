import { DemoGuide, useDemo } from './DemoGuide.tsx'
import { demoSource } from '../demo.ts'
import { parseTheorem } from '../theorem.ts'
import { SearchPanel } from './SearchPanel.tsx'
import { useState } from 'react'
import {
  ArrowRight,
  Gauge,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CodeXml,
  Cpu,
  Download,
  File,
  FilePlus2,
  PlayCircle,
  History,
  Save,
  SquarePen,
  LoaderCircle,
  LockKeyhole,
  Undo2,
  Wrench,
} from 'lucide-react'
import type { State } from '../shared.ts'
import { examples, writerSeconds, type WorkspaceResult } from '../workspace.ts'
import { api, download, Modal } from './common.tsx'
import './workspace.css'

import { useNotebook } from './notebook.ts'
import { ImportTheorem } from './ImportTheorem.tsx'
import { declaration, describe, type Target } from '../theorem.ts'
type Props = {
  refresh: () => Promise<void>
  state: State
  create: () => void
  settings: () => void
}

function Editor({
  id,
  body,
  readOnly,
  change,
  line,
  unknown,
}: {
  id: Target
  body: string
  readOnly: boolean
  change: (s: string) => void
  line?: number
  unknown?: string
}) {
  const target = describe(id)
  const lines = body.split('\n')
  return (
    <div className="ws-editor">
      <div className="ws-fixed">
        <div data-line="1">
          <span>import</span> Mathlib
        </div>
        <div data-line="2" />
        <div data-line="3">
          <span>theorem</span> {target.symbol} {target.statement} := <span>by</span>
        </div>
      </div>
      <div className="ws-body">
        <div className="ws-mirror" aria-hidden="true">
          {lines.map((row, i) => (
            <div data-line={i + 4} className={line === i + 4 ? 'ws-fail' : ''} key={i}>
              {row
                .split(/(\s+)/)
                .map((word, j) =>
                  line === i + 4 && unknown === word ? (
                    <u key={j}>{word}</u>
                  ) : /^(exact|apply|rw|have|intro|simp|rfl)$/.test(word) ? (
                    <span key={j}>{word}</span>
                  ) : (
                    word
                  ),
                )}
            </div>
          ))}
        </div>
        <textarea
          aria-label="Proof body"
          aria-describedby="ws-diagnostic"
          maxLength={6000}
          readOnly={readOnly}
          wrap="off"
          autoCapitalize="off"
          spellCheck={false}
          value={body}
          onChange={(e) => change(e.target.value)}
        />
      </div>
    </div>
  )
}

function Diff({ before, after }: { before: string; after: string }) {
  const oldLines = before.split('\n'),
    newLines = after.split('\n')
  let start = 0,
    end = 0
  const n = Math.min(oldLines.length, newLines.length)
  while (start < n && oldLines[start] === newLines[start]) start++
  while (end < n - start && oldLines.at(-1 - end) === newLines.at(-1 - end)) end++
  return (
    <div className="ws-diff" aria-label="Proposed changes">
      {[oldLines, newLines].map((lines, i) =>
        lines.slice(start, lines.length - end).map((text, j) => (
          <pre key={i + '-' + j} className={i ? 'ws-added' : 'ws-removed'}>
            <b>{i ? '+' : '−'}</b>
            <code>{text}</code>
          </pre>
        )),
      )}
    </div>
  )
}

export function Workspace({ refresh, state, create, settings }: Props) {
  const { current: draft, pages, active, choose, open, update, remove, warning } = useNotebook()
  const demo = useDemo(active)
  const { id } = draft
  const counts = new Map<string, number>()
  const options = Object.entries(pages).map(([key, v]) => {
    const title = typeof v.id === 'string' ? examples[v.id].title : describe(v.id).symbol
    const n = (counts.get(title) ?? 0) + 1
    counts.set(title, n)
    return { key, label: n === 1 ? title : title + ' · ' + n }
  })
  const [importText, showImport] = useState<string>()
  const [search, setSearch] = useState(false)
  const [history, showHistory] = useState(false)
  const [index, select] = useState(0)
  const [pending, setPending] = useState(false)
  const [confirm, ask] = useState(false)
  const [editorUsage, meter] = useState<{ calls: number; tokens: number | null }>({
    calls: 0,
    tokens: 0,
  })
  const { body, undo, result, applied } = draft
  const usage = result?.searchUsage ?? editorUsage
  const verified = result?.status === 'verified' ? result.verified : undefined
  const ticket = result?.status === 'unverified' ? result.ticket : undefined
  const diagnostic = applied ? undefined : result?.diagnostic
  // The server checks the trimmed body. Preserve the untouched text for undo.
  const line = diagnostic && diagnostic.line + (body.match(/^\s*/)?.[0].split('\n').length ?? 1) - 1
  const proposed = verified && !applied && body.trim() !== verified.proof
  const ready = verified && !proposed && body.trim() === verified.proof
  const connected = state.codex && !state.authIssue
  const blocked = pending || state.busy || !state.mathlib
  async function run(consent?: string) {
    if (blocked) return
    ask(false)
    demo.mark('checking')
    setPending(true)
    update({ body, undo })
    try {
      const response = await api<WorkspaceResult>('workspace/' + (consent ? 'writer' : 'repair'), {
        id,
        proof: body,
        ...(consent ? { ticket: consent, confirmOneCall: true } : {}),
      })
      if (response.calls)
        meter((previous) => ({
          calls: previous.calls + response.calls,
          tokens:
            previous.tokens === null || response.tokens === null
              ? null
              : previous.tokens + response.tokens,
        }))
      await refresh().catch(() => {})
      update({ body, undo, result: response })
      demo.mark(response.status === 'verified' ? 'verified' : 'no repair')
    } catch (error) {
      demo.mark('verification interrupted')
      if (consent) meter((previous) => ({ calls: previous.calls + 1, tokens: null }))
      update({
        body,
        undo,
        result: {
          status: 'unverified',
          reason: consent
            ? 'Connection lost. The call may have started. Check usage before retrying.'
            : (error as Error).message,
          calls: consent ? 1 : 0,
          tokens: consent ? null : 0,
          elapsedMs: 0,
        },
      })
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="workspace">
      <div className="ws-top">
        <h1>Proof workspace</h1>
        <div className="actions">
          <button className="primary" disabled={pending} onClick={() => showImport('')}>
            <FilePlus2 />
            New theorem
          </button>
          <div className="select">
            <File />
            <select
              aria-label="Example"
              value={active}
              disabled={pending}
              onChange={(e) => choose(e.target.value)}
            >
              {options.map(({ key, label }) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown />
          </div>
          <button
            className="outline"
            disabled={pending}
            onClick={() =>
              update({ body: draft.initial, undo: body === draft.initial ? undo : body }, true)
            }
          >
            <Undo2 />
            Reset
          </button>
        </div>
      </div>
      <div className="ws-tools">
        <button disabled={pending} onClick={() => setSearch(true)}>
          <Gauge />
          Budgeted search
        </button>
        {search && (
          <SearchPanel
            state={state}
            close={() => setSearch(false)}
            active={active}
            pages={pages}
            review={(entry, result) => {
              if (declaration(entry.id) === declaration(id) && entry.proof === body)
                update({ body, undo, result })
              else open(entry, result)
            }}
          />
        )}
        <button
          disabled={pending}
          onClick={() => demo.start(open(parseTheorem(demoSource)), state.mathlib)}
        >
          <PlayCircle />
          Guided demo
        </button>
        <span>{warning || 'Saved in this browser'}</span>
        {typeof id !== 'string' && (
          <button
            disabled={pending}
            onClick={() =>
              showImport(declaration(id) + ' := by\n  ' + body.replaceAll('\n', '\n  '))
            }
          >
            <SquarePen />
            Edit as copy
          </button>
        )}
        <button
          disabled={pending || draft.versions.at(-1) === body}
          onClick={() => update({ body, undo, applied, result }, true)}
        >
          <Save />
          Save revision
        </button>
        <button
          disabled={pending}
          onClick={() => {
            select(Math.max(0, draft.versions.length - (draft.versions.at(-1) === body ? 2 : 1)))
            showHistory(true)
          }}
        >
          <History />
          History ({draft.versions.length})
        </button>
      </div>
      {importText !== undefined && (
        <ImportTheorem
          initial={importText}
          close={() => showImport(undefined)}
          open={(input) => {
            open(input)
            showImport(undefined)
          }}
        />
      )}
      {history && (
        <Modal title="Revision history" close={() => showHistory(false)} wide>
          <pre>{declaration(id)}</pre>
          <label>
            Compare current draft with
            <select
              aria-label="Revision"
              value={index}
              onChange={(e) => select(Number(e.target.value))}
            >
              {draft.versions.map((_, i) => (
                <option key={i} value={i}>
                  Revision {i + 1}
                </option>
              ))}
            </select>
          </label>
          {body !== draft.versions[index] ? (
            <Diff before={body} after={draft.versions[index]} />
          ) : (
            <p>Matches the current draft.</p>
          )}
          <p>
            Up to 30 revisions per theorem in this browser. Restoring a revision clears the
            verification.
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={body === draft.versions[index]}
              onClick={() => {
                update({ body: draft.versions[index], undo: body }, true)
                showHistory(false)
              }}
            >
              Restore revision
            </button>
            <button
              className="outline"
              onClick={() =>
                download(
                  describe(id).symbol + '-draft.lean',
                  'import Mathlib\n\n' +
                    declaration(id) +
                    ' := by\n  ' +
                    body.replaceAll('\n', '\n  ') +
                    '\n',
                )
              }
            >
              Save draft file
            </button>
            {typeof id !== 'string' && (
              <button
                onClick={() => {
                  if (window.confirm('Delete this draft and its revisions from this browser?')) {
                    remove()
                    showHistory(false)
                  }
                }}
              >
                Delete draft
              </button>
            )}
          </div>
        </Modal>
      )}
      {demo.journey && (
        <DemoGuide
          journey={demo.journey}
          close={() => demo.mark('closed')}
          ready={state.mathlib}
          pending={pending}
          verified={!!verified}
          applied={!!ready}
        />
      )}
      <div className="ws-panes">
        <section className="panel ws-pane">
          <div className="ws-head">
            <h2>
              <CodeXml />
              Proof editor
            </h2>
            <span>
              <LockKeyhole />
              Pinned statement
            </span>
          </div>
          <Editor
            key={active}
            id={id}
            body={body}
            readOnly={pending}
            line={line}
            unknown={diagnostic?.message.match(/`([^`]+)`/)?.[1]}
            change={(value) => {
              demo.mark('edited')
              update({ body: value, undo })
            }}
          />
          <div id="ws-diagnostic" className="ws-diagnostic">
            <h3>
              {diagnostic ? (
                <CircleAlert className="ws-red" />
              ) : ready ? (
                <CircleCheck className="ws-green" />
              ) : null}
              Lean diagnostic
            </h3>
            {diagnostic ? (
              <div className="ws-error">
                <span>Line {line}</span>
                <code>{diagnostic.message}</code>
              </div>
            ) : (
              <p>
                {pending
                  ? 'Running isolated Lean checks…'
                  : ready
                    ? 'No errors in the verified proof.'
                    : 'Edit the tactic body or select Repair to check the example as written.'}
              </p>
            )}
          </div>
          <div className="ws-buttons">
            <span>
              <Cpu />
              {result?.searchUsage ? 'This theorem · ' : editorUsage.calls ? 'Editor · ' : ''}
              {usage.calls
                ? usage.calls +
                  ' AI call' +
                  (usage.calls === 1 ? '' : 's') +
                  ' · ' +
                  (usage.tokens === null
                    ? 'Usage unknown'
                    : usage.tokens.toLocaleString() + ' tokens')
                : 'Local only · 0 AI calls'}
            </span>
            <button
              className="primary"
              disabled={blocked || (!body.trim() && typeof id === 'string')}
              onClick={() => run()}
            >
              {pending ? <LoaderCircle className="ws-spin" /> : <Wrench />}
              {pending ? 'Checking…' : 'Repair'}
            </button>
          </div>
        </section>
        <section className="panel ws-pane" aria-live="polite">
          <div className="ws-head">
            <h2>
              <Wrench />
              Repair preview
            </h2>
            {verified ? (
              <span className="ws-green">
                <CircleCheck />
                Verified twice
              </span>
            ) : result ? (
              <span className="ws-red">Unverified</span>
            ) : null}
          </div>
          <div className="ws-preview">
            {pending ? (
              <>
                <h3>{state.workspaceStage || 'Starting Lean…'}</h3>
                <p>
                  The first Mathlib load can take a few minutes. Your draft will stay unchanged.
                </p>
              </>
            ) : verified ? (
              <>
                <h3>
                  {proposed
                    ? result?.calls || result?.searchUsage?.calls
                      ? 'Review the writer’s repair'
                      : !body.trim()
                        ? 'Use the local proof'
                        : 'Replace the unknown reference'
                    : applied
                      ? 'Repair applied'
                      : 'Proof verified'}
                </h3>
                {(proposed || applied) && (
                  <Diff before={applied ? undo! : body} after={verified.proof} />
                )}
                <div className="ws-pass">
                  <CircleCheck className="ws-green" />
                  Full theorem passed in two isolated Lean workers.
                </div>
                {ready && (
                  <details>
                    <summary>Verification details</summary>
                    <p>{verified.audit}</p>
                    <p>Mathlib · {verified.mathlib}</p>
                    <p>File SHA-256 · {verified.sha256}</p>
                  </details>
                )}
              </>
            ) : result?.status === 'unverified' ? (
              <>
                <h3>No verified repair</h3>
                <p>{result.reason}</p>
                {ticket && (
                  <div className="ws-fallback">
                    <h3>Optional Codex repair</h3>
                    <p>
                      One ChatGPT call · {writerSeconds} seconds for generation. Tokens are counted
                      after the call, with no hard token cap.
                    </p>
                    {connected ? (
                      <button className="outline" disabled={blocked} onClick={() => ask(true)}>
                        Review writer request
                      </button>
                    ) : (
                      <button onClick={settings}>
                        Check ChatGPT sign-in <ArrowRight />
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : !state.mathlib ? (
              <>
                <h3>Set up Mathlib</h3>
                <p>
                  Start Docker, run <code>npm run mathlib:setup</code> and{' '}
                  <code>npm run mathlib:build</code>, then refresh connections.
                </p>
                <button onClick={settings}>
                  Open settings <ArrowRight />
                </button>
              </>
            ) : (
              <>
                <h3>Check a theorem reference</h3>
                <p>
                  {typeof id !== 'string'
                    ? 'Check your proof in the pinned Mathlib environment. Leaving it blank tries local tactics.'
                    : id === 'add_swap'
                      ? 'The example contains a misspelled theorem name. Try Repair to find a replacement in Mathlib.'
                      : 'This statement is missing a bound on a and b. Try Repair to see why changing a name alone cannot prove it.'}
                </p>
                <p>You’ll see the proposed edit here before you apply it.</p>
              </>
            )}
            {!result && !pending && state.busy && (
              <p>The runner is busy. Wait for the current job to finish.</p>
            )}
            {result && result.elapsedMs > 0 && (
              <small>
                {(result.elapsedMs / 1000).toFixed(1)} s{' '}
                {result.searchUsage ? 'for fresh recheck' : 'elapsed'}
              </small>
            )}
          </div>
          <div className="ws-buttons">
            {undo !== undefined && !proposed && (
              <button disabled={pending} onClick={() => update({ body: undo })}>
                <Undo2 />
                Restore original
              </button>
            )}
            <button
              className="outline"
              disabled={!ready}
              onClick={() => {
                if (ready) {
                  download(describe(id).symbol + '.lean', verified.file)
                  demo.mark('export requested')
                }
              }}
            >
              <Download />
              Export .lean
            </button>
            {!ready && (
              <button
                className="primary"
                disabled={!proposed}
                onClick={() => {
                  if (proposed) {
                    update({ body: verified.proof, undo: body, applied: true, result }, true)
                    demo.mark('applied')
                  }
                }}
              >
                <Check />
                Apply repair
              </button>
            )}
          </div>
        </section>
      </div>
      <div className="panel ws-strip">
        <span>Lean 4.33.1　·　Mathlib</span>
        <button onClick={create}>
          <ArrowRight /> Start a whole-proof run
        </button>
      </div>
      {confirm && ticket && (
        <Modal title="Send one repair to Codex?" close={() => ask(false)}>
          <p>
            Send this theorem, draft and Lean diagnostic to {state.model} through your ChatGPT
            login. No API fallback or automatic retry.
          </p>
          <p>
            One call at medium effort, up to {writerSeconds} seconds plus local verification. Token
            usage is reported afterward and has no hard cap.
          </p>
          <div className="actions">
            <button className="outline" onClick={() => ask(false)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={blocked || !connected}
              onClick={() => run(ticket)}
            >
              Use 1 AI call
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
