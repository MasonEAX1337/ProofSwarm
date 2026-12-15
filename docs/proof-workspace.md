# Proof workspace · v1.1 release candidate

Test a failing Lean tactic block against a fixed theorem in the pinned Mathlib environment. The two public examples are ordinary standalone theorems. They do not confer official Left to Solve credit.

## Run it locally

Use Node 24.6 or newer, Docker, and the [Mathlib installation prerequisites](mathlib.md#run-the-checker). The verifier download is several gigabytes. If this checkout already has the pinned verifier, skip setup and image build.

```sh
npm ci
npm run mathlib:setup
npm run mathlib:build
npm run dev
```

Open [Proof workspace](http://127.0.0.1:3000/#workspace). No Codex login, model keys, benchmark fetch or research archive is needed. **Settings → Refresh connections** rechecks Docker after setup. The first Mathlib import can take several minutes. Progress comes from the local server.

1. Choose **Addition commutes**. The import and theorem statement are read-only. Select **Repair** with the supplied body `exact Nat.add_com a b`.
2. Check the diagnostic on line 4 and the diff. The proposed name is `Nat.add_comm`. The editor still holds the failing proof. Export remains disabled until you select **Apply repair**.
3. Select **Export .lean** and inspect the downloaded `add_swap.lean`. **Verification details** shows the axiom audit, Mathlib revision and file digest. The file includes the fixed type check and `#print axioms`. **Restore original** recovers the submitted text. Editing a verified proof immediately removes its export permission.
4. Choose **Missing hypothesis** and select **Repair**. The goal `a < b + 1` cannot hold for every pair of natural numbers. Take `a = 1` and `b = 0`. The release test proves the negation of this statement in Lean. The app checks the draft and skips retrieval and the writer for this known counterexample. The original stays editable and the result stays unverified. The local route makes zero writer calls.

Try your own plain tactics after `by` in either example. Omit the leading `by`, declarations, placeholders, strings, comments and tabs. Use up to 100 lines and 6,000 characters. The verifier trims outer whitespace and applies the fixed indentation. Already correct drafts get two checks and can be exported directly. Drafts and undo history live in the page until reload. Arbitrary theorems and project imports are outside v1.1.

## What Repair does

- The server accepts an example key and a proof body. It renders the declaration, checks its exact type and inspects Lean’s axiom report. It runs one job at a time alongside the dashboard run controls.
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

The last command uses only the pinned verifier. It checks the real positive case, independently recompiles the export, and requires the negative case to remain unverified. To recheck a file downloaded from the first example, run this from the repository root with the file path supplied below. Only the exact bytes of the bundled repaired example are accepted by this snippet.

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
