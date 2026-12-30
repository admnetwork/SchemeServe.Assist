---
cardLabel: S5
type: Guide
title: "Plan: Slice 5, ingestion end-to-end tests"
description: Ordered tasks with acceptance criteria for the ingestion e2e tests. A walking skeleton that reaches the transcript snapshot first, then the decision signature, the recorder, the live tier, the replay tier, the real corpus, and the synthetic layout entries.
tags: [plan, slice-5, ingestion, testing, playwright, e2e]
timestamp: 2026-12-02T00:00:00Z
---

# Plan: Slice 5, ingestion end-to-end tests

Status: approved by Nic, 2026-12-02.
Spec: [Slice 5, ingestion end-to-end tests](slice-5-ingestion-e2e-tests.md), card Sch-9530. The plan of record is this file. `/build` reads it directly.
The task numbers continue after Task 25 of the [quote request input plan](../done/slice-5-quote-request-input-plan.md), so the card labels do not overlap.

All commands run in `ss-assist-app/`. Each task ends with `pnpm test` and `pnpm build` passing. From Task 26, each task also ends with `pnpm e2e` passing.

## Overview

Playwright drives the real UI in Chromium against a local e2e Worker. Strict mocks answer every SchemeServe call. The e2e Worker replaces `env.AI` with a binding that records live replies or replays recorded replies. The replay tier checks the PDF transcript and the decision signature against approved snapshots. The live tier runs one entry N times against Workers AI and fails on any change in the signature.

## Architecture decisions

- **Replace the binding, not the adapter.** `src/worker/model.ts` and `decision.ts` call `env.AI.run`. `e2e/worker.ts` calls the real `fetch` of `src/worker/index.ts` with `env.AI` replaced. The adapter, its effort rules, and its reply checks run as in production. Production code does not change.
- **Local `wrangler dev`, not `--remote`.** A remote Worker cannot reach the recorder on localhost. Local `wrangler dev` with the keychain token reaches Workers AI, as `pnpm dev` does (`scripts/dev-env.mjs`). The live tier reuses that token lookup. The replay tier needs no token.
- **Local dev mode for access.** On loopback with `DEPLOYMENT_ENV` `dev`, the Worker skips the access check (`isLocalDev`, `src/worker/access.ts:33`). The tests sign in with the tool's own login. A mock answers the token request with a fake token, as `fakeAccessToken` in `test/fake-fetch.ts` builds one. No real token exists in a test.
- **The signature comes from the copy of the review.** The test clicks "Copy the review as text" and reads the clipboard. The clipboard permission is granted, as in the Mono config. `e2e/helpers/signature.ts` parses that text (`src/ui/ingest/review-text.ts` writes it). It needs no hook in production code. A change to `review-text.ts` must keep the parser test green.
- **Serve the built UI from the e2e Worker.** `pnpm e2e` builds the UI into `e2e/.dist`, and `e2e/wrangler.toml` serves it as `ASSETS`. So `pnpm e2e` never writes `dist/`, which `pnpm dev` serves (Nic, 2026-12-02). Git ignores `e2e/.dist`. Vite does not run in the tests.
- **A synthetic scheme from builders.** The synthetic corpus uses question sets that `test/question-set-builder.ts` and `test/property-owners-set.ts` build, written out as mock JSON. The E3 question set is in `inputs/`, so the synthetic corpus does not use it.
- **One recorder for record and replay.** `e2e/recorder/` is a small Node HTTP server on 127.0.0.1 that the Playwright global setup starts. In record mode it writes each call to the run folder. In replay mode it serves the entry's `recordings/`. It answers only on loopback.

## Dependency graph

```
Task 26 harness, e2e Worker, first entry to the transcript snapshot
   └── Task 27 decision signature (pure, vitest)
          └── Task 35 complete review copy
          └── Task 28 recorder and the record and replay binding
                 └── Task 29 live tier on the first synthetic entry, baseline command
                        └── Task 30 replay tier: signature and stale recording
                               ├── Task 31 capture, and the two real entries
                               ├── Task 32 synthetic entries for the text layouts
                               │      └── Task 33 synthetic entry for the vision fallback
                               └── Task 34 docs
```

Tasks 31, 32, and 34 can run in any order after Task 30.

## Task list

### Phase 1: Walking skeleton

#### Task 26: Harness, e2e Worker, and the first transcript snapshot

Status: done. Commits `42ebdd63` (RED), `3cde7110`, `ecf7745a`, review round `dd9f11f8`, Node guard `319fd79e` (RED), `664dea5c`, `8391f9c2` (RED), `2a7393c5`, `919bbeb8`. Review: approved after three rounds. Deviations: the transcript comes from the `extract-facts` request body (Nic, 2026-12-02); `pnpm e2e` builds into `e2e/.dist`; `@types/node` 22.20.5 is a dev dependency, and `src/node-free.test.ts` refuses Node APIs in `src/`, because vite's declarations bring the Node types into the `src/` program (Nic, 2026-12-02); each corpus entry is its own project `chromium-<entry-id>`; the vitest include for `e2e/` landed here. Open: review O8, a cast of `globalThis` such as `(globalThis as any).process` passes the Node guard.

**Description:** Add `e2e/playwright.config.ts` with a `setup` project and a `chromium` project, `e2e/wrangler.toml` (local only, no route, `DEPLOYMENT_ENV` `dev`, `ASSETS` from `dist/`), and `e2e/worker.ts`. In this task, the `env.AI` binding of the e2e Worker refuses each call with `no-recording`. Add the strict mock router in `e2e/helpers/mocks.ts`. It reads `mocks/*.json` in the Mono shape `{ openapi: { route, method }, data }` and aborts each SchemeServe request that matches no mock. A failed test lists the URL. Add the Mono page object layout for the sign-in panel and the drop zone (`components/`, `actions/`, `tasks/`). Add the first synthetic entry `e2e/corpus/presentation/`: the PDF from `presentationPdf()` in `test/pdf-fixture.ts`, a synthetic question set, and the mocks that the ingestion start reads. Find that list of reads from `src/client/` and the ingestion start in `src/ui/ingest/useIngest.ts`. `e2e/tests/ingest/replay.spec.ts` signs in, drops the PDF, captures the browser's `extract-facts` request to `/apps/assist/api/act`, and asserts its `submission` against `transcript.txt`. That body is the exact text that the model gets. The UI shows the submission only after the review opens, and the review needs a model reply (Nic, 2026-12-02). Add `pnpm e2e` and `pnpm e2e:transcript <entry-id>`. Add `e2e/` to the excludes of `scripts/copy-files.sh`. Add `e2e/test-results/` and `e2e/playwright-report/` to `.gitignore`. Install Chromium with `npx playwright install chromium`.

**Acceptance criteria:**
- [ ] `pnpm e2e` passes offline from a clean build, and the run makes no request outside loopback.
- [ ] A change to one character of `transcript.txt` fails the test with a diff.
- [ ] A SchemeServe request with no mock fails the test and names the URL.
- [ ] `scripts/copy-files.test.mjs` proves that the copy leaves out `e2e/`.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic runs `pnpm e2e` and opens the HTML report. Spec success criterion 1 for one entry.
**Dependencies:** None.
**Files likely touched:** `e2e/playwright.config.ts`, `e2e/wrangler.toml`, `e2e/worker.ts`, `e2e/helpers/mocks.ts`, `e2e/components/ingest/*`, `e2e/tests/ingest/replay.spec.ts`, `e2e/corpus/presentation/*`, `package.json`, `scripts/copy-files.sh`.
**Estimated scope:** Large. If the page objects and the mocks need more than one session, split the mock router into its own task first.

#### Task 27: The decision signature

Status: done. Commits `90b8600f` (RED), `a0ee2787`, review round `30cd2f67`, `1dc4e074` (RED), `cbc2efb5`, and after the rebase on main `b49bc13b` (the Conversion decision and the repaired texts of Tasks 9l and 9ag). Review: approved after four rounds. Open: review O9, whether a change of the repaired-text count alone must fail the live tier (Task 29); N10, a second extract call would count the repairs twice. Deviations: the signature also holds the items that code or the platform writes (spec decision 9); a parse error gives the line number and the expected line kind, never the line (spec decision 8); a fact with an issue that is marked and has model text is refused, because the text copy cannot tell the mark from the model's text. Task 35 replaces the text parser with a JSON block.

**Description:** `e2e/helpers/signature.ts` gives `signatureOf(reviewText)` and `diffSignatures(a, b)`. The signature holds the items of the spec, in a stable sort: each decision with its kind, question name, value, and value source; each body answer; the pages not read with the reason; the pages the vision model read; and the drop counts by reason. It leaves out the decision numbers, the durations, the Clef score, and free text that the model writes. Vitest tests it with text that `reviewText` builds from `src/domain/ingest/sample-review.ts` and the fixtures of `src/ui/ingest/review-text.test.ts`. The `include` list of `vitest.config.ts` already has `e2e/**/*.test.ts`, from Task 26.

**Acceptance criteria:**
- [ ] Two review texts that differ only in decision numbers, order, durations, Clef scores, or conversions give equal signatures.
- [ ] A change of one decision value, one value source, or one decision kind gives a diff that names that decision by its question name.
- [ ] The parser refuses a text that it cannot read, with the line number. It never skips a line in silence.

**Verification:** `pnpm test`, `pnpm build`.
**Dependencies:** Task 26 (the `e2e/` folder and the vitest include).
**Files likely touched:** `e2e/helpers/signature.ts`, `e2e/helpers/signature.test.ts`.
**Estimated scope:** Small.

#### Task 35: A complete review copy for the signature (runs after Task 27, before Task 29)

Status: done. Commits `5235f0f5` (RED), `8f38a513`, `3363167c`, `7b249d92`, review round `2ec2c632` (RED), `a59aedc9`, `d074af76`. Review: approved; a probe of 20,000 random inputs showed the quote body byte for byte equal to `main` for new business, adjustment, and renewal. Deviations: the section is "Body of the check", and for an adjustment or a renewal one line says that the write sends only the changes (review O4); `useIngest` computes the body with its sources once, through `sourcedAnswers`, and the copy and the quote body share it; the drops by reason are `worker-check` and `browser-check`, and merged copies are their own signature item; notes are in `model.notes`, because a note can hold model text; the data block is version 1. Open: N1, the block reads only the first extract call (same as N10 of Task 27). Manual check by Nic still open: copy the review of a real run and check the new sections.

**Description:** Nic decided on 2026-12-02 to close the gaps that Task 27 found in "Copy the review as text" with a production change to `src/ui/ingest/review-text.ts`. The copy gets: the kind on each Done line; a "Body" section with every answer that goes to the quote body, with its question name or cell, its value, and its source (mapped fact, decided fact, default, or case); the file and the checked state of each page that the vision model read; and the count of dropped quotes, by reason, beside the extract counts. The copy also folds white space in each excerpt, quote, note, platform message, conversion, and model question, as the dropped-fact line does with `short()`. A quote that crosses a line break in the PDF then stays on one line of the copy (review R2 of Task 27). Nic decided on 2026-12-02 that the copy also gets a data block: after the text for people, the copy appends one JSON block with the same review data, with kinds, names, values, sources, states, the body, the pages, and the drops. Model text sits in its own JSON fields. `e2e/helpers/signature.ts` then reads the JSON block, not the text, and the text parser of Task 27 goes. This closes the parser limits that the Task 27 review left open: a label that holds `: <accepted name> = ` (O6), a marked fact with model text (O7), a model value that holds ` State: <state>. Reason: ` (O8), and a malformed mapped line that ends with the right Done value (N9). The body answers of the signature come from the body data, not from the "Mapped facts" rows. The copy keeps its rule: it holds case data, so it goes only to the clipboard on the person's click.

**Acceptance criteria:**
- [ ] `review-text.test.ts` covers each new line, and the copy of the sample review shows each one.
- [ ] The signature holds the kind of a closed decision, the full body, the vision file and checked state, and the dropped quote counts. A change of each one gives a diff that names it.
- [ ] A test proves that the "Body" section lists the same answers as the body that the quote request sends.
- [ ] A fact quote across a line break gives one line in the copy, and the signature parses it.
- [ ] The JSON block parses with `JSON.parse`, holds the same items as the text, and no model text can change a code field of the signature.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic copies the review of a real run and checks the new sections.
**Dependencies:** Task 27.
**Files likely touched:** `src/ui/ingest/review-text.ts`, `src/ui/ingest/review-text.test.ts`, `src/ui/ingest/FactsReview.tsx`, `e2e/helpers/signature.ts`, `e2e/helpers/signature.test.ts`.
**Estimated scope:** Medium.

### Checkpoint: after Tasks 26 and 27

- [ ] `pnpm test`, `pnpm build`, and `pnpm e2e` pass.
- [ ] Nic runs the skeleton and agrees with the page object layout before more specs use it.

Status: passed. Nic ran the skeleton and agreed with the page object layout on 2026-12-02.

### Phase 2: Record, live, and replay

#### Task 28: The recorder and the record and replay binding

Status: done. Commits `1ac93b56` (RED), `7505211e` (RED), `50430eb2`, `ca216ac1`, review round `ab38458a` (RED), `31483fff`. Review: approved; a real replay through `wrangler dev` named the changed transcript in `/misses`. Deviations: the key reads the call kind from the request (schema name, Clef model, or an image part); a map unit's key holds its page ids; read-page has no unit; the recorder also refuses an Origin header and a Host other than `127.0.0.1:<port>`, and has `GET /misses` and `POST /reset`; a duplicate key gets a sequence number; at load the recorder checks only the stored hash. Notes for Tasks 29 and 30 are under those tasks.

**Description:** `e2e/recorder/` gives a loopback HTTP server with two modes. `e2e/worker.ts` gives an `env.AI` binding for each mode. Each call has a key: the call kind, the unit or the page, and a SHA-256 hash of the request (model, messages, schema, effort). The record binding calls the real `env.AI`, then posts the request, the key, and the raw reply to the recorder. The replay binding asks the recorder for the key. When no recording has the key, the reply names which part changed: the system prompt, the transcript, or the curated context. The replay binding then gives an error that the test reports as "stale recording". It never calls the real `env.AI`. Vitest tests the key, the hash, the stale-part report, and the recorder, with `FakeAi` from `test/fake-ai.ts`.

**Acceptance criteria:**
- [ ] The same request gives the same key in two runs. A change to the effort, the schema, or one character of a message changes the hash.
- [ ] The stale-part report names the system prompt, the transcript, or the context, with tests for each.
- [ ] The recorder refuses a request that does not come from loopback, and writes no header to disk.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`.
**Dependencies:** Task 26.
**Files likely touched:** `e2e/recorder/server.ts`, `e2e/recorder/key.ts`, `e2e/worker.ts`, `e2e/global-setup.ts`, tests.
**Estimated scope:** Medium.

#### Task 29: Live tier on the first synthetic entry

**Description:** `e2e/tests/ingest/live.spec.ts` runs one entry N times in sequence, with the record binding and the keychain token from `scripts/dev-env.mjs`. Each run writes its recordings and its signature to `inputs/e2e-runs/<date>/<entry-id>/run-<n>/`. The test asserts that each signature is equal to `baseline.json`. On a failure, the report shows the diff for each failed run, and the first key whose reply differs between two runs. Add `pnpm e2e:live <entry-id>` and `pnpm e2e:baseline <entry-id> --from <run-folder>`. The `chromium` project of `pnpm e2e` leaves out `live.spec.ts`. The agent runs the first live run on `presentation` and Nic approves its baseline.

**Acceptance criteria:**
- [ ] `pnpm e2e:live presentation` completes 3 runs and writes 3 run folders.
- [ ] With a baseline that differs in one decision, the report names that decision and the first differing model call by its key.
- [ ] With no keychain token, `pnpm e2e:live` stops before it starts a browser and says why.
- [ ] `pnpm e2e` never makes a live model call.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: the agent runs `pnpm e2e:live presentation` once, at low load, and Nic approves `e2e/corpus/presentation/baseline.json`.
Notes from the Task 28 review: do not add `[ai]` to `e2e/wrangler.toml`, because a remote AI binding can need credentials and a network session at start and break the offline `pnpm e2e`. Give the live tier its own config, for example `e2e/wrangler.live.toml`, chosen only when `ASSIST_E2E_AI_MODE=record` (review O2). A failed real model call records nothing, so a run with a failed call must not become the recordings (review O4).
Known limits from the Task 29 review:
- The baseline holds the signature only, not recordings. When all runs agree with each other but differ from the baseline, the report names the decision, but it cannot name a model call. It names the first differing call only between two runs (review O4).
- The `presentation` entry mocks `POST /quote/{requestId}:validate-all` with a fixed `Valid` reply. So the live tier does not cover an `Invalid` reply, which can add decisions and late choose-option calls (review O8). An entry that needs that path gets its own mock.
- A model call of an earlier run that reaches the recorder only after the next run's reset counts in the next run. The window is a few milliseconds, the counts stay balanced, and the signature does not change. At most one extra recording file lands in the next run folder (re-review nit 1).
Result of the first live runs on `presentation` (2026-12-02): runs 4 to 6 were complete and gave 3 different signatures. Run 6 changed the Turnover decision from a conversion to a required answer. All 3 runs differed in the issues, the unused facts, and the worker-check drop count (2, 0, 4). The body and the mapped answers were equal. Nic kept the exact match of decision 4: the live tier measures drift and shows the diff of each run, and the replay tier is the stable gate.

Status: done. Commits `797968fa` (RED), `a1b653ca`, `e7422c63`, review round `a6ff6305` (RED), `f2cc2108`, live-run fixes `2568fc3f` (RED), `e61893ec`, `865efabf`, clock `25785df5` (RED), `c8c93f76`, `57adf5e6` (RED), `20e174f6`, baseline `c51ab1a2`, corpus test `53133e7b`. Review: approved after three rounds. The agent ran 9 live runs on 2026-12-02: runs 1 to 3 found a failed extract-facts call and a missing client search mock, runs 4 to 6 found the run date in the body, and runs 7 to 9 were complete on the fixed clock. Nic approved run 7 as the baseline. Deviations: `presentation` mocks `validate-all` (Valid) and the client search (no client); the browser runs on the fixed clock of the entry (`entry.json` `clock`) in UTC; the recorder has `/status`, `/attempt` and `/failed`, and a generation for each run; the error text of a failed call is cleaned of credentials and kept in `run.json`.

**Dependencies:** Tasks 35 and 28.
**Files likely touched:** `e2e/tests/ingest/live.spec.ts`, `e2e/tasks/ingest/runIngestion.ts`, `e2e/helpers/report.ts`, `e2e/scripts/baseline.mjs`, `package.json`, `e2e/playwright.config.ts`.
**Estimated scope:** Medium.

#### Task 30: Replay tier: signature and stale recording

Status: done on `feat/slice-5-e2e-replay`, not merged. Nic approved run 1 of 2026-12-30 as the new baseline of `presentation`. `entry.json` names its known problem: the quote check drops three facts of claim 2.

Result of the live runs of 2026-12-30 (4 runs):
- The recordings were stale only because `main` streams each model call. The old replies in the streamed form gave the old baseline, so no code change altered the result of this entry.
- Runs 1, 2, and 4 were complete and gave 3 different signatures. The body was equal in all of them.
- In run 2, the quote check dropped the Turnover fact, and Turnover became a required question. Runs 1 and 4 kept it.
- Run 3 was incomplete. The record binding held each reply until its end, and the adapter stops a call that is silent for 120 s. The binding now gives each chunk at once.

Deviations: a cut stream counts as a failed call. The live report compares each later run with the first run, also when the recordings are stale. The replay test fails on a recording that no call used. `pnpm e2e:transcript` writes nothing while a recording of a page read is stale. Review: approved after the fixes.

**Description:** Add `pnpm e2e:live <entry-id> --update-recordings`. It copies the recordings of the first run whose signature matches the baseline into the entry's `recordings/`. It copies nothing when no run matches. `replay.spec.ts` runs each entry with the replay binding and asserts the transcript, then the signature, then that every SchemeServe call matched a mock. The `presentation` entry gets its recordings from the run that Nic approved in Task 29.

**Acceptance criteria:**
- [x] `pnpm e2e` passes on `presentation` offline, in seconds, and gives the same result in 5 runs in a row.
- [x] A change to one rule of the extract-facts prompt fails the replay test with "stale recording" and names the system prompt (spec success criterion 3).
- [x] A change in `src/domain/ingest/pdf-layout.ts` that alters the transcript fails the transcript assertion first (spec success criterion 2).
- [x] `--update-recordings` with no matching run changes no file.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic makes a small prompt change on a branch and sees the stale recording report.
Notes from the Task 28 review: the model adapter turns each error into a fixed message, so the replay test reads the stale report from the recorder's `GET /misses`, in an `afterEach`. Call `POST /reset` in a `beforeEach`, so that 5 runs in a row, or two entries that share a key, do not get "asked for reply 2". Give the recorder one entry's recordings folder for each test, or keep the replies of each folder apart (review O3).

**Dependencies:** Task 29.
**Files likely touched:** `e2e/tests/ingest/replay.spec.ts`, `e2e/scripts/update-recordings.mjs`, `e2e/corpus/presentation/recordings/*`, `package.json`.
**Estimated scope:** Medium.

### Checkpoint: after Tasks 28 to 30

- [ ] `pnpm test`, `pnpm build`, and `pnpm e2e` pass.
- [ ] The full loop works on one entry: live run, baseline approval, recording update, replay.
- [ ] Nic reviews before the corpus grows.

### Phase 3: Corpus

#### Task 31: Capture, and the two real entries

Status: the tool part is done on `feat/slice-5-e2e-capture`, not merged. Open: the capture and the live runs of both cases, the baselines, the report on the four problems, and `docs/model-results.md`. Each command on a real entry needs `ASSIST_E2E_CORPUS=real`.

**Description:** Add `pnpm e2e:capture <entry-id> --env <dev|labs|beta>`. It opens a headed browser on the UI that `pnpm dev` serves. Nic signs in and runs the ingestion. The capture saves each SchemeServe GET reply to `inputs/e2e-corpus/<entry-id>/mocks/` in the Mono shape, aborts each write request, and writes no token, no cookie, and no header. It refuses `live`. The corpus loader reads `inputs/e2e-corpus/` when `ASSIST_E2E_CORPUS` includes `real`. Nic captures case 16837811 and case 16846058. The agent then runs the live tier on each (decision 5 of the spec), and Nic approves each baseline.

**Acceptance criteria:**
- [ ] Vitest tests that the capture filter keeps GET replies only, aborts writes, and removes every header.
- [ ] With `ASSIST_E2E_CORPUS=synthetic,real`, `pnpm e2e` runs the real entries. Without it, `pnpm e2e` does not read `inputs/`.
- [ ] `git status` shows no file from `inputs/` after a capture and a run.
- [ ] The live report of case 16837811 covers the four problems in "Findings of 2026-12-30" of the spec. For each one, it says in how many of the N runs the problem occurred.
- [ ] The live tier result of case 16837811 is recorded in `docs/model-results.md` as counts and decision kinds only, with no client data (spec success criteria 4 and 5).

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic runs the capture on both cases, then reviews both baselines.
Note from the Task 29 review: the error text of a failed model call is cleaned of credentials, not of case data. It reaches the `expect` message, so it lands in `e2e/test-results/` and `e2e/playwright-report/`. Those folders are gitignored, but they are outside `inputs/`. Before a real entry runs, keep the error texts in `run.json` only, and print only a count in the `expect` message. Do the same for traces of a failed run.
**Dependencies:** Task 30.
**Files likely touched:** `e2e/scripts/capture.mjs`, `e2e/helpers/capture-filter.ts`, `e2e/helpers/corpus.ts`, `package.json`, `docs/model-results.md`.
**Estimated scope:** Medium.

#### Task 32: Synthetic entries for the text layouts

**Description:** Add one synthetic entry for each layout kind that the transcript rules of slice 5 name and that the text layer reads: a Yes and No column table of tick boxes, a wrapped label with a box at the midpoint (Task 9m), PDF form fields (Task 18d), a claims table with wrapped cells, and an "of which" sub-limit. Each PDF comes from `pdfOf` in `test/pdf-fixture.ts` with made-up values only. When a builder exists in `test/pdf-fixture.ts`, reuse it. Each entry gets a live run, a baseline that Nic approves, and its recordings.

**Acceptance criteria:**
- [ ] `pnpm e2e` passes on each new entry offline.
- [ ] One entry has a wrapped label with the boxes in the middle, on a declaration. It fails when the quote check drops that fact.
- [ ] One entry has a statement in the negative with a tick for "No". Its baseline states if the answer needs a person.
- [ ] One entry has a scheme default that does not agree with a fact of the submission. Its baseline states which one goes in the body.
- [ ] `e2e/corpus/README.md` lists each entry with its layout kind and the slice 5 task that the layout comes from.
- [ ] No value in an entry comes from a file in `inputs/`.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic approves each baseline.
**Dependencies:** Task 30.
**Files likely touched:** `e2e/corpus/<entry-id>/*` for each entry, `e2e/corpus/README.md`, `test/pdf-fixture.ts`.
**Estimated scope:** Medium. If the builders need more than small additions, split the entries into two tasks.

#### Task 33: Synthetic entry for the vision fallback

**Description:** Add one entry with a page that the text layer does not read, so the read-page call goes to the vision model. The key of a read-page call holds the page number and the hash of the page image. The signature holds "Read from an image" and the "checked" or "not checked" state of that page.

**Acceptance criteria:**
- [ ] The replay test of this entry replays the read-page call and passes offline.
- [ ] A change to the page render that changes the image fails the test with "stale recording" and names the page.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`. Manual: Nic approves the baseline.
Note from the Task 29 review: a read-page call has no time limit since 2026-12-24. A reply that arrives after the person went on without the page is recorded, but the UI leaves that page not read. Replay gives the reply at once, so replay differs from the live run. Before this task, decide if the run verdict counts a late page or a failed unit as incomplete (review O7).
**Dependencies:** Task 32.
**Files likely touched:** `e2e/corpus/<entry-id>/*`, `e2e/recorder/key.ts`, `test/pdf-fixture.ts`.
**Estimated scope:** Small.

#### Task 34: Docs

**Description:** Add an "End-to-end tests" section to `docs/testing-patterns.md`: the two tiers, the corpus layout, the commands, when to run the live tier, and how a baseline update works. Add the `pnpm e2e` commands to the Common Commands of `CLAUDE.md` and to `ss-assist-app/README.md`. Add the page to `docs/index.md` when the section changes its scope. Move the spec and this plan to `docs/specs/done/` when Nic accepts the slice.

**Acceptance criteria:**
- [ ] A developer can add a synthetic entry from the docs alone.
- [ ] `/harness-audit` reports no new drift.

**Verification:** `pnpm test`, `pnpm build`, `pnpm e2e`.
**Dependencies:** Task 30.
**Files likely touched:** `docs/testing-patterns.md`, `CLAUDE.md`, `ss-assist-app/README.md`, `docs/index.md`.
**Estimated scope:** Small.

### Checkpoint: complete

- [ ] All spec success criteria are met.
- [ ] Nic accepts the slice in the UI and in the Playwright report.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The clipboard read is not reliable in headless Chromium. | Medium | Grant `clipboard-read`, as the Mono config does. If it still fails, ask Nic for a test id on a hidden copy of the text (spec boundary: ask first). |
| The review copy changes its wording often. | Medium | The parser fails loudly on a line that it cannot read. A change to `review-text.ts` updates the parser test in the same commit. |
| A prompt change makes every recording stale at once. | Medium | This is the intended signal. The live tier runs only on the affected entries, at low load, one at a time. |
| The live tier shows variance on most runs. | High | That is the measurement that the spec asks for. A later spec tests a seed or temperature 0 (decision 6). |
| A local `wrangler dev` cannot reach the AI binding with the e2e config. | Medium | Task 26 uses replay only. Task 29 proves the live binding first. Fall back to the `pnpm dev` config with a different entry point if needed. |
| The real corpus leaks into a commit. | High | `inputs/*` is in `.gitignore`. Task 31 checks `git status` after a capture and a run. |

## Open questions

None.
