# Proof workspace · Local proof repair and search

Open a standalone arithmetic theorem or try the [guided demo](../README.md#first-verified-export) in the pinned Mathlib environment. The two public examples are ordinary standalone theorems. They do not confer official Left to Solve credit.

## Run it locally

Use Node 24.6 or newer, Docker, and the [Mathlib installation prerequisites](mathlib.md#run-the-checker). The verifier download is several gigabytes. If this checkout already has the pinned verifier, skip setup and image build.

```sh
npm ci
npm run mathlib:setup
npm run mathlib:build
npm run doctor
npm run dev
```

Open [Proof workspace](http://127.0.0.1:3000/#workspace). No Codex login, model keys, benchmark fetch or research archive is needed. **Settings → Refresh connections** rechecks Docker after setup. The first Mathlib import can take several minutes. Progress comes from the local server.

1. Choose **Addition commutes**. The import and theorem statement are read-only. Select **Repair** with the supplied body `exact Nat.add_com a b`.
2. Check the diagnostic on line 4 and the diff. The proposed name is `Nat.add_comm`. The editor still holds the failing proof. Export remains disabled until you select **Apply repair**.
3. Select **Export .lean** and inspect the downloaded `add_swap.lean`. **Verification details** shows the axiom audit, Mathlib revision and file digest. The file includes the fixed type check and `#print axioms`. **Restore original** recovers the submitted text. Editing a verified proof immediately removes its export permission.
4. Choose **Missing hypothesis** and select **Repair**. The goal `a < b + 1` cannot hold for every pair of natural numbers. Take `a = 1` and `b = 0`. The release test proves the negation of this statement in Lean. The app checks the draft and skips retrieval and the writer for this known counterexample. The original stays editable and the result stays unverified. The local route makes zero writer calls.

Try your own plain tactics after `by` in either example. Omit the leading `by`, declarations, placeholders, strings, comments and tabs. Use up to 100 lines and 6,000 characters. The verifier trims outer whitespace and applies the fixed indentation. Already correct drafts get two checks and can be exported directly. The workspace saves draft text, the previous body and up to 30 saved revisions per theorem in this browser, scoped to the dashboard origin. It never restores verification badges or writer permissions from browser storage.

## Bring a theorem

Choose **New theorem**, paste one declaration or load a plain `.lean` file, check the preview and open it in the editor. For example, try the following standalone theorem.

```lean
import Mathlib

theorem swap_products (m n : ℕ) : m * n = n * m := by
  exact Nat.mul_com m n
```

Use one declaration line with a simple name, explicit named binders over ℕ, ℤ, ℚ or ℝ and arithmetic or logical expressions using those variables. A hypothesis such as `(h : a ≤ b)` can follow a variable declaration. The only supported import is `Mathlib`. The local parser checks the supported syntax. Lean checks types and whether the goal holds. Omit the proof to try `first | rfl | omega | simp` locally. Whole Lean projects, arbitrary namespaces, definitions and additional imports are outside this workflow.

**Save revision** keeps a checkpoint. **History** compares the current body with any saved checkpoint, restores it, or saves a draft file you can reopen. **Edit as copy** creates a new statement without modifying the old draft. Reloading requires two fresh checks before export. If you open two tabs, reload to pick up drafts saved in the other tab. When an edit conflicts with a newer saved draft, the editor keeps the newer version and saves your changes as a separate copy. Clearing browser data removes local drafts. Use **Save draft file** before changing browsers. You can also load a verified export. The importer accepts only the exact generated goal check and axiom audit lines at the end of the theorem. It discards those lines and regenerates both checks from the statement during verification.

## Budgeted search

Open **Budgeted search** to start from the current theorem. If an earlier record is displayed, select **New search**. Use **Add saved theorem** to include up to 12 drafts in total. Expand a name to review its input. Use the arrows to set the order or remove an entry without deleting the draft. Exact duplicates are rejected.

Start with the local-only setting. With an optional ChatGPT login you can request one repair per theorem, or try alternative proofs using the latest feedback. The server checks all drafts locally in order before reserving any model calls. The whole queue shares one budget. Each new writer call goes to an eligible unsolved draft with the fewest attempts, breaking ties by queue order. A repeated or unusable response retires that draft from the queue. A proposal, incomplete worker, expired allowance or repeated response cannot earn verification. Success odds and expected cost stay unknown.

Choose a wall-clock limit of up to one hour. Model searches require explicit consent and reserve 20,000 tokens before each call. A writer has at most 120 seconds, leaving at least 30 seconds of the allowance for checking at dispatch. The CLI reports actual tokens after a call and can exceed the token limit once. Missing usage, overruns or an interrupted reservation block retries. Results that return after the deadline receive no credit. A pause drains the current step. Paused time and time spent offline count toward the deadline. Reopen **Budgeted search** on the same browser and server to resume manually.

**Export record** downloads the inputs, limits, charges, stop reason, proof bytes, verification receipts and the local ledger digest. It contains private material. **Recheck and review** checks a saved solution again before showing it in the editor. The ledger is in `.data/workspace/allowances.sqlite`. Browser history retains links to the last 20 searches. Deleting a draft does not remove its historical charges or local search records. There is no paid API fallback.

For a zero-call trial, open `theorem same_number (n : ℕ) : n = n` without a proof. Add the unedited **add_swap** and **missing_bound** examples. Leave the local strategy selected and allow time for Mathlib to load. Expect two verified entries. The queue ends **Exhausted** because the false statement remains open. Its failure does not erase the two proofs. Each result lists its own costs. Closing a recheck lets the worker finish in the background without replacing your current edits.

### Audit a search record

After a search finishes, choose **Export record**. From the same checkout that ran it, pass the downloaded file to the audit command.

```sh
npm run search:audit -- "$HOME/Downloads/search-<id>.json"
```

Replace `<id>` with the identifier in the filename. The tool compares the entire record with the local ledger, including the ordered inputs, call and token charges, deadlines and final proof bytes. It then verifies every successful entry again in two fresh workers and lists the checked theorem names. An empty list means no proofs were verified. This uses no model calls. Modified records, unfinished searches, changed environments and missing ledgers fail the comparison. Keep the ledger and JSON private. The ledger is a local consistency check. It cannot establish authenticity if someone can replace both copies.

## Guided demo

[Watch the public recording](demo/proofswarm-demo.webm) or [download the example](demo/rectangle_area.lean). Run `npm run demo:check` to verify the exact public artifact. **Save timing** contains elapsed milliseconds from opening the guide to the first export request and any setup or check failures. The last guide session stays under `proofswarm.demo.1` in local browser storage. No source text or analytics are sent to a service.

## What Repair does

- The server validates the pinned declaration or bundled example key and the proof body. It renders the declaration, checks its exact type and inspects Lean’s axiom report. It runs one job at a time alongside the dashboard run controls.
- Local matching requires a single unknown reference containing a dot or underscore at the reported position. The shared [lookup](../server/workspace/references.ts) ranks theorem names from the pinned import, checks signatures, and passes up to eight names to the [matcher](../server/workspace/matcher.ts). Only the public name inventory is cached. The diagnostic probe can suggest an identifier or a restricted application using local assumptions.
- A probe cannot verify anything. The [ordinary checks](../server/workspace/check.ts) run the same complete source in two fresh, network-disabled Docker workers. Both must pass and agree on the axiom audit. Allowed axioms are `propext`, `Classical.choice` and `Quot.sound`. Errors, incomplete matches, malformed output and worker faults never unlock export.
- **Start a whole-proof run** opens the existing New run dialog on the catalog. Select the intended target and budget there. Official problems still use the [official checker](mathlib.md). The workspace does not turn a custom draft into an official submission.

## Optional writer

For a solvable example, replace the body of **Addition commutes** with `rfl` and run **Repair**. When a local check produces a usable failure, **Review writer request** offers one explicit **Use 1 AI call** action. This sends the pinned theorem, draft and diagnostic through the [ChatGPT-authenticated Codex CLI](../README.md#optional-codex-execution). A server-issued ticket expires after 15 minutes and is consumed before dispatch. The writer gets one medium-effort invocation with a 120-second generation timeout. Local checks take additional time. Token usage is reported after the call. There is no hard token cap, automatic retry or API fallback. An interrupted request may consume allowance. An unmetered reply cannot produce a verified export. The same two full checks and manual acceptance apply.

## Repeat the acceptance test

```sh
npm run build
npm test
npm run workspace:check
```

The last command uses only the pinned verifier. It checks the real positive case, independently recompiles the export, requires the negative case to remain unverified, reopens an exported custom theorem and replays a mixed queue. To recheck a file downloaded from the first example, run this from the repository root with the file path supplied below. Only the exact bytes of the bundled repaired example are accepted by this snippet.

```sh
node --input-type=module - "$HOME/Downloads/add_swap.lean" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { render, inspect } from './server/workspace/check.ts'
import { contestWorker } from './server/mathlib.ts'
const file = readFileSync(process.argv[2], 'utf8')
assert.equal(file, render('add_swap', 'exact Nat.add_comm a b'))
const result = inspect('add_swap', file, await contestWorker(file, 240000))
assert(result.ok)
console.log(result.audit)
JS
```
