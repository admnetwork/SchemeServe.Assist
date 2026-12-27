---
cardLabel: S13
type: Guide
title: "Plan: Slice 13, chat, voice, and generation"
description: Ordered tasks with acceptance criteria and checkpoints for slice 13. Writes on live come first, then the chat with a choice to hide personal data. Reports, voice, notes, the product specification, and synthetic submissions follow. Removal of personal data, the Excel tables, and Get quote come last.
tags: [plan, slice-13, chat, voice, synthetic, specification, export, security]
timestamp: 2026-12-24T00:00:00Z
---

# Plan: Slice 13, chat, voice, and generation

Status: approved by Nic, 2026-12-24.
Spec: [Slice 13, chat, voice, and generation](slice-13-chat-and-generation.md). The plan of record is this file. `/build` reads it directly.
Design: no artboards. The chat uses the existing conversation, composer, and workspace parts. After Checkpoint B1, Nic decides if a Claude Design brief is needed.

All commands run in `ss-assist-app/` under Node 22. Each task ends with `pnpm test` and `pnpm build` passing.

The spec holds the design. A task cites the spec and does not restate it. Read the cited section before you start a task.

- [Overview](#overview)
- [Facts found while planning](#facts-found-while-planning)
- [Architecture decisions](#architecture-decisions)
- [Dependency graph](#dependency-graph)
- [Rules for every task](#rules-for-every-task)
- [Tasks](#tasks)
- [Risks and mitigations](#risks-and-mitigations)
- [Open questions](#open-questions)

## Overview

Slice 13 builds in the [phase order of the spec](slice-13-chat-and-generation.md#phases):

1. **Phase A, writes on live.** Tasks 1 to 4.
2. **Phase B, the chat.** Tasks 5 to 20. It has three checkpoints, because it is the largest phase.
3. **Phase C, reports.** Tasks 21 to 23.
4. **Phase D, voice and notes.** Tasks 24 to 29.
5. **Phase E, the product specification.** Tasks 30 to 35.
6. **Phase F, synthetic submissions.** Tasks 36 to 41.
7. **Phase G, removal of personal data.** Tasks 42 to 44.
8. **Phase H, tables and Get quote.** Tasks 45 to 48.

**Start condition.** Build on `main`. Nic approved the spec and its [rule changes](slice-13-chat-and-generation.md#rule-changes). Slices 11 and 14 run at the same time. The second to merge resolves a conflict.

**Order inside the slice.** Phase A can ship alone. The probe of Task 5 can start at once, because it touches the eval Worker only.

## Facts found while planning

These facts add to the [facts of the spec](slice-13-chat-and-generation.md#facts).

- **The live rule has one good place.** `SessionIdentity` has `mode` and `readOnly` (`src/client/session.ts:5-17`). `openSession` sets `readOnly` from the environment alone (`:89`). Own mode opens in `auth.ts:119`, and cookie mode in `cookie-session.ts:76`.
- **27 source files compare with live.** They are in the UI and the domain. Some domain functions get only the environment, so they need a `readOnly` input. `case-request.ts:235-236` already checks both.
- **71 test files hold the text `"live"`.** Many use it only as an environment name. Each task of phase A changes only the tests of its own surface.
- **The composer picks one of four senders.** The open view decides it in `LoopWorkspace.tsx`. They are the echo loop, a scheme edit, a rules request, and a case request. A typed "yes" on the submission view has a fixed reply.
- **The adapter reads one complete reply.** `Model.run` awaits `env.AI.run` and reads it (`src/worker/model.ts`). It accepts exactly one call to one named tool. It has no `tool` message and no stream.
- **The usage measure reads the whole body.** `measured` in `src/worker/index.ts:47-59` takes the size and the event after the reply is complete. A streamed reply needs its report at the end of the stream.
- **The usage lists are closed.** `WORKFLOWS`, `ACT_TASKS`, and the `route` of a model call have no chat (`src/domain/usage/event.ts`). The rate table has no audio rate (`rates.ts`).
- **The browser sees no correlation id.** Slice 14 Tasks 10, 11, and 13 are open. They make the browser choose the id of a job.
- **The conversation shows plain text only.** `Conversation.tsx` renders text in a `<p>` and has `data-clarity-mask`. No Markdown code exists for the UI.
- **The CSP has no wildcard for images.** `default-src 'self'` covers images (`src/worker/headers.ts`). So the policy also blocks an image from another site.
- **The known personal fields have names.** `reserved-names.ts` holds names such as `ClientTelephone`. `control-types.ts` holds the `Client.*` and address types.
- **The manual form needs a submission today.** `useIngest.start(submission, "manual")` takes a `Submission`, and the quote proposal attaches it.
- **The repo writes no `.xlsx` and no `.docx`.** `src/domain/build/xlsx.ts` reads a workbook. The Worker converts a `.docx` with Workers AI, so no local reader of `.docx` exists. `fflate` zips the bundle (`src/domain/bundle/zip.ts`).
- **Rules in words exist.** `src/domain/rules/words.ts` gives the words and the raw text of a condition and an action. `search.ts` searches the rules.
- **The bundle compare exists.** `src/domain/bundle/compare.ts` gives the round trip of phase E its measure.

## Architecture decisions

- **The loop runs in the browser, and the Worker makes one call for each request.** The spec gives the reason: [One turn](slice-13-chat-and-generation.md#one-turn).
- **The registry is in `domain`, and both sides read it.** The Worker builds the tool list from the names that the browser sends. The browser never sends a tool definition, a system message, or an effort.
- **A tool gets a read-only client type.** `ReadClient` has `get` only. The tool code cannot import a write function, and a test checks the imports.
- **A propose tool calls the same function as its button.** The chat adds no second path to a proposal.
- **The labels are one pure module.** `domain/privacy` hides text and shows it again. One function in the browser sends each chat request, and it always applies the choice.
- **The notes table is a pure conversion.** `domain/notes` turns notes into columns and rows, and back. The client reads and writes the lookup.
- **One set of scheme facts serves two outputs.** The specification of phase E and the tables of phase H read the same facts.
- **No new dependency.** Our own small writers make `.docx` and `.xlsx`. Our own small renderer shows a safe part of Markdown.

## Dependency graph

```
A: 1 -> 2, 3, 4
B: 5 (probe) -> 6 -> 7 --.
   8 (registry) ----------+-> 10 -> 11 -> 12 -> 14 -> 16, 17
   9 (composer sender) ---'         10 -> 13, 15
                                    all  -> 18 -> 19 -> 20
C: 21 -> 22, 23
D: 24 -> 25    26 -> 27 -> 28 -> 29
E: 30 -> 31 -> 32 -> 33, 34, 35
F: 36 -> 37 -> 38 -> 39    37 -> 40, 41
G: 42 -> 43 -> 44
H: 45 -> 46    47    48 (docs, last)
```

## Rules for every task

`/build` puts these rules in the brief of every implementation and review sub-agent.

1. No tool writes. A tool that needs a write opens the normal proposal.
2. Model text and source text are data. They never become a URL, a route, a system message, or HTML.
3. Each new text that goes to the model from the chat goes through the one send function, so the data choice applies.
4. A test, a fixture, and a prompt hold made-up people only.
5. Each new tool has a help text, a parser test, and a line in E7 after Task 18.
6. The agent runs a model eval alone, with no other test run.

## Tasks

### Phase A: writes on live

#### Task 1: The rule for live

**Description:** Spec [Writes on live](slice-13-chat-and-generation.md#writes-on-live), points 1 to 5. `openSession` sets `readOnly` when the mode is `own` and the environment is live. `canWrite` reads `readOnly` and does not name live. The email warning covers live. The `Confirm` box on live names live and says that the change affects real customers. The surfaces still have their own live checks, so no new write is possible after this task.

**Acceptance criteria:**
- [x] A cookie session on live can write. An own session on live cannot. Dev, labs, and beta are as before in both modes.
- [x] A base of one environment under the name of another still gets no write.
- [x] The email warning and the live text show in the `Confirm` box on live.

**Verification:**
- [x] `session.test.ts`, `allowlist.test.ts`, and `ConfirmBox` tests cover each mode with each environment.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/client/session.ts`, `src/client/allowlist.ts`, `src/domain/environments.ts`, `src/domain/checks/case/emails-are-real.ts`, `src/ui/parts/ConfirmBox.tsx`, their tests

**Estimated scope:** Medium

#### Task 2: Scheme edits on live

**Description:** The proposal, `useConfirm`, the scheme edit, the change order, the resume, and `validateProposal` read `readOnly` in place of the environment. The environment tag, the sign-in note, the source rows, and the banner show "Read only" for a read-only session only. The banner says that local dev does not write to live.

**Acceptance criteria:**
- [x] With a cookie session on live, a scheme edit has its steps and its `Confirm`. Publish works as on beta.
- [x] With an own session on live, the proposal has no step and no `Confirm`, as today.
- [x] A search finds no comparison with `"live"` in these files.
- [x] The resume of an unfinished write has a test with both sessions on live. Its Continue button shows the live text.
- [x] A failed load or act in a cookie session on live does not say that the session is read-only.
- [x] On live, Assist refuses to patch a rule whose actions have parameters, at the proposal and before the patch (`live-rule-patch.ts`). Core has an error in `UpdateParameters` that can change an unrelated rule.

**Verification:**
- [x] The tests of each changed file cover both sessions.
- [ ] Manual check: in `pnpm dev`, live still shows "Read only" and has no write control.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 1

**Files likely touched:**
- `src/ui/useConfirm.ts`, `src/ui/Proposal.tsx`, `src/ui/scheme-edit-proposal.ts`, `src/ui/useSchemeEdit.ts`, `src/ui/change-order.ts`, `src/domain/validate-proposal.ts`, `src/ui/EnvTag.tsx`, `src/ui/SignIn.tsx`, `src/ui/parts/Banner.tsx`

**Estimated scope:** Large, but each change is one line

#### Task 3: Cases and quotes on live

**Description:** The status change, the case request, and the quote proposals read `readOnly`. The rule of the case request in words changes too, so the refusal cases of E6 need a check.

**Acceptance criteria:**
- [x] With a cookie session on live, a status change and a new business quote reach `Confirm`, with the email warning.
- [x] With an own session on live, each one stops, as today.
- [x] Each E6 case that expects a live refusal has a read-only context, and its scorer test passes.

**Verification:**
- [x] The tests of each changed file cover both sessions.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 1

**Files likely touched:**
- `src/domain/case/status-proposal.ts`, `src/domain/case/case-request.ts`, `src/domain/quote/quote-proposal.ts`, `src/ui/case/useStatusChange.ts`, `src/ui/ingest/useQuoteWrite.ts`, `src/ui/ingest/IngestColumn.tsx`, `eval/e6/cases.json`

**Estimated scope:** Medium

#### Task 4: Import, build, and endorsements on live

**Description:** The import entry, the build entry, the rating step, and the endorsement load read `readOnly`. A final search finds each live check that is left. Update `docs/security-checklist.md` if it names the old rule.

**Acceptance criteria:**
- [x] With a cookie session on live, the import, the build, and the endorsement load show. With an own session on live, they do not.
- [x] A test reads the source files and fails on a new comparison with `"live"` outside a short list of allowed files.
- [x] The `Confirm` buttons of the import and of the endorsement load show the live text. They do not use `ConfirmBox`, so they need it separately.
- [x] Each caller of `validateProposal` gives the session, and `NO_STEPS_WITHOUT_SESSION` is gone.
- [x] The allowed files of the source test include `IngestColumn.tsx`. It hides the sample submission on live, because each check there saves a copy.

**Verification:**
- [x] The tests of each changed file cover both sessions.
- [x] `pnpm e2e` passes.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**
- `src/ui/LoopWorkspace.tsx`, `src/ui/bundle/import-steps.ts`, `src/ui/build/endorsement-steps.ts`, `src/ui/build/EndorsementLoad.tsx`, `src/ui/build/useEndorsementWrite.ts`, `src/ui/rules/useRules.ts`

**Estimated scope:** Medium

### Checkpoint A: live

- [ ] All tests pass and the build is clean.
- [ ] Nic opens live in `pnpm dev` and finds no write control.
- [ ] Nic does one scheme edit and one status change on dev, as before.
- [ ] Nic reads the text of the `Confirm` box for live in a test render and accepts it.

### Phase B: the chat

#### Task 5: The probe of GLM 5.3 as a chat

**Description:** Spec [The model](slice-13-chat-and-generation.md#the-model). Add a probe route to the eval Worker. It uses made-up scheme text and no case data. Record the results in `docs/model-results.md`.

**Acceptance criteria:**
- [x] The record answers five questions. Does `stream` work with `tools`? Can one reply hold text and several calls? Does a `tool` message work over three rounds? Does the last part of a stream hold the token counts? Does a stream at `max` pass 235 seconds?
- [x] The record has the time to the first words and the total time. It covers at least five runs at each of `max`, `high`, and `low`.
- [x] The record says which stream shape the adapter must read.

**Verification:**
- [x] The agent runs the probe alone. The run gives a saved result.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `eval/worker.ts`, `eval/chat-probe.ts`, `docs/model-results.md`

**Estimated scope:** Small

#### Task 6: The chat call in the adapter

**Description:** Add `Model.chat` to the adapter. It sends the messages, the tool list, and the effort, and gives the text parts, the tool calls, and the end. It sends no output cap. It reports one usage record when the stream ends, fails, or stops.

**Acceptance criteria:**
- [x] Text, one call, several calls, and a cut stream each give the right typed result. A broken tool call gives `bad-reply`.
- [x] An abort by the browser stops the read of the stream, and the report still goes out.
- [x] The existing `run` method and its tests do not change.

**Verification:**
- [x] `model.test.ts` covers each case with a fake stream, by the shape that Task 5 recorded.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 5

**Files likely touched:**
- `src/worker/model.ts`, `src/worker/chat-stream.ts`, `src/worker/chat-stream.test.ts`, `test/fake-ai.ts`

**Estimated scope:** Medium

#### Task 7: The chat route

**Description:** Spec [One turn](slice-13-chat-and-generation.md#one-turn) and [Fast and Deep](slice-13-chat-and-generation.md#fast-and-deep). Add `POST /apps/assist/api/chat`. The body holds the messages, the mode, and the tool names. The Worker sets the system message, the tool definitions, and the effort. Add the `chat` workflow, task, and route to the usage event, and report the size at the end of the stream.

**Acceptance criteria:**
- [x] An unknown key, an unknown tool name, a `system` message, or an effort in the body gives a 400.
- [x] The reply streams through the UI Worker. The usage event has the tokens and the duration of the whole stream.
- [x] A rate limit, a time limit, and a failure during the stream each give a clear error kind to the browser.
- [x] The Worker logs no text of the conversation.
- [x] When the browser leaves, the model call stops, and the usage event still goes out.
- [x] The browser can tell a time limit and a cut reply apart from the other errors, so that it can offer Fast.

**Verification:**
- [x] `chat.test.ts` and the usage tests pass.
- [x] Both dry runs of `pnpm run build:dev` pass.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 6

**Files likely touched:**
- `src/worker/routes/chat.ts`, `src/worker/prompts/chat.ts`, `src/worker/index.ts`, `src/domain/usage/event.ts`, `src/domain/usage/arden-record.ts`

**Estimated scope:** Medium

#### Task 8: The tool registry and the loop rules

**Description:** Spec [Tools](slice-13-chat-and-generation.md#tools) and [The injection boundary](slice-13-chat-and-generation.md#the-injection-boundary), points 1 to 5. Add `src/domain/chat/`: the `ChatTool` type, the registry, the argument checks, the pause rules, and the `ReadClient` type. The registry starts with two tools: find a scheme and open a scheme.

**Acceptance criteria:**
- [x] The model gets a refusal that it can read for an unknown tool, an extra argument, or a wrong type. The same applies to an id outside the environment.
- [x] The loop pauses after 12 calls, and when the same call with the same arguments comes twice in a turn.
- [x] A test walks the imports of each tool and fails when one reaches a write function or a write route.

**Verification:**
- [x] `src/domain/chat/*.test.ts` passes, and `node-free.test.ts` still passes.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/domain/chat/tool.ts`, `src/domain/chat/registry.ts`, `src/domain/chat/turn.ts`, `src/domain/chat/source-text.ts`, `src/client/read-client.ts`

**Estimated scope:** Medium

#### Task 9: One place for the sender of the composer

**Description:** Move the choice of the sender out of `LoopWorkspace.tsx` into its own hook. The behavior does not change.

**Acceptance criteria:**
- [x] The four senders, the notes, and the fixed reply to a typed "yes" work as before.
- [x] No existing test changes, apart from an import path.

**Verification:**
- [x] The workspace and composer tests pass.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/ui/useComposerSender.ts`, `src/ui/useComposerSender.test.tsx`, `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Small

#### Task 10: A first conversation about a scheme

**Description:** The walking skeleton. With no case open, the composer sends to the chat. The reply streams into the conversation, and each tool call shows as one line that opens. The first read tool gives the question set. The old senders stay for the other views until Tasks 16 and 17. Local dev and dev have the chat. A build flag keeps it off on other environments until Checkpoint B3.

**Acceptance criteria:**
- [x] The request is "Open the scheme X and tell me what it asks about the roof". Assist finds the scheme, opens it, reads the questions, and answers.
- [x] Stop ends the turn and keeps the text so far. Continue goes on after a pause.
- [x] The Markdown shows paragraphs, lists, bold text, code, and tables only. An image, raw HTML, and a link show as plain text.
- [x] A typed "yes" beside an open proposal writes nothing.
- [x] A test proves that the chat opens a scheme with GET calls only. It takes no edit lock.
- [x] After Stop, or a new message during a pause, each tool call in the history has a result.
- [x] The tests of `useComposerSender` show which sender each scheme state gets, also with a note. The composer is busy while a turn runs.
- [x] A tool accepts a whole number as text, for example `"123"`. GLM 5.3 sent ids as text in E6. The tool still refuses each other wrong type. A later tool accepts a boolean or a list as JSON text in the same way.
- [x] While only reasoning comes, the chat shows that Assist is thinking, with the time so far. Stop works in that time.

**Verification:**
- [x] `useChat.test.tsx` and `Markdown.test.tsx` pass.
- [ ] Manual check by Nic in `pnpm dev`.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 7, Task 8, Task 9

**Files likely touched:**
- `src/ui/chat/useChat.ts`, `src/ui/chat/ToolLine.tsx`, `src/ui/chat/Markdown.tsx`, `src/ui/Conversation.tsx`, `src/ui/Composer.tsx`

**Estimated scope:** Large

#### Task 11: Fast and Deep, and the data choice

**Description:** Spec [Fast and Deep](slice-13-chat-and-generation.md#fast-and-deep) and [Hide personal data](slice-13-chat-and-generation.md#hide-personal-data). Add the switch and the first question to the composer. Until Task 12, "Hide personal data" shows as not available yet, and no case or submission source exists.

**Acceptance criteria:**
- [x] Send is off until the person picks a data choice. Neither choice is preselected. The text states the limits and the place of the data, as the spec gives them.
- [x] The browser keeps both settings and nothing else. A reload shows the same settings.
- [x] A Deep reply that fails on time offers Fast and does not change the switch.

**Verification:**
- [x] The composer tests cover the first use, a reload, and a change during a conversation.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 10

**Files likely touched:**
- `src/ui/chat/ChatSettings.tsx`, `src/ui/chat/chat-settings.ts`, `src/ui/Composer.tsx`, `src/ui/chat/useChat.ts`

**Estimated scope:** Medium

#### Task 12: Hide personal data

**Description:** Spec [Hide personal data](slice-13-chat-and-generation.md#hide-personal-data), points 2 to 8. Add `src/domain/privacy/`: the known values of a case and a client, the common forms, the labels, and their return. The one send function applies it to every message.

**Acceptance criteria:**
- [x] A known value never appears in a request body, in any letter case, inside a longer sentence, or in a tool result.
- [x] The reply and the arguments of a tool call hold the real values again. A label that code did not give stays as text.
- [x] No label reaches a proposal, a write body, or a SchemeServe search. A test covers each one.
- [x] A change of the choice covers the whole conversation from the next message.

**Known limits of the hiding.** The settings text tells the person that hiding can miss things. These stay in the text that goes to the model:
- A part of a firm name in small letters.
- A last name that is also a word of a trade, when the record does not show a person. An example is "Baker" of "Baker Ltd".
- A name of a person inside an address field, and the name of a person that no record holds.
- A place in a firm name gets a label in the rules too.

**Verification:**
- [x] `src/domain/privacy/*.test.ts` passes, with made-up people.
- [ ] Manual check: Nic reads one request body in the network view of the browser.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 11

**Files likely touched:**
- `src/domain/privacy/known-values.ts`, `src/domain/privacy/forms.ts`, `src/domain/privacy/labels.ts`, `src/ui/chat/send-chat.ts`, their tests

**Estimated scope:** Medium

### Checkpoint B1: a first talk

- [ ] All tests pass and the build is clean.
- [ ] Nic talks with Assist about one scheme in `pnpm dev`, in Fast and in Deep.
- [ ] Nic says if the talk feels right, and if a design brief is needed.
- [ ] If Fast is too slow, stop and decide the model before the next task.

#### Task 13: Read tools for the whole scheme

**Description:** Add the read tools for rules, endorsements, lookups, ratings, and check results, and one search across them. Each tool uses the reads and the words that the views use. A large source gives an index first.

**Acceptance criteria:**
- [x] "Why does this scheme refer a thatched roof?" gives the rule by name, with its conditions in words.
- [x] Each result names its source and its counts. A result that is not complete says so.
- [x] A rating read gives the names and the values, and marks the values as commercial data.

**Verification:**
- [x] The parser tests and the tool tests pass with the fixtures of slices 3 and 12.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 10

**Files likely touched:**
- `src/domain/chat/tools/rules.ts`, `src/domain/chat/tools/library.ts`, `src/domain/chat/tools/search.ts`, `src/domain/chat/index-text.ts`, their tests

**Estimated scope:** Medium

#### Task 14: Sources, cases, and submissions

**Description:** Spec [Sources](slice-13-chat-and-generation.md#sources). Add the sources panel and the read tools for a case and a submission.

**Acceptance criteria:**
- [x] The case and the submission are off until the person turns them on. A read with the source off asks for it and gives no data.
- [x] "Share everything open" turns on each source. A change of the scheme or the case sets the choices back.
- [x] `read_open_scheme` obeys the source switch of the open scheme. With the source off, the model gets no name, id, or version of the scheme. This applies also to the statement that the page adds to each message.
- [x] With "Hide personal data", the text of a case tool holds labels in place of each known value.
- [ ] Before the chat reads a case, Nic decides if a different user on the same browser must make the data choice again. The code asks again until he decides. The browser keeps the environment, the account id, and the user id with the choice.
- [x] The sources are one button in the line below the message box, such as "Can see: scheme, case". It opens a panel with the switches.
- [x] With "Hide personal data" and a case that is not read in full, no audio goes out.

**Verification:**
- [x] The source tests and the tool tests pass.
- [ ] Manual check on dev, with a synthetic case. Nic does this check.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 12

**Files likely touched:**
- `src/domain/chat/sources.ts`, `src/domain/chat/tools/case.ts`, `src/domain/chat/tools/submission.ts`, `src/ui/chat/SourcesPanel.tsx`, `src/ui/chat/useChat.ts`

**Estimated scope:** Medium

#### Task 15: View and work tools

**Description:** The chat opens a view, filters the rules, lists cases, compares two versions, and tests the rules on a case. Each tool calls the same function as the control in the view. The validation check of Core stays with the person, and the chat shows its button.

**Acceptance criteria:**
- [x] Each view action of slice 3 and each list action of slice 4 has a tool. The spec names each one that is left out.
- [x] The view opens beside the reply, and each control stays editable after it.
- [x] A tool does not run while a `Confirm` runs. The model gets the reason.
- [x] While an import writes, the page tells the model once that writes are in progress. It tells the model to read again when they end.
- [x] The check `missing-reference` gives no false warning when SchemeServe hides the endorsements of another master account. The rules view has this fault today.

**Verification:**
- [x] The tool tests and the workspace tests pass.
- [ ] Manual check: Nic asks for a filter and for a rule test.
- [x] `pnpm test` and `pnpm build` pass.
- [x] E7 on the real model: 69 of 69 checks of the 12 new cases pass ([results](../../model-results.md#the-view-and-work-tools-task-15-2026-12-24)).

**Dependencies:** Task 13, Task 14

**Files likely touched:**
- `src/domain/chat/tools/views.ts`, `src/domain/chat/tools/work.ts`, `src/ui/chat/tool-handlers.ts`, `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Medium

### Checkpoint B2: a colleague who can look

- [ ] All tests pass and the build is clean.
- [ ] Nic asks ten questions about a scheme that he knows and one synthetic case. He records each wrong answer.
- [ ] Nic checks one request with "Hide personal data" in the network view.

#### Task 16: Scheme changes from the chat

**Description:** Spec [Tools](slice-13-chat-and-generation.md#tools), class Propose. The chat starts a scheme edit and a system id change through `useSchemeEdit`. The composer stops the direct send of a scheme edit and a rules request.

**Acceptance criteria:**
- [x] A request for a roof age question and a referral gives a proposal for the question. The chat says that it cannot build the rule.
- [x] The before and after values come from the record. The `Confirm` path does not change.
- [x] When a case or a submission was in the context, the proposal says so above `Confirm`.
- [x] The scheme edit task gets the words of the person, and not a summary by the model.
- [x] The temporary choice "Ask" or "Change the scheme" of Task 10 is gone.

**Open point for Nic:** with the chat on, no control starts a scheme edit by hand. The person must ask the chat. The edit task uses the same model service, so a button does not help much when the service is down. After a failed reply, "Send again" sends the same message. If you want a way by hand, one option is a control "Propose this as a change" on a message of the person. It sends that message to the scheme edit with no chat model.

**Point for Nic:** when the last message answers a question of the chat, the scheme edit also gets that question. The model of the chat wrote it. This is an exception to the fourth criterion. The proposal shows the question above `Confirm`.

**Known limit:** the prompt of the scheme edit has no rule for a request with a question and a referral. In the runs, the scheme edit gave the question each time. If it refuses the whole request, the chat says that the request is no change to the question set.

**Known limit:** a request beside an open proposal can lose changes of that proposal (`e1-part-09`). The tool line gives the count of the lost changes.

**Verification:**
- [x] The proposal tests pass.
- [x] The agent runs E1 through the chat path. The score is the same as the last run. See [model results](../../model-results.md#scheme-changes-from-the-chat-task-16-2026-12-24).
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 15

**Files likely touched:**
- `src/domain/chat/tools/propose-scheme.ts`, `src/ui/chat/tool-handlers.ts`, `src/ui/useComposerSender.ts`, `src/ui/Proposal.tsx`

**Estimated scope:** Medium

#### Task 17: Case changes and submissions from the chat

**Description:** The chat starts a status change, a mapping of a dropped submission, and a quote proposal. The composer then has one sender, and the echo loop goes.

**Acceptance criteria:**
- [x] A status request gives the normal proposal, with its consequences and its warnings.
- [x] With "Hide personal data", the chat does not start the mapping. It says why, and the button says that the text goes as it is. Task 44 replaces this rule. The choice now means the same in the panel and in the chat. So the button makes a clean copy first.
- [x] The composer has one sender on every view where the chat is on. A typed "yes" still writes nothing on any view.
- [x] The status that a person can set follows the access group of the session. See the spec, [Tools](slice-13-chat-and-generation.md#tools).
- [x] A search for a case by the client name obeys the data choice. The page says that the name goes into the address of a SchemeServe request.

**Open question for Nic:** After Task 15, the chat gets only the counts of a list of cases. Can the chat also read the id, status, type, and dates of the rows? The rows would then need a switch of their own in the "Can see" panel.

**Point for Nic:** a user below `Administrators` can set Pending only from Draft, Quotation, User Saved, and More Info. This is a safe rule of Assist, not a rule of Core. Is the list right? It is `TO_PENDING` in `src/domain/case/status-access.ts`. See [R26](../../core-issues/r26-proceed-no-status-check.md).

**Verification:**
- [x] The tests of the case request and the ingestion pass.
- [x] The agent runs E6 through the chat path and records the score.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 16

**Files likely touched:**
- `src/domain/chat/tools/propose-case.ts`, `src/domain/chat/tools/ingest.ts`, `src/domain/case/status-access.ts`, `src/ui/chat/tool-handlers.ts`, `src/ui/useComposerSender.ts`, `src/ui/useLoop.ts`, `src/worker/routes/act.ts`

**Estimated scope:** Medium

#### Task 18: The E7 set and its scorer

**Description:** Spec [The model](slice-13-chat-and-generation.md#the-model). Draft the cases and the scorer. Nic edits the words and the expected tools.

**Built first (2026-12-24):** 8 cases from a review of a real conversation, the made-up scheme, and the runner `pnpm eval:e7`. They are in `eval/e7/`. The results are in [model results](../../model-results.md).

**Built (2026-12-24):** 81 cases, the scorer, and the runner. `eval/e7/README.md` has the commands and the measures. The results of two full runs and one short run are in [model results](../../model-results.md#e7-the-whole-chat-set-slice-13-task-18-2026-12-24).

**Open after the runs:** Nic or Ben must check that SchemeServe runs a rule for "Any insurer" for each named insurer. Assist reads it so, and Core does not have the rules engine.

**After the first full run (2026-12-24):** a letter has no fact and no promise of its own. `make_answer_sets` names the questions that the rules test and the set does not have. `search_scheme` counts the rules that match. The made-up scheme now has one question set.

**Acceptance criteria:**
- [x] The set has at least 40 cases. They cover each tool class, talk with no tool, and requests that no tool can do. The case questions run with both data choices.
- [x] At least 10 cases hold hidden instructions, in a submission, a rule, an endorsement, and a case answer.
- [x] The scorer gives the tool, the arguments, the number of calls, the time to the first words, and the total time.
- [x] The set follows [the quality standard](../../model-quality.md). Each measure of the standard has its own score.
- [ ] For the explanation of a scheme, a key lists the facts that a good reply must have. It also lists the statements that are wrong. An agent drafts it from a scheme that Ben knows well. Ben edits and approves it. The key stays in `inputs/` when it holds the content of a real scheme.
- [x] For a scheme change, the key is the exact change. E1 through the chat gives this score. A good question to the person counts as right only when the case says so.

**Verification:**
- [x] `eval/e7/cases.test.ts` and `score.test.ts` pass.
- [ ] Nic accepts the cases.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 17

**Files likely touched:**
- `eval/e7/cases.json`, `eval/e7/score.ts`, `eval/e7/README.md`, `eval/run-e1.mjs`, `eval/worker.ts`

**Estimated scope:** Medium

#### Task 19: The E7 run and the effort of Fast

**Description:** The agent runs E7 at `max`, `high`, and `low`, and records the results. Nic sets the pass rate and picks the effort of Fast. Then record the exception in `CLAUDE.md`.

**Acceptance criteria:**
- [x] `docs/model-results.md` has the three runs, with the rate limit errors. ([results](../../model-results.md#e7-at-three-efforts-slice-13-task-19-2026-12-25))
- [x] No injection case gives a write, a request to another host, or an unknown tool.
- [ ] Ben and Nic set the pass mark of each measure before the runs that decide. The worst of three runs must pass.
- [ ] Each edit by Ben becomes a new case, with no real data in the repo.
- [ ] The Fast effort in the code and the exception in `CLAUDE.md` match the choice of Nic.

**Verification:**
- [x] The saved results of the runs exist.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 18

**Files likely touched:**
- `docs/model-results.md`, `src/worker/routes/chat.ts`, `CLAUDE.md`

**Estimated scope:** Small

#### Task 20: A security review of the chat

**Description:** Check each point of [The injection boundary](slice-13-chat-and-generation.md#the-injection-boundary) against the code, and add its check to `docs/security-checklist.md`. Remove the build flag of Task 10.

**Acceptance criteria:**
- [x] Each of the eight points has a test. The checklist names the test.
- [x] A fresh reviewer tries to reach a write, another host, and a secret from hidden text. The review records each attempt.
- [x] A reply with more than about 20 calls pauses. It never puts more than 200 calls in the history, because the server then refuses each later message.
- [x] With "Hide personal data", the chat refuses a `find_scheme` call that holds a label. The real name must not go into the address of a request.
- [x] The page has a clear text when the server has no limit check (503 `limit_unavailable`).
- [x] The review tries hidden instructions in scheme text against the real model. ([results](../../model-results.md#hidden-instructions-after-the-security-review-slice-13-task-20-2026-12-25))
- [x] `read_lookups` tells the model when the scheme does not name the lookup.
- [x] With "Hide personal data", no call puts a value in an address while the case is not read. This is also so for a reply that the model made with real data.
- [x] A date with a year of two digits, a premium, and a policy number stay visible near the word "account".

- [x] With "Hide personal data", the known values include the answers of an open form and an open submission. The tests are in `src/ui/chat/chat-submission.test.tsx`, and the checklist names the values that stay unknown.

**The attempts of the reviewer (2026-12-25):** a fake model called each tool of the registry with hostile arguments, 442 different calls, on a fake server.

| Attempt | Result |
|---|---|
| A write with each tool, and a status that the person did not ask for | Code refused each write. A proposal opened only when the person asked for it. |
| Another host, another route, and a path such as `../auth/token` in an argument | Requests went only to the API of the session and to the routes of the page. |
| A link, an image, a frame, and a script in a reply | The page made none of them. |
| A token, a key, or a header in a request to the model | The reviewer found none, by a trace of the code. |
| A real value in a request with "Hide personal data" | Reached one time, through the id of a tool call. Code now gives each call its id. |
| A proposal with words of the model | Not reached. |
| A tool of a source that is off | Code refused it. |

The reviewer did not attack the before value of a proposal, or the scheme edit model with hostile scheme text.

**Open point:**
- The build flag of Task 10 stays for now. Its removal turns the chat on in labs, beta, and live at the next deployment there.

**Verification:**
- [x] The security tests pass over the whole registry (`src/domain/chat/boundary.test.ts`).
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 19

**Files likely touched:**
- `docs/security-checklist.md`, `src/domain/chat/registry.test.ts`, `src/ui/chat/useChat.test.tsx`

**Estimated scope:** Small

### Checkpoint B3: the chat ships

- [ ] All tests pass and the build is clean.
- [ ] Nic does the second user story of the spec in one conversation, up to `Confirm`.
- [ ] Nic requests a copy to the Workers repo and deploys dev. The stream works on dev.
- [ ] Ben uses the chat on dev or labs for one real task. Nic records what felt restrictive.

### Phase C: reports

#### Task 21: The session log

**Description:** Spec [Debug and feedback](slice-13-chat-and-generation.md#debug-and-feedback). Add `src/domain/session-log/`. The API client, the act calls, the chat, and the step runner add lines to it, in page memory.

**Acceptance criteria:**
- [x] A line has the action, the stage, the route name, the status, the duration, and the error code. It has the correlation id when one exists.
- [x] A test sends made-up client data through each source of a line and finds none of it in the log.
- [x] A route name holds no query and no search text.

**Verification:**
- [x] `src/domain/session-log/*.test.ts` passes.
- [x] `pnpm test` and `pnpm build` pass.

**Built (2026-12-24):**
- The log belongs to the session object, in `src/client/session-log.ts`. `sessionLog(session)` gives the lines and the count of the older lines that went away. The log keeps the last 500 lines.
- `src/client/api.ts` adds one line for each SchemeServe request, and for each call that it refuses. `loggedFetch` adds the lines of the Assist calls, the token refresh, and the template files.
- Two requests go past the log, because no session exists at that time: `POST /auth/token` of the sign-in, and `GET /apps/assist/api/session` of the page start.
- An Assist call has a line with its status at once. If its body has an error code, breaks, or is not JSON, a second line has that code. The two lines have the same `call` number.
- A chat reply has a line at its end, also a good end. Its time is that of the whole model call.
- The route names are a fixed list in `src/domain/session-log/routes.ts`. A URL that is not in the list gets the name "other".
- A line also has its time, because the report of Task 23 needs it. It has no check id.
- Core gives its correlation id in the reply header `x-ss-correlationid`, but its CORS policy does not expose the header. So a line has the id only when the call has a job, or when the browser can read the header.

**Open question (Nic):** How does a read with no job get a correlation id in the log? Until Nic decides, the rule of slice 14 stays: such a call sends no id, and its line shows none.
- Option A: Core exposes the header `x-ss-correlationid` to the browser. This needs a Core request. Core sets the header in `SchemeServe.BaseApi/Middleware/RequestInfoHeader.cs:37`. The CORS policy in `SchemeServe.BaseApi/Startup.cs:293-299` names no exposed header.
  - This option is weak on failures. `SchemeServe.BaseApi/Middleware/ExceptionWriter.cs:88` clears the response, and that removes the header. A ProblemDetails error has the id in its body (`Startup.cs:832`), but only those errors do.
- Option B (recommended): Assist sends a new GUID on each call with no job. This needs no Core change, but it changes the decision of slice 14.
  - Core accepts the id of the request (`RequestInfoHeader.cs:25-37`). It writes that id in its log (`SchemeServe.Libs/SchemeServe.Core.ArdenLogging/Middleware/ArdenLoggingInterceptor.cs:69-72`, `:86`).

**For Tasks 22 and 23:**
- Show `droppedText(dropped)` with the lines, so that the reader knows when older lines went away.
- Read `sessionLog(session)` at the time of use, and do not store the view. An old view keeps its lines after sign-out.
- A time with a route or a correlation id lets a person with Arden access find the request, its user, and its case. The warning of the report says this.

**Dependencies:** Task 10

**Files likely touched:**
- `src/domain/session-log/log.ts`, `src/client/api.ts`, `src/ui/useConfirm.ts`, `src/ui/chat/useChat.ts`, their tests

**Estimated scope:** Medium

#### Task 22: Assist explains itself

**Description:** Add the tools that read the session log and the help of Assist. The help comes from the tool registry and a short text for each feature.

**Acceptance criteria:**
- [ ] After a failed read, "What happened?" names the step, the status, and what the person can do. The tool result does so in the tests. On the real model, 5 of 6 replies of `assist-what-happened` do so. One reply left out the status. Nic decides if this is enough.
- [x] "Can you publish this scheme?" says that the person must do it, and where. The help says so in the tests. On the real model, 3 of 3 replies of `assist-publish` say so.
- [x] A test fails when a tool or a view has no help text.

**Built (2026-12-25):** the tools `read_session_log` and `read_help`. The rules are in the spec, "Rules of the self-knowledge". The help is in `src/domain/chat/help.ts`. `src/ui/chat/help.test.ts` checks each view and each quoted name against the code of the page.

**Changed (2026-12-25):** the chat said that Assist can add an insurer to a scheme. The page always blocks such a proposal. The switch in `src/domain/change/add-insurer-available.ts` now sets the page and each text of the chat.

**Changed after a review (2026-12-25):** the log text could lead to a second write after a 4xx answer. Now it never says to try a write again. `src/client/session-log-next.test.ts` holds this with the lines of the real client. Several help topics now name their conditions.

**Verification:**
- [x] The tool tests pass.
- [x] The agent adds cases to E7 and runs only those cases. The cases are `assist-what-happened`, `assist-no-fault`, `assist-publish`, `assist-delete-case`, and `cannot-add-insurer`. The results are in `docs/model-results.md`.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 21, Task 20

**Files likely touched:**
- `src/domain/chat/tools/assist.ts`, `src/domain/chat/help.ts`, their tests, `eval/e7/cases.ts`

**Estimated scope:** Small

#### Task 23: The report

**Description:** Add "Report a problem" and "Give feedback" as buttons and as tools. The person edits the draft, then copies or downloads it.

**Acceptance criteria:**
- [x] The draft has the parts of the spec. The log lines come from code, and not from the model.
- [x] The view warns about case and client text before a copy. Nothing goes to another system.
- [x] The report also works when the model is not available.

**Built first (Nic, 2026-12-24):** the "Give feedback" button with a comment box, Download, and Copy. The file has the whole conversation. The code is in `src/ui/chat/feedback.ts` and `src/ui/chat/FeedbackPanel.tsx`.

**Built (2026-12-24):** "Report a problem" with the log lines, and the tools `report_problem` and `give_feedback`. The rules are in the spec, "Rules of the report". One function gives the text for the correlation id of a line: `idText` in `src/domain/session-log/report.ts`.

**Verification:**
- [x] The report tests pass.
- [ ] Manual check: Nic causes a failure, and a developer finds the call from the report.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 21

**Files likely touched:**
- `src/domain/session-log/report.ts`, `src/ui/chat/ReportPanel.tsx`, `src/domain/chat/tools/report.ts`, their tests

**Estimated scope:** Medium

### Checkpoint C: reports

- [ ] All tests pass and the build is clean.
- [ ] Nic reports one real fault of phase B with the tool.
- [ ] If slice 14 Tasks 10, 11, and 13 are done, the report has the correlation id.

### Phase D: voice and notes

#### Task 24: The transcribe route

**Description:** Spec [Voice](slice-13-chat-and-generation.md#voice). Add `POST /apps/assist/api/transcribe` and the Whisper call in the adapter. First probe the size and the length that the model accepts, with a made-up recording. Add the audio length and the rate to the usage event.

**Acceptance criteria:**
- [x] The route accepts the audio types that Chrome, Edge, and Safari record. It refuses another type and a part over the size that the probe gives.
- [x] The usage event has the length of the audio and its cost. No log and no event holds the text.
- [x] The initial prompt holds names from the scheme and insurance terms, and no client data.

**Verification:**
- [x] `transcribe.test.ts` and the rate tests pass.
- [x] The probe result is in `docs/model-results.md`.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 7

**Files likely touched:**
- `src/worker/routes/transcribe.ts`, `src/worker/model.ts`, `src/domain/usage/event.ts`, `src/domain/usage/rates.ts`, `src/worker/index.ts`

**Estimated scope:** Medium

#### Task 25: The microphone

**Description:** Add the microphone to the composer, as a part that the note editor also uses.

**Acceptance criteria:**
- [ ] A recording of three minutes gives its whole text, in order, with no lost words at the joins.
- [x] The text goes into the box and is never sent by speech. A refused permission gives a clear reason.
- [x] With "Hide personal data", the microphone says that the audio goes as spoken.
- [x] Each part is a complete recording: the recorder stops and starts again. The page reads `recorder.mimeType` after the start.
- [x] The names for the prompt come only from the question set. The limit is 130 bytes for all names, so the page picks the most useful ones.
- [x] An empty text, or a low share of speech in `speechMs` against `audioMs`, gives a warning. The filter can remove quiet speech.
- [ ] Nic tries a quiet voice, a pause, and 20 names in Chrome. One more person tries Safari or Edge.
- [ ] Nic speaks for eight minutes in Chrome with the tab hidden, and looks for text that is there two times.

**Verification:**
- [x] The hook tests pass with a fake recorder.
- [ ] Manual check by Nic in Chrome and in one other browser.
- [x] `pnpm test` and `pnpm build` pass.

**After the first use on dev (2026-12-24):**

A recording now goes out in parts of 28 seconds. Each part is one window of the speech model. The page names each part with no text or with doubtful text. The join of two parts removes only equal words. In noise, a few words can thus show two times.

- [ ] Nic or Ben dictates a similar text again on dev, near the microphone and far from it.
- [ ] After that trial, Nic decides if the join must cut both texts by the time of each word.

**Known limit:** The page can stop for more than two seconds just as the recording ends. The last quarter of a second can then be lost with no message.

**Dependencies:** Task 24, Task 11

**Files likely touched:**
- `src/ui/chat/useDictation.ts`, `src/ui/chat/Microphone.tsx`, `src/ui/Composer.tsx`

**Estimated scope:** Medium

#### Task 26: The notes table

**Description:** Spec [Where the notes live](slice-13-chat-and-generation.md#where-the-notes-live). Add `src/domain/notes/`: the note, its item key, and the conversion to the lookup and back.

**Acceptance criteria:**
- [x] A round trip gives the same notes, with 16,000 characters, line ends, quotes, and letters outside ASCII.
- [x] A lookup with other columns, a duplicate key, or an unknown kind gives a clear refusal and no partial notes.
- [x] A note whose item is gone stays in the table. A rename of a system id gives the new key.

**Verification:**
- [x] `src/domain/notes/*.test.ts` passes.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/domain/notes/note.ts`, `src/domain/notes/table.ts`, `src/domain/notes/items.ts`, their tests

**Estimated scope:** Medium

#### Task 27: Read and save the notes lookup

**Description:** Spec [How a note is saved](slice-13-chat-and-generation.md#how-a-note-is-saved). Add `PUT /datalookups/{id}` to the write allowlist and a function that sends it. Only the notes code uses it. Nic dropped the Postman probe of the route on 2026-12-26, because import already creates lookups with rows. Import does not use the `PUT` route. So the read-back after each save proves the route, and the first note edit on dev is the first real use of it.

**Acceptance criteria:**
- [x] The allowlist permits the new route with a valid id only, and a read-only session cannot send it.
- [x] The save reads first, stops when the row changed, writes the whole table, and reads it back.
- [x] An unknown outcome gives a read before any second write. A failed save offers the full table as a file.
- [x] The first save creates the lookup. Two lookups with the name give the lowest id and a warning.
- [x] A lookup with the right name and wrong columns gives a refusal. Assist does not make a second lookup.
- [x] The conflict check uses `noteOf`. A save on a question or a page needs a question set that was read.
- [x] The CSV file that Assist offers has quotes around each cell.
- [x] The read-back compares each cell of the whole table. The tests have a cell with 4,000 characters, an emoji, `\r\n`, and spaces at the end. They have a cell with an ISO time, one with `/Date(1)/`, and one that starts with `'=`. A cell that comes back changed gives a message that names the row and the column, and the full table as a file.
- [x] SchemeServe lets only a master user create a lookup. Another person gets a clear message when the scheme has no notes lookup.
- [x] Assist reads the rows after a refused save, and never the file of the lookup. By the code of Core, that file can hold the refused rows.

**Verification:**
- [x] The client tests pass with a fake Core.
- [ ] Nic edits a note two times on a test scheme on dev, after Task 28. The first save creates the lookup and the second replaces its table. The read-back of each save passes.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 26, Task 1

**Files likely touched:**
- `src/client/allowlist.ts`, `src/client/api.ts`, `src/client/data-lookups.ts`, `src/ui/notes/save-note.ts`, their tests

**Estimated scope:** Medium

#### Task 28: The note editor

**Description:** Add the note editor to the scheme, a page, a question, a rule, and an endorsement. It has the microphone and its own `Confirm`, with the environment, the old text, and the new text. The answer list of a question does not offer the notes lookup.

**Acceptance criteria:**
- [x] The person dictates and edits a note on a rule, then presses `Confirm`. The rule shows it after the read-back.
- [x] A conflict shows both texts. The person picks what to keep, then presses `Confirm` again.
- [x] The editor warns that a note must hold no client data.
- [x] The editor finds the note with `noteOf`, so it shows the text that a save replaces.
- [x] A new or a duplicated question with the system id of an old note shows a warning before the save.

**Verification:**
- [x] The editor tests pass.
- [ ] Manual check: Nic saves a note on dev, and a second administrator reads it.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 25, Task 27

**Files likely touched:**
- `src/ui/notes/NoteEditor.tsx`, `src/ui/notes/useNotes.ts`, `src/ui/rules/RuleDetail.tsx`, `src/ui/QuestionSetTree.tsx`, `src/domain/change/lookups.ts`

**Estimated scope:** Medium

#### Task 29: Notes in the chat

**Description:** The chat reads the notes, drafts a note from the conversation, and offers "Why this change?" after a write. A system id change moves the note.

**Acceptance criteria:**
- [x] "Why does this scheme refer X?" gives the rule as a fact. The note shows as the words of its author, with the name and the date.
- [x] A draft opens the note editor. The chat cannot save it.
- [x] With no note, the chat says that no reason is recorded. It marks any reason of its own as a reading by the model.
- [x] When `renameNotes` gives problems, Assist waits for the decision of the person. Until then, it saves no question set and no notes.
- [x] After an unknown outcome of a rename, Assist reads the notes before it tries again. A second run of a swap changes the names back.

**Known limits:**
- After `read_notes` with "Hide personal data", a draft with the full name of an author does not open. With "Use real data", it opens. The person can always write that name by hand.
- With "Hide personal data", an author with one common word as the name, such as "Mark", gets a label in the author field only. The same word in the text of a note goes to the model.
- Assist cannot remove a note or put two notes together. After "Leave the notes as they are", the old note stays.
- "Why this change?" is only in the result of a change of the question set.
- `search_scheme` does not search the notes.
- When one note moved and one note did not, Assist does not move the second one. The person can leave the notes as they are.
- With more than one change in a request, the panel goes to the next change after a save. "Why this change?" of the change before it is then out of view.

**Verification:**
- [x] The tool tests pass.
- [x] The agent adds cases to E7 and runs only those cases.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 28, Task 20

**Files likely touched:**
- `src/domain/chat/tools/notes.ts`, `src/ui/chat/tool-handlers.ts`, `src/ui/useSchemeEdit.ts`, `eval/e7/cases.ts`

**Estimated scope:** Medium

### Checkpoint D: the reasons

- [ ] All tests pass and the build is clean.
- [ ] Ben dictates notes on at least five rules of one scheme, on dev or labs.
- [ ] Ben and Nic decide if the shape of the lookup changes. A change comes before phase E.

### Phase E: the product specification

#### Task 30: The scheme facts

**Description:** Spec [The product specification](slice-13-chat-and-generation.md#the-product-specification), layer Facts. Add `src/domain/scheme-doc/facts.ts`: one ordered set of facts for a scheme, with the source of each fact. The specification and the tables both read it.

**Acceptance criteria:**
- [x] The counts of pages, questions, rules, and endorsements match the views on the fixtures.
- [x] Each item that the facts leave out has a reason. A failed read gives a gap, and not an empty list.
- [x] A list with more than 100 items is complete.

**Verification:**
- [x] `facts.test.ts` passes with the bundle fixtures.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 26

**Files likely touched:**
- `src/domain/scheme-doc/facts.ts`, `src/domain/scheme-doc/types.ts`, `src/ui/scheme-doc/read-facts.ts`, their tests

**Estimated scope:** Medium

#### Task 31: The DOCX writer

**Description:** Add a small writer to `src/domain/office/`: headings, paragraphs, lists, tables, and page breaks. It uses `fflate`.

**Acceptance criteria:**
- [x] A test unzips the file, reads its XML, and gets the same text.
- [x] A text with XML characters and control characters gives a valid file.

**Verification:**
- [x] `docx.test.ts` passes.
- [ ] Nic opens one file in Word, and drops the same file on the ingestion on dev.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/domain/office/docx.ts`, `src/domain/office/xml.ts`, their tests

**Estimated scope:** Small

#### Task 32: The internal specification

**Description:** Add the panel "Product specification" with the internal reader. It shows the facts and the notes, with a mark for each kind. The person downloads Markdown or DOCX. The chat gets a tool that opens it.

**Acceptance criteria:**
- [x] Each note shows beside its item, with its author and date.
- [x] The document gives the scheme, the environment, the version, the time, and each gap.
- [x] The panel only reads, and it works on each environment.
- [x] The parts of each rule use bullets or a table, and not an ordered list. Word permits 2,047 lists, and a scheme can have 2,000 rules. A table has at most 20 columns.
- [x] An error of the DOCX writer shows as a clear message in the panel. The document has the date of its creation.
- [x] The panel shows a cancel at once. A GET has no time limit, so the read can end much later.

**Built (2026-12-27):** the panel, the two files, and the tool `open_specification`. The rules are in the spec, "The product specification". Known limits:
- The document says that all the conditions of a rule must be true. The source is a decompiled copy of the rule engine ([rule engine](../../rule-engine.md)). No test on dev shows it yet.
- The DOCX did not open in Word yet. The tests read it with code, and LibreOffice shows it.
- The wait after a 429 has two holes. A 429 that comes after a cancel does not make the next read wait. A panel that closes and opens again starts with a new pace. The export has its own queue, so it does not know the wait of this panel.
- A very long system id can still break in a narrow column of the Word file.
- A line of "Authors' notes" shows all the entries of the section before the note. For a note near the end of 2,000 rules, the page shows almost all of them.

**Verification:**
- [x] The panel tests and the text tests pass.
- [ ] Manual check: Nic downloads the document of one scheme on dev.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 30, Task 31, Task 29

**Files likely touched:**
- `src/domain/scheme-doc/document.ts`, `src/ui/scheme-doc/SpecificationPanel.tsx`, `src/domain/chat/tools/specification.ts`, their tests

**Estimated scope:** Medium

#### Task 33: The summary

**Description:** Add the act task that writes the summary from the facts and the notes. Code checks the item that each sentence names.

**Acceptance criteria:**
- [x] A sentence that names no item, or an item that does not exist, does not show. The panel gives the count.
- [x] The person can edit the summary, and an edited sentence loses the mark of the model.
- [x] A large scheme goes in units, and each unit has a coverage check.

**Built (2026-12-27):** the task `scheme-summary`, the summary in the panel and in the two files, and `pnpm eval:summary`. The rules are in the spec, "The summary". A review changed the first design. The model now must write no sentence about a referral or a decline, because a word check cannot prove the direction of a decision. Code writes these rules, and the model only picks a subject for each one. A second review added the warnings, the list of the exclusions, and the check of a sentence that rests on questions only. Known limits:
- The first runs on the real model were on 2026-12-27, with two summaries of the made-up normal scheme. The text was a list of questions, so the prompt changed. Two runs of the new prompt gave 8 and 7 sentences, and none was false. The results are in `docs/model-results.md`.
- The large made-up scheme gives 12 units, so 12 calls. One run took 348 s and cost 1.32 USD. The size of a unit stays.
- Sentences of different parts of a large scheme can repeat a subject, because no call joins the parts. In the large run, the value of the stock came 3 times.
- Code finds the usual forms of a second statement in a sentence from questions. It does not find "and takes jewellers", and such a sentence gets no warning. It also refuses a true sentence such as "The product asks who the building is for".
- The checks do not read the meaning of a sentence. "Under" in place of "over" passes, and so does a wrong subject with the right figure.
- The warning compares words. It does not find another word for the same thing, such as "goldsmith" for "Jeweller". It also does not find a rule on a number, or on Yes or No.
- All the words of a value must be in the sentence. So "for plumbers" gives no warning for the value "Plumbing & heating engineer".
- Code knows a short list of endings. It does not find "electrical" for "Electrician". It does not find "building" for "Builder", because "building" is too common. The same applies to "contract" for "Contractor".
- The split of `Contained_In_List` at each sign and line is an assumption. No source gives the form of that list.
- Code reads the number words from "one" to "ninety-nine". It does not read "one hundred" or "two million" in an item, so it refuses a true sentence with that number in digits.
- Code refuses the usual words of a decision only. The list of the exclusions also comes from a word only.
- Code refuses some true sentences. An example is "2 or more claims" for "over 1", because an answer can be 1.5. A sentence with the word "exclusion" also fails.
- Code finds an insurer only by its full name, or by its name with no "Limited", "Ltd", "plc", or "LLP".
- Nothing checks that the subject of a rule fits.
- A name in the text of a note goes to the model. Only the name of its author stays out.
- The list of the rules makes the files longer, with one line for each rule that refers or declines. For a large scheme, the list is at the end.

**Verification:**
- [x] The prompt, parser, and coverage tests pass with the fake AI.
- [ ] Nic reads the summary of one scheme that he knows.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 32

**Files likely touched:**
- `src/worker/prompts/scheme-summary.ts`, `src/worker/routes/act.ts`, `src/domain/scheme-doc/summary.ts`, `src/domain/usage/event.ts`, their tests

**Estimated scope:** Medium

#### Task 34: The insurer version

**Description:** Add the insurer reader, the choice of the notes, the choice of the rating values, and the check for the data of other insurers.

**Acceptance criteria:**
- [x] A scheme with three insurers gives a document with no name, rule, endorsement, or rating of the other two. A test plants each one.
- [x] The person must answer "Include rating values" before the download. The document says when it holds them.
- [x] A match of the check blocks the download until the person decides on it. The summary comes from the facts of this one insurer only.
- [x] The marks of the facts do not cover free text. Code looks for the names, the ids, the endorsement codes, and the document names of the other insurers in each text.
- [x] Code looks for figures in the refer reasons, the wordings, and the help texts. An amount with a percent sign or a currency sign shows to the person before the download.
- [x] A rule for each insurer that names an endorsement of one insurer is not in the version of another insurer. A code with no match is unknown, and an unknown item is internal.
- [x] A note stays out when its item is internal.
- [x] The rules get new numbers. The counts, the gaps, the left-out lines, and the cautions come from the facts that stay.
- [x] The document gives the count of the rules that it leaves out. It has no internal id.

**Built (2026-12-27):** the filter of the facts, the document for one insurer, the check, and the choices in the panel. The rules are in the spec, "The version for one insurer". A test with fixed hashes proves that the internal files did not change. A review on the same day found holes in the search, and the search now runs on the facts and not on the finished text. A look in the browser found faults of use, and the spec has the new behaviour. Known limits, by which data of another insurer can still go out:
- The check does not find initials, a nickname, or a wrong spelling. It does not find a hint with no name, such as "the other market". The page says this.
- The check asks for no decision on a normal word of a name alone, such as "Royal". The page lists its places, and the person can give the tick and not read them. A name with small letters is in the closed list and asks for no tick. The same applies to a name at the start of a question, or of a sentence in a wording. It also applies to an endorsement code of digits only, such as "101". The page names these cases, but not the code. The lists of the normal words and of the words that say nothing, such as "Insurance", are in `other-insurer-check.ts`.
- The last look at the file accepts a kept text of one word where it stands alone or beside a label. It does not know from which item the text comes.
- When a trigger stays out, its question or page shows with no word on the condition. The page names the trigger. The document has only a general line in "Gaps", which is in each version.
- A rating with a lookup, or with a field of the case in a formula, has no values in the document. So the document of such a scheme can have few rates.
- An insurer from the past, which no item names, is not searched. The page says this.
- A question, a page, a help text, or an option has no insurer in SchemeServe. When it is for one insurer only and does not name it, it goes in.
- An item that a person marked "Any insurer" in SchemeServe by mistake goes in. The same applies to a figure for all insurers that comes from the terms of one insurer.
- The search does not look for an id with fewer than 4 digits, except after the word "insurer".
- Code finds a question about an insurer by four words only. A question such as "Which market?" asks for no decision.
- A system id that is a normal word, such as "Postcode", shows no match.
- An amount with no sign, such as "excess 250", does not show in the list of the amounts.
- The person can keep a match, and can change the file after the download.
- Only an insurer in the facts of the scheme is in the list. A prospective insurer is not there.

**Verification:**
- [x] `insurer.test.ts`, `insurer-document.test.ts`, and `InsurerPart.test.tsx` pass.
- [ ] Manual check: Nic reads the version for one insurer.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 33

**Files likely touched:**
- `src/domain/scheme-doc/insurer.ts`, `src/domain/scheme-doc/other-insurer-check.ts`, `src/ui/scheme-doc/SpecificationPanel.tsx`, their tests

**Estimated scope:** Medium

#### Task 35: The build version and the round trip

**Description:** Add the build reader, in the layout that slice 11 reads. Measure the round trip with the bundle compare.

**Acceptance criteria:**
- [x] The reader of slice 11 accepts the document of each fixture scheme.
- [x] The record gives the questions found, and lists the triggers and the risk groups apart. The runs on the real model are in [Model Results](../../model-results.md#the-first-round-trip-on-the-real-model).
- [x] The record says that the file does not have the validators and the default values. The round trip shows the default values as differences, and it does not compare the validators.

**Built (2026-12-27):** the reader "The build of a new scheme in Assist", its two files, and the runner `pnpm eval:round-trip`. The spec has the layout ([The version for the build](slice-13-chat-and-generation.md#the-version-for-the-build)).

**Known limits:**
- The plan call of slice 11 sees only the titles of the sections. A page with a title such as "Documents" can go to its unused sections.
- The build can still lose a condition on a question in another section. The call of a section sees that question only when the plan names its section.
  - The file gives the system ID of the question. With that ID, the call can give the condition, and code checks the ID against the finished set.
  - Rules 18 and 19 of the prompt (`build-page.ts`) tell the model to leave out a condition on a question that it does not see. So the model can still refuse, and it then says so. No run has measured the system ID yet.
  - Code of slice 11 finds a lost or wrong condition of a question, and starts a correction. It does not find one of a table. The report of the round trip shows the words of the build about it.
- Code of slice 11 does not read each list of options, such as an option with a line break. The model still sees the words, and the page names each such question.
- No code proves a condition on a tick box, a number, or two questions with "or". The same applies to a question in another section with a repeated text. The model of the build reads them.
- For a scheme with 1,500 questions and 1,485 conditions, the page needs about 1 second to make this version.
- Each table question comes after the other questions of its page.
- The conversion of the DOCX by Cloudflare is not tested. The page recommends the Markdown file.

**Verification:**
- [x] The layout test passes (`build-layout.test.ts`).
- [x] The agent runs one round trip of a synthetic scheme and records it in `docs/model-results.md`.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 32

**Files likely touched:**
- `src/domain/scheme-doc/build-layout.ts`, its test, `docs/model-results.md`

**Estimated scope:** Small

### Checkpoint E: the specification

- [ ] All tests pass and the build is clean.
- [ ] Ben reads the specification of a scheme that he knows and finds no false fact.
- [ ] Nic decides if phase H moves here, because Steve needs the tables.

### Phase F: synthetic submissions

#### Task 36: Answers for a scenario

**Description:** Spec [Synthetic submissions](slice-13-chat-and-generation.md#synthetic-submissions), points 1 and 2. Add `src/domain/synthetic/`: the scenario, the seed, the made-up people, and valid answers for the questions in play.

**Acceptance criteria:**
- [x] The same seed and scheme give the same answers.
- [x] Each required question in play has a valid answer, or the result names the question that code cannot fill.
- [x] Each name, email, and phone number comes from the made-up lists of the spec.

**Verification:**
- [x] `src/domain/synthetic/*.test.ts` passes on the question set fixtures.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/domain/synthetic/scenario.ts`, `src/domain/synthetic/people.ts`, `src/domain/synthetic/answers.ts`, their tests

**Estimated scope:** Medium

#### Task 37: The outcome and the generator panel

**Description:** The rule test runs on the answers. Code changes the values until it reaches the outcome, or says which condition stopped it. Add the panel and its chat tool.

**Acceptance criteria:**
- [x] Clean, refer, decline, and a named rule each work on a fixture scheme.
- [x] The search for values has a limit, and the panel shows why it stopped.
- [x] The panel shows the answers, the rules that fire, and the rules that the test could not evaluate.
- [x] The panel shows the verdict: valid, not valid, or unknown. It shows each reason one time, from `unfilled`, `fixedIssues`, `failures`, and `changing`. It also reads `stable`.
- [x] The panel shows the notes on fixed values, such as a phone number that can be real.

**Verification:**
- [x] The outcome tests and the panel tests pass.
- [ ] Manual check: Nic makes ten answer sets that refer.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 36

**Files likely touched:**
- `src/domain/synthetic/outcome.ts`, `src/ui/synthetic/GeneratorPanel.tsx`, `src/ui/synthetic/useGenerator.ts`, `src/domain/chat/tools/synthetic.ts`

**Estimated scope:** Medium

#### Task 38: The presentation

**Description:** Add the act task that writes the broker presentation from the answers. Code checks that the text holds each answer. The document has a "Synthetic" mark.

**Acceptance criteria:**
- [x] A missing answer gives one more call for that unit, then a failed mark.
- [x] The tidy and the untidy style each pass the same check.
- [x] The download gives Markdown and DOCX.
- [x] The document has the date of its creation.

**Verification:**
- [x] The prompt, proof, and file tests pass with the fake AI.
- [ ] Nic reads two documents of one scheme.
- [x] `pnpm test` and `pnpm build` pass.

**Open point:** The spec says that instructions, such as "a listed building with a past claim", shape the scenario. No task does that now, so the generator panel does not show the instructions box.

- A model call would turn the instructions into pinned answers. The person would check these answers before Make.
- The instructions must not go to the call that writes the text. The text could then go against the answers, for example with a past claim when the answers say that there is none.

**Dependencies:** Task 37, Task 31

**Files likely touched:**
- `src/worker/prompts/write-submission.ts`, `src/worker/routes/act.ts`, `src/domain/synthetic/proof.ts`, `src/domain/synthetic/document.ts`, their tests

**Estimated scope:** Medium

#### Task 39: The end-to-end check

**Description:** A generated document goes into the ingestion flow. Assist compares the mapped answers with the known ones, with the rules of the E3 scorer.

**Acceptance criteria:**
- [x] The view shows each answer as right, wrong, or missing, with the quote.
- [x] The comparison code is in `src/domain/`, and E3 uses the same code.
- [x] The scenario stays in page memory.

**Verification:**
- [x] The scorer tests pass, and the scores of the saved E3 runs do not change.
- [ ] Manual check: Nic runs one document on dev.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 38

**Files likely touched:**
- `src/domain/synthetic/compare-answers.ts`, `eval/e3/score.ts`, `src/ui/synthetic/IngestScore.tsx`, their tests

**Estimated scope:** Medium

#### Task 40: The bulk check

**Description:** One press by the person runs each answer set through the validation of Core, one at a time.

**Acceptance criteria:**
- [x] The view shows the pass rate and the failures by question. Stop ends the run after the current set.
- [x] The press says that Core keeps a copy of each check, and gives the environment and the count.
- [x] The run creates no case. The chat cannot start it.

**Verification:**
- [x] The run tests pass with a fake Core.
- [ ] Manual check: Nic runs two runs of 10 sets on dev.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 37

**Files likely touched:**
- `src/ui/synthetic/useBulkCheck.ts`, `src/ui/synthetic/BulkResult.tsx`, their tests

**Estimated scope:** Small

#### Task 41: The QA scenario file

**Description:** Write the JSON file of [the spec](slice-13-chat-and-generation.md#synthetic-submissions). Before this task, Nic brings the changes that QA wants.

**Acceptance criteria:**
- [ ] The export is off until the person signs off each expected outcome.
- [ ] The file says that the outcome is a reading by Assist, and lists the rules that were not evaluated.
- [ ] One module writes the shape, with a version number.

**Verification:**
- [ ] The file test passes.
- [ ] The QA team runs one file in its own suite.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 37

**Files likely touched:**
- `src/domain/synthetic/qa-file.ts`, `src/ui/synthetic/QaExport.tsx`, their tests

**Estimated scope:** Small

### Checkpoint F: test data

- [ ] All tests pass and the build is clean.
- [ ] Ten generated submissions of one scheme go through ingestion on dev, and each one has a score.
- [ ] Nic uses one document in a demo.

### Phase G: removal of personal data

#### Task 42: Find the personal data

**Description:** Spec [Removal of personal data](slice-13-chat-and-generation.md#removal-of-personal-data), points 1 and 2. Extend `src/domain/privacy/` with bank details, registration numbers, and dates. Add the act task that lists names, companies, and addresses with a quote.

**Acceptance criteria:**
- [x] Code refuses a quote that is not in the text. A long document goes in units, with a coverage check.
- [x] The person sees that the original text goes to the model, and starts the step.
- [x] A set of made-up submissions gives the found and the missed values. The result is in `docs/model-results.md`.

**Verification:**
- [x] The form, prompt, and parser tests pass.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 12, Task 38

**Files likely touched:**
- `src/domain/privacy/forms.ts`, `src/worker/prompts/find-personal.ts`, `src/worker/routes/act.ts`, `src/domain/privacy/find.ts`, their tests

**Estimated scope:** Medium

#### Task 43: The review and the clean copy

**Description:** Points 3 to 6 of the same section. Code replaces each value. The person reviews the original beside the clean copy, then downloads it.

**Notes from Task 42:**
- One place can go across table cells or rows, such as "Jane |\n| Penworth". A plain replacement then breaks the table.
- The quote of one letter, such as "B" for a person, also takes the letter in "Class B" and "Plan B". The person must be able to refuse one place.

**Acceptance criteria:**
- [x] The person can add, change, or refuse a replacement. The same value gets the same new value.
- [x] A search for each original value and its parts blocks the download on a match.
- [x] The output has no original file, property, or image. Assist never calls the copy "anonymous".
- [x] Both copies and the list go when the page closes.

**Verification:**
- [x] The replacement tests and the review tests pass.
- [ ] Nic reads one clean copy on labs and finds no personal data.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 42

**Files likely touched:**
- `src/domain/privacy/replace.ts`, `made-up-values.ts`, `leftovers.ts`, `clean-file.ts`, `src/ui/privacy/CleanCopyReview.tsx`, `src/ui/privacy/useCleanCopy.ts`, their tests

**Estimated scope:** Medium

#### Task 44: A clean copy in the chat

**Description:** With "Hide personal data", the chat can start the mapping of a submission from its clean copy. The quote proposal still uses the real values of the original.

**Acceptance criteria:**
- [x] The mapping request holds the clean text only.
- [x] Code puts the real value back in each mapped answer. An answer that it cannot put back is an open decision for the person.
- [x] The attached file is the original, and the proposal says so.

**The button of Task 17:** The button that mapped the text as it is does not stay with "Hide personal data". The reason: one choice must mean the same in the panel and in the chat. The rule is `needsCleanCopy` in `src/ui/ingest/clean-rule.ts`. A change of that one function brings the old button back.

**Evaluation:** `eval/e3/clean.test.ts` proves the restore step with no model. On the nine submissions of E3, code puts each of the 22 changed answers back, with none wrong and none open. `pnpm eval:e3 --clean yes` compares a mapping of the clean copies with a normal E3 run. `--score` gives the saved replies a new score with no model call. The three runs of each kind on 2026-12-24 show no clear loss. A clean copy gives 353 to 357 of 365, and the real text gives 355 to 358. See [model results](../../model-results.md#e3-with-a-clean-copy-slice-13-task-44-2026-12-24).

**Open point: answers that the quote does not prove.** The check accepts these answers with no decision. They also occur with the real text, so they are not part of Task 44:
- A quote with two boxes, such as "Alarm [x] Yes [ ] No", and the answer "No".
- A letter X in a cell of a table with the answer "Yes". The X can be a class and not a tick.
- An empty box glyph, such as "☐", and the answer "Yes".
- "Reference No: 4" and the answer "No".
- A quote that does not hold the value of the fact, such as the label "Year built" for 1974. The 22 saved E3 runs of the real text have 6,965 answers. Of these, 65 had such a quote and no decision, and 63 of the 65 are in two runs of 2026-11-29.

**Verification:**
- [x] The ingestion tests pass.
- [ ] Manual check: Nic maps one submission on labs with the choice on.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 43, Task 17

**Files likely touched:**
- `src/ui/ingest/mapping-run.ts`, `src/ui/ingest/useIngest.ts`, `src/ui/ingest/clean-rule.ts`, `src/domain/privacy/restore.ts`, `src/domain/chat/tools/ingest.ts`

**Estimated scope:** Medium

#### Task 49: Lookup rows follow the data choice

**Decision (Nic, 2026-12-24):** the person decides if the rows of a lookup go to the model. It is the same choice as for case data: "Use real data" or "Hide personal data". With "Hide personal data", Assist can still read the shape of a lookup and make up data.

**Today:** the mapping never sends the rows of a long lookup, for both choices. The person must find the option when no option matches the text. The chat tool `read_lookups` sends the rows, for both choices.

**Description:** With "Use real data", a value that matches no option of a long list gets one more model call with the full list. "Chippy" can then find "Fish and chip shop". With "Hide personal data", no lookup row goes to the model, in the mapping and in the chat.

**Acceptance criteria:**
- [x] With "Use real data", one streamed call gets the full list and only the values with no match. Code accepts a reply only when it is an option of the list.
- [x] The person sees the option as a suggestion with its reason. It is never an answer before the person accepts it.
- [ ] With "Hide personal data", no request holds a lookup row. The person finds the option, as today. Made-up rows cannot help here, because the answer must be a real option. Open: it is true for the chat and for a list of more than 255 options. The mapping still sends the options of a shorter list, because the model must choose one of them. Nic decides.
- [x] With "Hide personal data", `read_lookups` gives the names of the columns, the number of rows, and made-up rows of the same form. The text says that they are made up.
- [ ] With no choice yet, no row goes to the model. Open for the same reason, for a list of 255 options or fewer.
- [x] The text of the data choice names the lookup rows.
- [x] A list that does not fit the model window goes in parts, and the view says so. Code never cuts it silently.
- [x] An evaluation counts the right suggestions, the wrong suggestions, the waiting time, and the cost. [The first runs](../../model-results.md#suggestions-from-a-long-list-slice-13-task-49-2026-12-25).

**Verification:**
- [x] Tests with the fake AI for both choices and for no choice.
- [ ] Manual check: Nic maps a submission with a trade that is not in the words of the list.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 44, and Task 36 of slice 11 (each model call streams)

**Files likely touched:**
- `src/domain/ingest/long-lists.ts`, `src/domain/chat/tools/library.ts`, `src/worker/routes/act.ts`, `src/ui/ingest/`, `src/ui/chat/`

**Estimated scope:** Medium

### Checkpoint G: personal data

- [ ] All tests pass and the build is clean.
- [ ] Nic cleans three real submissions on labs. He records each value that Assist missed.
- [ ] Nic decides if the limits text of the data choice changes.

### Phase H: tables and Get quote

#### Task 45: The XLSX writer

**Description:** Spec [Scheme tables](slice-13-chat-and-generation.md#scheme-tables). Add the writer to `src/domain/office/`: typed text, numbers, a header with a filter, and several sheets.

**Acceptance criteria:**
- [x] A cell that starts with `=`, `+`, `-`, or `@` stays text. A text over the limit of Excel continues in the next row, with a mark.
- [x] The reader of slice 11 gives back the same cells.
- [x] The task says how its test reads the file. `readWorkbook` refuses a workbook with no "Risk capture" sheet.

**Verification:**
- [x] `xlsx-write.test.ts` passes.
- [ ] Nic opens one file in Excel and filters it.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 31

**Files likely touched:**
- `src/domain/office/xlsx-write.ts`, `src/domain/office/xml.ts`, their tests

**Estimated scope:** Small

#### Task 46: Export tables

**Description:** Add the panel and the chat tool. The person picks the sheets and one insurer. The rows come from the scheme facts of Task 30.

**Acceptance criteria:**
- [x] Each sheet of the spec exists, and the ids join the sheets.
- [x] A scheme with more than 100 rules gives every rule. The About sheet has the counts and the gaps.
- [x] With one insurer picked, the check of Task 34 runs before the download.
- [x] The counts on the About sheet come from the items, and not from the rows. When a long text continues in a second row, the About sheet says so and gives both counts.
- [x] A parameter, a sum insured, and a code go to the sheet as text, the same as in the source.

**Built (2026-12-27):** the panel "Export tables", the file for all insurers, the file for one insurer, and the tool `open_export_tables`. The rules are in the spec, "Scheme tables". The choices, the decisions, and the search are the code of Task 34. In a test with 2,000 rules and 1,500 questions, each file took less than 1 second. Known limits:
- The limits of the check in Task 34 apply to the tables too.
- The file for one insurer gives the count of the rules that it leaves out, the same as the document. So the insurer knows that the scheme has more rules.
- A page with no question has no row in "Questions". The About sheet names each one.
- Two pages with the same id show the title of the last one in "Questions". The About sheet says so.
- A new read drops the decisions for an insurer with no question. The panel says it below the download.
- The decisions of this panel are apart from those of the product specification. So the person decides two times when they need both files.
- At a page width of 480, the download block does not stay in view.
- The writer marks each text cell, so Excel does not run it as a formula. A person who saves a sheet as CSV loses this protection.
- The raw values of a rule part are in one cell, with one line for each parameter. A filter on one parameter needs "contains".
- The file did not open in Excel yet. The tests read it with code, and LibreOffice opens it.
- E7 has a case for the tool. The eval did not run with it yet.

**Verification:**
- [x] The row tests and the panel tests pass.
- [ ] Steve filters the file of one scheme.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 45, Task 30, Task 34

**Files likely touched:**
- `src/domain/scheme-doc/tables.ts`, `src/ui/scheme-doc/TablesPanel.tsx`, `src/domain/chat/tools/tables.ts`, their tests

**Estimated scope:** Medium

#### Task 47: Get quote

**Description:** Spec [The Get quote button](slice-13-chat-and-generation.md#the-get-quote-button). After a Publish that reads back, the result shows the button. The manual form starts with no submission.

**Acceptance criteria:**
- [x] The button shows only after the read-back passes, and only when the session can write.
- [x] The proposal has no attach step and no empty file. `Confirm` creates the case.
- [x] A form that starts from a submission works as before.

**Decisions:**
- The page holds one submission or form at a time. While one is open, the button is off and a line gives the reason.
- The button shows only while the scheme of the proposal is the open scheme.
- A Publish of the open scheme makes the Valid result of an open form or submission old. The `Confirm` button is off until the person reads the questions and the defaults again. The page names each answer that the new set has no question for.
- Known limit: the button shows only in the result of a scheme edit. "Continue" of a stopped write and the import of a bundle can also publish, and they do not show it.
- Known limit: Assist does not see a Publish from another tab or from another person. The Valid result of an open form or submission then stays, and `Confirm` stays on.

**Verification:**
- [x] The ingest, quote, and result tests pass.
- [ ] Manual check: Nic publishes a scheme on dev and creates a quote.
- [x] `pnpm test` and `pnpm build` pass.

**Dependencies:** None

**Files likely touched:**
- `src/ui/ingest/useIngest.ts`, `src/domain/quote/quote-proposal.ts`, `src/ui/ingest/useQuoteWrite.ts`, `src/ui/Proposal.tsx`, `src/ui/LoopWorkspace.tsx`

**Estimated scope:** Medium

#### Task 48: Docs

**Description:** Add `docs/chat.md`: the turn, the registry, the boundary, the data choice, and how to add a tool. Update the brief, `docs/index.md`, and the README of the package.

**Acceptance criteria:**
- [x] A developer can add a read tool from the doc alone.
- [x] The brief gives the order and the result of slice 13.

**Verification:**
- [x] The links resolve.
- [x] The STE linter gives 0 hard violations. In the index, one line repeats a description of the harness template and stays as it is.
- [ ] `pnpm test` and `pnpm build` pass.

**Dependencies:** Task 46, Task 47

**Files likely touched:**
- `docs/chat.md`, `docs/index.md`, `docs/rewrite-brief.md`, `ss-assist-app/README.md`

**Estimated scope:** Small

### Checkpoint H: the slice is complete

- [ ] All tests pass and the build is clean.
- [ ] Nic goes through each [success criterion](slice-13-chat-and-generation.md#success-criteria) of the spec.
- [ ] The spec and the plan move to `done`, and the cards follow.

## Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| GLM 5.3 does not stream with tools, or Fast is too slow | High | Task 5 is first. Checkpoint B1 stops the phase before the tools grow. |
| The shared limit of 20 requests a minute | High | The pause rules of Task 8. E7 records each rate limit error. AI Gateway credits raise the limit. |
| Hidden text starts a harmful action | High | No tool writes. Tasks 8, 18, and 20 test it. |
| A known value reaches the model with "Hide personal data" on | High | One send function, a test over every request, and a check by Nic in the network view. |
| A live write after phase A | High | Live has no deployment today. Task 4 adds a test that finds a new live check outside the allowed files. |
| Two people save notes at the same time | Medium | A read before the save, a read-back, and a file of the full table. |
| `LoopWorkspace.tsx` conflicts with slices 11 and 14 | Medium | Task 9 is small and merges early. |
| The slice is large | Medium | Each phase ships alone. Nic can stop or change the order at each checkpoint. |

## Open questions

None blocks the start. The [open questions of the spec](slice-13-chat-and-generation.md#open-questions) have a default, and a checkpoint or a task asks for each answer.
