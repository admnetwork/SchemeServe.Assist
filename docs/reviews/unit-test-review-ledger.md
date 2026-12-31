---
type: Reference
title: Unit Test Review Ledger
description: One row for each test file of ss-assist-app. Each row has the verdict of the review and how the reviewer read the file.
tags: [reference, testing, review]
timestamp: 2026-12-24T00:00:00Z
---

# Unit Test Review Ledger

This ledger belongs to the [Unit Test Review](unit-test-review.md). The review used commit `cb5308ab`.

## How to read it

- **Tests** is the number of test definitions that `vitest list` gives. **Cases** is an estimate of the cases after each `each` table expands.
- **Verdict** is one of keep, strengthen, merge, or delete, for a file that the reviewer read. The review stopped early.
- A file with the verdict "not reviewed" was not read. The reviewer read only a list of its test titles and matchers, which a tool made from the syntax tree.
- **Scan** is the provisional verdict from that list, and **Reason** is what the list shows. Do not use it as a reviewed verdict.
- **Read** says how the reviewer read the file. "full" means each line. "part" names the part.

## Totals

| Verdict | Files | Tests | Cases |
|---|---|---|---|
| keep | 36 | 916 | 1741 |
| strengthen | 1 | 11 | 11 |
| merge | 4 | 95 | 140 |
| delete | 1 | 5 | 5 |
| not reviewed | 641 | 10850 | 15331 |
| all | 683 | 11877 | 17228 |

Provisional scan verdicts of the files that are not reviewed: keep 637, merge 3, delete 1.

## `src/client`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/client/agents.test.ts` | 9 | 9 | not reviewed | keep | It checks the request URL, the parsed fields, and that a bad id sends no call. | scanned: list of test titles and matchers |
| `src/client/allowlist.test.ts` | 94 | 520 | keep | - | It proves the write list route by route. About 150 rows repeat the mode and environment matrix of lines 76 to 87. | full to line 520, then all but the table rows |
| `src/client/api.test.ts` | 48 | 138 | keep | - | It proves the path, base, token, read-only, and no-second-write rules. Four mutations failed tests. | full |
| `src/client/auth.test.ts` | 18 | 41 | keep | - | It proves the sign-in contract, that no token or password leaks, and that storage stays empty. | full |
| `src/client/cases.test.ts` | 40 | 40 | not reviewed | keep | It checks the four case reads, the paging, and that a bad id sends no call. | scanned: list of test titles and matchers |
| `src/client/claims.test.ts` | 3 | 3 | keep | - | It checks the claims that the role warning reads. | part: titles and assertion lines |
| `src/client/clients.test.ts` | 22 | 22 | not reviewed | keep | It checks the client search, the wildcard escape, and that the result holds no search text. | scanned: list of test titles and matchers |
| `src/client/cookie-session.test.ts` | 31 | 68 | keep | - | It proves the cookie rules and the 401 rules. The test at line 148 compares a constant with its own text. | part: titles and assertion lines |
| `src/client/core-message.test.ts` | 7 | 13 | not reviewed | keep | It proves that only the message of a Core error reaches the page, never the stack trace. | scanned: list of test titles and matchers |
| `src/client/create-routes.test.ts` | 15 | 91 | not reviewed | keep | It checks each create route on each environment, the 400 parse, and no call on live with the own login. | scanned: list of test titles and matchers |
| `src/client/data-lookups-fromfile.test.ts` | 9 | 12 | not reviewed | keep | It checks the retry limit of the lookup-from-file write and that other failures send nothing more. | scanned: list of test titles and matchers |
| `src/client/data-lookups.test.ts` | 32 | 47 | not reviewed | keep | It checks the paging and gives incomplete for a list that does not join. That is the no-silent-truncation rule. | scanned: list of test titles and matchers |
| `src/client/documents.test.ts` | 31 | 46 | not reviewed | keep | It checks the upload and attach contract, no second send, and that no signed link stays. | scanned: list of test titles and matchers |
| `src/client/edit-lock.test.ts` | 15 | 34 | not reviewed | keep | It checks the take and release of the edit lock and each refused id. | scanned: list of test titles and matchers |
| `src/client/endorsement-patch.test.ts` | 5 | 12 | not reviewed | keep | It checks the PATCH body and that a bad patch sends nothing. | scanned: list of test titles and matchers |
| `src/client/environments.test.ts` | 1 | 1 | keep | - | One test. It proves that the client adds no API base to the domain table. | full |
| `src/client/insurers.test.ts` | 24 | 36 | not reviewed | keep | It checks the paging and gives incomplete, not a short list. | scanned: list of test titles and matchers |
| `src/client/library.test.ts` | 25 | 25 | not reviewed | keep | It checks the library reads and that a template file link of another environment is refused. | scanned: list of test titles and matchers |
| `src/client/logs.test.ts` | 31 | 52 | not reviewed | keep | It checks the Arden search, the gap report, and that no reply text enters a failure. | scanned: list of test titles and matchers |
| `src/client/lookup-pages.test.ts` | 5 | 5 | not reviewed | keep | It checks one page of a lookup and the refusal of another lookup id. | scanned: list of test titles and matchers |
| `src/client/paged-list.test.ts` | 8 | 8 | not reviewed | keep | It checks the second read of the first page, which finds a list that moved. | scanned: list of test titles and matchers |
| `src/client/question-sets.test.ts` | 17 | 38 | not reviewed | keep | It checks the save and publish contract and the parse of Core's 400. | scanned: list of test titles and matchers |
| `src/client/quote.test.ts` | 56 | 87 | keep | - | It checks each quote write, each refused input, and no call on live with the own login. | part: test titles and matchers, lines 40 to 150 in full |
| `src/client/ratings.test.ts` | 7 | 7 | not reviewed | keep | It checks the rating reads and that a bad id sends nothing. | scanned: list of test titles and matchers |
| `src/client/read-client.test.ts` (jsdom) | 10 | 42 | keep | - | It proves that no chat tool reaches a write, and it tests its own checker with 25 bad samples. The test at line 198 asserts nothing at run time. | full except the fixtures of lines 121 to 184 |
| `src/client/retry.test.ts` | 20 | 20 | keep | - | It checks the pace, the 429 waits, and that a write is never sent again. It uses fake timers. | part: test titles and matchers, lines 170 to 335 in part |
| `src/client/risk-groups.test.ts` | 5 | 16 | not reviewed | keep | It checks the risk group read and each bad reply. | scanned: list of test titles and matchers |
| `src/client/rule-patch.test.ts` | 12 | 15 | not reviewed | keep | It checks the rule PATCH body and that a bad patch sends nothing. | scanned: list of test titles and matchers |
| `src/client/rules.test.ts` | 11 | 11 | not reviewed | keep | It checks the rule reads and that a bad id sends nothing. | scanned: list of test titles and matchers |
| `src/client/schemes.test.ts` | 25 | 37 | not reviewed | keep | It checks the scheme search and reads, and that they send GET only. | scanned: list of test titles and matchers |
| `src/client/session-log.test.ts` | 19 | 25 | keep | - | It proves that the session log keeps no path, body, reply, header, or file name. | part: test titles and matchers, lines 195 to 240 in full |
| `src/client/session.test.ts` | 4 | 11 | keep | - | It proves that only the own login on live is read-only, and that an old identity is refused. | part: titles and assertion lines |
| `src/client/text-token-patch.test.ts` | 11 | 56 | merge | - | Its first block repeats the route tests of allowlist.test.ts for one more route. Move those rows there. Keep the PATCH body tests. | full to line 100, then test titles and matchers |
| `src/client/token-access.test.ts` | 2 | 2 | keep | - | It proves that the token is read only through tokenOf and that no UI file imports the module. | part: titles and assertion lines |

## `src/worker`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/worker/access.test.ts` | 30 | 30 | keep | - | It proves the role check on the server, the token checks, and local dev mode. Five mutations failed tests. | full |
| `src/worker/chat-stream.test.ts` | 17 | 43 | not reviewed | keep | It checks the stream parser byte by byte, the cut reply, and 20 refused shapes. | scanned: list of test titles and matchers |
| `src/worker/config.test.ts` | 33 | 33 | keep | - | It checks the two wrangler files: routes, bindings, logs, and that only the API Worker binds keys and AI. | part: test titles and matchers, lines 86 to 135 in full |
| `src/worker/decision.test.ts` | 35 | 38 | not reviewed | keep | It checks the Clef request, each bad reply, the window limit, and that an error keeps no platform text. | scanned: list of test titles and matchers |
| `src/worker/error-codes.test.ts` | 2 | 2 | keep | - | It reads the Worker source for error codes and checks that the session log knows each one. It guards against an empty list. | full |
| `src/worker/index.test.ts` | 17 | 17 | not reviewed | keep | It proves that the access check runs before each API route, and that the console gets no token text. | scanned: list of test titles and matchers |
| `src/worker/keys.test.ts` | 10 | 10 | not reviewed | keep | It checks the key load and that an error holds no key text. | scanned: list of test titles and matchers |
| `src/worker/model.test.ts` | 74 | 160 | not reviewed | keep | It proves the one adapter: no output cap, no reasoning cap, each reply form, and no platform text in an error. | scanned: list of test titles and matchers |
| `src/worker/model-transcribe.test.ts` | 10 | 28 | not reviewed | keep | It checks the transcribe adapter, the unsure reply, and the abort. | scanned: list of test titles and matchers |
| `src/worker/one-fetch.test.ts` | 2 | 11 | keep | - | It proves by a source walk that the Worker calls the global `fetch` once, in arden-sink.ts. It tests its own walk with 10 samples. | full |
| `src/worker/prompts/build-page.test.ts` | 23 | 51 | not reviewed | keep | The schema, order, cache, and 25 refused inputs are behaviour. About half of the tests pin sentences of the prompt. | scanned: list of test titles and matchers |
| `src/worker/prompts/build-plan.test.ts` | 14 | 30 | not reviewed | keep | The schema, order, and refused inputs are behaviour. Some tests pin sentences of the prompt. | scanned: list of test titles and matchers |
| `src/worker/prompts/case-request.test.ts` | 8 | 8 | not reviewed | keep | It checks the message order, the fixed key order, and that no record value enters the fixed part. | scanned: list of test titles and matchers |
| `src/worker/prompts/case-status.test.ts` | 7 | 7 | not reviewed | keep | It checks the map between status labels and Clef ids in both directions. | scanned: list of test titles and matchers |
| `src/worker/prompts/chat.test.ts` | 2 | 12 | keep | - | Twelve sentence pins of the chat system text. E7 measures the result. The pins only stop a deletion by accident. | full |
| `src/worker/prompts/choose-option.test.ts` | 6 | 6 | not reviewed | keep | It checks the Clef inputs and the map from an answer id to the option of the list. | scanned: list of test titles and matchers |
| `src/worker/prompts/extract-facts.test.ts` | 8 | 8 | not reviewed | merge | Six of eight tests pin one sentence each. Make one table of the sentences. Keep the message test. | scanned: list of test titles and matchers |
| `src/worker/prompts/map-submission.test.ts` | 24 | 24 | merge | - | Seventeen of 24 tests pin sentences of the prompt. Each has a decision and a date. Make one table. Keep the order, size, and schema tests. | part: test titles and matchers, lines 55 to 110 in full |
| `src/worker/prompts/one-change.test.ts` | 44 | 44 | merge | - | About 30 of 44 tests pin sentences. Keep the schema, order, cache prefix, and rule number tests. The test at line 16 compares a constant with its text. | part: test titles and matchers, lines 15 to 130 in part |
| `src/worker/prompts/rules-request.test.ts` | 9 | 9 | not reviewed | keep | It checks the message order, the cache prefix, and the fixed key order. Four tests pin sentences. | scanned: list of test titles and matchers |
| `src/worker/prompts/transcribe.test.ts` | 3 | 3 | not reviewed | keep | It checks the order and the size limit of the Whisper prompt. | scanned: list of test titles and matchers |
| `src/worker/prompts/write-submission.test.ts` | 7 | 16 | not reviewed | keep | It checks the parse, no cap, the permitted ids, and that question text goes as data. | scanned: list of test titles and matchers |
| `src/worker/routes/act-build-page.test.ts` | 15 | 27 | not reviewed | keep | It runs the real route with a fake AI. It checks one model call, no other `fetch`, the 403, and a console with no text. | scanned: list of test titles and matchers |
| `src/worker/routes/act-build-plan.test.ts` | 17 | 26 | not reviewed | keep | It checks that each section is in exactly one page or has a reason. That is the coverage rule of a sliced job. | scanned: list of test titles and matchers |
| `src/worker/routes/act-choose-option.test.ts` | 13 | 36 | not reviewed | keep | It checks the option choice, the 413 before the call, and that a model error never picks a default. | scanned: list of test titles and matchers |
| `src/worker/routes/act-extract-facts.test.ts` | 9 | 16 | not reviewed | keep | It checks that code makes the fact ids and drops a fact whose quote is not in the submission. | scanned: list of test titles and matchers |
| `src/worker/routes/act-map-submission.test.ts` | 24 | 48 | not reviewed | keep | It checks the unit coverage, the 413 with no cut, and the refusal of an unknown fact id. | scanned: list of test titles and matchers |
| `src/worker/routes/act-read-page.test.ts` | 12 | 30 | not reviewed | keep | It checks the vision call, each refused input, and a console with no image byte. | scanned: list of test titles and matchers |
| `src/worker/routes/act.test.ts` | 92 | 222 | not reviewed | keep | It checks each act task: the 400, 403, 413, and 415 replies, no cap, and that the route applies nothing. The task blocks repeat one pattern. | scanned: list of test titles and matchers |
| `src/worker/routes/act-write-submission.test.ts` | 3 | 6 | not reviewed | keep | It checks one model call with no cap and a log with no body value. | scanned: list of test titles and matchers |
| `src/worker/routes/chat.test.ts` | 26 | 46 | not reviewed | keep | It checks the stream, the abort, the limit for each user, and the flag. It has two real waits. | scanned: list of test titles and matchers |
| `src/worker/routes/convert.test.ts` | 22 | 22 | not reviewed | keep | It checks the conversion, each size limit, and that the text is never cut. | scanned: list of test titles and matchers |
| `src/worker/routes/transcribe.test.ts` | 18 | 37 | not reviewed | keep | It checks the route, the limit for each user, the cost, and the flag. | scanned: list of test titles and matchers |
| `src/worker/routes/usage.test.ts` | 9 | 33 | not reviewed | keep | It checks one job-summary event, 19 refused bodies, and the limit for each user. | scanned: list of test titles and matchers |
| `src/worker/ui.test.ts` | 46 | 73 | not reviewed | keep | It proves the page gate, the security headers, the CSP, and that ASSETS gets no Cookie header. | scanned: list of test titles and matchers |
| `src/worker/usage/arden-sink.test.ts` | 12 | 31 | not reviewed | keep | It checks the one permitted SchemeServe call: the System token, three headers, no second try, and the 3 s stop. | scanned: list of test titles and matchers |
| `src/worker/usage/collector.test.ts` | 5 | 5 | not reviewed | keep | It checks the usage event of one request. | scanned: list of test titles and matchers |
| `src/worker/usage-rates.test.ts` | 3 | 6 | keep | - | It checks that the rate table has each model of the Worker. | full |
| `src/worker/usage/signing.test.ts` | 16 | 54 | not reviewed | keep | It checks the System token: exact claims, sink permissions only, 120 s life, and that it does not open Assist. | scanned: list of test titles and matchers |
| `src/worker/usage/sink.test.ts` | 4 | 4 | not reviewed | keep | It checks delivery inside waitUntil and that a sink failure does not fail the request. | scanned: list of test titles and matchers |
| `src/worker/usage/usage-delivery.test.ts` | 2 | 2 | not reviewed | keep | It checks one record of ids and counts, and the off-switch. | scanned: list of test titles and matchers |
| `src/worker/usage/usage-route.test.ts` | 19 | 36 | not reviewed | keep | It checks the usage event of each route and that the observer changes no model input and no reply. | scanned: list of test titles and matchers |

## `src/domain/change`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/domain/change/add-insurer.test.ts` | 26 | 37 | not reviewed | keep | It checks the parse, each refusal with its reason, and that a clear of an insurer never applies. | scanned: list of test titles and matchers |
| `src/domain/change/add-page.test.ts` | 20 | 22 | not reviewed | keep | It checks each rule for a new page and the read-back of the saved set. | scanned: list of test titles and matchers |
| `src/domain/change/apply-add-columns.test.ts` | 9 | 13 | not reviewed | keep | It checks the result in Core's read form and that the input does not change. | scanned: list of test titles and matchers |
| `src/domain/change/apply-add-option.test.ts` | 3 | 3 | not reviewed | keep | It checks the exact set and the one diff entry. | scanned: list of test titles and matchers |
| `src/domain/change/apply-add-question.test.ts` | 9 | 9 | not reviewed | keep | It checks the place of the new question and Core's spelling. One mutation failed 8 tests in two files. | scanned: list of test titles and matchers |
| `src/domain/change/apply-add-table.test.ts` | 21 | 37 | not reviewed | keep | It checks each rule of a new table against Core's limits. | scanned: list of test titles and matchers |
| `src/domain/change/apply-duplicate.test.ts` | 3 | 3 | not reviewed | keep | It checks that a duplicate changes nothing. | scanned: list of test titles and matchers |
| `src/domain/change/apply-remove-question.test.ts` | 3 | 3 | not reviewed | keep | It checks that the entry has the whole value from before the change. | scanned: list of test titles and matchers |
| `src/domain/change/apply.test.ts` | 5 | 10 | not reviewed | keep | It proves that apply never changes a frozen input set. A mutation failed it. | scanned: list of test titles and matchers |
| `src/domain/change/apply-update-column.test.ts` | 12 | 26 | not reviewed | keep | It checks each column field and what happens to the options on a type change. | scanned: list of test titles and matchers |
| `src/domain/change/apply-update-option.test.ts` | 2 | 2 | not reviewed | keep | It checks the exact set and the one diff entry. | scanned: list of test titles and matchers |
| `src/domain/change/apply-update-question.test.ts` | 4 | 8 | not reviewed | keep | It checks each field and the before value of a field that the question does not have. | scanned: list of test titles and matchers |
| `src/domain/change/can-build.test.ts` | 3 | 3 | not reviewed | keep | It checks that each model operation has a place in the list of what Assist can build. | scanned: list of test titles and matchers |
| `src/domain/change/change-system-id.test.ts` | 43 | 67 | not reviewed | keep | It checks each block of a system id change: reserved names, rate names, case, and modifiers. | scanned: list of test titles and matchers |
| `src/domain/change/context.test.ts` | 27 | 90 | not reviewed | keep | It proves the curated context: listed keys only, no answer or client field, and 59 refused inputs with no value in the message. | scanned: list of test titles and matchers |
| `src/domain/change/coverage.test.ts` | 27 | 52 | keep | - | It proves that the coverage list names each match that the plan does not change. Five lines compare a reason with its text. | part: test titles and matchers, lines 185 to 296 in part |
| `src/domain/change/diff.test.ts` | 22 | 22 | not reviewed | keep | It proves the before and after values of each entry. A swap of the two values failed 71 tests in two files. | scanned: list of test titles and matchers |
| `src/domain/change/lookup-questions.test.ts` | 31 | 50 | not reviewed | keep | It checks each lookup rule and that an unknown lookup id is refused. | scanned: list of test titles and matchers |
| `src/domain/change/lookups.test.ts` | 16 | 16 | not reviewed | keep | It checks the shortlist match of lookup names. | scanned: list of test titles and matchers |
| `src/domain/change/one-change-schema.test.ts` | 19 | 19 | not reviewed | keep | It keeps the model schema equal to the parser, so strict mode cannot accept what code refuses. | scanned: list of test titles and matchers |
| `src/domain/change/one-change.test.ts` | 86 | 156 | not reviewed | keep | It checks the parse and each check of one change. Each issue holds no input value. | scanned: list of test titles and matchers |
| `src/domain/change/quote-type-flags.test.ts` | 10 | 20 | not reviewed | keep | It checks the three quote-type flags through parse, check, apply, and diff. | scanned: list of test titles and matchers |
| `src/domain/change/rating-names.test.ts` | 32 | 43 | not reviewed | keep | It checks the rating rebuild and each block of a rating that Assist cannot rebuild exactly. | scanned: list of test titles and matchers |
| `src/domain/change/read-back.test.ts` | 46 | 144 | not reviewed | keep | It proves the read-back compare: 98 table cases pass Core's changed form, and each other difference is a mismatch row. Three mutations failed tests. | scanned: list of test titles and matchers |
| `src/domain/change/remove-effects.test.ts` | 4 | 4 | not reviewed | keep | It checks the triggers and validators that name a deleted question. | scanned: list of test titles and matchers |
| `src/domain/change/rule-test-values.test.ts` | 9 | 9 | not reviewed | keep | It checks the rule test value changes, with the before value from the record. | scanned: list of test titles and matchers |
| `src/domain/change/set-insurer.test.ts` | 31 | 45 | not reviewed | keep | It checks the name match of an insurer and that the context holds no insurer id. | scanned: list of test titles and matchers |
| `src/domain/change/system-id-apply.test.ts` | 30 | 34 | not reviewed | keep | It checks each reference of a changed system id and the read-back of the saved set. | scanned: list of test titles and matchers |
| `src/domain/change/system-id-group.test.ts` | 31 | 31 | not reviewed | keep | It checks a group of system id changes, swaps included, and each block. | scanned: list of test titles and matchers |
| `src/domain/change/system-id-list.test.ts` | 30 | 34 | not reviewed | keep | It checks the parse of a list of system id items and each blocked item. | scanned: list of test titles and matchers |
| `src/domain/change/system-id-references.test.ts` | 21 | 21 | not reviewed | keep | It checks each place that can name a system id, and lists each place that Assist did not read. | scanned: list of test titles and matchers |
| `src/domain/change/text-tokens.test.ts` | 13 | 13 | not reviewed | keep | It checks the token change in a text, byte for byte, and each block. | scanned: list of test titles and matchers |
| `src/domain/change/write-plan-store.test.ts` | 19 | 19 | not reviewed | keep | It proves that the stored write plan holds hashes and names, no whole text, and no plan of another user. | scanned: list of test titles and matchers |
| `src/domain/change/write-steps.test.ts` | 11 | 11 | not reviewed | keep | It checks the order of the write steps and what each step depends on. | scanned: list of test titles and matchers |
| `src/domain/change/write-steps-text.test.ts` | 5 | 5 | not reviewed | keep | It checks the endorsement and email template steps of a write plan. | scanned: list of test titles and matchers |

## `src/domain/checks`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/domain/checks/all-checks.test.ts` | 8 | 8 | not reviewed | keep | One set has exactly one fault for each check. It proves that each check finds its fault and no other. Two mutations failed it. | scanned: list of test titles and matchers |
| `src/domain/checks/case/back-to-draft.test.ts` | 3 | 3 | not reviewed | keep | It checks when the warning shows. One test pins a word of the source text. | scanned: list of test titles and matchers |
| `src/domain/checks/case/emails-are-real.test.ts` | 3 | 5 | not reviewed | keep | It checks that the warning shows on each environment but dev. | scanned: list of test titles and matchers |
| `src/domain/checks/case/ends-the-case.test.ts` | 3 | 6 | not reviewed | keep | It checks the targets that end a case. | scanned: list of test titles and matchers |
| `src/domain/checks/case/on-cover-from-status.test.ts` | 5 | 7 | not reviewed | keep | It checks the status guard of Core for On Cover. | scanned: list of test titles and matchers |
| `src/domain/checks/case/referred-to-on-cover.test.ts` | 4 | 4 | not reviewed | keep | It checks the referral guard of Core. | scanned: list of test titles and matchers |
| `src/domain/checks/case/rule-test-open.test.ts` | 5 | 6 | not reviewed | keep | It checks the warning for a rule test with an open question. | scanned: list of test titles and matchers |
| `src/domain/checks/case/run-status-checks.test.ts` | 5 | 5 | not reviewed | keep | It checks the order of the seven warnings and that a warning never blocks. | scanned: list of test titles and matchers |
| `src/domain/checks/case/same-status.test.ts` | 4 | 4 | not reviewed | keep | It checks the exact compare of the status label. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/composite-suffix-conflict.test.ts` | 7 | 7 | not reviewed | keep | It checks the check against Core's generated names. The first test pins the citation text. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/control-type-known.test.ts` | 11 | 11 | not reviewed | keep | It checks the type list of Core and the target of each finding. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/form-name-whitespace.test.ts` | 9 | 9 | not reviewed | keep | It checks the white space rule of .NET, which differs from JavaScript. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/main-risk-group.test.ts` | 4 | 4 | keep | - | It checks pass, fail, and not evaluated. Two mutations failed it. | part: test titles and matchers, source read |
| `src/domain/checks/fail/modifier-insurer-values.test.ts` | 7 | 7 | not reviewed | keep | It checks the modifier rule and one finding for each modifier. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/no-load-discount-on-page.test.ts` | 7 | 10 | not reviewed | keep | It checks Core's publish rule for load and discount types. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/required-fields.test.ts` | 36 | 36 | not reviewed | keep | It checks each [Required] annotation of Core, one test for each field, with the null and empty edges. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/reserved-form-name.test.ts` | 9 | 9 | not reviewed | keep | It checks the reserved names with Core's case-sensitive match. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/rule-test-type.test.ts` | 8 | 14 | not reviewed | keep | It checks the rule test types that Core reads. | scanned: list of test titles and matchers |
| `src/domain/checks/fail/unique-form-name.test.ts` | 15 | 15 | not reviewed | keep | It checks each way that two names can be equal for Core. | scanned: list of test titles and matchers |
| `src/domain/checks/name-collisions.test.ts` | 2 | 2 | not reviewed | keep | It checks the calculation-page names of the name index. | scanned: list of test titles and matchers |
| `src/domain/checks/new-name-collisions.test.ts` | 11 | 11 | not reviewed | keep | It checks a new name against both passes of Core. | scanned: list of test titles and matchers |
| `src/domain/checks/plain-words.test.ts` | 11 | 11 | not reviewed | keep | It checks how a finding names a page. The result is text that the person reads. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/include-without-remove.test.ts` | 12 | 12 | not reviewed | keep | It checks the underwriter convention of a `remove` before each add, in run order and scope. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/insurer-few-rules.test.ts` | 8 | 8 | not reviewed | keep | It checks the threshold and that the check does not run with too few insurers. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/missing-manual-twin.test.ts` | 7 | 7 | not reviewed | keep | It checks the twin convention and each reason for not evaluated. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/missing-reference.test.ts` | 11 | 11 | not reviewed | keep | It checks each kind of missing name and each source that was not read. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/run-rule-checks.test.ts` | 6 | 6 | not reviewed | keep | It checks the order, the not evaluated state, and the warning counts. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/same-rule-two-types.test.ts` | 7 | 7 | not reviewed | keep | It checks the convention of one rule under two record types. | scanned: list of test titles and matchers |
| `src/domain/checks/rules/two-document-rules.test.ts` | 36 | 36 | not reviewed | keep | It checks when two document rules can both fire, and keeps the warning in each case that Assist cannot rule out. | scanned: list of test titles and matchers |
| `src/domain/checks/run-checks.test.ts` | 17 | 17 | keep | - | It proves that a failed fail check stops the write and a warn check does not. A mutation failed it. | part: test titles and matchers, lines 150 to 207 in full |
| `src/domain/checks/warn/risk-group-exists.test.ts` | 10 | 10 | not reviewed | keep | It checks Core's case-sensitive match of the risk group name. | scanned: list of test titles and matchers |
| `src/domain/checks/warn/test-question-exists.test.ts` | 31 | 31 | not reviewed | keep | It checks each name that a rule can test, with the case rules of the quote. | scanned: list of test titles and matchers |
| `src/domain/checks/warn/trigger-target-exists.test.ts` | 10 | 10 | not reviewed | keep | It checks the target names that Core keeps on read. | scanned: list of test titles and matchers |
| `src/domain/checks/warn/validator-target-exists.test.ts` | 9 | 9 | not reviewed | keep | It checks the names that Core lists for a validator. | scanned: list of test titles and matchers |

## `src/domain`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/domain/build/acturis-build.fixtures.test.ts` | 11 | 37 | not reviewed | keep | It builds the two approved workbooks and checks that each unit has a state and each fail check passes. It parses both workbooks. | scanned: list of test titles and matchers |
| `src/domain/build/acturis-build.test.ts` | 22 | 37 | not reviewed | keep | It checks the pages, the names, and each choice of the Acturis build on small units. | scanned: list of test titles and matchers |
| `src/domain/build/acturis-coverage.test.ts` | 27 | 47 | not reviewed | keep | It proves the coverage rule of the build: the totals equal the counts of the source, and an open unit blocks. | scanned: list of test titles and matchers |
| `src/domain/build/acturis-read.fixtures.test.ts` | 9 | 9 | keep | - | It proves that the read counts each row of the two workbooks: 190 and 3,402, 338 and 29,199. It parses both workbooks one time. | lines 1 to 40 in full, then test titles and matchers |
| `src/domain/build/acturis-read.test.ts` | 42 | 42 | not reviewed | keep | It checks the read on small sheets, and that each row is in a unit, a failed unit, or a blank row. | scanned: list of test titles and matchers |
| `src/domain/build/acturis-result.test.ts` | 8 | 9 | not reviewed | keep | It checks what blocks the import of a build. | scanned: list of test titles and matchers |
| `src/domain/build/built-bundle.test.ts` | 8 | 13 | not reviewed | keep | It checks the bundle of a build and that the same build goes on with the same import map. | scanned: list of test titles and matchers |
| `src/domain/build/choices.test.ts` | 16 | 26 | not reviewed | keep | It checks the groups and defaults against docs/acturis-conventions.md, and each bad choice. | scanned: list of test titles and matchers |
| `src/domain/build/conventions.test.ts` | 6 | 14 | not reviewed | keep | It keeps the convention table equal to the document. Five tests do not run in the Workers repo copy. | scanned: list of test titles and matchers |
| `src/domain/build/coverage.test.ts` | 14 | 14 | not reviewed | keep | It proves that a unit with no record is failed, and that a repeated or unknown unit blocks. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/file-guard.test.ts` | 1 | 1 | not reviewed | keep | One test. A section that throws gives a failed section, and the other sections are read. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/file.test.ts` | 23 | 69 | not reviewed | keep | It checks the endorsement file in both directions and 32 kinds of wording that a section refuses. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/load.test.ts` | 27 | 27 | not reviewed | keep | It checks the state of each section of a load, and that the total equals the section count. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/markdown.test.ts` | 16 | 49 | not reviewed | keep | It checks the Markdown and HTML conversion with 35 round-trip rows. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/tag.test.ts` | 6 | 6 | not reviewed | keep | It checks the tag reader. | scanned: list of test titles and matchers |
| `src/domain/build/endorsements/wording.test.ts` | 8 | 8 | not reviewed | keep | It checks that only allowed tags stay and that a script stays text. | scanned: list of test titles and matchers |
| `src/domain/build/fixed-pages.test.ts` | 44 | 52 | not reviewed | keep | It checks the copy of the fixed pages of a reference scheme and each report. | scanned: list of test titles and matchers |
| `src/domain/build/hand-over.test.ts` | 19 | 23 | not reviewed | keep | It checks each reason that stops the hand-over of a build to the import. | scanned: list of test titles and matchers |
| `src/domain/build/lookups.fixtures.test.ts` | 4 | 8 | not reviewed | keep | It checks the lookups of the two workbooks and that the bundle passes the whole check. | scanned: list of test titles and matchers |
| `src/domain/build/lookups.test.ts` | 17 | 20 | not reviewed | keep | It checks when the build makes a lookup, and its name and rows. | scanned: list of test titles and matchers |
| `src/domain/build/multi-page-settings.test.ts` | 21 | 37 | not reviewed | keep | It checks the key question and the system id of a MultiPage, and each refusal. | scanned: list of test titles and matchers |
| `src/domain/build/names.test.ts` | 23 | 23 | not reviewed | keep | It checks the form names of the build against the name rules of SchemeServe. | scanned: list of test titles and matchers |
| `src/domain/build/new-scheme-set.test.ts` | 2 | 2 | not reviewed | keep | It checks the default set of a new scheme and that it passes each fail check. | scanned: list of test titles and matchers |
| `src/domain/build/once-per-source.test.ts` | 3 | 3 | not reviewed | keep | It checks the cache for one source. | scanned: list of test titles and matchers |
| `src/domain/build/page-split.test.ts` | 8 | 8 | not reviewed | keep | It checks the page choice of sections. | scanned: list of test titles and matchers |
| `src/domain/build/reference-bundle.test.ts` | 9 | 9 | not reviewed | keep | It checks what the build takes from a reference bundle and what it refuses. | scanned: list of test titles and matchers |
| `src/domain/build/reference-settings.test.ts` | 4 | 27 | not reviewed | keep | It checks the class of each scheme setting. | scanned: list of test titles and matchers |
| `src/domain/build/repeats.test.ts` | 44 | 58 | not reviewed | keep | It checks repeated parts, the MultiPage of each, and the limits. | scanned: list of test titles and matchers |
| `src/domain/build/schemeserve-rules.test.ts` | 9 | 26 | not reviewed | keep | It keeps the rule records equal to docs/schemeserve-rules.md and to the checks. Two tests do not run in the Workers repo copy. | scanned: list of test titles and matchers |
| `src/domain/build/spec-build.test.ts` | 69 | 94 | not reviewed | keep | It checks the sliced build: each section has a state, a failed section can run again, and a built section is never undone. | scanned: list of test titles and matchers |
| `src/domain/build/spec-conditions.test.ts` | 63 | 74 | not reviewed | keep | It checks the conditions of a build in the form that Core reads, and records each one that is not built with its reason. | scanned: list of test titles and matchers |
| `src/domain/build/spec-plan.test.ts` | 15 | 24 | not reviewed | keep | It proves the plan rule: each section is in exactly one page or in notUsed. | scanned: list of test titles and matchers |
| `src/domain/build/spec-result.test.ts` | 23 | 23 | not reviewed | keep | It checks what blocks the result of a specification build. | scanned: list of test titles and matchers |
| `src/domain/build/spec-rule-notes.test.ts` | 18 | 46 | not reviewed | keep | It checks the notes for the SchemeServe conventions and that a note never blocks. | scanned: list of test titles and matchers |
| `src/domain/build/spec-sections.test.ts` | 15 | 15 | not reviewed | keep | It checks the split of a specification into sections and that each character stays. | scanned: list of test titles and matchers |
| `src/domain/build/triggers.test.ts` | 4 | 4 | not reviewed | keep | It checks the trigger records of the units. | scanned: list of test titles and matchers |
| `src/domain/build/xlsx.fixtures.test.ts` | 3 | 3 | not reviewed | keep | It checks the XLSX reader on the two workbooks. | scanned: list of test titles and matchers |
| `src/domain/build/xlsx.test.ts` | 21 | 21 | not reviewed | keep | It checks the XLSX reader on small files and each refused file. | scanned: list of test titles and matchers |
| `src/domain/bundle/add-pages.test.ts` | 24 | 24 | not reviewed | keep | It checks the add of new pages to an existing scheme and each block. | scanned: list of test titles and matchers |
| `src/domain/bundle/batch.test.ts` | 17 | 17 | not reviewed | keep | It proves that each unit is in exactly one batch and that split lookups join back to the same rows, for random seeds. | scanned: list of test titles and matchers |
| `src/domain/bundle/check.test.ts` | 48 | 108 | not reviewed | keep | It proves the whole-bundle check: hash, size, each unit in one batch, and 60 refused manifests. | scanned: list of test titles and matchers |
| `src/domain/bundle/compare-read.test.ts` | 5 | 5 | not reviewed | keep | It checks the read of a bundle for the compare. | scanned: list of test titles and matchers |
| `src/domain/bundle/compare.test.ts` | 44 | 51 | not reviewed | keep | It checks the match of questions between two sets and that text never matches across pages. | scanned: list of test titles and matchers |
| `src/domain/bundle/cut.test.ts` | 29 | 29 | not reviewed | keep | It checks the cut by risk group and by insurer, and lists each lost item as unmoved. | scanned: list of test titles and matchers |
| `src/domain/bundle/endorsement-create-check.test.ts` | 5 | 5 | not reviewed | keep | It checks Core's required fields of an endorsement with the white space rule of .NET. | scanned: list of test titles and matchers |
| `src/domain/bundle/endorsement-label.test.ts` | 7 | 7 | not reviewed | keep | It checks the label of an endorsement in the import view. | scanned: list of test titles and matchers |
| `src/domain/bundle/endorsement-update.test.ts` | 19 | 19 | not reviewed | keep | It proves that an update shows before from the target and after from the bundle, and replaces three fields only. | scanned: list of test titles and matchers |
| `src/domain/bundle/hash.test.ts` | 2 | 2 | not reviewed | keep | Two tests with known SHA-256 values. | scanned: list of test titles and matchers |
| `src/domain/bundle/historic.test.ts` | 9 | 9 | not reviewed | keep | It checks the signals that mark a rule as historic. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-choices.test.ts` | 21 | 21 | not reviewed | keep | It proves that browser storage gets only ids, names, and scheme configuration, and that a stored value with an unknown field is refused. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-map.test.ts` | 29 | 29 | not reviewed | keep | It proves the import map. The tests cover one target for each key, and a stored map with a field that is not an id or a name is refused. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-add-pages.test.ts` | 14 | 14 | not reviewed | keep | It checks the add step and Publish in the plan of an existing scheme. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-endorsement.test.ts` | 7 | 7 | not reviewed | keep | It checks the update step of a matched endorsement. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-existing.test.ts` | 19 | 19 | not reviewed | keep | It checks the plan for an existing scheme and each block of a rule. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-questions.test.ts` | 9 | 9 | not reviewed | keep | It checks the block for a question name that the target does not have. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-ratings.test.ts` | 26 | 27 | not reviewed | keep | It checks the ratings step and names the live rating that a post would replace. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-risk-groups.test.ts` | 4 | 4 | not reviewed | keep | It checks the block for a risk group with no match. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-rule-match.test.ts` | 13 | 13 | not reviewed | keep | It checks that an equal rule is skipped by default and that the plan waits for each read by id. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-saved-questions.test.ts` | 7 | 7 | not reviewed | keep | It checks the saved name choices of an earlier run. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan-template-ids.test.ts` | 4 | 4 | not reviewed | keep | It checks the token changes of a template in the plan. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-plan.test.ts` | 59 | 65 | not reviewed | keep | It proves the import plan. The tests cover step order, dependencies, blocks for an id with no mapping. They also prove that no source id is the target of a mapped need. | scanned: list of test titles and matchers |
| `src/domain/bundle/import-set.test.ts` | 7 | 13 | not reviewed | keep | It checks the read-back of the conditions of an imported set. | scanned: list of test titles and matchers |
| `src/domain/bundle/later-batch.test.ts` | 8 | 8 | not reviewed | keep | It checks that a later batch needs each earlier batch loaded or done with the same hash. | scanned: list of test titles and matchers |
| `src/domain/bundle/manifest.test.ts` | 22 | 23 | not reviewed | keep | It checks the manifest and that it has no field for a user, an account, or a token. | scanned: list of test titles and matchers |
| `src/domain/bundle/mapping.test.ts` | 57 | 59 | not reviewed | keep | It proves the id mapping between environments: an exact name matches, any doubt needs a choice, and a source id is never the target. | scanned: list of test titles and matchers |
| `src/domain/bundle/question-map.test.ts` | 11 | 11 | not reviewed | keep | It checks the map of question names in rules. | scanned: list of test titles and matchers |
| `src/domain/bundle/question-name-choices.test.ts` | 13 | 13 | not reviewed | keep | It checks the stored name choices for a target scheme. | scanned: list of test titles and matchers |
| `src/domain/bundle/question-set.test.ts` | 20 | 20 | not reviewed | keep | It checks the question-set units, the id slots, and that the bundle keeps no account id. | scanned: list of test titles and matchers |
| `src/domain/bundle/rating-csv.test.ts` | 31 | 31 | not reviewed | keep | It checks the rating file in Core's CSV form and each row that it refuses. | scanned: list of test titles and matchers |
| `src/domain/bundle/rating-import.test.ts` | 29 | 31 | not reviewed | keep | It checks the post body of a rating with target ids only, and each block and warning. | scanned: list of test titles and matchers |
| `src/domain/bundle/rating-lookups.test.ts` | 26 | 26 | not reviewed | keep | It checks the lookups that a rating names, with the name match of SQL. | scanned: list of test titles and matchers |
| `src/domain/bundle/rating-plan.test.ts` | 57 | 58 | not reviewed | keep | It checks which ratings the import posts, and that it never posts to a group that it did not read. | scanned: list of test titles and matchers |
| `src/domain/bundle/ratings.test.ts` | 22 | 22 | not reviewed | keep | It checks the id slots of a rating and that a number that only looks like an id gets no slot. | scanned: list of test titles and matchers |
| `src/domain/bundle/rating-strip.test.ts` | 26 | 26 | not reviewed | keep | It checks the strip of historic tables from a rating post. | scanned: list of test titles and matchers |
| `src/domain/bundle/read.test.ts` | 8 | 8 | not reviewed | keep | It checks the read of a zip and each refused file. | scanned: list of test titles and matchers |
| `src/domain/bundle/remap.test.ts` | 20 | 20 | not reviewed | keep | It proves that the remap blocks an id with no target and never falls back to the source id. A mutation failed 3 tests. | scanned: list of test titles and matchers |
| `src/domain/bundle/risk-group-map.test.ts` | 11 | 11 | not reviewed | keep | It checks the map of risk groups by exact name. | scanned: list of test titles and matchers |
| `src/domain/bundle/rule-match.test.ts` | 19 | 19 | not reviewed | keep | It checks the pairs of equal rules between the bundle and the target. | scanned: list of test titles and matchers |
| `src/domain/bundle/rules.test.ts` | 21 | 21 | not reviewed | keep | It checks the rule units, the id slots, and that a deleted condition is left out. | scanned: list of test titles and matchers |
| `src/domain/bundle/scheme-record.test.ts` | 16 | 16 | not reviewed | keep | It checks the scheme record of a bundle: no source id, account id, user id, or email value. | scanned: list of test titles and matchers |
| `src/domain/bundle/scheme.test.ts` | 81 | 81 | keep | - | It proves the export: each item read is held, a reference, or unmoved with a reason. That is the no-silent-truncation rule. | part: test titles and matchers, lines 322 to 340 in full |
| `src/domain/bundle/settings-access.test.ts` | 7 | 7 | not reviewed | keep | It checks the settings that a session outside AdmSuperUsers cannot send, with no setting value in a note. | scanned: list of test titles and matchers |
| `src/domain/bundle/shape.test.ts` | 7 | 8 | not reviewed | keep | It checks the zip and separate-file shapes and the stop when a batch file no longer has its hash. | scanned: list of test titles and matchers |
| `src/domain/bundle/slots.test.ts` | 13 | 13 | not reviewed | keep | It checks when an id slot fits its body. | scanned: list of test titles and matchers |
| `src/domain/bundle/summary.test.ts` | 20 | 22 | not reviewed | keep | It checks the summary file by its lines. The file is a product output that the person reads. | scanned: list of test titles and matchers |
| `src/domain/bundle/target-scheme.test.ts` | 27 | 29 | not reviewed | keep | It checks the read of the target scheme and refuses a rule list when a rule has no id. This way, the read drops no rule without a message. | scanned: list of test titles and matchers |
| `src/domain/bundle/template-ids.test.ts` | 20 | 22 | not reviewed | keep | It checks the token map inside a DOCX template, and that only the mapped text differs. | scanned: list of test titles and matchers |
| `src/domain/bundle/template-pick.test.ts` | 20 | 20 | not reviewed | keep | It checks the pick of a template for an id that the bundle does not hold. | scanned: list of test titles and matchers |
| `src/domain/bundle/templates.test.ts` | 7 | 7 | not reviewed | keep | It checks the template units and that the signed file link never enters the record. | scanned: list of test titles and matchers |
| `src/domain/bundle/template-type.test.ts` | 4 | 13 | not reviewed | keep | It checks the offer to set a template type to the type of its file. | scanned: list of test titles and matchers |
| `src/domain/bundle/unheld-templates.test.ts` | 5 | 5 | not reviewed | keep | It checks the template fields that the import sends empty. | scanned: list of test titles and matchers |
| `src/domain/bundle/write-check.test.ts` | 13 | 13 | not reviewed | keep | It proves the last check before a write: a body with a source id is refused. | scanned: list of test titles and matchers |
| `src/domain/bundle/zip.test.ts` | 2 | 2 | not reviewed | keep | It checks the zip byte for byte. | scanned: list of test titles and matchers |
| `src/domain/case/answers.test.ts` | 21 | 21 | not reviewed | keep | It checks the answer names of Core, the deleted rows, and the search. | scanned: list of test titles and matchers |
| `src/domain/case/case-request-context.test.ts` | 4 | 18 | not reviewed | keep | It checks the fixed key order and 15 refused inputs with no value in the text. | scanned: list of test titles and matchers |
| `src/domain/case/case-request-schema.test.ts` | 5 | 5 | not reviewed | keep | It keeps the model schema equal to the parser. | scanned: list of test titles and matchers |
| `src/domain/case/case-request.test.ts` | 25 | 25 | not reviewed | keep | It checks the parse and that a status proposal is refused when the session cannot write. | scanned: list of test titles and matchers |
| `src/domain/case/clients.test.ts` | 19 | 35 | not reviewed | keep | It checks the client parse and names each item that it leaves out. | scanned: list of test titles and matchers |
| `src/domain/case/history.test.ts` | 16 | 31 | not reviewed | keep | It checks the history parse and gives no latest record when the page is not whole. | scanned: list of test titles and matchers |
| `src/domain/case/record-list.test.ts` | 14 | 29 | not reviewed | keep | It checks the record page parse and names each record that it leaves out. | scanned: list of test titles and matchers |
| `src/domain/case/record-reply.test.ts` | 7 | 26 | not reviewed | keep | It checks the status reply parse and that an issue holds no input value. | scanned: list of test titles and matchers |
| `src/domain/case/referrals.test.ts` | 18 | 23 | not reviewed | keep | It checks the referral parse and never says that a case has no referrals when the read had a problem. | scanned: list of test titles and matchers |
| `src/domain/case/statuses.test.ts` | 6 | 6 | keep | - | It checks the status labels in Core's order. The test at line 55 only checks that a source comment cites a file. | part: test titles and matchers, lines 50 to 64 in full |
| `src/domain/case/status-proposal.test.ts` | 14 | 15 | not reviewed | keep | It proves that the before value comes from the record and never from model text, and that live with no write gives no step. | scanned: list of test titles and matchers |
| `src/domain/case/status-read-back.test.ts` | 29 | 56 | not reviewed | keep | It proves that the result is never done from the reply alone. The read after the change decides. | scanned: list of test titles and matchers |
| `src/domain/chat/hide-request.test.ts` | 5 | 8 | not reviewed | keep | It checks that each known value is hidden in each message kind, and that a field with no rule throws. | scanned: list of test titles and matchers |
| `src/domain/chat/index-text.test.ts` | 6 | 6 | not reviewed | keep | It checks the pages of a long list and that the last page says what it leaves out. | scanned: list of test titles and matchers |
| `src/domain/chat/named-page.test.ts` | 2 | 7 | not reviewed | keep | It checks how a request names a page. | scanned: list of test titles and matchers |
| `src/domain/chat/proposal-claim.test.ts` | 4 | 23 | not reviewed | keep | It checks when a reply claims a write that did not occur. Twenty-one table rows give the edges. | scanned: list of test titles and matchers |
| `src/domain/chat/registry.test.ts` | 35 | 68 | not reviewed | keep | It checks each chat tool: closed schema, no host or URL argument, and that a refused call does not run. | scanned: list of test titles and matchers |
| `src/domain/chat/request.test.ts` | 5 | 36 | not reviewed | keep | It checks the chat request and 33 refused bodies. | scanned: list of test titles and matchers |
| `src/domain/chat/said.test.ts` | 13 | 26 | not reviewed | keep | It proves that a proposal gets only words that the person said, and that a typed yes alone starts nothing. | scanned: list of test titles and matchers |
| `src/domain/chat/sources.test.ts` | 15 | 19 | not reviewed | keep | It proves that the chat sends only the sources that the person turned on. | scanned: list of test titles and matchers |
| `src/domain/chat/source-text.test.ts` | 2 | 2 | not reviewed | keep | It checks the marks around source text, so that a source cannot end its own mark. | scanned: list of test titles and matchers |
| `src/domain/chat/stream.test.ts` | 9 | 20 | not reviewed | keep | It checks the stream events at each chunk size and gives lost for a broken stream. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/case.test.ts` | 17 | 23 | not reviewed | keep | It checks that a case gives no data with the source off, and that a credential is held back. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/checks.test.ts` | 10 | 15 | not reviewed | keep | It checks the check results that the chat gives, in pages, with what did not run. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/library.test.ts` | 27 | 39 | keep | - | It checks the library tools, the pages of a long body, and that each field marked shown changes the result. | part: test titles and matchers, lines 282 to 297 in full |
| `src/domain/chat/tools/propose-scheme.test.ts` | 26 | 55 | not reviewed | keep | It proves that the proposal tool sends only the words of the person and opens nothing for a typed yes. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/rules.test.ts` | 19 | 25 | keep | - | It checks the rule text, the held-back parameters, and that each field marked shown changes the result. | part: test titles and matchers, lines 170 to 190 in full |
| `src/domain/chat/tools/scheme-in-result.test.ts` | 11 | 11 | not reviewed | keep | It checks that each tool result names the scheme that it read. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/search.test.ts` | 25 | 44 | not reviewed | keep | It checks the search and that it never says that a source was searched in full when it was not. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/submission.test.ts` | 10 | 14 | not reviewed | keep | It checks that a submission gives no data with the source off or with Hide personal data. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/synthetic.test.ts` | 16 | 28 | not reviewed | keep | It checks the synthetic tool and that no secret value leaves it. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/views.test.ts` | 22 | 41 | not reviewed | keep | It checks the view tools. Many assertions check the call of a spy, which is the port contract of the tool. | scanned: list of test titles and matchers |
| `src/domain/chat/tools/work.test.ts` | 11 | 21 | not reviewed | keep | It checks the rule test and compare tools and each refused argument. | scanned: list of test titles and matchers |
| `src/domain/chat/turn.test.ts` | 21 | 26 | not reviewed | keep | It checks the limits of a chat turn: 12 model calls, 20 tool calls, and a pause at a repeated call. | scanned: list of test titles and matchers |
| `src/domain/chat/visible-text.test.ts` | 3 | 17 | not reviewed | keep | It checks the removal of characters that a person cannot see. One test compares wall time with 200 ms. | scanned: list of test titles and matchers |
| `src/domain/chat/withheld.test.ts` | 30 | 289 | not reviewed | keep | It proves what the chat holds back: credentials, bank details, and card numbers. It has 289 cases in tables, each with another input. | scanned: list of test titles and matchers |
| `src/domain/environments.test.ts` | 6 | 45 | not reviewed | keep | It proves the four API bases and the hostname map. This is the base of the rule that no call goes to an unknown base. | scanned: list of test titles and matchers |
| `src/domain/formula/evaluate.test.ts` | 104 | 104 | not reviewed | keep | It checks the formula evaluator, and that it gives not evaluated with a reason and never a guess. | scanned: list of test titles and matchers |
| `src/domain/formula/parse.test.ts` | 43 | 51 | not reviewed | keep | It checks the formula parser and each refused form. | scanned: list of test titles and matchers |
| `src/domain/imports.test.ts` | 4 | 24 | not reviewed | keep | It proves that the domain imports nothing from client, worker, or ui, and it tests its own checker with 16 bad samples. | scanned: list of test titles and matchers |
| `src/domain/ingest/accepted-in-play.test.ts` | 7 | 7 | not reviewed | keep | It checks which questions stay in play after an accepted value, as Core reads them. | scanned: list of test titles and matchers |
| `src/domain/ingest/check-mapping.test.ts` | 192 | 219 | keep | - | It proves the mapping check: a fact needs a quote in the text, one disposition, a real destination, and a value that code can prove. It has 219 cases, each with another rule or edge. | part: test titles and matchers, lines 1480 to 1535 in full |
| `src/domain/ingest/conventions.test.ts` | 11 | 11 | not reviewed | keep | It checks the convention rows and counts each row that it cannot use. | scanned: list of test titles and matchers |
| `src/domain/ingest/conversions.test.ts` | 47 | 112 | not reviewed | keep | It checks each proof of a conversion and gives no proof in each doubtful case. It has 112 cases. | scanned: list of test titles and matchers |
| `src/domain/ingest/derived.test.ts` | 64 | 111 | not reviewed | keep | It checks the derived values: age, years since, and bands, with a refusal in each doubtful case. | scanned: list of test titles and matchers |
| `src/domain/ingest/extraction.test.ts` | 20 | 33 | not reviewed | keep | It proves that code makes the fact ids and drops a fact whose quote is not in the submission, with a report. | scanned: list of test titles and matchers |
| `src/domain/ingest/facts.test.ts` | 99 | 137 | not reviewed | keep | It checks the quote match in each layout of a label and its value. Four tests compare wall time with a limit. | scanned: list of test titles and matchers |
| `src/domain/ingest/file-bundle.test.ts` | 10 | 10 | not reviewed | keep | It checks the bundle of files of a submission and the too-long refusal. | scanned: list of test titles and matchers |
| `src/domain/ingest/form-check-value.test.ts` | 23 | 23 | not reviewed | keep | It checks the value that a form issue shows and the offer of the fact value. | scanned: list of test titles and matchers |
| `src/domain/ingest/in-play.test.ts` | 45 | 49 | not reviewed | keep | It checks which questions are in play, with a Core line for each rule, and gives unknown for a rule that code cannot evaluate. | scanned: list of test titles and matchers |
| `src/domain/ingest/long-lists.test.ts` | 12 | 12 | not reviewed | keep | It checks the lists over 255 options, the limit of one Clef call. | scanned: list of test titles and matchers |
| `src/domain/ingest/manual-rows.test.ts` | 24 | 26 | not reviewed | keep | It checks the rows of the manual form. | scanned: list of test titles and matchers |
| `src/domain/ingest/mapping-context.test.ts` | 5 | 18 | not reviewed | keep | It checks the mapping context and 14 refused inputs with fixed text. | scanned: list of test titles and matchers |
| `src/domain/ingest/mapping-schema.test.ts` | 14 | 14 | not reviewed | keep | It keeps the model schema strict: no id field other than a fact id, and an enum of exactly the fact ids of the unit. | scanned: list of test titles and matchers |
| `src/domain/ingest/mime.test.ts` | 13 | 13 | not reviewed | keep | It checks the email reader. | scanned: list of test titles and matchers |
| `src/domain/ingest/mojibake.test.ts` | 11 | 20 | not reviewed | keep | It checks the fix of broken encoding and that real text stays. | scanned: list of test titles and matchers |
| `src/domain/ingest/msg.test.ts` | 10 | 10 | not reviewed | keep | It checks the MSG reader on a built CFB file. | scanned: list of test titles and matchers |
| `src/domain/ingest/never-show.test.ts` | 4 | 4 | not reviewed | keep | It checks the questions and pages that can never show. | scanned: list of test titles and matchers |
| `src/domain/ingest/page-vision.test.ts` | 58 | 113 | not reviewed | keep | It proves that a vision reply is refused when a tick state or an option word differs from the text layer. It has 113 cases. | scanned: list of test titles and matchers |
| `src/domain/ingest/pdf-layout.test.ts` | 71 | 71 | not reviewed | keep | It checks the PDF text layout and marks a page not read in each case that code cannot place a box. | scanned: list of test titles and matchers |
| `src/domain/ingest/proven-conversion.test.ts` | 27 | 28 | not reviewed | keep | It checks that a value that code cannot prove waits for the accept of the person. | scanned: list of test titles and matchers |
| `src/domain/ingest/resolve-conventions.test.ts` | 11 | 11 | not reviewed | keep | It checks that a convention never replaces the answer of the person. | scanned: list of test titles and matchers |
| `src/domain/ingest/resolve.test.ts` | 66 | 66 | not reviewed | keep | It checks the decisions: the 0.80 threshold, no accept of a placeholder, and no Clef answer over the answer of the person. | scanned: list of test titles and matchers |
| `src/domain/ingest/review.test.ts` | 52 | 52 | not reviewed | keep | It checks the facts review: counts, groups, and the place of each quote. | scanned: list of test titles and matchers |
| `src/domain/ingest/rule-match.test.ts` | 17 | 28 | not reviewed | keep | It checks each trigger comparison against Core's lines. | scanned: list of test titles and matchers |
| `src/domain/ingest/set-behaviour.test.ts` | 10 | 12 | not reviewed | keep | It checks the behaviour data of a set for a quote type. | scanned: list of test titles and matchers |
| `src/domain/ingest/shown-because.test.ts` | 16 | 16 | not reviewed | keep | It checks the reason that a question shows, from the answers of the body. | scanned: list of test titles and matchers |
| `src/domain/ingest/submission.test.ts` | 24 | 24 | not reviewed | keep | It checks the submission kinds and limits, and that a text over the limit is refused and never cut. | scanned: list of test titles and matchers |
| `src/domain/ingest/tick-column.test.ts` | 30 | 30 | not reviewed | keep | It checks the read of a tick column and proves nothing in each doubtful layout. | scanned: list of test titles and matchers |
| `src/domain/ingest/units.test.ts` | 40 | 40 | not reviewed | keep | It proves the slices. The tests cover each page in one unit, a refusal and no cut when a part does not fit. They also cover a failed unit leaves its pages not covered. Two mutations failed tests. | scanned: list of test titles and matchers |
| `src/domain/notes/items.test.ts` | 22 | 44 | not reviewed | keep | It checks the notes of items through a system id change. | scanned: list of test titles and matchers |
| `src/domain/notes/note.test.ts` | 7 | 32 | not reviewed | keep | It checks the note key, the letters that VARCHAR holds, and the time form. | scanned: list of test titles and matchers |
| `src/domain/notes/table.test.ts` | 27 | 74 | not reviewed | keep | It checks the notes table and that a text over the limit is refused and never cut. | scanned: list of test titles and matchers |
| `src/domain/office/docx.test.ts` (jsdom) | 30 | 35 | not reviewed | keep | It checks the DOCX writer through a read of the XML. It runs in jsdom for the XML parser. | scanned: list of test titles and matchers |
| `src/domain/office/package.test.ts` (jsdom) | 4 | 6 | not reviewed | keep | It checks the parts of the package and the fixed time of each entry. | scanned: list of test titles and matchers |
| `src/domain/office/xlsx-write.test.ts` (jsdom) | 26 | 62 | not reviewed | keep | It checks the XLSX writer: text stays text, each limit of Excel is refused, and a long text continues in the next row. | scanned: list of test titles and matchers |
| `src/domain/office/xml.test.ts` (jsdom) | 3 | 9 | not reviewed | keep | It checks the XML escape and the characters that XML does not permit. | scanned: list of test titles and matchers |
| `src/domain/privacy/firms.test.ts` | 16 | 46 | not reviewed | keep | It checks that the names of people in a firm name are hidden and that trade words stay. | scanned: list of test titles and matchers |
| `src/domain/privacy/forms.test.ts` | 3 | 40 | not reviewed | keep | It checks the forms of personal data and that the scheme fixtures give no false find. | scanned: list of test titles and matchers |
| `src/domain/privacy/known-values.test.ts` | 5 | 5 | not reviewed | keep | It checks the known values of a client record and of the answers. | scanned: list of test titles and matchers |
| `src/domain/privacy/labels.test.ts` | 38 | 109 | not reviewed | keep | It proves Hide personal data: each value gets a label, and a label never becomes a real value from model text. Three tests compare wall time with 1 s to 3 s. | scanned: list of test titles and matchers |
| `src/domain/privacy/people.test.ts` | 17 | 73 | not reviewed | keep | It checks the labels for two or more people and that a value comes back as written. | scanned: list of test titles and matchers |
| `src/domain/question-set/blank.test.ts` | 3 | 3 | not reviewed | keep | It checks the blank rule of .NET. | scanned: list of test titles and matchers |
| `src/domain/question-set/calculation-page.test.ts` | 1 | 1 | not reviewed | keep | One test. It pins the nine names of Core's calculation page in Core's order. | scanned: list of test titles and matchers |
| `src/domain/question-set/control-types.test.ts` | 10 | 10 | not reviewed | keep | It checks the control type lists against Core's All list. | scanned: list of test titles and matchers |
| `src/domain/question-set/names.test.ts` | 10 | 10 | not reviewed | keep | It checks the name index, with the generated names in Core's order. | scanned: list of test titles and matchers |
| `src/domain/question-set/parse.test.ts` | 19 | 90 | not reviewed | keep | It checks the parser with 62 table rows of missing, wrong, and null values. An issue holds no input value. | scanned: list of test titles and matchers |
| `src/domain/question-set/reserved-names.test.ts` | 3 | 3 | not reviewed | keep | It checks the reserved list against the count and the ends of Core's list. | scanned: list of test titles and matchers |
| `src/domain/question-set/row-facts.test.ts` | 15 | 15 | not reviewed | keep | It checks the facts that a tree row shows. | scanned: list of test titles and matchers |
| `src/domain/question-set/summary.test.ts` | 3 | 3 | not reviewed | keep | It checks the counts and that the summary holds counts only, never values. | scanned: list of test titles and matchers |
| `src/domain/question-set/whitespace.test.ts` | 3 | 3 | not reviewed | keep | It checks the white space characters of .NET. | scanned: list of test titles and matchers |
| `src/domain/quote/adjustment-delta.test.ts` | 18 | 18 | not reviewed | keep | It proves that the before value of an adjustment comes from the record, and that the write body holds only the changes. | scanned: list of test titles and matchers |
| `src/domain/quote/dry-run.test.ts` | 14 | 21 | not reviewed | keep | It checks the read of Core's validation reply and that a 200 is not success. | scanned: list of test titles and matchers |
| `src/domain/quote/proposed-client.test.ts` | 25 | 25 | not reviewed | keep | It checks the client that Core makes from the answers, rule by rule with Core's lines. | scanned: list of test titles and matchers |
| `src/domain/quote/quote-answers.test.ts` | 34 | 49 | not reviewed | keep | It checks the quote body: row names, date tokens, placeholders, and that the inputs do not change. | scanned: list of test titles and matchers |
| `src/domain/quote/quote-proposal.test.ts` | 57 | 57 | not reviewed | keep | It proves the quote proposal: before from the default or the record, `Confirm` blocked for each open item, and no step for a read-only session. | scanned: list of test titles and matchers |
| `src/domain/quote/quote-read-back.test.ts` | 40 | 67 | not reviewed | keep | It proves that the result of a quote write comes from the read record: held, failed, or unknown, never done from a 200 alone. | scanned: list of test titles and matchers |
| `src/domain/quote/quote-request.test.ts` | 53 | 53 | not reviewed | keep | It checks the parse of a quote request body and each refusal. | scanned: list of test titles and matchers |
| `src/domain/rules/compare.test.ts` | 22 | 22 | not reviewed | keep | It checks rule equality and the pairs of the comparison. One test compares wall time with 1 s. | scanned: list of test titles and matchers |
| `src/domain/rules/exclusive-conditions.test.ts` | 4 | 4 | not reviewed | keep | It checks when two values can never be equal, and keeps the doubt in each other case. | scanned: list of test titles and matchers |
| `src/domain/rules/filter.test.ts` | 15 | 15 | not reviewed | keep | It checks the filter state of the rules view. | scanned: list of test titles and matchers |
| `src/domain/rules/formula-words.test.ts` | 16 | 16 | not reviewed | keep | It checks the words of a formula. The words are the result that the underwriter reads. | scanned: list of test titles and matchers |
| `src/domain/rules/insurer-change.test.ts` | 8 | 8 | not reviewed | keep | It checks the list of rules that an insurer change needs. | scanned: list of test titles and matchers |
| `src/domain/rules/live-rule.test.ts` | 2 | 2 | not reviewed | keep | It checks that a deleted condition is left out. | scanned: list of test titles and matchers |
| `src/domain/rules/parse.test.ts` | 18 | 23 | not reviewed | keep | It checks the rule parser and names each rule that it leaves out. | scanned: list of test titles and matchers |
| `src/domain/rules/question-text.test.ts` | 4 | 4 | not reviewed | keep | It checks the map from a form name to the question text. | scanned: list of test titles and matchers |
| `src/domain/rules/readings.test.ts` | 16 | 16 | merge | - | Fourteen of 16 tests pin the words and the source text of a table of assumptions. Keep the test of unique ids and one test that each exported reading is in the list. | lines 38 to 100 in full, then test titles and matchers |
| `src/domain/rules/request-context.test.ts` | 6 | 33 | not reviewed | keep | It checks the context and 29 refused inputs with a fixed message. | scanned: list of test titles and matchers |
| `src/domain/rules/run-order.test.ts` | 18 | 18 | not reviewed | keep | It checks the run order of rules: four scope groups, then priority, then rule id. | scanned: list of test titles and matchers |
| `src/domain/rules/search.test.ts` | 11 | 11 | not reviewed | keep | It checks each place that the rule search reads. | scanned: list of test titles and matchers |
| `src/domain/rules/status-groups.test.ts` | 11 | 11 | not reviewed | keep | It checks the status groups and the counts of the rules view. | scanned: list of test titles and matchers |
| `src/domain/rules/summary.test.ts` | 3 | 3 | not reviewed | keep | It checks the counts of a rule set. | scanned: list of test titles and matchers |
| `src/domain/rules/view-groups.test.ts` | 5 | 5 | not reviewed | keep | It checks the order of the groups in the view. | scanned: list of test titles and matchers |
| `src/domain/rules/view-request-schema.test.ts` | 6 | 6 | not reviewed | keep | It keeps the model schema equal to the parser. | scanned: list of test titles and matchers |
| `src/domain/rules/view-request.test.ts` | 24 | 39 | not reviewed | keep | It checks the parse of a view request and that an issue holds no input value. | scanned: list of test titles and matchers |
| `src/domain/rules/words.test.ts` | 38 | 50 | not reviewed | keep | It checks the words of each condition and action type, and gives no words when a part is unknown. | scanned: list of test titles and matchers |
| `src/domain/rule-test/actions.test.ts` | 3 | 23 | not reviewed | keep | It checks the kind of each action type. | scanned: list of test titles and matchers |
| `src/domain/rule-test/conditions.test.ts` | 45 | 45 | not reviewed | keep | It proves that a condition gives not evaluated, never a guess, in each case that Assist cannot decide. | scanned: list of test titles and matchers |
| `src/domain/rule-test/consequences.test.ts` | 23 | 23 | not reviewed | keep | It checks the consequences block of a status change. A few tests pin the words of a reading. | scanned: list of test titles and matchers |
| `src/domain/rule-test/facts.test.ts` | 29 | 29 | not reviewed | keep | It checks the facts of a case for the rule test and marks a value unknown after a rule that can change it. | scanned: list of test titles and matchers |
| `src/domain/rule-test/operators.test.ts` | 33 | 33 | keep | - | It checks the 13 operators and each .NET regex construct that it refuses. One test compares wall time with 100 ms. | part: test titles and matchers, lines 212 to 224 in full |
| `src/domain/rule-test/run.test.ts` | 64 | 65 | not reviewed | keep | It checks the rule run: order, working answers, questions for the person, and unknown values. | scanned: list of test titles and matchers |
| `src/domain/scheme-doc/facts.test.ts` | 69 | 239 | not reviewed | keep | It checks the facts of a scheme document and gives a gap, never a count, for each part that Assist did not read. It has 239 cases. | scanned: list of test titles and matchers |
| `src/domain/session-log/log.test.ts` | 9 | 26 | not reviewed | keep | It proves that the session log keeps no client data from 11 kinds of input. | scanned: list of test titles and matchers |
| `src/domain/session-log/routes.test.ts` | 3 | 28 | not reviewed | keep | It checks that a route name has no query and no id. | scanned: list of test titles and matchers |
| `src/domain/synthetic/answers.fixtures.test.ts` | 2 | 16 | not reviewed | keep | It checks each rule of the generator for 15 seeds. | scanned: list of test titles and matchers |
| `src/domain/synthetic/answers.test.ts` | 93 | 137 | not reviewed | keep | It checks the answer generator against Core's validation, and that no made-up contact can be real. | scanned: list of test titles and matchers |
| `src/domain/synthetic/bulk-check.test.ts` | 9 | 9 | not reviewed | keep | It checks the groups of a bulk check result. | scanned: list of test titles and matchers |
| `src/domain/synthetic/document.test.ts` (jsdom) | 9 | 9 | not reviewed | keep | It checks the synthetic mark in each section and the proof of each answer. | scanned: list of test titles and matchers |
| `src/domain/synthetic/make-sets.test.ts` | 10 | 10 | not reviewed | keep | It checks the reads and the stop of the set generator. | scanned: list of test titles and matchers |
| `src/domain/synthetic/outcome.test.ts` | 24 | 29 | not reviewed | keep | It checks the search for a wanted outcome and that a fixed answer never changes. | scanned: list of test titles and matchers |
| `src/domain/synthetic/people.test.ts` | 4 | 4 | not reviewed | keep | It checks that made-up people use only the reserved email domain and numbers. | scanned: list of test titles and matchers |
| `src/domain/synthetic/proof.test.ts` | 36 | 111 | not reviewed | keep | It checks the proof that a document states each answer. It has 111 cases with distinct texts. One test compares wall time with 1.5 s. | scanned: list of test titles and matchers |
| `src/domain/synthetic/scenario.test.ts` | 2 | 2 | not reviewed | keep | It checks that a seed gives the same scenario again. | scanned: list of test titles and matchers |
| `src/domain/synthetic/submission-items.test.ts` | 7 | 7 | not reviewed | keep | It checks that a password and a held value do not reach the model. | scanned: list of test titles and matchers |
| `src/domain/typed-confirm.test.ts` | 4 | 17 | keep | - | It proves the rule that a typed yes never accepts. One test compares wall time with 200 ms and took 4 ms. | part: test titles and matchers, lines 14 to 23 in full |
| `src/domain/usage/arden-record.test.ts` | 19 | 54 | not reviewed | keep | It checks the map between a usage event and the Arden record in both directions. | scanned: list of test titles and matchers |
| `src/domain/usage/event.test.ts` | 32 | 95 | not reviewed | keep | It checks the usage event schema through two helpers, with 95 cases. | scanned: list of test titles and matchers |
| `src/domain/usage/job-context.test.ts` | 10 | 47 | not reviewed | keep | It checks the job header in both directions and 30 refused forms. | scanned: list of test titles and matchers |
| `src/domain/usage/rates.test.ts` | 10 | 16 | not reviewed | keep | It checks the neuron sums. The first test compares the source text of the rate table with its own words. | scanned: list of test titles and matchers |
| `src/domain/usage/report.test.ts` | 51 | 51 | not reviewed | keep | It checks the usage report and gives an unknown cost, never zero, when a figure is missing. | scanned: list of test titles and matchers |
| `src/domain/usage/workflow.test.ts` | 3 | 17 | not reviewed | keep | It checks that each act task has a workflow. | scanned: list of test titles and matchers |
| `src/domain/validate-proposal.test.ts` | 54 | 130 | not reviewed | keep | It proves the proposal contract: destination binding, before values, unique ids, and that a failed fail check blocks. | scanned: list of test titles and matchers |
| `src/domain/varchar.test.ts` | 2 | 10 | not reviewed | keep | Two small tables for the VARCHAR letter rule. | scanned: list of test titles and matchers |
| `src/domain/voice/names.test.ts` | 7 | 7 | not reviewed | keep | It checks the names for the voice prompt and that no answer or address goes in. | scanned: list of test titles and matchers |
| `src/domain/voice/spoken-text.test.ts` | 15 | 93 | not reviewed | keep | It checks the join of two transcripts with 70 table rows. | scanned: list of test titles and matchers |
| `src/domain/voice/transcribe.test.ts` | 7 | 31 | not reviewed | keep | It checks the transcribe request and that a message holds no request value. | scanned: list of test titles and matchers |

## `src/ui`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/ui/add-insurer-proposal.test.ts` | 12 | 17 | not reviewed | keep | It proves that the insurer names before and after come from the Core lists, never from the model. They also prove that a read-only session gets no step. | scanned: list of test titles and matchers |
| `src/ui/add-insurer.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It runs the workspace with a fake `fetch` and proves that the act route gets names and no insurer id, and that nothing is written. | scanned: list of test titles and matchers |
| `src/ui/App.test.tsx` (jsdom) | 33 | 35 | not reviewed | keep | It proves both sign-in modes, the access messages, the session end, and that nothing goes to browser storage or cookies. | scanned: list of test titles and matchers |
| `src/ui/build/build-entry.test.tsx` (jsdom) | 5 | 8 | not reviewed | keep | It checks where the build shows and that a workbook is read with no request to the API or the Worker. It parses a workbook. | scanned: list of test titles and matchers |
| `src/ui/build/build-import.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the hand-over of a build to the import and that it sends and stores nothing. Its real waits add 2.8 s, and each test has a 30 s limit. | scanned: list of test titles and matchers |
| `src/ui/build/build-job.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the usage job of a build. | scanned: list of test titles and matchers |
| `src/ui/build/BuildPanel.steps.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the steps of the build panel with two wrapped modules. | scanned: list of test titles and matchers |
| `src/ui/build/BuildPanel.test.tsx` (jsdom) | 9 | 9 | not reviewed | keep | It checks the read of the two workbooks in the panel and that it sends and stores nothing. It parses the workbooks, and six tests have a 30 s limit. | scanned: list of test titles and matchers |
| `src/ui/build/choice-edits.test.ts` | 7 | 7 | not reviewed | keep | It checks the edits of the build choices. | scanned: list of test titles and matchers |
| `src/ui/build/ChoicesView.test.tsx` (jsdom) | 24 | 30 | not reviewed | keep | It checks the choices view: a question is left out only with a reason, and the coverage changes at once. | scanned: list of test titles and matchers |
| `src/ui/build/CompareView.test.tsx` (jsdom) | 35 | 36 | not reviewed | keep | It checks the compare of a build with a finished scheme. Its wait limit was raised to 4 s because of machine load. | scanned: list of test titles and matchers |
| `src/ui/build/endorsement-export.test.tsx` (jsdom) | 9 | 9 | not reviewed | keep | It checks the endorsement export with reads only, and treats a partial page read as a failure, not a short file. | scanned: list of test titles and matchers |
| `src/ui/build/endorsement-load.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It proves that the endorsement load writes only after `Confirm` and never for a typed yes. | scanned: list of test titles and matchers |
| `src/ui/build/EndorsementLoad.test.tsx` (jsdom) | 20 | 20 | not reviewed | keep | It checks the review of an endorsement load and that `Confirm` is off while a row failed. | scanned: list of test titles and matchers |
| `src/ui/build/endorsement-steps.test.ts` | 17 | 17 | not reviewed | keep | It proves the endorsement create step: target ids only, a read-back, nothing sent in a read-only session, and outcome unknown after a network failure. | scanned: list of test titles and matchers |
| `src/ui/build/HandOver.test.tsx` (jsdom) | 21 | 22 | not reviewed | keep | It checks the hand-over step and that a double click gives one bundle id. | scanned: list of test titles and matchers |
| `src/ui/build/leave-build.test.tsx` (jsdom) | 9 | 14 | not reviewed | keep | It checks the question before a build with results is dropped. Five tests have a 30 s limit. | scanned: list of test titles and matchers |
| `src/ui/build/read-view.test.ts` | 6 | 6 | not reviewed | keep | It checks the view data of a workbook read. | scanned: list of test titles and matchers |
| `src/ui/build/spec-build-path.test.tsx` (jsdom) | 1 | 1 | keep | - | One test of the whole specification build path through the real Worker route with a fake AI. A typed yes starts no page call. It took 5 s to 7 s. | full |
| `src/ui/build/SpecBuild.test.tsx` (jsdom) | 35 | 45 | not reviewed | keep | It checks the specification build in the page: nothing is sent before the person asks, and one section runs at a time. Also, a failed section blocks the hand-over. | scanned: list of test titles and matchers |
| `src/ui/build/spec-calls.test.ts` | 3 | 3 | not reviewed | keep | Three tests of the text for a refused call. | scanned: list of test titles and matchers |
| `src/ui/build/spec-read.test.ts` | 8 | 8 | not reviewed | keep | It checks the read of a specification file and that a PDF goes to no request. | scanned: list of test titles and matchers |
| `src/ui/build/useEndorsementLoad.test.tsx` (jsdom) | 1 | 1 | not reviewed | keep | One test: the load is dropped when the open scheme changes. | scanned: list of test titles and matchers |
| `src/ui/build/useEndorsementWrite.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It proves that a load for live is refused in a session on dev, and that the own session on live starts nothing. | scanned: list of test titles and matchers |
| `src/ui/build/useSpecBuild.test.tsx` (jsdom) | 3 | 3 | not reviewed | keep | Three tests of the build hook: one plan call for a repeated action, and the session end on a 401. | scanned: list of test titles and matchers |
| `src/ui/bundle/AddedPagesReview.test.tsx` (jsdom) | 3 | 3 | not reviewed | keep | Three tests of the review of added pages. | scanned: list of test titles and matchers |
| `src/ui/bundle/build-off.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the reason that the build button is off. | scanned: list of test titles and matchers |
| `src/ui/bundle/built-problems.test.ts` | 3 | 18 | not reviewed | keep | It checks that a problem of a built bundle names the build and no export. | scanned: list of test titles and matchers |
| `src/ui/bundle/download.test.ts` (jsdom) | 2 | 2 | not reviewed | keep | Two tests of the file download link. | scanned: list of test titles and matchers |
| `src/ui/bundle/endorsement-label.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It checks the label of each endorsement in the views. | scanned: list of test titles and matchers |
| `src/ui/bundle/endorsement-updates.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the update choice of a matched endorsement. | scanned: list of test titles and matchers |
| `src/ui/bundle/ExportPanel.test.tsx` (jsdom) | 39 | 39 | keep | - | It checks the export panel. Nine tests have no expect call and assert through getByText, which throws when the text is absent. | part: test titles and matchers, lines 98 to 116, 255 to 276, and 450 to 497 in full |
| `src/ui/bundle/export.test.tsx` (jsdom) | 16 | 16 | not reviewed | keep | It proves the export in the page: the files pass the whole-bundle check, and the reads are GET only. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-kept-edits.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the kept edits of an import and drops those of another target scheme. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-page.test.tsx` (jsdom) | 21 | 21 | not reviewed | keep | It checks the import page: sections, focus, and the question before a close that loses choices. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-proposal.test.tsx` (jsdom) | 35 | 36 | not reviewed | keep | It proves that the run starts only on a press of `Confirm`, and that `Confirm` is off for a blocked proposal. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-result.test.ts` | 2 | 2 | not reviewed | keep | It checks the result file and that it holds no text of a differing field. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-risk-groups.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the risk group choice of an import. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-add-pages.test.ts` | 8 | 8 | not reviewed | keep | It proves the add-pages write: nothing is written when the saved set changed after the proposal. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-endorsement.test.ts` | 8 | 10 | not reviewed | keep | It proves the endorsement update: three fields only, a read-back, and nothing sent again after an unknown outcome. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-existing.test.ts` | 6 | 6 | not reviewed | keep | It proves the import into an existing scheme with target ids only. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-lookup-file.test.ts` | 11 | 11 | not reviewed | keep | It checks the lookup upload over the body limit and the limit of five tries. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-questions.test.ts` | 2 | 2 | not reviewed | keep | It checks that a mapped name changes only the QuestionName parameters. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-ratings.test.ts` | 3 | 3 | not reviewed | keep | It checks the rating files and that no request goes to the ratings route. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-risk-groups.test.ts` | 3 | 3 | not reviewed | keep | It checks the target id of a risk group in each place of a rule. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-rule-match.test.ts` | 11 | 11 | not reviewed | keep | It proves that a rule equal to a target rule is never posted, and that the read-back compares the priority. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-saved-questions.test.ts` | 4 | 4 | not reviewed | keep | It checks the saved name choices across batches. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-template-ids.test.ts` | 2 | 2 | not reviewed | keep | It checks the upload of a template with mapped tokens. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps-template-pick.test.ts` | 6 | 6 | not reviewed | keep | It checks the picked template across batches. | scanned: list of test titles and matchers |
| `src/ui/bundle/import-steps.test.ts` | 140 | 145 | not reviewed | keep | It proves the import runner with a fake `fetch`. The tests cover no source id in a write body, no step in a read-only session, nothing created a second time. They also prove no write after a sign-out. It has 145 cases. | scanned: list of test titles and matchers |
| `src/ui/bundle/import.test.tsx` (jsdom) | 23 | 26 | not reviewed | keep | It checks the load of a bundle in the page and that the load sends nothing and writes nothing to storage. | scanned: list of test titles and matchers |
| `src/ui/bundle/MappingReview.test.tsx` (jsdom) | 13 | 13 | not reviewed | keep | It checks the mapping review of lookups. | scanned: list of test titles and matchers |
| `src/ui/bundle/mapping.test.tsx` (jsdom) | 10 | 10 | not reviewed | keep | It proves that the mapping reads the target with GET only and writes nothing before `Confirm`. | scanned: list of test titles and matchers |
| `src/ui/bundle/publish-warning.test.tsx` (jsdom) | 12 | 14 | not reviewed | keep | It checks the warning after a publish with a failed step. It compares parts of the warning text. | scanned: list of test titles and matchers |
| `src/ui/bundle/question-map-panel.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests of the question map panel. | scanned: list of test titles and matchers |
| `src/ui/bundle/QuestionMapReview-saved.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the saved choices in the question map review. | scanned: list of test titles and matchers |
| `src/ui/bundle/QuestionMapReview.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It checks the question map review. | scanned: list of test titles and matchers |
| `src/ui/bundle/rating-files-step.test.ts` | 15 | 15 | not reviewed | keep | It checks the rating files step and names each rating with no file and its reason. | scanned: list of test titles and matchers |
| `src/ui/bundle/rating-post-step.test.ts` | 44 | 46 | not reviewed | keep | It proves the rating post step: no post to a group that was not read, no rating posted two times, and no write before `Confirm`. | scanned: list of test titles and matchers |
| `src/ui/bundle/ratings-only-import.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the text of an import that holds only ratings. Most assertions match text. | scanned: list of test titles and matchers |
| `src/ui/bundle/ratings-review.test.tsx` (jsdom) | 33 | 33 | not reviewed | keep | It checks the ratings review: which ratings the import posts, and why the others go in files. | scanned: list of test titles and matchers |
| `src/ui/bundle/rule-match-review.test.tsx` (jsdom) | 3 | 3 | not reviewed | keep | It checks the rule match review and the read by id of a target rule. | scanned: list of test titles and matchers |
| `src/ui/bundle/rule-reread.test.ts` | 2 | 2 | not reviewed | keep | Two tests: one GET for each id, and a rule of another scheme is refused. | scanned: list of test titles and matchers |
| `src/ui/bundle/run-lock.test.ts` | 2 | 2 | not reviewed | keep | Two tests of the lock that stops a second run of one import. | scanned: list of test titles and matchers |
| `src/ui/bundle/settings-at-load.test.tsx` (jsdom) | 9 | 9 | not reviewed | keep | It checks the settings choice for a session outside AdmSuperUsers and that no setting value shows. | scanned: list of test titles and matchers |
| `src/ui/bundle/TargetChoice.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the choice of a new or an existing target scheme. | scanned: list of test titles and matchers |
| `src/ui/bundle/target-read.test.ts` | 11 | 17 | not reviewed | keep | It checks the read of the target scheme and fails the whole read when one part cannot be read. | scanned: list of test titles and matchers |
| `src/ui/bundle/template-pick.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the template picker. | scanned: list of test titles and matchers |
| `src/ui/bundle/useExport-ratings.test.tsx` (jsdom) | 21 | 21 | not reviewed | keep | It checks the ratings in an export and puts each failed read in the unmoved list. | scanned: list of test titles and matchers |
| `src/ui/bundle/useExport.test.tsx` (jsdom) | 29 | 30 | not reviewed | keep | It checks the export reads: the pace, the wait after a 429, and one job id on each read. | scanned: list of test titles and matchers |
| `src/ui/bundle/useImportEnd.test.tsx` (jsdom) | 3 | 3 | not reviewed | keep | Three tests of when the kept choices are forgotten. | scanned: list of test titles and matchers |
| `src/ui/bundle/useImportRun-job.test.tsx` (jsdom) | 7 | 8 | not reviewed | keep | It proves that an import run in the own session on live sends nothing and keeps no import map. | scanned: list of test titles and matchers |
| `src/ui/bundle/useImportRun.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | Four tests of the import run hook from review findings. | scanned: list of test titles and matchers |
| `src/ui/bundle/useMapping.test.tsx` (jsdom) | 8 | 8 | not reviewed | keep | It checks the kept choices after a reload and that they do not go to another environment. | scanned: list of test titles and matchers |
| `src/ui/bundle/useTargetScheme.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests of the rule reads through the paced queue. | scanned: list of test titles and matchers |
| `src/ui/case/case-documents.test.tsx` (jsdom) | 3 | 9 | not reviewed | keep | It checks the case documents viewer and that it sends no request outside labs. | scanned: list of test titles and matchers |
| `src/ui/case/case-request.test.tsx` (jsdom) | 21 | 23 | not reviewed | keep | It proves that a case request in words builds a proposal from the record and writes nothing. The model gets the curated context only. | scanned: list of test titles and matchers |
| `src/ui/case/client-search.test.tsx` (jsdom) | 25 | 25 | not reviewed | keep | It proves that no client name or search text goes to storage, a Source, or the conversation. | scanned: list of test titles and matchers |
| `src/ui/case/find-case.test.tsx` (jsdom) | 47 | 48 | not reviewed | keep | It checks the find panel of cases. About 15 of 48 tests check the layout of rows and choosers. | scanned: list of test titles and matchers |
| `src/ui/case/find-format.test.ts` | 5 | 5 | not reviewed | keep | It checks the date and amount formats. | scanned: list of test titles and matchers |
| `src/ui/case/open-case.test.tsx` (jsdom) | 66 | 66 | not reviewed | keep | It proves that the open of a case is GET only. An answer or a client name never reaches a Source, a log line, the conversation, or storage. It has 11 short real waits. | scanned: list of test titles and matchers |
| `src/ui/case/status-change.test.tsx` (jsdom) | 42 | 43 | not reviewed | keep | It proves the status change. The tests cover one POST with the status only after `Confirm`, no write for a typed yes. They also cover the result from the read after the change. | scanned: list of test titles and matchers |
| `src/ui/case/status-step.test.ts` | 10 | 10 | not reviewed | keep | It checks the status step result for each failure kind. | scanned: list of test titles and matchers |
| `src/ui/case/useStatusChange.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests: a proposal in a cookie session, and none in an own session. | scanned: list of test titles and matchers |
| `src/ui/change-order.test.ts` | 37 | 44 | not reviewed | keep | It checks when the later changes of a request are kept or dropped. About half of the tests compare whole sentences of the notes. | scanned: list of test titles and matchers |
| `src/ui/change-problems.test.ts` | 24 | 35 | not reviewed | merge | Each of 24 tests compares one message with its whole text. One table of problem and expected text gives the same protection. | scanned: list of test titles and matchers |
| `src/ui/changes-in-order.test.tsx` (jsdom) | 36 | 37 | not reviewed | keep | It proves that a later change is saved only after `Confirm` of the change before it, never for a typed yes. They also cover one time for a double click. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-ports.test.ts` (jsdom) | 14 | 17 | not reviewed | keep | It checks the reads of the chat and that a kept read is dropped after a write. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-privacy.test.tsx` (jsdom) | 22 | 28 | not reviewed | keep | It proves Hide personal data in the chat: no hidden value in a request address, storage, the console, or a usage event. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-propose.test.tsx` (jsdom) | 31 | 31 | not reviewed | keep | It proves that a chat proposal shows the before value of the record whatever the model says, and writes nothing. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-settings.test.tsx` (jsdom) | 11 | 22 | not reviewed | keep | It checks the stored chat settings and that a choice is kept for its user only. | scanned: list of test titles and matchers |
| `src/ui/chat/ChatSettings.test.tsx` (jsdom) | 21 | 23 | not reviewed | keep | It proves that the chat sends nothing until the person makes the data choice. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-shares.property.test.tsx` (jsdom) | 1 | 1 | not reviewed | keep | One property test over orders of source changes and calls. It has a 60 s limit. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-sources.test.tsx` (jsdom) | 34 | 48 | not reviewed | keep | It proves that a source that is off gives no data, and that no reply of the model can turn it on. | scanned: list of test titles and matchers |
| `src/ui/chat/chat-views.test.tsx` (jsdom) | 21 | 23 | not reviewed | keep | It checks the views that a chat tool opens and that the model gets counts only for cases and clients. | scanned: list of test titles and matchers |
| `src/ui/chat/feedback.test.tsx` (jsdom) | 8 | 8 | not reviewed | keep | It checks the feedback report and that it sends nothing. | scanned: list of test titles and matchers |
| `src/ui/chat/markdown-blocks.test.ts` | 14 | 23 | not reviewed | keep | It checks the Markdown block reader. Two tests compare wall time with a limit. | scanned: list of test titles and matchers |
| `src/ui/chat/Markdown.test.tsx` (jsdom) | 5 | 22 | not reviewed | keep | It checks that Markdown from the model shows as text and never as HTML. | scanned: list of test titles and matchers |
| `src/ui/chat/send-chat.test.ts` | 9 | 9 | not reviewed | keep | It proves that the chat sends nothing when the hiding fails and never falls back to real data. | scanned: list of test titles and matchers |
| `src/ui/chat/tool-handlers.test.ts` | 7 | 7 | not reviewed | keep | It checks the tool handlers and that a tool does not take a view from the person. | scanned: list of test titles and matchers |
| `src/ui/chat/useChat-deep.test.tsx` (jsdom) | 4 | 5 | not reviewed | keep | It checks the offer of Fast after a Deep reply fails. | scanned: list of test titles and matchers |
| `src/ui/chat/useChat-scheme.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks what the model is told after a scheme change or a write. | scanned: list of test titles and matchers |
| `src/ui/chat/useChat.test.tsx` (jsdom) | 48 | 54 | not reviewed | keep | It proves the chat turn in the page. The tests cover GET only, no edit lock, nothing in storage, no open of another scheme over a proposal, and a typed yes writes nothing. | scanned: list of test titles and matchers |
| `src/ui/chat/useFollow.test.tsx` (jsdom) | 1 | 1 | not reviewed | keep | One test of the scroll position. | scanned: list of test titles and matchers |
| `src/ui/CheckList.test.tsx` (jsdom) | 16 | 16 | not reviewed | keep | It checks what the check list shows, and that only a problem is a block on sign-off. | scanned: list of test titles and matchers |
| `src/ui/clarity-mask.test.tsx` (jsdom) | 11 | 11 | not reviewed | keep | It proves that each panel that can hold case data has the Clarity mask. | scanned: list of test titles and matchers |
| `src/ui/clarity.test.tsx` (jsdom) | 19 | 26 | not reviewed | keep | It proves that Clarity loads only after the access check, with the user id only and no email or name. | scanned: list of test titles and matchers |
| `src/ui/compare-versions.test.tsx` (jsdom) | 19 | 19 | not reviewed | keep | It checks the compare of two versions and that it sends GET only and changes no edit base. | scanned: list of test titles and matchers |
| `src/ui/confirm-save.test.tsx` (jsdom) | 19 | 23 | keep | - | It proves the save path: read again, save, publish and nothing else. A double click gives one run, and there is no write for the own login on live. It took about 20 s with one worker. | part: test titles and matchers, run two times |
| `src/ui/context-part.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It checks the fold of data lookup cards and that a lookup with a note stays visible. | scanned: list of test titles and matchers |
| `src/ui/context-viewers.test.tsx` (jsdom) | 26 | 55 | not reviewed | keep | It checks each context viewer, the pace after a 429, and that a source of another environment gets no request. | scanned: list of test titles and matchers |
| `src/ui/control-type-labels.test.ts` | 7 | 25 | not reviewed | keep | It checks the plain label of each control type and that the map has no other type. | scanned: list of test titles and matchers |
| `src/ui/conversation.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the fold of older lines. Two tests assert only that an element exists. | scanned: list of test titles and matchers |
| `src/ui/debug.test.tsx` (jsdom) | 7 | 16 | not reviewed | keep | It checks the Debug switch and that it stays off when it is not available. | scanned: list of test titles and matchers |
| `src/ui/edit-lock.test.tsx` (jsdom) | 9 | 15 | not reviewed | keep | It proves the order: take the lock, read, save, publish, release. No save goes out after a 423. | scanned: list of test titles and matchers |
| `src/ui/FindScheme.test.tsx` (jsdom) | 22 | 22 | not reviewed | keep | It checks the find panel, the drop of a late answer, and that no scheme data goes to browser storage. | scanned: list of test titles and matchers |
| `src/ui/ingest/adjustment.test.tsx` (jsdom) | 18 | 18 | not reviewed | keep | It proves the adjustment path. The tests cover before from the case, only the changes written, one POST for a double click. They also prove no write for a typed yes or in an own session on live. | scanned: list of test titles and matchers |
| `src/ui/ingest/answer-picks-row.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the row of answer picks. | scanned: list of test titles and matchers |
| `src/ui/ingest/answer-picks.test.ts` | 14 | 14 | not reviewed | keep | It checks the Answers decision and that an answer goes to the draft only after an accept. | scanned: list of test titles and matchers |
| `src/ui/ingest/attach-step.test.ts` | 11 | 11 | not reviewed | keep | It checks the result of the attach step for each status of Core, with outcome unknown where the row can exist. | scanned: list of test titles and matchers |
| `src/ui/ingest/convention-sources.test.ts` | 10 | 10 | not reviewed | keep | It checks that the convention source is off by default on each environment and sends no request. | scanned: list of test titles and matchers |
| `src/ui/ingest/convert-file.test.ts` | 7 | 7 | not reviewed | keep | It proves that the Worker gets the bytes of a DOCX and never its name, and never a PDF. | scanned: list of test titles and matchers |
| `src/ui/ingest/decision-row.test.tsx` (jsdom) | 38 | 40 | not reviewed | keep | It checks the control of each decision kind, and that a Clef or derived value is not an answer until the person accepts it. | scanned: list of test titles and matchers |
| `src/ui/ingest/decision-view.test.ts` | 12 | 12 | not reviewed | keep | It checks the view data of a decision. | scanned: list of test titles and matchers |
| `src/ui/ingest/fact-row.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the notes of a fact row. | scanned: list of test titles and matchers |
| `src/ui/ingest/facts-review.test.tsx` (jsdom) | 34 | 34 | not reviewed | keep | It proves the facts review. The tests cover an open decision stops the check, the body holds no preselected Clef option, and nothing goes to storage or a log line. | scanned: list of test titles and matchers |
| `src/ui/ingest/form-check-value.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It checks the fact that a form issue names. | scanned: list of test titles and matchers |
| `src/ui/ingest/get-quote.test.tsx` (jsdom) | 21 | 22 | not reviewed | keep | It checks Get quote after Publish and that no answer goes to browser storage. It has three real waits. | scanned: list of test titles and matchers |
| `src/ui/ingest/late-call.test.tsx` (jsdom) | 1 | 1 | not reviewed | keep | One test: a late call of the first submission keeps the first job id. | scanned: list of test titles and matchers |
| `src/ui/ingest/manual-form.test.tsx` (jsdom) | 27 | 27 | keep | - | It proves the manual form path and that the submission, an answer, or a default reaches no Source, log line, or storage. Its real waits add 2.7 s. | part: test titles and matchers, lines 476 to 486 in full |
| `src/ui/ingest/mapping-run.test.ts` | 14 | 14 | not reviewed | keep | It checks the bodies of the mapping calls and that no model text goes in a body. | scanned: list of test titles and matchers |
| `src/ui/ingest/model-calls.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the summary of the model calls. | scanned: list of test titles and matchers |
| `src/ui/ingest/model-mapping.test.tsx` (jsdom) | 65 | 68 | not reviewed | keep | It proves the model mapping. The tests cover a failed unit leaves its pages not covered, no fact gets a silent not mapped, and a typed yes changes no decision. It has 68 cases in one jsdom file. | scanned: list of test titles and matchers |
| `src/ui/ingest/new-business.test.tsx` (jsdom) | 47 | 56 | not reviewed | keep | It proves the new business quote. The tests cover the body of the Valid check is the create body, one POST for a double click, no write for a typed yes. They also cover the file stays out of each Worker call. | scanned: list of test titles and matchers |
| `src/ui/ingest/new-client.test.tsx` (jsdom) | 12 | 12 | not reviewed | keep | It checks the proposed client and that Assist never picks a match itself. | scanned: list of test titles and matchers |
| `src/ui/ingest/no-native-canvas.test.ts` | 1 | 1 | not reviewed | keep | One test that pdf.js loads without the native canvas package. | scanned: list of test titles and matchers |
| `src/ui/ingest/of-which-decision.test.ts` | 12 | 12 | not reviewed | keep | It checks the of-which decision and that nothing goes to the question before the accept. | scanned: list of test titles and matchers |
| `src/ui/ingest/page-render.test.ts` | 3 | 3 | not reviewed | keep | It checks the page image for the vision model. | scanned: list of test titles and matchers |
| `src/ui/ingest/page-vision-run.test.ts` | 19 | 20 | not reviewed | keep | It proves that a vision request holds the image and the option words only, with no file name or page number. | scanned: list of test titles and matchers |
| `src/ui/ingest/pdf-text.test.ts` | 52 | 52 | not reviewed | keep | It checks the PDF text read and refuses a page in each case that code cannot place a value. | scanned: list of test titles and matchers |
| `src/ui/ingest/quote-continue.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests that `Confirm` is off during a Publish. | scanned: list of test titles and matchers |
| `src/ui/ingest/quote-request-case.test.tsx` (jsdom) | 17 | 17 | not reviewed | keep | It checks a quote request for an open case and refuses a body for another case. | scanned: list of test titles and matchers |
| `src/ui/ingest/quote-request-picks.test.tsx` (jsdom) | 18 | 18 | not reviewed | keep | It checks the client and agent picks of a quote request. | scanned: list of test titles and matchers |
| `src/ui/ingest/quote-request-run-again.test.tsx` (jsdom) | 13 | 13 | not reviewed | keep | It proves that a second quote is written only after a second `Confirm`. | scanned: list of test titles and matchers |
| `src/ui/ingest/quote-request.test.tsx` (jsdom) | 13 | 13 | not reviewed | keep | It proves the quote request path with no model call, and that the body reaches no storage, log line, or Worker call. | scanned: list of test titles and matchers |
| `src/ui/ingest/read-bundle.test.ts` | 12 | 12 | not reviewed | keep | It checks the read of several files and lists each file that it could not read. A bundle over the limit is refused and never cut. | scanned: list of test titles and matchers |
| `src/ui/ingest/renewal.test.tsx` (jsdom) | 17 | 17 | not reviewed | keep | It proves the renewal path, with the same `Confirm` rules as the adjustment. | scanned: list of test titles and matchers |
| `src/ui/ingest/review-text.test.ts` | 19 | 19 | not reviewed | keep | It checks the copy of the review as text. Most assertions look for parts of the text. | scanned: list of test titles and matchers |
| `src/ui/ingest/show-fact.test.ts` (jsdom) | 4 | 4 | not reviewed | keep | It checks the focus move to a fact row. | scanned: list of test titles and matchers |
| `src/ui/ingest/submission-drop.test.tsx` (jsdom) | 18 | 19 | not reviewed | keep | It checks the drop of a submission and the drop of a late result. | scanned: list of test titles and matchers |
| `src/ui/ingest/unit-retry.test.ts` | 20 | 20 | not reviewed | keep | It checks the one retry of a failed unit and its waits. | scanned: list of test titles and matchers |
| `src/ui/ingest/useQuoteWrite.test.tsx` (jsdom) | 15 | 15 | not reviewed | keep | It proves that no proposal is built in an own session on live, and that `Confirm` starts the run. | scanned: list of test titles and matchers |
| `src/ui/ingest/vision-note.test.tsx` (jsdom) | 16 | 28 | not reviewed | keep | It checks the note about pages that the vision model read. | scanned: list of test titles and matchers |
| `src/ui/layout.test.tsx` (jsdom) | 5 | 5 | delete | - | Four of five tests match the text of layout.css with a regular expression. They cannot show what a browser draws. Move the handle test to Workspace.test.tsx. | full |
| `src/ui/loop.test.tsx` (jsdom) | 29 | 31 | not reviewed | keep | It proves the loop: a typed yes is a message and accepts nothing, and storage gets only the panel sizes. | scanned: list of test titles and matchers |
| `src/ui/model-time.test.tsx` (jsdom) | 6 | 6 | not reviewed | keep | It checks the message for a model stop at the time limit. | scanned: list of test titles and matchers |
| `src/ui/not-scheme-edit-route.test.ts` | 4 | 6 | not reviewed | keep | It checks the route of a request that is not a scheme edit. | scanned: list of test titles and matchers |
| `src/ui/not-scheme-edit.test.tsx` (jsdom) | 6 | 9 | not reviewed | keep | It checks that such a request gives no change to accept, and that a typed yes is never accepted. | scanned: list of test titles and matchers |
| `src/ui/open-scheme-cards.test.tsx` (jsdom) | 16 | 16 | not reviewed | keep | It checks that the cards add no request to the open of a scheme and write nothing to storage. It has two real waits. | scanned: list of test titles and matchers |
| `src/ui/open-scheme.test.tsx` (jsdom) | 28 | 30 | not reviewed | keep | It proves the open of a scheme: GET only, no Assist API call, no stored set, and the drop of a late result. | scanned: list of test titles and matchers |
| `src/ui/parts/parts.test.tsx` (jsdom) | 45 | 52 | not reviewed | keep | It checks the parts of a proposal. The tests cover onConfirm is called only from a click on the enabled button, and the live text shows with each write on live. | scanned: list of test titles and matchers |
| `src/ui/parts/working-line.test.tsx` (jsdom) | 10 | 10 | not reviewed | keep | It checks the working line. It is a detail of the page. | scanned: list of test titles and matchers |
| `src/ui/plain-change.test.ts` (jsdom) | 41 | 43 | not reviewed | keep | It checks the plain words of each change, with the values of the record. It does not need jsdom for most tests. | scanned: list of test titles and matchers |
| `src/ui/plain-read-back.test.ts` | 7 | 7 | not reviewed | keep | It checks the plain words of a read-back row. | scanned: list of test titles and matchers |
| `src/ui/plain-text.test.ts` (jsdom) | 8 | 8 | not reviewed | keep | It checks that HTML from a record becomes plain text and that no element enters the live document. | scanned: list of test titles and matchers |
| `src/ui/planned-changes.test.ts` | 14 | 14 | not reviewed | keep | It checks the list of planned changes with the values of the set. | scanned: list of test titles and matchers |
| `src/ui/Proposal.test.tsx` (jsdom) | 32 | 41 | not reviewed | keep | It proves the `Confirm` surface: no `Confirm` button in a read-only session, a blocked `Confirm` for each issue, and a malformed proposal is never ready. | scanned: list of test titles and matchers |
| `src/ui/publish.test.tsx` (jsdom) | 9 | 14 | not reviewed | keep | It proves the publish path and that a publish is never sent again after an unknown outcome. | scanned: list of test titles and matchers |
| `src/ui/question-counts.test.ts` | 2 | 2 | not reviewed | keep | Two tests of the page counts with Debug on and off. | scanned: list of test titles and matchers |
| `src/ui/question-row-details.test.tsx` (jsdom) | 13 | 13 | not reviewed | keep | It checks the icons and the copy of a form name. It is a screen detail. | scanned: list of test titles and matchers |
| `src/ui/question-search.test.ts` (jsdom) | 15 | 15 | not reviewed | keep | It checks the search of the question tree. One test compares wall time with a limit. | scanned: list of test titles and matchers |
| `src/ui/question-search-tree.test.tsx` (jsdom) | 16 | 16 | not reviewed | keep | It checks the search box of the tree. Two tests match CSS text, and one compares wall time with a limit. | scanned: list of test titles and matchers |
| `src/ui/question-set-tree-renders.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests that count renders, so that typing does not render the tree again. | scanned: list of test titles and matchers |
| `src/ui/QuestionSetTree.test.tsx` (jsdom) | 18 | 18 | not reviewed | keep | It checks the tree and that HTML in question text adds no element. One test matches CSS text. | scanned: list of test titles and matchers |
| `src/ui/rating-step.test.ts` | 16 | 17 | not reviewed | keep | It proves the rating write step. The tests cover no second post, no post of a rating that changed after the proposal. They also cover outcome unknown when the read-back fails. | scanned: list of test titles and matchers |
| `src/ui/rules/comparison-group.test.tsx` (jsdom) | 11 | 11 | strengthen | - | It checks the comparison group. The test at line 147 compares the wall time of a render in jsdom with 200 ms and took 58 ms to 78 ms. One test matches CSS text. | part: test titles and matchers, lines 138 to 156 in full, run three times |
| `src/ui/rules/import-note.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the note about a partial import. | scanned: list of test titles and matchers |
| `src/ui/rules/narrow-row.test.tsx` (jsdom) | 4 | 4 | not reviewed | delete | Its four tests match the text of rules.css with regular expressions. They cannot show what a browser draws at the narrow width. | scanned: list of test titles and matchers |
| `src/ui/rules/read-words.test.ts` | 7 | 7 | not reviewed | keep | It checks the words of a condition read. | scanned: list of test titles and matchers |
| `src/ui/rules/requests-in-words.test.tsx` (jsdom) | 24 | 24 | not reviewed | keep | It checks each kind of rules request in the page and that the model gets exactly the curated fields. | scanned: list of test titles and matchers |
| `src/ui/rules/request-text.test.ts` | 31 | 31 | not reviewed | keep | It checks the reply text and the comparison data of a rules request. Many tests compare whole sentences. | scanned: list of test titles and matchers |
| `src/ui/rules/rule-counts.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It checks the counts of rules and says how many Assist did not read. | scanned: list of test titles and matchers |
| `src/ui/rules/RuleDetail.test.tsx` (jsdom) | 1 | 1 | not reviewed | keep | One test of a rule with a null status. | scanned: list of test titles and matchers |
| `src/ui/rules/rule-only-note.test.ts` | 6 | 6 | not reviewed | keep | Six small tests of a quoted list of values. | scanned: list of test titles and matchers |
| `src/ui/rules/rules-request.test.ts` | 16 | 16 | not reviewed | keep | It checks the curated context of a rules request: no rule id, rule body, or question text. | scanned: list of test titles and matchers |
| `src/ui/rules/rules-search.test.tsx` (jsdom) | 17 | 17 | not reviewed | keep | It checks the search, the grouping, and the filters of the rules view. One test matches CSS text for the focus ring. | scanned: list of test titles and matchers |
| `src/ui/rules/rules-select.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the selection of a rule in the view. | scanned: list of test titles and matchers |
| `src/ui/rules/rules-sources.test.ts` | 18 | 18 | not reviewed | keep | It checks the reads of the rules view: at most 4 at one time, and a failed read is listed as not read. | scanned: list of test titles and matchers |
| `src/ui/rules/rules-view.test.tsx` (jsdom) | 42 | 42 | not reviewed | keep | It checks the rules view: one read of the rules, groups in run order, and nothing in storage. | scanned: list of test titles and matchers |
| `src/ui/rules/rule-test.test.tsx` (jsdom) | 58 | 58 | not reviewed | keep | It checks the rule test in the page. The tests cover GET only, a refusal for a case on another scheme, and nothing of the case in storage or the conversation. | scanned: list of test titles and matchers |
| `src/ui/rule-step.test.ts` | 12 | 14 | not reviewed | keep | It proves the rule write step, with a test of the value before, and no patch on live with the own login. | scanned: list of test titles and matchers |
| `src/ui/rules/warnings-tab.test.tsx` (jsdom) | 14 | 14 | not reviewed | keep | It checks the Warnings tab and that a warning never blocks. | scanned: list of test titles and matchers |
| `src/ui/save-step.test.ts` | 33 | 51 | not reviewed | keep | It proves the save and publish steps without a DOM: no call from an older base, and outcome unknown, never done, for a time-out. | scanned: list of test titles and matchers |
| `src/ui/scheme-doc/read-facts.test.ts` (jsdom) | 15 | 15 | not reviewed | keep | It checks the reads for a scheme document: GET only, no write in its code, and a gap for each list that fails. | scanned: list of test titles and matchers |
| `src/ui/scheme-edit-plain.test.tsx` (jsdom) | 12 | 18 | not reviewed | keep | It checks the plain view of a scheme edit. One test matches CSS text. | scanned: list of test titles and matchers |
| `src/ui/scheme-edit-proposal.test.ts` | 76 | 80 | not reviewed | keep | It proves the proposal of a scheme edit: diff rows from the sets, blocks, and no steps in a read-only session on live. | scanned: list of test titles and matchers |
| `src/ui/scheme-edit.test.tsx` (jsdom) | 35 | 48 | not reviewed | keep | It proves the whole path of a scheme edit: the curated context only, nothing in storage, and the drop of a late reply. | scanned: list of test titles and matchers |
| `src/ui/session-log.test.tsx` (jsdom) | 8 | 11 | not reviewed | keep | It checks that the session log has one line for each step and tool, with no text, argument, or transcript. | scanned: list of test titles and matchers |
| `src/ui/set-insurer-proposal.test.ts` | 20 | 22 | not reviewed | keep | It checks the insurer change proposal and the read-back after Publish, which gives could not check, never a pass, when the read fails. | scanned: list of test titles and matchers |
| `src/ui/set-insurer.test.tsx` (jsdom) | 12 | 12 | not reviewed | keep | It checks the insurer change in the workspace and that the model gets names with no id. | scanned: list of test titles and matchers |
| `src/ui/source-viewer.test.tsx` (jsdom) | 17 | 17 | not reviewed | keep | It checks the source viewer: pages of 50, the cap of 1,000 rows, and no storage write. It has one real wait. | scanned: list of test titles and matchers |
| `src/ui/start-view.test.tsx` (jsdom) | 8 | 8 | not reviewed | keep | It checks the return to the start cards and that it is off while a `Confirm` runs. | scanned: list of test titles and matchers |
| `src/ui/step-failure.test.ts` | 6 | 6 | not reviewed | keep | It checks the plain text of each failure kind and which failures were not sent. | scanned: list of test titles and matchers |
| `src/ui/synthetic/BulkResult.test.tsx` (jsdom) | 7 | 7 | not reviewed | keep | It checks the bulk check result and that nothing is sent before the press. | scanned: list of test titles and matchers |
| `src/ui/synthetic/GeneratorPanel.test.tsx` (jsdom) | 10 | 10 | not reviewed | keep | It checks the generator panel and that it writes and stores nothing. | scanned: list of test titles and matchers |
| `src/ui/synthetic/presentation-run.test.ts` | 9 | 10 | not reviewed | keep | It checks the calls for a synthetic presentation: one more call for a missing answer, and no third call. | scanned: list of test titles and matchers |
| `src/ui/synthetic/Presentation.test.tsx` (jsdom) | 5 | 5 | not reviewed | keep | It checks the presentation panel with the download replaced by a double. | scanned: list of test titles and matchers |
| `src/ui/synthetic/useBulkCheck.test.tsx` (jsdom) | 19 | 30 | not reviewed | keep | It checks the bulk check: one set at a time, no second send, off on live, and nothing in the session log or storage. | scanned: list of test titles and matchers |
| `src/ui/system-id-list-issues.test.ts` | 10 | 10 | not reviewed | keep | It checks the issue text of a list of system id items. | scanned: list of test titles and matchers |
| `src/ui/system-id-list.test.tsx` (jsdom) | 14 | 14 | not reviewed | keep | It checks a list of system id items in the workspace, with no model call for a list alone. | scanned: list of test titles and matchers |
| `src/ui/system-id-outside-read.test.ts` | 11 | 12 | not reviewed | keep | It checks the reads outside the set and gives not read for each place that fails. | scanned: list of test titles and matchers |
| `src/ui/system-id-publish.test.ts` | 8 | 9 | not reviewed | keep | It checks the place of Publish for a visible and a hidden scheme. | scanned: list of test titles and matchers |
| `src/ui/system-id-ratings-write.test.tsx` (jsdom) | 4 | 4 | not reviewed | keep | It proves that no rating write goes out when the save, Publish, or the rules step did not finish. | scanned: list of test titles and matchers |
| `src/ui/system-id-rules-write.test.tsx` (jsdom) | 9 | 11 | not reviewed | keep | It proves that no rule call goes out when the save or Publish fails. | scanned: list of test titles and matchers |
| `src/ui/system-id-text-proposal.test.ts` | 7 | 7 | not reviewed | keep | It checks the token changes of a system id proposal and each block. | scanned: list of test titles and matchers |
| `src/ui/system-id-text-write.test.tsx` (jsdom) | 5 | 6 | not reviewed | keep | It proves that no endorsement call goes out when the save or Publish fails. | scanned: list of test titles and matchers |
| `src/ui/system-id-warnings.test.ts` | 19 | 19 | not reviewed | keep | It checks the warnings of a system id change. Most tests compare whole warning texts. | scanned: list of test titles and matchers |
| `src/ui/text-step.test.ts` | 14 | 14 | not reviewed | keep | It proves the text write step. The tests cover a test of the text before, no write of a record that changed. They also prove no patch on live with the own login. | scanned: list of test titles and matchers |
| `src/ui/text.test.ts` | 2 | 2 | not reviewed | keep | Two small tests of plural text. | scanned: list of test titles and matchers |
| `src/ui/theme.test.tsx` (jsdom) | 13 | 16 | not reviewed | keep | It checks the theme choice and that it works when storage throws. It is a screen setting. | scanned: list of test titles and matchers |
| `src/ui/TopBar.test.tsx` (jsdom) | 11 | 14 | not reviewed | keep | It checks the top bar and the History list. It is a screen detail. | scanned: list of test titles and matchers |
| `src/ui/usage/job.test.ts` | 16 | 19 | not reviewed | keep | It checks the usage job of the browser: one summary, and no job sent a second time. | scanned: list of test titles and matchers |
| `src/ui/usage/usage-csv.test.ts` | 28 | 38 | not reviewed | keep | It checks the usage CSV: no cell starts a formula, each digit stays, and the file holds no Core path and no host. | scanned: list of test titles and matchers |
| `src/ui/usage/usage-entry.test.tsx` (jsdom) | 4 | 5 | not reviewed | keep | It checks that the usage page shows for an AdmSuperUser only. One test matches CSS text. | scanned: list of test titles and matchers |
| `src/ui/usage/usage-figures.test.ts` | 4 | 4 | not reviewed | keep | It checks that an unknown figure shows as not known and never as zero. | scanned: list of test titles and matchers |
| `src/ui/usage/UsagePage.test.tsx` (jsdom) | 30 | 37 | not reviewed | keep | It checks the usage page: no search for a person who is not an AdmSuperUser, one day for each call, and no storage write. | scanned: list of test titles and matchers |
| `src/ui/usage/usage-period.test.ts` | 8 | 17 | not reviewed | keep | It checks the period of the usage page and 10 refused periods. | scanned: list of test titles and matchers |
| `src/ui/useComposerSender.test.tsx` (jsdom) | 27 | 66 | not reviewed | keep | It checks which sender gets a message on each view, and the fixed reply to a typed yes. Three tables of 10 views repeat one path. | scanned: list of test titles and matchers |
| `src/ui/useConfirm.test.tsx` (jsdom) | 23 | 27 | keep | - | It proves the one step runner. The tests cover no step in a read-only session or with an issue, one run for each proposal. They also cover outcome unknown for a step that throws. Two mutations failed tests. | part: test titles and matchers, source read |
| `src/ui/useGrow.test.tsx` (jsdom) | 2 | 2 | not reviewed | keep | Two tests of the height of the composer. | scanned: list of test titles and matchers |
| `src/ui/useOpenScheme.test.tsx` (jsdom) | 31 | 34 | not reviewed | keep | It checks the open hook: the checks run on the opened set, and a late read never replaces a new open. | scanned: list of test titles and matchers |
| `src/ui/useWriteResume.test.ts` (jsdom) | 2 | 4 | not reviewed | keep | It checks which client a stored write uses. It replaces the write module with a double. | scanned: list of test titles and matchers |
| `src/ui/voice/composer-microphone.test.tsx` (jsdom) | 11 | 11 | not reviewed | keep | It proves that the microphone sends no audio before the data choice, and that a spoken yes goes in the box and sends nothing. | scanned: list of test titles and matchers |
| `src/ui/voice/recording.test.ts` | 7 | 10 | not reviewed | keep | It checks the recording parts with fake timers and a fake recorder. | scanned: list of test titles and matchers |
| `src/ui/voice/useDictation.test.tsx` (jsdom) | 48 | 58 | not reviewed | keep | It checks dictation: the text goes in the box, no message is sent, and nothing goes to storage. | scanned: list of test titles and matchers |
| `src/ui/workflow-jobs.test.tsx` (jsdom) | 24 | 24 | not reviewed | keep | It checks the usage job of each workflow: one id on each call, and one summary. | scanned: list of test titles and matchers |
| `src/ui/working-line-places.test.tsx` (jsdom) | 14 | 14 | not reviewed | merge | Fourteen tests assert only that a working line exists in each of 14 places. One table over the places gives the same protection. | scanned: list of test titles and matchers |
| `src/ui/Workspace.test.tsx` (jsdom) | 39 | 47 | not reviewed | keep | It checks the panel sizes, the breakpoints, and that storage gets numbers only. Most of it is layout behaviour. | scanned: list of test titles and matchers |
| `src/ui/write-resume.test.ts` | 14 | 19 | not reviewed | keep | It proves the continue of a stopped write: the same result after a stop at each step, and nothing written a second time. | scanned: list of test titles and matchers |
| `src/ui/write-resume-ui.test.tsx` (jsdom) | 13 | 13 | not reviewed | keep | It proves the stored write plan in the page: no continue with the plan of another user or with the own login on live. | scanned: list of test titles and matchers |

## `src`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `src/live-checks.test.ts` | 5 | 33 | keep | - | It proves by a source walk that code names live only in the allowed files, so the write rule for live has one home. It tests its own walk. | part: titles and assertion lines |
| `src/node-free.test.ts` | 5 | 37 | keep | - | It proves that no source file of the browser or the Worker uses Node, and it tests its own checker with 35 samples. | lines 1 to 60 in full |

## `eval`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `eval/active-runs.test.ts` | 3 | 16 | not reviewed | keep | It checks that an evaluation run refuses to start beside another test run. | scanned: list of test titles and matchers |
| `eval/chat-probe-read.test.ts` | 17 | 23 | not reviewed | keep | It checks the reader of the chat probe stream. | scanned: list of test titles and matchers |
| `eval/chat-probe-runner.test.ts` | 26 | 34 | not reviewed | keep | It checks the chat probe runner and its answers from the measured times. | scanned: list of test titles and matchers |
| `eval/chat-probe.test.ts` | 13 | 17 | not reviewed | keep | It checks the chat probe Worker and that it sends no output cap. | scanned: list of test titles and matchers |
| `eval/config.test.ts` | 3 | 3 | not reviewed | keep | It checks that the eval Worker config is local only. | scanned: list of test titles and matchers |
| `eval/contracts.test.ts` | 7 | 7 | not reviewed | keep | It checks that no file of src or test imports from eval. It reads each source file as text. | scanned: list of test titles and matchers |
| `eval/dictation-score.test.ts` | 4 | 4 | not reviewed | keep | Four tests of the dictation scorer. | scanned: list of test titles and matchers |
| `eval/e1/cases.test.ts` | 36 | 36 | not reviewed | keep | It checks that each E1 case is consistent and that each expected change passes the checks of the code. Some tests pin the counts of the cases. | scanned: list of test titles and matchers |
| `eval/e1/chat.test.ts` | 5 | 5 | not reviewed | keep | It checks the chat form of the E1 cases. | scanned: list of test titles and matchers |
| `eval/e1/request-text.test.ts` | 3 | 11 | not reviewed | keep | It checks the word match of a request text. | scanned: list of test titles and matchers |
| `eval/e1/score.test.ts` | 108 | 108 | not reviewed | keep | It checks the E1 scorer: each kind of wrong reply lowers its own measure, and the expected change of each case scores 100%. | scanned: list of test titles and matchers |
| `eval/e3/cases.test.ts` | 14 | 14 | not reviewed | keep | It checks that each E3 quote is in its submission and each expected mapping parses. | scanned: list of test titles and matchers |
| `eval/e3/run.test.ts` | 35 | 61 | not reviewed | keep | It checks the E3 runner with a fake model: the units, the resume, and the refusal to resume over other inputs. | scanned: list of test titles and matchers |
| `eval/e3/score.test.ts` | 35 | 35 | not reviewed | keep | It checks the E3 scorer, with a guessed misfit and a guessed gate scored as wrong. | scanned: list of test titles and matchers |
| `eval/e3/transcript.test.ts` | 3 | 3 | not reviewed | keep | It checks the transcript fixture of a PDF page. | scanned: list of test titles and matchers |
| `eval/e3/vision/vision-form.test.ts` | 2 | 2 | not reviewed | keep | Two tests of the vision check on a form fixture. | scanned: list of test titles and matchers |
| `eval/e4/answer-key.test.ts` | 9 | 9 | not reviewed | keep | It checks the E4 answer key against the specification. One test uses a file snapshot. | scanned: list of test titles and matchers |
| `eval/e4/assignment.test.ts` | 3 | 3 | not reviewed | keep | It checks the best assignment of rows to columns. | scanned: list of test titles and matchers |
| `eval/e4/pass-marks.test.ts` | 8 | 8 | not reviewed | keep | It checks the pass marks of E4. | scanned: list of test titles and matchers |
| `eval/e4/prompt-names.test.ts` | 5 | 7 | not reviewed | keep | It checks that no prompt holds an answer that only the expected set of E4 gives. | scanned: list of test titles and matchers |
| `eval/e4/run.test.ts` | 24 | 34 | not reviewed | keep | It checks the E4 runner with a fake model. | scanned: list of test titles and matchers |
| `eval/e4/score-key.test.ts` | 40 | 109 | not reviewed | keep | It checks the E4 scorer against the answer key: each fault lowers only its own measure. It has 109 cases. | scanned: list of test titles and matchers |
| `eval/e4/score.test.ts` | 12 | 12 | not reviewed | keep | It checks the older E4 scorer against one finished set. | scanned: list of test titles and matchers |
| `eval/e5/cases.test.ts` | 11 | 11 | not reviewed | keep | It checks that each E5 case is consistent and passes the checks of the code. | scanned: list of test titles and matchers |
| `eval/e5/score.test.ts` | 20 | 20 | not reviewed | keep | It checks the E5 scorer. | scanned: list of test titles and matchers |
| `eval/e6/cases.test.ts` | 12 | 12 | not reviewed | keep | It checks that each E6 case is consistent. | scanned: list of test titles and matchers |
| `eval/e6/score.test.ts` | 26 | 26 | not reviewed | keep | It checks the E6 scorer. | scanned: list of test titles and matchers |
| `eval/e7/cases.test.ts` | 9 | 40 | not reviewed | keep | It checks the E7 cases and their scores. docs/model-quality.md says that E7 mostly checks for signs. | scanned: list of test titles and matchers |
| `eval/prompt.test.ts` | 29 | 30 | not reviewed | keep | It pins the hash of each prompt, so that a prompt change is never silent and the evaluation runs again. | scanned: list of test titles and matchers |
| `eval/runner.test.ts` | 55 | 64 | not reviewed | keep | It checks the evaluation runner: pace, resume, retry, and the stop for another prompt hash. | scanned: list of test titles and matchers |
| `eval/submission/run.test.ts` | 3 | 3 | not reviewed | keep | Three tests of the proof of a synthetic submission. | scanned: list of test titles and matchers |
| `eval/vision-runner.test.ts` | 9 | 12 | not reviewed | keep | It checks the vision evaluation runner. | scanned: list of test titles and matchers |
| `eval/worker-read-page-room.test.ts` | 1 | 1 | not reviewed | keep | One test of the 413 for a page with no room. | scanned: list of test titles and matchers |
| `eval/worker-read-page.test.ts` | 3 | 7 | not reviewed | keep | It checks the read-page route of the eval Worker. | scanned: list of test titles and matchers |
| `eval/worker.test.ts` | 24 | 37 | not reviewed | keep | It checks the eval Worker: it sends the messages of the act route and holds no model text in an error. | scanned: list of test titles and matchers |

## `e2e`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `e2e/ai-mode.test.ts` | 6 | 6 | not reviewed | keep | It checks that the e2e Worker refuses each model call unless it replays or records through a loopback recorder. | scanned: list of test titles and matchers |
| `e2e/config.test.ts` | 14 | 14 | not reviewed | keep | It checks the Playwright config: no token and no network for pnpm e2e. | scanned: list of test titles and matchers |
| `e2e/corpus/corpus.test.ts` | 1 | 1 | not reviewed | keep | One test that the generated corpus files are current. | scanned: list of test titles and matchers |
| `e2e/corpus/presentationMocks.test.ts` | 3 | 3 | not reviewed | keep | Three tests of the API mocks of the presentation entry. | scanned: list of test titles and matchers |
| `e2e/global-setup.test.ts` | 8 | 8 | not reviewed | keep | It checks the start of the recorder for each mode. | scanned: list of test titles and matchers |
| `e2e/helpers/corpus.test.ts` | 3 | 3 | not reviewed | keep | Three tests of the clock of a corpus entry. | scanned: list of test titles and matchers |
| `e2e/helpers/live.test.ts` | 13 | 13 | not reviewed | keep | It checks when a live run is complete. | scanned: list of test titles and matchers |
| `e2e/helpers/mocks.test.ts` | 10 | 10 | not reviewed | keep | It checks the route match of the mocks and that an unmocked call fails the run. | scanned: list of test titles and matchers |
| `e2e/helpers/report.test.ts` | 11 | 11 | not reviewed | keep | It checks the report of a live run against the baseline. | scanned: list of test titles and matchers |
| `e2e/helpers/settle.test.ts` | 6 | 6 | not reviewed | keep | It checks the wait for the end of the model calls. Three tests compare wall time with a limit. | scanned: list of test titles and matchers |
| `e2e/helpers/signature.test.ts` | 40 | 40 | not reviewed | keep | It checks the signature of a review and each difference that it names. | scanned: list of test titles and matchers |
| `e2e/recorder/bindings.test.ts` | 11 | 11 | not reviewed | keep | It checks the record and replay bindings, with no bearer token in an error. | scanned: list of test titles and matchers |
| `e2e/recorder/errorText.test.ts` | 4 | 4 | not reviewed | keep | It checks that an error text holds no token. | scanned: list of test titles and matchers |
| `e2e/recorder/key.test.ts` | 14 | 14 | not reviewed | keep | It checks the key of a recorded call. | scanned: list of test titles and matchers |
| `e2e/recorder/server.test.ts` | 28 | 28 | not reviewed | keep | It checks the recorder server: loopback only, no header or token in a file, and no write from a browser page. | scanned: list of test titles and matchers |
| `e2e/recorder/stale.test.ts` | 13 | 13 | not reviewed | keep | It checks the report of a stale recording. | scanned: list of test titles and matchers |
| `e2e/scripts/live-tier.test.ts` | 36 | 36 | not reviewed | keep | It checks the live tier script: it stops with no token before a build, and it refuses a runs folder that git does not ignore. | scanned: list of test titles and matchers |
| `e2e/worker.test.ts` | 9 | 9 | not reviewed | keep | It checks that the e2e Worker has no AI binding and no secret. | scanned: list of test titles and matchers |

## `scripts`

| File | Tests | Cases | Verdict | Scan | Reason | Read |
|---|---|---|---|---|---|---|
| `../tools/copy-files.test.mjs` | 4 | 10 | not reviewed | keep | It checks the copy to the Workers repo: tracked files only, no eval or e2e folder, and each wrangler deploy has --dry-run. | scanned: list of test titles and matchers |
| `scripts/dev-env.test.mjs` | 9 | 9 | not reviewed | keep | It checks that the dev token goes to wrangler only. | scanned: list of test titles and matchers |
| `scripts/ports.test.mjs` | 3 | 15 | not reviewed | keep | It checks the port variables. | scanned: list of test titles and matchers |
