---
cardLabel: TT
type: Guide
title: "Plan: Tests that we can trust"
description: Ordered tasks to build each model fake from a real reply and to stop guessed forms. A script then breaks the source to find missing tests.
tags: [plan, testing, models, fakes]
timestamp: 2026-12-24T00:00:00Z
---

# Plan: Tests that we can trust

Status: approved by Nic, 2026-12-24. The order is: real samples first, then the break script. Tasks 5 and 6 are complete. Nic parked Tasks 7 and 8 on 2026-12-26.
Source: [Targeted unit test review](../idea/targeted-test-review.md).

## The problem

A test with a fake proves only that the code agrees with the fake. If the fake has a guessed form, each test passes and the product fails.

This occurred on 2026-12-24. The vision model moved to streaming. The code and the fake both used the form `{ response }`, which came from the docs. A comment on the fake said that nobody had measured the stream. A real run showed another form. The fault did not reach `main`.

The break script cannot find such a fault. It breaks the code, not the fake.

## Facts found while planning

- **Real streams exist.** The probes of 2026-12-24 saved the raw replies of GLM 5.3, the vision model, and Whisper in `inputs/eval-runs/`. Git ignores that folder, so no test uses them.
- **One fake file gives the model replies.** `test/fake-ai.ts` has about 15 builders, and 34 files import it. A correction there reaches each test.
- **Clef has no real sample.** `src/worker/decision.ts` takes the form from the schema pages of Cloudflare.
- **One guess is open.** Nobody has measured what GLM 5.3 sends for a tool with no argument (`src/worker/chat-stream.ts`). The four tools of the chat probe all have an argument.
- **The SchemeServe forms have a source.** Each file in `src/client/` that calls SchemeServe cites lines of Core. Nobody has compared the hand-written replies in the tests with those lines.

## Part A: real forms

Start Tasks 1 to 3 after the streaming branch of slice 11 merges, because both change `test/fake-ai.ts`.

#### Task 1: Save one real sample of each model reply

A command sends made-up requests to each model and writes each raw reply to `test/samples/`. It does not copy from `inputs/`.

- The kinds for GLM are: text, JSON, a tool call, and a tool call with no argument.
- The other kinds are: vision JSON, a Clef choice, Whisper text, and one platform error.
- Each sample names the model, the date, the request, and the command that made it.
- The request and the reply hold made-up content only. A person reads each sample before the commit.
- The command makes about 8 calls, one at a time, on the sandpit account.

**Dependencies:** None. Start after the streaming branch of slice 11 merges.

Done when: each kind has a sample, and the open guess about the tool with no argument has an answer.

#### Task 2: Test the readers and the fakes against the samples

- Each reader of the Worker reads its real samples and gives the expected value.
- Each builder in `test/fake-ai.ts` gives the same form as a sample: the same keys, the same types, and the same order of the parts.
- A key that the sample has and the builder does not have is in a list with a reason.

**Dependencies:** Task 1

Done when: the old `{ response }` builder fails this test. Prove it with one run.

#### Task 3: Label each form, and stop a guess

Each builder has one label: `real` (it names a sample), `source` (it names a file and a line, or a page), or `guess`.

- A unit test fails for a builder with no label, and for a `guess` that nobody accepted.
- An accepted guess names the person, the date, and the reason. Only Nic accepts one.

**Dependencies:** Task 2

Done when: the gate fails with one guess in the file, and passes when the guess is accepted.

#### Task 4: Check the real models before a deploy to dev

`pnpm check:models` sends the requests of Task 1 again and compares only the form of each reply with the sample.

- It gives one line for each kind: the same, or the keys that changed.
- The session that makes the copy to the Workers repo runs it before the copy. A changed form stops the copy until Nic decides.
- It never runs in the unit tests or in the gate, because those run offline.

**Dependencies:** Task 1

Done when: a sample with one changed key makes the command fail.

#### Task 5: Compare the SchemeServe replies with Core

An agent on a small model reads the saved replies in `test/fixtures/` and the reply builders in the tests. It compares each one with the model class in `../SchemeServe.Core`.

- Start with the writes: the quote, the status change, the question set, and the rule patch.
- Each difference is in a table: the field, the form in the test, the form in Core with the line, and the effect.
- Stop when a batch of 10 replies has no difference.

**Dependencies:** None

Done when: Nic has the table for the writes. No call to SchemeServe is necessary.

**Result, 2026-12-25** (Core at `8274e3ec7`): 29 forms compared, 22 the same, 7 different. None of the 7 breaks the product.

| Form in the test | Form in Core | State |
|---|---|---|
| A referred status change reply with a premium, a fee, a commission, and tax | The four figures are 0 (`SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2462-2470`) | Corrected |
| Four error replies (403, 404, 500, and a rule patch 400) with `title` or `message` | `Message` (`SchemeServe.BaseApi/Middleware/ExceptionWriter.cs`). A 403 of a policy has no body | Corrected |
| The `:initialise` and `:validate-all` replies with `_Row0` names | `_Row#0` since 2026-11-30 (`SchemeServe.QuoteApi/BLL/ValidationService.cs:81`) | Open. An environment can still run the old Core. The product reads both forms |
| A case history row with `referred: true` | The history query shows no calculation of `Referred` (`SchemeServe.CasesApi/DAL/CasesDb.cs:108-118`), but dev gives the right value | Correct. On 2026-12-26, Nic looked at a referred case on dev, and its latest history row says "Referred" |

Not compared: most reply builders in `src/ui`, and the replies for the matrix, endorsements, a client by id, documents, data lookups, ratings, schemes, and insurers.

## Checkpoint A

Nic decides on each changed form and each guess. The new session for data ingestion can start from Task 1. It takes real replies first, and then it builds the fakes.

## Part B: the break script

`tools/test-review/break.mjs` makes small breaks in one source file and lists the breaks that its own tests do not catch. The breaks exist in memory only, so the file on disk never changes.

**The trial of 2026-12-24, on `src/domain/rules/compare.ts` (199 lines):**

| Measure | Result |
|---|---|
| Breaks | 95 |
| Time against its own test file | 25 s, with two runs at the same time |
| Breaks that its own tests missed | 33 |
| Time against the other 107 test files that reach it | 872 s, and they caught 5 more |
| Breaks that no test caught | 28 |
| Real gaps among the 28 | 20 breaks, which 7 new tests now catch |
| False alarms among the 28 | 8, because the break changes nothing |

The largest gap: Core stores no order of the conditions of a rule, and no test paired two rules with another order. The product was right.

The full trial took 15 minutes, which is more than the limit of 10 minutes. So the script now uses only the own tests of the file. The cost is a small number of extra false alarms: a test in another file can already catch the break.

#### Task 6: Run the break script on the files with the highest risk

- Run the logic files first: the write allowlist, the access check, and the token rules. Then run the quote answers, the change and read-back code, and the import plan.
- Do not run it on UI files.
- One file at a time, at low priority, and only when the queue is empty. Stop after 5 files and show Nic the numbers.
- An agent on a small model reads only the list of missed breaks. It writes a test only for a fault that a user can notice.

**Dependencies:** None

Done when: Nic has the real gaps and the false alarms for 5 files, and decides on the rest.

**Result, 2026-12-25.** The script now also runs the other test files that import the source directly and need no page. Without them, `apply.ts` had 81 missed breaks. With them, it had 24.

| File | Breaks | Missed before | Missed after the new tests |
|---|---|---|---|
| `src/client/allowlist.ts` | 59 | 10 | 7 |
| `src/worker/access.ts` | 142 | 50 | 31 |
| `src/client/auth.ts` | 52 | 16 | 9 |
| `src/domain/quote/quote-answers.ts` | 126 | 42 | 31 |
| `src/domain/change/apply.ts` | 94 | 24 | 15 |
| Total | 473 | 142 | 93 |

- The new tests catch 49 of the 142 missed breaks. The other 93 change nothing, have a second guard, or have an effect that a user does not notice. That is about one real gap for each two false alarms, so the result is at the limit of Task 8.
- No new test found a fault in the product.
- These gaps were the most important:
  - A token refresh that gives another account.
  - A second token refresh in one session.
  - A signing key before its start date.
  - A token with a start date that is not a date.
  - A column added after the last column.

#### Task 7: Remember the breaks that a person rejected

**Parked by Nic, 2026-12-26.** Task 6 only just reached the limit, on the files with the highest risk, and found no fault in the product. Run `break.mjs` by hand when one of those files changes a lot.

- A file holds each rejected break: the source file, the line of code, the break, and the reason. The script leaves those out.
- A rejected break comes back when its line of code changes.

**Dependencies:** Task 6

Done when: a second run of `compare.ts` lists no rejected break.

#### Task 8: Run the break script slowly in the background

**Parked by Nic, 2026-12-26.** Task 6 only just reached the limit, on the files with the highest risk, and found no fault in the product. Run `break.mjs` by hand when one of those files changes a lot.

- Start only if Task 6 finds enough real gaps. The limit is one real gap for each two false alarms.
- It takes the high-risk files that changed since their last run, one at a time, and keeps its place.
- It never commits. A new test goes through the normal checks and the merge.

**Dependencies:** Task 6, Task 7

Done when: it ran for one day, and no other session waited for it.

## Part C: tests that only support a build

Some tests check the words of a prompt or the steps inside a function. They help during the build. They do not protect a rule. On 2026-12-24, the finder gave 106 tests that check a prompt sentence. Earlier on the same day it gave 97.

#### Task 9: Review the build tests when the streaming work is complete

- Start when the streaming work of slice 11 is on `main` and the evals cover the same behaviour.
- For each test, ask: if this test fails, is something wrong for a user, or did a person only change the design?
- Keep each test of a rule, at any age of the feature. Examples are the write approval, tokens, the right insurer, and no lost data.
- Merge or remove the others. Nic sees the list first.

**Dependencies:** None. Start when the streaming work is complete.

Done when: Nic has the list, and the count of prompt sentence tests goes down.

## What this plan does not do

It does not show that the product is right. Real submissions with answers from an underwriter do that. The data ingestion work has that task.
