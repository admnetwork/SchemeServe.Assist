---
type: Guide
title: "Spec: Slice 5, ingestion end-to-end tests"
description: Playwright tests for submission ingestion. A replay tier gives the same result on every run and catches regressions across PDF layouts. A live tier runs the real model N times on one submission and fails on any change in the decisions.
tags: [spec, slice-5, ingestion, testing, playwright, e2e]
timestamp: 2026-12-02T00:00:00Z
---

# Spec: Slice 5, ingestion end-to-end tests

Status: approved by Nic, 2026-12-02.
Source: Nic's request of 2026-12-01 in session. Ingestion gave useful results on case 16837811 and case 16846058. One repeat run gave a different decision, probably the ERN exception decision. The run was not recorded.
Depends on: [Slice 5](slice-5-ingestion-and-quotes.md). It uses the drop, the PDF transcript, extract-facts, map-submission, Clef, the facts review, and the copy of the review.

## Objective

Two problems need a guard:

1. **Consistency.** The same submission and the same scheme must give the same decisions. Today a person sees a change only by chance, and nobody records it.
2. **Regression.** A change for a new PDF layout must not break a layout that already works. Today nothing runs the whole path from the PDF to the decisions on each layout.

The user of these tests is the developer of Assist, a person or an agent. Nic reviews each baseline.

Decisions of Nic, 2026-12-01:

1. Two tiers: a replay tier and a live tier.
2. Two corpora: a committed synthetic corpus, and a local corpus of real submissions in `inputs/`.
3. The code lives in `ss-assist-app/e2e/`, with the structure and conventions of the Mono Playwright harness. `copy:workers` leaves it out.
4. In the live tier, "the same answer" is an exact match of the decision signature. Any difference fails the run and shows a diff.

## The two tiers

| Item | Replay tier | Live tier |
|---|---|---|
| Purpose | Catch regressions | Measure consistency |
| Browser and UI | Real (Chromium, Vite build) | Real (Chromium, Vite build) |
| Worker | Real, local, with the e2e config | Real, local, with the e2e config and the keychain token, as `pnpm dev` uses |
| SchemeServe | Strict mocks from the corpus | Strict mocks from the corpus |
| `env.AI` | Recorded replies | Workers AI |
| Same result each run | Yes | No. The test measures the difference. |
| Time for one submission | Seconds | Minutes |
| When it runs | Before each merge of a change to ingestion | On demand, and before a recording update |
| Who runs it | Anyone, offline | An agent or Nic, one run at a time, at low load |

Both tiers use mocks for SchemeServe. Thus a difference in the live tier comes from the model, not from a change to the scheme on an environment. No test sends a request to SchemeServe, and no test clicks Confirm against a real API.

## The corpus

Each corpus entry is one submission on one scheme. Both corpora use the same layout:

```
<corpus>/<entry-id>/
  entry.json          # name, layout kinds, scheme id, quote type, start mode, N for the live tier
  submission.pdf      # or a builder module in the synthetic corpus
  mocks/*.json        # SchemeServe GET replies, Mono shape: { openapi: { route, method }, data }
  transcript.txt      # the snapshot of the PDF transcript
  baseline.json       # the decision signature that Nic approved
  recordings/*.json   # one file for each model call: key, request hash, raw reply
```

- **Synthetic corpus.** `ss-assist-app/e2e/corpus/`. It is committed. Each PDF comes from a builder in code, as `test/pdf-fixture.ts` does today. The builder holds made-up values only. Add one entry for each layout kind that Assist reads, for example tick box tables, wrapped labels with a box at the midpoint, form fields, claims tables, and a page that goes to the vision fallback.
- **Real corpus.** `inputs/e2e-corpus/`. Git ignores it. The first entries are case 16837811 and case 16846058. The tests run on it only when `ASSIST_E2E_CORPUS` includes `real`. Its baselines and recordings hold client data, so they stay in `inputs/`.
- A new layout that a real submission shows gets a synthetic entry too, with every identifying feature removed. The synthetic entry is the guard that every developer runs.

## The decision signature

The test compares a signature, not the screen. Code builds it from the facts review after the run, in this order:

1. Each decision: the kind (for example Answers, Required, Invalid, misfit, gate, conflict, Of which), the question name, the preselected value, and the source of that value (code, Clef, convention, or none).
2. Each answer that code put in the body: the question name or cell, and the value.
3. The pages not read, with the reason, and each page that the vision model read.
4. The count of dropped facts and dropped quotes, by reason.

Code sorts each list by a stable key, such as the question name and then the fact quote. The decision numbers (D1, D2) and the durations are not in the signature, because they can change with no change in meaning. Free text that the model writes, such as a conversion or a question to the person, is not in the signature either. A Clef option is in the signature, with the mark that it is preselected, but the score is not. The copy of the review is the source of the text, so the signature follows what the person sees.

## Recording and replay

The model calls go through one adapter (CLAUDE.md, model rules), and the adapter calls `env.AI.run`. The e2e Worker replaces `env.AI` with a binding that records or replays. The adapter and its reply checks run as in production. Production code does not change.

1. **Key.** Each call has a key: the call kind (extract-facts, map-submission, choose-option, read-page), the unit or the page, and a hash of the request (model, messages, schema, effort).
2. **Record.** In the live tier, the e2e Worker sends each request and raw reply to a recorder on localhost that the Playwright global setup starts. The recorder writes the run folder. A Worker cannot write files.
3. **Replay.** In the replay tier, the e2e binding gets the reply for each key from the same local server. It returns the raw reply to the adapter, so the Worker's own reply checks run as in production.
4. **Stale recording.** When the hash of a request does not match the recording, the replay test fails. The message says which part changed: the system prompt, the transcript, or the curated context. The test never falls back to the model.
5. **Update.** A recording update comes only from a live run whose signature matches the baseline. `pnpm e2e:live --update-recordings` copies the recordings of the first matching run. A run that does not match updates nothing.

When a change alters a prompt or a transcript on purpose, the developer runs the live tier on each affected entry. Nic then approves the new baseline, or the change goes back.

## Capture of a real entry

The agent session never calls SchemeServe (CLAUDE.md, agent session rules). Nic captures a real entry:

1. Nic runs `pnpm e2e:capture <entry-id> --env <dev|labs|beta>`. Playwright opens a headed browser on the real UI. Nic signs in and runs the ingestion as usual.
2. The capture saves each SchemeServe GET reply that the run used into `inputs/e2e-corpus/<entry-id>/mocks/`, in the Mono mock shape. It aborts every write request, so Confirm cannot write.
3. Nic saves the PDF as `submission.pdf` and fills `entry.json`.
4. The capture writes no token, no cookie, and no header to disk.

## Assertions

The replay tier asserts, for each entry:

1. The transcript is equal to `transcript.txt`. This is the direct guard for a change to the PDF reader. The test reads the transcript from the `submission` of the browser's `extract-facts` request to the act route, which is the exact text that the model gets (Nic, 2026-12-02).
2. The signature is equal to `baseline.json`.
3. Every SchemeServe call matched a mock. An unmocked call fails the test with the URL.

The live tier runs each entry N times (default 3, from `entry.json`). For each run it asserts that the signature is equal to `baseline.json`. On a failure, the report shows:

- the signature diff for each run that failed
- the first model call whose reply differs between runs, by key, so that the developer sees whether extract-facts, a map unit, or Clef changed

A transcript diff or a signature diff is accepted only by an explicit update command, never by a test that rewrites its own snapshot.

## Tech Stack

| Concern | Choice |
|---|---|
| Runner | `@playwright/test` 1.64.1, the version of the Mono harness. It is a new dev dependency (ask first, see Boundaries). |
| Browser | Chromium only. The tests check ingestion, not browser support. |
| Worker | `e2e/wrangler.toml`, a local Worker with no route and no deploy environment, as `eval/wrangler.toml` is. It wraps the real Worker entry and replaces `env.AI` with a recording or replay binding. It runs in local `wrangler dev`, not `--remote`, so it can reach the recorder on localhost. With the keychain token, `env.AI` reaches Workers AI, as in `pnpm dev`. |
| Access | The tests run on loopback with `DEPLOYMENT_ENV` `dev`, so the Worker uses local dev mode and skips the access check (`isLocalDev`, `src/worker/access.ts:33`). The tests sign in with the tool's own login. A mock answers the token request with a fake token. No real key or real token is used. |
| Node | 22, through `nvm use 22` (CLAUDE.md). |

## Commands

Run each command from `ss-assist-app/`.

```bash
pnpm e2e                       # replay tier, synthetic corpus, offline
ASSIST_E2E_CORPUS=synthetic,real pnpm e2e   # replay tier on both corpora (local only)
pnpm e2e:live <entry-id>       # live tier on one entry, N runs. Needs the keychain token, as pnpm dev does.
pnpm e2e:live <entry-id> --update-recordings   # copy the recordings of the first run that matches the baseline
pnpm e2e:baseline <entry-id> --from <run-folder>  # write baseline.json from a run that Nic reviewed
pnpm e2e:transcript <entry-id> # write transcript.txt again after a reviewed change to the PDF reader
pnpm e2e:capture <entry-id> --env labs  # Nic only. Capture a real entry.
```

Live run folders go to `inputs/e2e-runs/<date>/<entry-id>/`. Git ignores them.

## Project Structure

```
ss-assist-app/e2e/
  playwright.config.ts
  wrangler.toml                 # the local e2e Worker
  worker.ts                     # wraps the Worker entry and the model adapter
  global-setup.ts               # starts the recorder and replay server
  recorder/                     # the local server for recordings
  corpus/<entry-id>/            # the synthetic corpus
  components/ingest/            # UI maps: drop zone, facts review, decision rows
  actions/ingest/               # UI verbs
  tasks/ingest/                 # run an ingestion, read the signature
  helpers/                      # signature builder, mock router, diff report
  tests/ingest/
    replay.spec.ts
    live.spec.ts
  tests/auth.setup.ts
```

The signature builder and the diff are pure functions. Vitest tests them offline, as for any other code.

## Code Style

Follow `../SchemeServe.Frontend.Mono/tests/playwright.instructions.md`:

- A UI map, an actions file, and a tasks folder for each component. Use test ids for new locators.
- `expect` only in spec files.
- A `// Expectation Source:` comment above each test. Here the source is `baseline.json` or `transcript.txt`.
- Deterministic actions with no defensive checks.
- No timeout overrides, except for a model call in the live tier, with a one-line comment that gives the time of a long call.

Follow the Mono mock shape and the strict rule: each SchemeServe call matches a mock, or the test fails.
Follow this repo's rules for prose in comments (ASD-STE100) and for data (no client data outside `inputs/`).

## Testing Strategy

- Vitest tests the signature builder, the sort, the diff, the request hash, and the recorder, offline.
- The replay tier runs the whole path in a browser. It is the regression gate for a change to ingestion.
- The live tier measures consistency. It is not a merge gate, because one run takes minutes and uses Workers AI.
- E3 stays. E3 scores the mapping against expected values on the synthetic cases. The live tier checks that repeat runs agree. They measure different things.

## Boundaries

- Always:
  - Mock every SchemeServe call in both tiers.
  - Keep real submissions, their baselines, their recordings, and their run folders in `inputs/`.
  - Fail on a stale recording. Never call the model from the replay tier.
  - Run one live tier run at a time, after other test runs stop.
- Ask first:
  - Add `@playwright/test` or any other dependency.
  - Change a baseline or a transcript snapshot.
  - Add `e2e/` to `copy:workers`, or run the tests in CI.
  - Change production code to add a test id or a hook.
- Never:
  - Commit a file from `inputs/`, or copy a value from a real submission into the synthetic corpus.
  - Send a request to SchemeServe from a test or from an agent session. Only Nic runs `e2e:capture`.
  - Click Confirm against a real API.
  - Write a token, a cookie, or a key to disk.
  - Let a test rewrite its own snapshot or baseline.

## Success Criteria

1. `pnpm e2e` runs offline from a clean checkout and passes on each synthetic entry.
2. A change to `src/domain/ingest/pdf-layout.ts` that alters the transcript of one entry fails that entry's replay test with a transcript diff.
3. A change to a prompt rule fails the replay test of each affected entry with "stale recording" and names the changed part.
4. `pnpm e2e:live 16837811` runs N times and passes when each signature matches the baseline. When one run differs, such as in the ERN exception decision, the report shows the diff and the first model call that differs.
5. Case 16837811 and case 16846058 are in the real corpus with baselines that Nic approved.
6. The synthetic corpus has at least one entry for each layout kind that the transcript rules of slice 5 name.

## Decisions on the open questions

Nic, 2026-12-02:

5. Case 16837811 and case 16846058 are approved for agent use. An agent may run the replay tier and the live tier on both entries, and read their run folders. The data stays in `inputs/`. Each other real entry needs Nic's approval first.
6. This spec only measures consistency. If the live tier shows real variance, a later spec tests a fixed seed or temperature 0 on GLM 5.3, with E3 and the live tier as evidence.
7. The replay tier stops at the facts review. A later spec adds scripted choices for each decision, Confirm against a mock, and a check of the quote request body, after the baselines are stable.
8. Nic, 2026-12-02 (Task 27): the review copy gets the items that the signature needs and that it lacked: the kind on each Done line, a "Body" section with every body answer, the file and checked state of each vision page, and the dropped quote counts (Task 35). A parse error of the signature gives the line number and the expected line kind, never the line, because the line can hold case data.
9. Nic, 2026-12-02 (Task 27 review): the signature also holds what code or the platform writes: the facts with an issue, the unused facts with their state and value, the platform's messages, and the value of each fact that a decision closed. The Summary counts stay out, because they repeat these items. Only free text that the model writes stays out.
10. Nic, 2026-12-02 (Task 27): the copy of the review appends a JSON block with the same review data, and the signature reads that block, not the text (Task 35). The text parser could not always tell model text from code text.
11. Nic, 2026-12-02 (review O9 of Task 27): the count of texts whose encoding code repaired stays out of the equality check. The live report shows it as information. "The same answer" means the same decisions, body, and the other signature items.

## Findings of 2026-12-30

Nic ran case 16837811 again and saw a worse result than before. The saved copies are in `inputs/`. This table compares their counts.

| Run | Facts | Mapped | Decisions |
|---|---|---|---|
| 2026-11-30, run 5 | 89 | 51 | 14 |
| A later saved copy | 87 | 48 | 16 |
| 2026-12-30 | 86 | 44 | 22 |

Nic remembers runs of this submission with no dropped fact. The runs were not on one fixed scheme, and the scheme of 2026-12-30 probably came from an import. So the table does not prove that the model or the code became worse. The mocks of a captured entry remove that doubt.

The tests must show these four problems:

1. **Dropped facts.** Two declarations have a ticked box in the PDF. The quote check dropped both, and the page says that the text is not in the submission. Each label wraps over lines, with the boxes in the middle.
2. **Negative tick boxes.** Four statements in the negative, each with tick boxes, became "Conversion" decisions. The model gave an answer, and code could not prove it.
3. **A default against a fact.** The scheme default answered a question about employees. A fact of the submission does not agree with that answer, and the page showed the fact as one with no question.
4. **A convention that did not apply.** An earlier run filled one rating from a convention. This run left it open.

Decision (Nic, 2026-12-30): these findings go in this spec. No ingestion code changes before a test protects the result. Tasks 30 to 32 of the plan come first.

Exception (Nic, 2026-12-30): one fix came before those tasks. A date or number question can keep an old option list after a change of its type. Assist showed that list, and Core refused each value from it. Assist now ignores the list and shows a date or number field. Unit tests protect the fix. No question set of the committed corpus has such a question. Capture the real entries of Task 31 after this fix, because a 2313 set has one.

A baseline sets the right result. So Nic must not approve a run that has one of these four problems as the baseline, unless the entry names the problem.

## Open Questions

None.
