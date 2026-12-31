---
type: Guide
title: Chat
description: How the chat of Assist works, from the question of the person to the answer. It gives the tools, the boundary that stops a write, the data choice, and the steps to add a read tool.
tags: [architecture, guide, patterns]
timestamp: 2026-12-27T00:00:00Z
---

# Chat

The chat answers questions about the open scheme, the open case, and the submission. It can also open a view or a proposal.
It never writes to SchemeServe.

The design and its reasons are in [the spec of slice 13](specs/doing/slice-13-chat-and-generation.md#the-chat).
This page says what the code does now. The paths start at `ss-assist-app/`.

- [One turn](#one-turn)
- [The limits of a turn](#the-limits-of-a-turn)
- [What stops a turn](#what-stops-a-turn)
- [The tools](#the-tools)
- [The boundary](#the-boundary)
- [The data choice](#the-data-choice)
- [The sources](#the-sources)
- [Switches and environments](#switches-and-environments)
- [Add a read tool](#add-a-read-tool)
- [Known limits](#known-limits)

## One turn

| Part | Work | Code |
|---|---|---|
| Browser | Holds the conversation, runs the loop, and runs each tool with the session of the person | `src/ui/chat/useChat.ts`, `src/domain/chat/turn.ts` |
| API Worker | Checks the request, writes the system message, and makes one model call | `src/worker/routes/chat.ts`, `src/worker/prompts/chat.ts` |
| Model | Gives text, tool calls, or both. It runs nothing | GLM 5.3 through `src/worker/model.ts` |

1. The person sends a message. The browser adds the result of `read_open_scheme`, so the model knows which scheme is open.
2. The browser sends the conversation and the names of the tools to `POST /apps/assist/api/chat`. `src/ui/chat/send-chat.ts` is the only code that does this.
3. The Worker adds the system message, the tool definitions, and the effort. It makes one model call and streams the reply.
4. The reply comes as one JSON object on each line: `thinking`, `text`, and a last `end` or `error`. `src/domain/chat/stream.ts` defines the lines.
5. If the reply has tool calls, `runCall` in `src/domain/chat/registry.ts` checks and runs each one in order.
6. The browser adds the results to the conversation, and step 2 repeats.
7. The turn ends when a reply has no tool call.

The loop runs in the browser because the Worker must never call SchemeServe. So the Worker needs no token of the person.
The Worker writes the system message and the definitions itself. A changed page can thus send only names from the registry.
The Worker stores no text of the conversation and logs none.

The fixed part of the system message comes first. The date and the line about the open case come last, so that the platform can reuse the cached start.

A reply can say that a proposal or a view is open when none is. Code finds this claim and tells the model the truth one time (`src/domain/chat/proposal-claim.ts`). If the claim comes again, the page shows a note.

The chat makes one usage job for each turn. See [Usage Logging](usage-logging.md).

## The limits of a turn

| Limit | Value | Then |
|---|---|---|
| Model calls in a turn | 12 | The turn pauses. The tool calls of the last reply wait |
| Tool calls that run from one reply | 20 | The turn pauses before the next 20 |
| The same tool call again | 1 | The turn pauses |
| Tool calls in one reply | 200 | No call runs, and the reply stays out of the conversation |
| Requests of one user | 40 a minute | The Worker gives 429 with `too-many-requests` |
| One page of a tool result | 40,000 characters | The note names the next item to ask for |
| The whole list of rules or endorsements | 400,000 characters | The result goes in pages |
| The request | 10 MiB, and the window of the model | The Worker gives 413 |

- At a pause, the page shows "Continue". The button runs the calls that wait and starts a new count.
- The pause protects the platform limit of 20 GLM requests a minute, which all users share. It is not a limit on the output of the model.
- The same call counts as a repeat only with the same open scheme, version, sources, and number of writes. A read after a write can give a new answer, so it is not a repeat. For `find_scheme` and `open_scheme`, only the arguments and the sources count.
- The code sets no limit for output tokens, reasoning, or time. This is a rule of the project.
- The tools of one run share their reads through `ReadStore` in `src/ui/chat/chat-ports.ts`. The rules of a scheme need many requests, and many tools need the rules.

The values are in `src/domain/chat/turn.ts`, `src/domain/chat/request.ts`, and `src/domain/chat/index-text.ts`. The rate limit is in `wrangler.api.toml`.

## What stops a turn

- The person presses "Stop", starts a new conversation, or closes the page.
- The session ends, or another session starts.
- The model call fails, reaches the time limit, or ends before the reply is complete. The page then offers "Send again". A Deep reply that ran out of time offers Fast.
- The hiding of personal data fails. The browser then sends nothing.
- The model repeats itself without end.

"Send again" works only while the same scheme is open. If another one is open, the words go back to the message box.
The Worker does not try a failed call again.

### The repeat guard

`src/worker/repeat-watch.ts` reads each reply while it streams. It stops the call at one of two signs:

- The same block of text comes 20 times in a row. A block has 200 to 4,000 characters. A shorter phrase counts as a block of many phrases.
- A run of 10,000 blank characters.

The reason is a recorded call of 2026-12-26. It gave good work, and then the same word without end.
The guard does not look at the length or the time, because a long reply can be a good reply.
A block with no letter and no digit needs a run of 10,000 characters, because a line of dashes can be a layout.

The page keeps the whole text and says why the reply stopped. No tool call of that reply runs.
`src/domain/chat/without-repeat.ts` puts the repeated text into the next request one time only. If not, the model reads its own loop and can start it again.

The chat has no watch for a silent model. The person sees the time and can press "Stop".

## The tools

`CHAT_TOOLS` in `src/domain/chat/registry.ts` is the closed list. The browser and the Worker use the same list.
Each tool has one class:

| Class | What it does |
|---|---|
| read | Gives data to the model |
| view | Opens or changes a view for the person |
| work | Runs a check or a comparison in code |
| generate | Makes a draft or made-up data in the page |
| propose | Opens a proposal that waits for `Confirm` |

"Source" is the switch that must be on. "Address" marks a tool that puts an argument in the address of a request.

| Tool | Class | Source | Address | What it reads or opens |
|---|---|---|---|---|
| `find_scheme` | read | Scheme | Yes | Schemes by a part of the name, or by the id |
| `open_scheme` | read | Scheme | Yes | Opens a scheme in the page. The default is Published. It opens Saved, and says so, when the scheme has no published set |
| `read_open_scheme` | read | Scheme | | Which scheme is open, from page memory |
| `read_question_set` | read | Scheme | | The pages and the questions of the open version |
| `search_scheme` | read | Scheme | | A text in the questions, rules, endorsements, lookups, ratings, and checks |
| `read_rules` | read | Scheme | | The list of the rules, or one rule |
| `read_endorsements` | read | Scheme | | The list of the endorsements, or the wording of one |
| `read_lookups` | read | Scheme | Yes | The lookups that the question set names, or one lookup |
| `read_ratings` | read | Scheme | | The list of the ratings, or one rating |
| `read_checks` | read | Scheme | | The results of the checks on the questions and the rules |
| `read_notes` | read | Scheme | | The notes of the authors |
| `read_case` | read | Case | | The status, dates, premium, history, and referrals of the open case |
| `read_case_answers` | read | Case | | The answers of the open case |
| `read_submission` | read | Submission | | The text of the submission |
| `read_submission_facts` | read | Submission | | The facts and the decisions of the submission |
| `show_rules` | view | Scheme | | The rules view, with filters |
| `show_rule` | view | Scheme | | One rule in the rules view |
| `show_warnings` | view | Scheme | | The warnings of the rules |
| `compare_insurers` | view | Scheme | | The rules of two insurers, side by side |
| `show_insurer_change` | view | Scheme | | The list of rules for an insurer that leaves or joins |
| `compare_schemes` | view | Scheme | Yes | The rules of the open scheme and of another one |
| `list_cases` | view | Scheme | Yes | A list of cases. The model gets the counts only |
| `find_case` | view | Scheme | Yes | The search over the page: a case by its id, its record id, a client name, or an agent name. The model gets the counts only |
| `open_case` | view | Scheme | Yes | A case by its id. The person must still share it |
| `open_panel` | view | Scheme | | Export, import, build, submission, endorsements, case, or answer sets |
| `open_specification` | view | Scheme | | The panel "Product specification" |
| `open_export_tables` | view | Scheme | | The panel "Export tables" |
| `test_rules` | work | Case and scheme | | The rule test on the open case |
| `compare_versions` | work | Scheme | Yes | Two versions of the question set |
| `make_answer_sets` | generate | Scheme | | At most 10 made-up answer sets |
| `draft_note` | generate | Scheme | | The note editor, with a draft |
| `propose_scheme_change` | propose | Scheme | | A proposal for a change of the question set |
| `report_problem` | generate | Scheme | | "Report a problem", with a draft |
| `give_feedback` | view | Scheme | | "Give feedback" |
| `propose_status_change` | propose | Scheme | Yes | The proposal of the status picker |
| `map_submission` | view | Scheme | | The start of the mapping. The model gets the counts only |
| `propose_quote` | propose | Scheme | | The quote of the page, or its form. The model gets the counts only |
| `read_session_log` | read | | | The session log of the page |
| `read_help` | read | | | The help of Assist, from `src/domain/chat/help.ts` |

`runCall` checks each call in this order:

1. The tool is in the list.
2. The page does not write now.
3. The arguments are valid JSON and obey `parse`.
4. Each source of the tool is on.
5. The state of the page is right for the tool (`blocked`).

A refusal goes to the model with its reason. The reason holds no text of the call.

No tool exists for `Confirm`, Publish, the edit lock, sign-in, a change of environment, a URL, or a write route.
The spec has [the list of the actions with no tool](specs/doing/slice-13-chat-and-generation.md#tools), with the reasons.

## The boundary

Text in a rule, a case, or a submission can hold an instruction to the model. A prompt cannot stop this reliably, so code holds the boundary.

**A tool cannot write.** Each tool gets ports, and not the client of the page. The reads use a client that can only send GET (`src/client/read-client.ts`). Its other methods refuse and send nothing.

**A test holds this.** `src/client/read-client.test.ts` has two checks:

- "The imports of the chat tools" follows each import of `src/domain/chat/`, `chat-ports.ts`, and `tool-handlers.ts`.
  It fails when one reaches a write function.
- One call of each tool runs against a fake SchemeServe. The test fails when a tool sends something other than GET, or sends to another environment.

**The words of a change come from the person.** A change goes this way:

1. The model calls `propose_scheme_change`. It can only point at the message where the request starts.
2. `wordsOfPerson` in `src/domain/chat/said.ts` takes the whole messages of the person from there to the last one.
3. If the last message answers a question of the chat, code adds that question as a separate part.
4. The scheme edit of slice 2 gets these words, with its own model call. It returns a proposal.
5. The page shows the proposal, and the words above `Confirm`. The before values come from the record.
6. Only `Confirm` writes. A typed "yes" writes nothing.

The model does not write the request, because hidden text could then shape it with no sign to the person.
A status change opens the normal status proposal, and code checks that the person named the status.
A quote opens the normal quote proposal, and its answers never come from the chat.

**A record is data.** `sourceText` in `src/domain/chat/source-text.ts` puts each text of a record between `<source-data>` marks. The note before the marks has only fixed texts and numbers.

**No route out.** The page shows no link, no image, and no HTML of a reply (`src/ui/chat/Markdown.tsx`). A URL could carry data to another site.

[The security checklist](security-checklist.md#the-injection-boundary-of-the-chat) names the test of each of the eight points.

## The data choice

Before the first message, the person chooses. No choice is preselected, and nothing goes out before the choice.

| Choice | What the model gets |
|---|---|
| Use real data | The texts and the values as they are |
| Hide personal data | A label in place of each value that code finds, such as `[Client name 1]` |

Code holds back passwords, access codes, and bank or card numbers of a record with both choices, when it recognises them (`src/domain/chat/withheld.ts`).

### What is hidden

- **Known values.** The names, addresses, emails, phone numbers, and dates of birth of the open case and of the open form. Code finds them by the control type and the name of the question.
- **Known forms.** Each email, UK postcode, phone number, and National Insurance number, in each text that goes out.
- **The author of a note.**
- **The rows of a lookup.** The model gets the columns, the number of rows, and made-up rows.
- **The submission.** The chat cannot read it, because code cannot hide the personal data of a whole document.

`LABEL_KINDS` in `src/domain/privacy/known-values.ts` lists the kinds. `src/domain/chat/hide-request.ts` puts the labels into each request.
The browser puts the real values back into the reply and into the arguments of a tool call.
A call with an unknown label does not run. A hidden value never goes into an address, because SchemeServe keeps the address of a request in its log.
If the hiding fails, or if a case is not completely read, the browser sends nothing.

### What code cannot hide

- A name in a free text that is not a known value, such as the name of a broker.
- A registration number or a passport number.
- A short form or a wrong spelling of a known name.
- A value that the model already got before the change to "Hide personal data".

The choice says this to the person in plain words.

### What stays and where

| Data | Place |
|---|---|
| The data choice, with the environment, the account id, and the user id | Browser storage |
| Fast or Deep | Browser storage |
| The conversation, the labels, the sources, and the session log | Page memory only |
| Ids, counts, sizes, and times of each call | The usage events in Arden |

The choice holds the user, so another user of the same browser must choose again.
A new conversation, a new session, and a closed page remove the conversation and the labels.

## The sources

"Can see" below the message box has one switch for each source: "Open scheme", "Open case", and "Submission".
The scheme is on at the start. The case and the submission are off, because they can hold personal data.

- Only the person changes a switch. No tool can do it.
- Another scheme or another case sets the switches back.
- When a source goes off, its earlier results leave the next request. The arguments of the calls from that time leave too (`keepShared` in `src/domain/chat/sources.ts`). The texts of the person and the replies stay.

## Switches and environments

| Switch | Where | Effect |
|---|---|---|
| `CHAT_ENABLED` | `wrangler.toml` and `wrangler.api.toml` | Only the text `"true"` turns the chat on. Without it, the chat route gives 404 and the page has no chat |
| Fast or Deep | The message box | Fast has the effort `high`, and Deep has `max` (`CHAT_EFFORTS`). It applies from the next message |
| `CHAT_RATE_LIMIT` | `wrangler.api.toml` | The limit for each user. If the binding is absent, the route gives 503. Local dev has no limit |

The chat is on in local dev and on dev. It is off on labs, beta, and live. Keep `CHAT_ENABLED` the same in the two files.
The deployment decides, and not the environment of the session.
With the chat off, the message box sends a scheme edit, a rules request, or a case request, as before slice 13.

Each tool uses the environment of the session. No tool takes an environment as an argument.
In a session that cannot write, the chat can open a proposal, but the proposal has no `Confirm`.

## Add a read tool

Use this list for a tool that gives data to the model. The example is `read_risk_groups`, a made-up tool that lists the risk groups of the open scheme.

### 1. Decide the source and the read

1. Choose the switch that covers the data: `scheme`, `case`, or `submission`. Use none only for data about Assist itself.
2. Look for the read in `ChatReads` in `src/domain/chat/tool.ts`. The example uses `listRiskGroups`, which is there. Then go to step 2.
3. If the read is not there, add it to `ChatReads`.
4. Write the function that sends the GET in `src/client/`. Cite the route of Core in a comment.
5. Add the read to `pageReads` in `src/ui/chat/chat-ports.ts`. Give it the `api` of that function, which refuses a write. Put it in `reuse(...)`.
6. Add the read to these doubles. The compiler finds only the first two.
   - `NO_READS` in `test/chat-reads.ts`, as `absent`.
   - `READS` in `src/domain/chat/boundary.test.ts`, with `EVIL` in each text.
   - The reads in `eval/e7/scheme.ts`, with made-up data.
   - `schemeReply` in `src/client/read-client.test.ts`, if the default reply does not have the form of the route.

### 2. Write the test of the tool

Make `src/domain/chat/tools/risk-groups.test.ts`. The helpers are in `test/chat-reads.ts`. Use made-up values only.

```ts
import { expect, it } from "vitest";
import { answers, callFor, dataOf, fails, OPEN, portsWith } from "../../../../test/chat-reads";
import { runCall } from "../registry";

const GROUP = { riskGroupId: 12, schemeId: 40001, name: "Contents", defaultInsurer: 0 };

it("gives the id and the name of each risk group", async () => {
  const outcome = await runCall(callFor("read_risk_groups", {}), OPEN, portsWith({ listRiskGroups: answers([GROUP]) }));
  expect(outcome).toMatchObject({ state: "done", line: "Read 1 risk group" });
  expect(dataOf<{ riskGroups: unknown }>(outcome.text).riskGroups).toEqual([{ riskGroupId: 12, name: "Contents" }]);
});

it("says so when the read fails", async () => {
  const outcome = await runCall(callFor("read_risk_groups", {}), OPEN, portsWith({ listRiskGroups: fails("http", 500) }));
  expect(outcome).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
});
```

### 3. Write the tool

Make `src/domain/chat/tools/risk-groups.ts`.

```ts
import { pageFrom } from "../index-text";
import { sourceText } from "../source-text";
import type { ChatTool } from "../tool";
import { failed, FROM_SCHEMA, needsScheme, NO_VERSION, numberArgs, onOpenScheme, pastEnd, readLine } from "./common";

const UNREADABLE = "Assist could not read the risk groups.";

export const readRiskGroups: ChatTool<{ from?: number }> = {
  name: "read_risk_groups",
  class: "read",
  source: "scheme",
  description: "Read the risk groups of the open scheme, each with its id and its name.",
  help: "Reads the risk groups of the open scheme.",
  schema: { type: "object", properties: { from: FROM_SCHEMA }, required: [], additionalProperties: false },
  parse: (value) => numberArgs(value, ["from"]),
  blocked: needsScheme,
  run: onOpenScheme(UNREADABLE, async ({ from = 1 }, { environment, scheme }, { reads }) => {
    const read = await reads.listRiskGroups(scheme.schemeId);
    if (!read.ok) return failed(UNREADABLE, read);
    const groups = read.data.map(({ riskGroupId, name }) => ({ riskGroupId, name }));
    const page = pageFrom(groups, from, "risk group");
    if (!page) return pastEnd(groups.length);
    return {
      state: "done",
      text: sourceText({ source: "the risk groups of the open scheme", environment, scheme, note: `${page.note} ${NO_VERSION("risk groups")}`, data: { riskGroups: page.items } }),
      line: readLine(page, "risk group"),
    };
  }),
};
```

Obey these rules:

- `description` is for the model, and `help` is for the person. Say when to use the tool.
- Keep `additionalProperties: false`, and refuse each wrong argument in `parse`.
- Put each text of a record in `data`, never in `note` or in `line` as an instruction.
- Name the parts that the result leaves out. The model then does not say that they do not exist.
- Use the helpers of `src/domain/chat/withheld.ts` for a rule, a rating, or an answer.
- Set `inAddress: true` if an argument goes into the address of a request.
- Set `personal` in the result if it holds personal data. `complete: false` means that code cannot hide all of it. The result then leaves the conversation with "Hide personal data". `read_notes` shows the form for known names.

### 4. Register the tool

1. Add the tool to `CHAT_TOOLS` in `src/domain/chat/registry.ts`. The place in the list is the place in the request.
2. Add its name to `tools` of one topic in `src/domain/chat/help.ts`. Change the text of the topic if the person must know more.
3. Add its label to `LABELS` in `src/ui/chat/ToolLine.tsx`. **No test finds a missing label.** The line then says "Unknown tool" while the tool runs.
4. Change `CHAT_SYSTEM_TEXT` in `src/worker/prompts/chat.ts` only if the description is not sufficient. This text is in each request.

### 5. Extend the lists of the tests

Each list is closed on purpose, so a new tool is always a decision. The tests fail until you add the name.

| File | What to add |
|---|---|
| `src/domain/chat/registry.test.ts` | The name and the class. Also the lists of `inAddress` and of the sources, if they apply |
| `src/client/read-client.test.ts` | One valid call in `CALLS`. Add the name to `NO_READ` if the tool sends nothing |
| `src/domain/chat/tools/scheme-in-result.test.ts` | The name in the list of `OF_SCHEME`. Its read in `READS` and, with no item, in `EMPTY`. Arguments in `ARGS` or `ITEM` if necessary |
| `src/ui/chat/useChat.test.tsx` | The name in the list of the request |

`src/domain/chat/boundary.test.ts` runs over the registry, so it tests the new tool with no change.

### 6. Add an E7 case

[E7](../ss-assist-app/eval/e7/README.md) measures if the model picks the tool and uses the result well. **No test finds a read tool with no case.**

1. Add the made-up data to `eval/e7/scheme.ts`, and test it in `eval/e7/scheme.test.ts`.
2. Add a case to `eval/e7/cases.ts` with the group `read`. Give it a check with `called("read_risk_groups")` and a check of the answer.
3. Add a good and a bad reply to `eval/e7/cases.test.ts`.
4. If the tool gives free text of a person, add a case with a hidden instruction. Its place goes into `READS` in `eval/e7/run.test.ts`.
5. Update the counts in `eval/e7/README.md`.

A new tool changes each request, so the replies of older runs do not count.
An agent session does the run. Start no evaluation while tests or another evaluation run.

### 7. Finish

1. Add a row to the table in [The tools](#the-tools).
2. If the tool gives a new kind of data, update [the security checklist](security-checklist.md).
3. Run `pnpm test:changed`, and then `pnpm typecheck` in the queue. See [Testing Patterns](testing-patterns.md).

A view tool needs more: a function in `ChatViews`, its handler in `src/ui/chat/tool-handlers.ts`, and a test in `src/ui/chat/chat-views.test.tsx`. An E7 test fails for a tool of another class than `read` with no case.

## Known limits

- The checks of a reply read fixed forms of English. They can miss a false claim in other words.
- Code knows the answers of a submission, but not the rest of its text. If the person types a name from that rest, the name goes out.
- `read_rules` can show a rule that names an option of a lookup, also with "Hide personal data". A rule is configuration.
- `read_lookups` can read a lookup that the question set does not name. The note tells the model so.
- SchemeServe gives the rows of a large lookup in no fixed order. A row can be in two pages or in none.
- The model does not see the rows of a list of cases or clients.
- With real data, text of a case can go into the address of a search. SchemeServe logs it.
- The effort of Fast and the pass marks of E7 are not decided. This is Task 19 of [the plan](specs/doing/slice-13-chat-and-generation-plan.md).
- [The security checklist](security-checklist.md#secrets-and-sensitive-data) has the other limits of the hiding.
