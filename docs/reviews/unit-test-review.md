---
type: Reference
title: Unit Test Review
description: Findings of the review of the unit tests of ss-assist-app on 2026-12-24. The review stopped early. This page says what is proven, what is judged, and where to continue.
tags: [reference, testing, review]
timestamp: 2026-12-24T00:00:00Z
---

# Unit Test Review

- [Status](#status)
- [Summary](#summary)
- [Mutations](#mutations)
- [Findings](#findings)
- [Where the priority rules have tests](#where-the-priority-rules-have-tests)
- [What can go](#what-can-go)
- [Not checked](#not-checked)
- [Where to continue](#where-to-continue)

The [ledger](unit-test-review-ledger.md) has one row for each test file.

## Status

The review stopped early on 2026-12-24, at the request of Nic, to limit usage. It used commit `cb5308ab`.
No source file and no test file changed. Each temporary mutation was reverted, and `git status` showed a clean tree.

The review has two depths. Do not read them as the same.

| Depth | Files | What the reviewer did |
|---|---|---|
| Read | 42 | Read each line, or the lines that the ledger names, with the source for the highest risk files. |
| Scanned | 641 | Read a list that a tool made from the syntax tree: each test title and the matchers of each test. The test bodies were not read. |

A scanned file is not a reviewed file. Its verdict in the ledger is provisional.
The 42 files that were read are mostly in `src/client`, `src/worker`, and the files that a tool flag or a title made suspect.

## Summary

The suite has 683 test files and 11,877 test definitions (`vitest list`). `vitest list` does not expand `each` tables.
After expansion the estimate is 17,200 cases. Two files gave 684 real cases against an estimate of 658.

The evidence so far says that the tests are good.

- 22 mutations of rules in the source were tried. A test failed for each one. None passed without a failure.
- A tool scan of all 683 files found no test with no assertion. Ten tests have no `expect` call. Each of them asserts with `getByText` or `findByText`, which throw.
- The scan found no assertion on a promise without `await`. Two flags were false: the test keeps the promise and awaits it later.
- The scan found no `skip`, `only`, or `todo`, and one snapshot (`eval/e4/answer-key.test.ts:79`).
- `vi.mock` occurs 41 times. Almost each one wraps the real module to count calls or to set a wait to 0.
- The usual assertion is `toEqual` on a whole typed result, and a count of the calls of a fake `fetch`.

The problems are few and small in count. The run time is not in the count of tests. See findings 1 to 4.

## Mutations

Each row is one temporary change of a source file, a run of the named test files with one worker, and a revert.

| Id | Source change | Tests that failed |
|---|---|---|
| M1 | `src/client/allowlist.ts`, `canWrite`: removed `!session.readOnly` | 40 of 684 in `allowlist.test.ts` and `api.test.ts` |
| M2 | `src/client/session.ts`, `isReadOnly`: always false | 2, in `session.test.ts` and `auth.test.ts` |
| M3 | `src/client/api.ts`: removed the stop before a second send of a write after a refresh | 2 in `api.test.ts` |
| M4 | `src/client/api.ts`: removed the no-token stop | 2 in `api.test.ts` |
| M5 | `src/client/api.ts`: removed `redirect: "error"` | 1 in `api.test.ts` |
| W1 | `src/worker/access.ts`: removed the access group check | 2, in `access.test.ts` and `index.test.ts` |
| W2 | `src/worker/access.ts`: removed the expiry compare | 1 in `access.test.ts` |
| W3 | `src/worker/access.ts`: removed the signature check | 1 in `access.test.ts` |
| W4 | `src/worker/access.ts`, `isLocalDev`: removed the dev condition | 2, in `access.test.ts` and `index.test.ts` |
| W5 | `src/worker/access.ts`: removed the FULL token check | 2, in `access.test.ts` and `index.test.ts` |
| C1 | `src/domain/change/diff.ts`: swapped before and after | 71 of 166 in `diff.test.ts` and `read-back.test.ts` |
| C2 | `src/domain/change/read-back.ts`, `savedIdPasses`: always true | 3 in `read-back.test.ts` |
| C3 | `src/domain/change/apply.ts`: removed `structuredClone` | 8 in `apply.test.ts` and `apply-add-question.test.ts` |
| C4 | `src/domain/change/read-back.ts`: removed the compare with the published id | 2 in `read-back.test.ts` |
| K1 | `src/domain/checks/fail/main-risk-group.ts`: any risk group passes | 2, in its own test and `all-checks.test.ts` |
| K2 | `src/domain/checks/run-checks.ts`: a failed fail check does not block | 1 in `run-checks.test.ts` |
| K3 | `src/domain/checks/fail/main-risk-group.ts`: removed the not evaluated state | 2 |
| B1 | `src/domain/bundle/remap.ts`: an id with no target falls back to the source id | 3 in `remap.test.ts` |
| I1 | `src/domain/ingest/units.ts`: each page counts as covered | 2 in `units.test.ts` |
| I2 | `src/domain/ingest/units.ts`: removed the too-large refusal | 1 in `units.test.ts` |
| U1 | `src/ui/useConfirm.ts`: removed the read-only and issue stop | 3 in `useConfirm.test.tsx` |
| U2 | `src/ui/useConfirm.ts`: removed the run-once stop | 3, in `useConfirm.test.tsx` and `confirm-save.test.tsx` |

Two results need a note.

- K2: the test at `run-checks.test.ts:191` still passed. `validateProposal` makes the block itself from the check results, so the rule has two layers.
- U1: `confirm-save.test.tsx` still passed. The page gives no Confirm button in a read-only session, and the client refuses the write. So the rule has three layers.

## Findings

The order is by effect on Nic's two questions: the run time, and tests that protect nothing.

### 1. The run time is in the jsdom files, not in the count of tests

Measured. `api.test.ts` and `allowlist.test.ts` ran 684 cases in 1.1 s with one worker.
A sample of 27 jsdom files, each run alone with one worker at a machine load of 21 to 28, took 8.8 s on average.
The suite has 170 jsdom files and 513 node files. So about a quarter of the files takes most of the time.

| File | Cases | Time | Largest part |
|---|---|---|---|
| `src/ui/clarity.test.tsx` | 26 | 36.1 s | transform 81% |
| `src/ui/chat/chat-privacy.test.tsx` | 28 | 30.3 s | tests 82% |
| `src/ui/case/case-request.test.tsx` | 23 | 19.7 s | tests 70% |
| `src/ui/bundle/mapping.test.tsx` | 10 | 18.6 s | tests 64% |
| `src/ui/chat/ChatSettings.test.tsx` | 23 | 14.8 s | tests 63% |
| `src/ui/confirm-save.test.tsx` | 23 | 12.1 s | tests 79% |
| `src/ui/question-search-tree.test.tsx` | 16 | 11.2 s | tests 83% |
| `src/ui/model-time.test.tsx` | 6 | 10.8 s | tests 39% |

The jsdom start costs 1.2 s to 1.9 s for each file. No node file was in the sample before the stop.

Action: do not delete tests to save time. Run the node files (`src/domain`, `src/client`, `src/worker`) for each change, because they are cheap. Run the jsdom files of the changed folder only. Run all jsdom files at the gate.

### 2. Some tests read every source file as text, and one took 36 s

Measured for one file, judged for the others. `src/ui/clarity.test.tsx:167` reads `../**/*.{ts,tsx}` with `import.meta.glob` and `?raw`. The pattern includes the test files, about 169,000 lines. The run spent 81% of 36 s in transform.
These files use the same kind of pattern. They were not timed.

- `src/node-free.test.ts:9`, `src/client/read-client.test.ts:17`, `src/ui/scheme-doc/read-facts.test.ts:101`, and `src/ui/synthetic/BulkResult.test.tsx:173` read all of `src`, tests included.
- `src/live-checks.test.ts:27`, `src/ui/chat/send-chat.test.ts:97`, `src/domain/imports.test.ts:5`, `src/worker/one-fetch.test.ts:9`, and `eval/contracts.test.ts:23` read a large part of `src`.

These tests are valuable. They prove rules of the architecture: no write from a chat tool, one global `fetch` in the Worker, no Node in the browser, live named in the allowed files only.
Action: keep the tests. Leave the test files out of each pattern that does not need them. Put the walks in one test file, or read the files with `node:fs` in one shared helper, so that the transform runs one time.

### 3. Some tests fail when the machine is slow

Measured and judged. These tests depend on wall time, so they can fail when seven sessions share the machine.

- `src/ui/rules/comparison-group.test.tsx:147-155` renders 1,000 rules in jsdom and expects less than 200 ms. Three runs took 58 ms, 71 ms, and 78 ms with one worker. The margin is less than 3 times. Verdict: strengthen.
- Twelve more files compare wall time with a limit. Examples: `src/domain/typed-confirm.test.ts:21` (200 ms, measured 4 ms), `src/domain/rule-test/operators.test.ts:222` (100 ms), `src/domain/chat/visible-text.test.ts:33` (200 ms). They protect against a slow regular expression, which is a real risk. Count steps, or use a limit of seconds.
- 37 tests have a raised time limit, from 8.8 s to 60 s. `src/ui/build/build-import.test.tsx` has seven at 30 s, `BuildPanel.test.tsx` has six, and `leave-build.test.tsx` has five.
- `CompareView.test.tsx:29`, `HandOver.test.tsx:25`, and `SpecBuild.test.tsx:20` say in a comment that a high machine load is the reason for a longer wait.
- Real waits: `src/ui/ingest/manual-form.test.tsx:660,788,799,895,899` add 2.7 s. `src/ui/build/build-import.test.tsx:117,147` add 2.8 s.

Action: replace each real wait of 300 ms or more with fake timers or an awaited condition.

### 4. Some tests start jsdom and do not need a page

Measured for the cost, judged for the cause. The reviewer did not run these files in the node environment.

- `src/domain/office/package.test.ts`: 6 cases, 1.8 s, 87% in the environment. It needs only an XML parser.
- `src/ui/plain-change.test.ts`: 43 cases, 1.9 s, 78% in the environment. Most of its tests call pure functions.
- `src/ui/chat/chat-ports.test.ts` and `src/ui/useWriteResume.test.ts`: about half of the time is the environment.

Action: try each one with the node environment. Split a file when only a few tests need the DOM.

### 5. 21 test files parse the two Acturis workbooks again

Measured for two files, judged for the others. `acturis-read.fixtures.test.ts` and `acturis-build.fixtures.test.ts` took 5.2 s together, with 54% in import.
21 files call `loadActurisFixture` or read `test/fixtures/acturis`. Each one parses 29,199 answer rows in its own worker.
Action: keep the parse in the three tests of the reader. Give the other files one parsed JSON fixture.

### 6. About half of the prompt tests pin sentences

Judged by reading. `src/worker/prompts/*.test.ts` has 155 test definitions. Roughly half assert that the prompt holds a sentence, with `toContain` or `toMatch`.

- `src/worker/prompts/map-submission.test.ts:50-339`: 17 of 24 tests. Lines 55 to 110 were read in full.
- `src/worker/prompts/one-change.test.ts:33-350`: about 30 of 44 tests.
- `src/worker/prompts/extract-facts.test.ts:25-78`: 6 of 8 tests.
- `src/worker/prompts/chat.test.ts:5-19`: all 12 cases.

Such a test fails only when a person deletes or changes the sentence. It cannot show that the model obeys. E1, E3, and E7 measure that.
The tests record a decision and its date, and they cost almost no time. The other tests of these files are behaviour: the schema, the message order, no cap, and the cache prefix.
Action: merge the sentence pins of each prompt into one table. Add no more of them.

### 7. Tests that match CSS text

Judged by reading. Eight test files read a `.css` file as text and match it with regular expressions. A match cannot show what a browser draws.

- `src/ui/layout.test.tsx:17-58`: four of five tests. Verdict: delete, and move the handle test at line 46.
- `src/ui/rules/narrow-row.test.tsx:73-117`: all four tests. Verdict: delete.
- Single tests: `QuestionSetTree.test.tsx:86`, `question-search-tree.test.tsx:247,256`, `scheme-edit-plain.test.tsx:398`, `rules/rules-search.test.tsx:392`, `rules/comparison-group.test.tsx:171`, `usage/usage-entry.test.tsx:79`.

Each one records a real fault, such as empty space in Safari. Action: when a Playwright check covers the fault, delete the text match.

### 8. Tests that compare a constant with its own text

Judged by reading. These cannot find a fault in behaviour.

- `src/client/cookie-session.test.ts:148`: a message constant equals its literal. Delete.
- `src/domain/rules/readings.test.ts:41-229`: 14 of 16 tests pin the words and the source text of a table of assumptions. Lines 38 to 100 were read. Keep the test of unique ids at line 46. Verdict: merge.
- `src/worker/prompts/one-change.test.ts:16`, `build-page.test.ts:48`, `build-plan.test.ts:40`, `case-request.test.ts:36`, `rules-request.test.ts:75`: an output name equals its literal.
- About 12 tests named "cites Core's ..." in `src/domain/checks/fail/*.test.ts` and `checks/warn/*.test.ts` compare the citation text of a check.
- `src/domain/case/statuses.test.ts:55`: reads its own source as text and checks that a comment cites a `.cs` line.
- `src/ui/change-problems.test.ts`: each of 24 tests compares one message with its whole text. Verdict: merge into one table.
- `src/ui/working-line-places.test.tsx`: 14 tests assert only that a working line exists. Verdict: merge into one table.

### 9. One assertion that cannot fail

Judged by reading. `src/client/read-client.test.ts:198-203` expects `toBeTypeOf("function")` on an arrow function. The real check is the `@ts-expect-error` line, which only the type check sees. Vitest does not run the type check.
Action: keep the line, and say in the test title that the type check is the test. The static walk in the same file already proves the rule at run time.

### 10. 54 `each` tables take a computed list

Judged by reading. An empty list gives zero tests and no failure.
Some files guard the list: `read-client.test.ts:38`, `one-fetch.test.ts:52`, `error-codes.test.ts:27`, `live-checks.test.ts:123`.
Two that were read have no guard: `src/domain/chat/tools/rules.test.ts:176` and `src/domain/chat/tools/library.test.ts:289`. Both filter a map for the value "shown".
Action: add one `expect(list.length).toBeGreaterThan(0)` test beside each computed table.

### 11. The same rule has tests in many flows, and that is correct

Judged from the titles. A count over the test titles gives these numbers.

| Rule in the title | Tests | Files |
|---|---|---|
| A typed yes writes nothing | 18 | 15 |
| One write for a double click | 11 | 10 |
| No write in an own session on live, or in a read-only session | 77 | 44 |
| Nothing goes to browser storage | 40 | 32 |
| No text goes to the console or a log line | 22 | 17 |

These are not copies of one test. Each flow builds its own proposal and its own steps, and M1, U1, and K2 show that the layers are independent.
The one clear repeat is in `src/client/allowlist.test.ts`. The matrix at lines 76 to 87 tests each write route in each mode on each environment. The blocks from line 135 test the same for each route again. M1 failed 40 tests for one removed condition. About 150 of 520 cases repeat. They cost about 0.5 s, so the action has low value.
`src/client/text-token-patch.test.ts:36-95` repeats the same pattern for one more route. Verdict: merge into `allowlist.test.ts`.

### 12. The tests of the evaluation tools run with the product tests

Judged from the titles. `eval/`, `e2e/`, and `scripts/` have 56 test files with 863 test definitions. They test the scorers, the runners, the recorder, and the copy script. They do not test the product.
Action: run them only when a file in those folders changes, and at the gate.

## Where the priority rules have tests

The reviewer did not finish the search for missing tests. This table lists where a test was found. "Proven" means that a mutation failed the test.

| Rule | Test | State |
|---|---|---|
| Only Confirm causes a write | `src/ui/useConfirm.test.tsx:179,218`, `src/ui/parts/parts.test.tsx:196`, `src/ui/bundle/import-proposal.test.tsx:139`, `src/ui/bundle/rating-post-step.test.ts:431` | Proven for the runner (U1, U2). The others are judged from titles. |
| A typed yes never confirms | `src/domain/typed-confirm.test.ts:5-13`, `src/ui/loop.test.tsx:240`, and 13 more files | Judged from titles. |
| No call to an unknown base, no fallback | `src/client/api.test.ts:83-93`, `src/client/allowlist.test.ts:19-34`, `src/domain/environments.test.ts` | Read in full. `canSend` also stops the call, so one mutation of `api.ts` alone was not tried. |
| No source id reaches another environment | `src/domain/bundle/remap.test.ts:157,169`, `src/domain/bundle/write-check.test.ts` | Proven (B1). |
| Local dev never writes to live | `src/client/session.test.ts:20`, `src/client/auth.test.ts:57`, `src/client/api.test.ts:224` | Proven (M1, M2). |
| The token stays out of storage and out of the Worker | `src/client/auth.test.ts:73,257`, `src/client/cookie-session.test.ts:104,168`, `src/client/token-access.test.ts:18`, `src/worker/ui.test.ts:101`, `src/worker/index.test.ts:211` | Read. No mutation was tried. |
| No case or client data is persisted | `src/ui/case/open-case.test.tsx:910,1084`, `src/ui/case/client-search.test.tsx:536`, `src/client/session-log.test.ts:200`, `src/domain/change/write-plan-store.test.ts:83` | Judged from titles. One test was read (`session-log.test.ts:200-228`). |
| Before and after come from the record | `src/domain/change/diff.test.ts`, `src/domain/case/status-proposal.test.ts:77,85`, `src/ui/chat/chat-propose.test.tsx:168` | Proven for the diff (C1). |
| Coverage of each unit, no silent cut | `src/domain/ingest/units.test.ts:106,111,138,145`, `src/domain/build/coverage.test.ts`, `src/worker/routes/act-build-plan.test.ts:110` | Proven for ingestion (I1, I2). |
| The role check is on the server | `src/worker/access.test.ts:82`, `src/worker/index.test.ts:97` | Proven (W1 to W5). |
| The Worker makes no SchemeServe call | `src/worker/one-fetch.test.ts:51`, `src/worker/routes/act-build-page.test.ts:210` | Read. No mutation was tried. |

No rule was found with no test. This is not proof that none is missing.

## What can go

| Action | Test definitions | Effect on the run time |
|---|---|---|
| Delete: two CSS files, the constant pins, the citation pins | About 35 | Less than 10 s |
| Merge into tables: prompt pins, `readings`, `change-problems`, `working-line-places`, the route rows | About 110 definitions and 150 cases | Less than 5 s |

That is about 1% of the test definitions. The loss of protection is none for the deletes and none for the merges.
The larger gain needs no delete: findings 1 to 5 change how the tests run and load. The reviewer did not measure the full suite, so this page gives no total in minutes.

## Not checked

- The bodies of the 641 scanned test files. A wrong expected value, an expected value that the code under test computes, and a mock that is the only thing tested cannot be seen in a list of titles and matchers.
- The source files beside the scanned tests.
- Missing tests (question 4 of the task), apart from the table above. These client files have no test file of the same name, and the reviewer did not check which test covers them: `email-templates.ts`, `text-patch.ts`, `write-count.ts`, `write-issues.ts`.
- The time of each node file, and the time of the full suite.
- If the files of finding 4 pass in the node environment.
- The Playwright specs in `e2e/`, which are not unit tests.
- `test/` helpers such as `fake-fetch.ts` and `fake-ai.ts`. Only `test/write-reach.ts` was read, in part.

## Where to continue

A new agent can start here with no other context.

1. **State.** Each of the 683 files has a ledger row. The folders `src/client`, `src/worker`, `src/domain/change`, and `src/domain/checks` have the most lines read and 17 of the 22 mutations. Each other folder is scanned only.
2. **Next folder.** Read the test bodies of `src/ui` first, in this order: `ingest`, `bundle`, the top level, `chat`, `case`, `build`, `rules`. That folder has the run time and the most integration tests. Then `src/domain/ingest` and `src/domain/bundle`, which have the largest files (`check-mapping.test.ts` 2,217 lines, `import-steps.test.ts` 2,441 lines).
3. **What to look for in the bodies.** Expected values built with the function under test. A fake `fetch` handler that returns the value that the test then expects, with no code between. A loop over a list that the code under test returns, with assertions inside and no length check.
4. **Finish question 4.** For each priority rule, mutate the source in one more layer and see which test fails. Start with the token rules and the storage rules, which have no mutation yet.
5. **Measure.** Time the files of finding 2 one at a time. Time a sample of node files. Try the files of finding 4 in node.

Conventions that save time:

- A test sits beside its source. A UI test starts with `// @vitest-environment jsdom`.
- `fakeFetch(handler)` in `test/fake-fetch.ts` records each call in `calls`. "Sends nothing" is `expect(fake.calls).toHaveLength(0)`.
- A failure is a typed result. The tests assert the whole result with `toEqual`.
- A UI test often asserts with a bare `screen.getByText(...)` and no `expect`. That is an assertion.
- Test titles are full sentences in STE. A title says what the test proves, so a list of titles is a fair map of a file.
- Run one file with `fish -c 'nvm use 22 >/dev/null; and pnpm vitest run --maxWorkers=1 <file>'` from `ss-assist-app/`. `pnpm install --frozen-lockfile` takes 4 s in a new worktree.
- `vitest list --json` gives the test definitions fast, and it does not expand `each`.

Tools of this review are in `/tmp/claude-1000/s/865678824264/scratchpad/tools/`. A reboot can remove them.

- `analyze.mjs` parses each test file with the TypeScript compiler and writes `analysis.json`: each test, its line, its matchers, and its `each` count.
- `digest.py <path prefix>` prints the list of titles and matchers. `digest.py <prefix> --flags` prints only the tests with a flag.
- `mut.py <source> <old> <new> <test files>` makes one change, runs the tests, and restores the file with `git checkout`.
- `ledger.json` and `genledger.py` make the ledger. `timing.json` has the 27 timed files. `notes.md` has the working notes.
