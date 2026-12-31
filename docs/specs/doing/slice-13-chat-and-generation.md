---
type: Guide
title: "Spec: Slice 13, chat, voice, and generation"
description: Writes on live, except from local dev. A chat that reads, explains, and starts any action except a SchemeServe write, with a choice to hide personal data. Reports to copy or download. Voice and author notes. A product specification from an existing scheme. Synthetic submissions for tests, demos, bulk checks, and QA. Removal of personal data from documents. Excel tables and the Get quote button.
tags: [spec, slice-13, chat, voice, synthetic, specification, export, model, security]
timestamp: 2026-12-24T00:00:00Z
---

# Spec: Slice 13, chat, voice, and generation

Status: approved by Nic, 2026-12-24.
Source: card [Sch-9403](https://favro.com/organization/316610c33b6534be8eaf3bfe/fbe63216c6211c36c3aba52f?card=Sch-9403), Nic's answers of 2026-12-23 and 2026-12-24, and his chat with Ben of 2026-12-23.
Depends on: [Slice 2](../done/slice-2-scheme-edit.md), [Slice 3](../done/slice-3-rules-view.md), [Slice 4](../done/slice-4-case-status.md), [Slice 5](slice-5-ingestion-and-quotes.md), [Slice 7](slice-7-scheme-export-import.md), [Slice 11](slice-11-build-from-specification.md), and [Slice 14](slice-14-usage-cost-logging.md).
Plan: [Slice 13 plan](slice-13-chat-and-generation-plan.md).

- [Objective](#objective)
- [Decisions](#decisions)
- [Assumptions](#assumptions)
- [Rule changes](#rule-changes)
- [Facts](#facts)
- [Phases](#phases)
- [Writes on live](#writes-on-live)
- [The chat](#the-chat)
- [Hide personal data](#hide-personal-data)
- [The injection boundary](#the-injection-boundary)
- [Debug and feedback](#debug-and-feedback)
- [Voice and author notes](#voice-and-author-notes)
- [The product specification](#the-product-specification)
- [Synthetic submissions](#synthetic-submissions)
- [Removal of personal data](#removal-of-personal-data)
- [Scheme tables](#scheme-tables)
- [The Get quote button](#the-get-quote-button)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

Today the composer sends a typed request to one fixed task, and the open view decides which one.
A person cannot ask a question, discuss a problem, or ask for work that belongs to another view.
The experiment had a list of actions, but Nic says that it was too restrictive and did not feel like a talk with a model.

Nic wants Assist to feel like a capable colleague who knows the scheme, the case, and Assist itself.

Slice 13 gives four results:

1. **A chat.** The person discusses the work with the model. The model reads what it needs and starts any action, except a write to SchemeServe.
2. **A scheme that explains itself.** It has a product specification, tables, and the author's reasons.
3. **Synthetic submissions.** Test data for one scheme, in several forms, from one generator.
4. **A tool that explains itself.** The chat helps to find a fault and drafts the report.

The users are Nic, James, Ben, and later the QA team. Each user of Assist is in `Administrators` or `AdmSuperUsers`.

User stories:

1. I ask "Why does this scheme refer a thatched roof?" Assist reads the rules, names the rule, and quotes the author's note, if one exists.
2. I ask for a roof age question, and a referral over 50 years. The chat discusses it, then opens a proposal for the part that Assist can build. It tells me which part it cannot build.
3. I press the microphone and say why a rule exists. Assist attaches my words to that rule.
4. Steve needs the question set, the endorsements, and the rules of a scheme. I give him one Excel file that he can filter.
5. I generate a product specification for one insurer, and the reasons are in it.
6. I ask for ten submissions that refer. I get the documents and the answers that each one must give.
7. Something fails. I ask the chat what happened, and it drafts a report that I can copy or download.
8. I work on a real case, and I choose if the model sees the client's name.
9. I publish a scheme and press "Get quote". The form with the required questions opens.

## Decisions

Nic's answers of 2026-12-23 and 2026-12-24:

| Topic | Decision |
|---|---|
| Actions | The chat can start any action that is not a write to SchemeServe through the API. A person starts each write. |
| The user decides | The user decides what to share, and Assist shows the choice clearly. This applies to the sources of the chat, to personal data, and to rating values. |
| Speed or depth | The user picks Fast or Deep for each message. |
| Personal data | The user picks "Use real data" or "Hide personal data" before the first message. Neither is preselected. The first version is in the chat release. |
| Live | Writes to live are allowed. The deployment is the gate. Only local dev blocks them. |
| Reports | The person copies or downloads the report. Nic wants to agree the direction with the team and the CTO before any code sends a report to Favro. |
| Notes | A SchemeServe data lookup for each scheme, with one row for each rule's notes. Administrators and above can see it. UAT with Ben refines the shape. |
| Synthetic submissions | All the uses: end-to-end tests, demos, bulk test quotes, removal of personal data, and scenarios for the QA integration tests. |
| QA scenario file | The JSON below is good for now. Nic refines it with QA in the week of 2026-12-28. |
| Product specification | Ben's request sets the need. The data can go to prospective insurers and to audits. The author's reasons matter most. |
| Rating values | The author chooses if the insurer version shows them. |
| Speech to text | The author can add the reasons by voice during the work. |
| Order | The tables and "Get quote" go last. Steve needs the tables in a few weeks. "Get quote" opens the existing form for answers by hand. |
| Kelly's design | Assist does not wait for it. A later design pass can use it. |

## Assumptions

1. All parts of the card stay in one slice, with phases that ship separately.
2. The chat replaces the single-purpose composer. The buttons and the views stay.
3. The conversation lives in the memory of the page. A reload clears it.
4. The chat uses GLM 5.3 and its tool calls to choose an action. [Model Analysis](model-analysis.md) gave this choice to Clef. A tool call also gives the arguments, and the chat needs both.
5. The existing model tasks stay. The chat calls them as tools, so the results of E1 and E3 still apply.
6. "WW" in Ben's message means the person who writes the scheme. Ben can say if this is wrong.
7. The tables and the specification read from any environment, live included. They write nothing to SchemeServe.
8. A synthetic submission never holds a real person, client, or address.
9. Assist starts on the limit of 20 model requests a minute. Nic buys AI Gateway credits only if UAT reaches the limit.

## Rule changes

Nic approved these changes to `CLAUDE.md` with this spec on 2026-12-24. Task 19 of the plan writes the first one, after Nic picks the effort:

| Rule today | Change |
|---|---|
| "Do not cap output tokens, reasoning, or effort below what the model supports." | A new exception: the Fast mode of the chat runs at `high` or `low`. E7 gives the measures, and Nic picks the effort. Deep runs at `max`. |
| "Do not send data the task does not need." | For the chat, the person chooses the sources. The chat sends only the chosen sources and the results of its own reads. |
| "Do not persist case or client data." | No change to the rule. This spec adds that an author note is scheme configuration, and that a note must hold no client data. |

Nic already changed the rule for live on 2026-12-23. The other rules stay: the browser makes every SchemeServe call, only `Confirm` writes, and a typed "yes" is never a sign-off.

## Facts

Read on 2026-12-23 and 2026-12-24. "Not stated" means that the source does not say. Core is at `8274e3ec7`.

| Fact | Source |
|---|---|
| GLM 5.3 has function calling, parallel tool calls, streaming, and a window of 1,048,576 tokens. | [GLM 5.3](https://developers.cloudflare.com/workers-ai/models/glm-5.3/) |
| The page does not state that streaming works together with tools. | The same page |
| The types accept a `tool` message with a `tool_call_id`. | `@cloudflare/workers-types` |
| A paid model has a limit of 20 requests a minute, or 50 with prepaid AI Gateway credits. All Workers on the account share it. | [Limits](https://developers.cloudflare.com/workers-ai/platform/limits/), [Model Analysis](model-analysis.md#platform-facts) |
| `@cf/openai/whisper-large-v3-turbo` costs $0.000513 for each audio minute. It takes a language and an initial prompt. Its limits for size and length are not stated. | [Whisper](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) |
| Speech recognition has a limit of 720 requests a minute. | [Limits](https://developers.cloudflare.com/workers-ai/platform/limits/) |
| `readAllPages` already reads past the limit of 100 items that Ben met in Postman. | `src/client/paged-list.ts:62` |
| The usage event has a closed list of workflows and tasks, and rates for tokens only. | `src/domain/usage/event.ts:17-35`, `rates.ts` |
| The specification build of slice 11 cannot build a trigger or a risk group. It can build a table with its columns. | [Slice 11 plan](slice-11-build-from-specification-plan.md), Task 26 |
| Cloudflare states that it does not train models on Workers AI content. It states that it keeps inputs and outputs only as long as it needs them to process the request and deliver the response. Limited exceptions apply, for example for legal obligations. Read again on 2026-12-24. | [Data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) |
| AI Gateway logs and caches are an exception. They can keep content. | The same page |
| The prompt cache stores the computed input tensors of a prompt, by default for some models. How long it keeps them is not stated. The probe of 2026-12-24 saw cached tokens on GLM 5.3. | [Prompt caching](https://developers.cloudflare.com/workers-ai/features/prompt-caching/) |
| `PUT /datalookups/{id}` replaces every row and column of a lookup. PATCH is not implemented. | `DataLookupsApi/BLL/DataLookupService.cs`, `Replace` and `Update` |
| Assist creates lookups today, but it has no route that changes one. | `src/client/allowlist.ts`, `WRITE_ROUTES` |
| The first column of a lookup is its key. A duplicate key gives a 400. An `NVarChar` cell holds at most 4,000 characters. | `DataLookupsApi/DAL/DataLookupDb.cs:411-433`, `:463-510` |
| The replace drops the old table and renames the new one, with no transaction and no version check. | `DataLookupsApi/DAL/DataLookupDb.cs:399-444` |
| The lookup service gives access to `Administrators` and to `AdmSuperUsers`. | `DataLookupsController.cs`, `AdministratorAccess` |
| A session on live is read-only in every sign-in mode. The own login exists only in local dev today. | `src/client/session.ts:89`, `src/worker/access.ts:33` |
| The warning about real emails covers labs and beta only, because live was read-only. | `src/domain/environments.ts:32` |
| The browser sends no correlation id today. Slice 14 Tasks 10, 11, and 13 add it. | [Slice 14 plan](slice-14-usage-cost-logging-plan.md) |

## Phases

Each phase ends with a feature that Nic can use.

| Phase | Gives | Why here |
|---|---|---|
| A. Writes on live | One rule for live, in one place. | A small change. Each later phase then has no live exception. |
| B. The chat | The conversation, Fast and Deep, "Hide personal data", the tools, and E7. | The largest part. The later phases add tools to it. |
| C. Reports | The session log, the self-knowledge, and the report. | A small addition to phase B. It then helps to test the other phases. |
| D. Voice and notes | Dictation in the composer, and author notes. | The specification needs the notes. |
| E. The product specification | The document, with the facts, the summary, and the notes. | Uses phase D. |
| F. Synthetic submissions | The generator, the documents, the bulk check, and the QA files. | Uses the ingestion flow and the rule test. |
| G. Removal of personal data | A clean copy of a submission, with a review by the person. | Extends the first version of phase B to documents and free text. |
| H. Tables and Get quote | The Excel file of a scheme. The "Get quote" button after Publish. | Nic put them last. The tables use the facts of phase E. |

Phase H depends on phase E only. If Steve needs the tables earlier, phase H can move to follow phase E.

## Writes on live

1. One rule decides: a session is read-only when it uses the own login on live. `openSession` sets it, and every other check reads `readOnly`.
2. The own login exists only in local dev today, so this rule blocks local dev and nothing else. If a deployed page gets the own login later, live stays blocked there until Nic decides.
3. `canWrite` reads `readOnly` and does not name live. The checks that name live in the UI and the domain go.
4. The `Confirm` box on live names live and says that the change affects real customers.
5. The warning about real emails covers live too.
6. In local dev, live keeps the "Read only" labels and has no write control.

This phase changes the code only. A deployment to live still needs its enrolment and its approval in the Workers repo.

## The chat

### One turn

1. The person sends a message, by text or by voice.
2. The browser sends the conversation, the mode, and the names of the tools to `POST /apps/assist/api/chat`. The conversation has the results of the chosen sources only. The Worker builds the tool list and the system message from its own registry.
3. The Worker makes one model call and streams the reply. The Worker stores nothing.
4. If the reply has tool calls, the browser checks each one and runs it with the person's session.
5. The browser sends the results back, and step 3 repeats.
6. The turn ends when the reply has no tool call, or when the person presses "Stop".

The loop runs in the browser, because the browser makes every SchemeServe call.
After 12 model calls in one turn, Assist pauses and shows "Continue". The same tool call with the same arguments twice in a turn also pauses it. For a read of the open scheme, the scheme, its version, and the count of the writes must also be the same. The opening state must be the same too: a scheme opens at that time, or none does. A check that uses a POST counts as a write.
A reply with more than 20 tool calls pauses after each 20 calls. Assist runs no call of a reply with more than 200, because the Worker then refuses each later message.
The pause protects the shared limit of 20 requests a minute. It is not a limit on the output of the model.

### What it feels like

- The reply streams, and each tool call shows as one line, such as "Read 121 rules". The person can open the line to see the arguments and the result.
- When the model repeats the same words without end, Assist stops the reply, says so, and keeps the text on the page. The repeated words go back to the model one time only, and no tool call of that reply runs. A table with about 300 rows that are exactly the same, such as "| No | No |", also stops the reply.
- A reply that stopped early can end in half of a value. With "Hide personal data", its unfinished last sentence does not go back to the model.
- With each message, the page tells the model which scheme is open or opens. It does so again in a turn after a change of the scheme or a write. Before the first scheme opens, the page sends nothing about it, unless it sent a write after the last message. It uses the tool `read_open_scheme`. This call does not show as a line, because it reads nothing from SchemeServe and the page shows the open scheme. If the model calls the tool itself, the call shows as a line.
- After a write or a check that uses a POST, the page tells the model that the earlier results can be out of date.
- The chat can answer, ask, disagree, and suggest. It does not need an action to reply.
- The chat remembers the whole conversation of the page.
- The views follow the chat. A request about rules opens the rules view beside the reply.
- When a request is outside the tool list, the chat says so and helps with the closest thing that it can do.

### Fast and Deep

A switch in the composer sets the mode of the next message.

| Mode | Effort | Use |
|---|---|---|
| Fast | `high` or `low`, by the result of E7 | The mode at the first use. Questions, reads, and the choice of a tool. |
| Deep | `max` | Hard questions about a scheme or a case. |

- The browser keeps the last choice. It is a setting, so it can stay in browser storage.
- Earlier calls at `max` that did not stream stopped at about 235 seconds. In the probe of 2026-12-24, a streamed reply ran for 933 seconds with no error. If a Deep reply stops before its end, Assist says so and offers Fast. It never changes the mode without the person.
- A model task that the chat starts keeps its own effort in both modes. This applies to a scheme edit and to the mapping of a submission.

### Sources

A button in the line below the message box names each source that is on, for example "Can see: scheme, case". It stays in view while a reply runs. It opens a panel with a switch for each source, and the person adds and removes each source there.

| Source | At the start |
|---|---|
| The open scheme: question set, rules, endorsements, lookups, ratings, checks, and notes | On |
| The open proposal, its check results, and its result | On |
| The session log of [Debug and feedback](#debug-and-feedback) | On |
| The open case: records, answers, and referrals | Off until the person turns it on |
| The submission: its text, facts, and decisions | Off until the person turns it on |

"Share everything open" turns on every source with one press. The choice stays until the subject changes.
Code sends an index of a large source first, such as names and counts. The model reads the detail with a tool. Code never cuts a source without a mark.

Rules of the sources (Task 14):

- Only the person changes a switch. No tool turns on a source.
- With the open scheme off, each scheme tool refuses the call. This includes the tools that find and open a scheme.
- When a source goes off or changes, its earlier results leave the history. The arguments of each call from that time go too, because they can hold a value of the source. The texts of the person and the replies of the model stay.
- If a source changes during a read, the result does not go to the model. A scheme that the chat opens never turns the scheme source on.
- The case tools do not give the client record, the documents, the notes, or the diary. The results name these parts.
- Code holds back passwords, keys, access codes, and bank or card numbers that it finds by their labels. It also finds a card number by its check digit.
- With "Hide personal data", the chat cannot read a submission. The case tools give no data if code could not read the client, the answers, or the question set.

### Tools

One registry in `src/domain/chat/` defines each tool: its name, its description, its argument schema, its class, and its needs.

| Class | Tools | Runs |
|---|---|---|
| Read | Find and open a scheme or a case. Read a page, a question, a rule, an endorsement, a lookup, a rating, a check result, a note, or the session log. Search across them. | At once |
| View | Each view action of slice 3, and the case lists of slice 4. Open a panel, such as import or export. Start the mapping of the open submission. | At once |
| Work | Test the rules on a case. Compare two versions. | At once |
| Propose | A scheme edit, a system id change, a status change, or a quote proposal. Each one opens the normal proposal and stops at `Confirm`. | At once |
| Generate | A feedback report, a draft note, a product specification, synthetic submissions, or scheme tables. Each phase adds its own tool. | At once |

No tool exists for `Confirm`, Publish, the edit lock, sign-in, a change of environment, a URL, or a write route.
Core's validation check stores a copy of the request on the platform (`src/client/allowlist.ts`). So a person starts it, and the chat shows the button.

A read of a case or a submission needs its source to be on. If the source is off, the tool asks the person to turn it on.

Rules of the view and work tools (Task 15):

- Each tool uses the action of the control in the view. So the filter, the comparison, and the test have one copy of their code. The controls show the choices of the tool, and the person can change each one.
- `show_rules` sets the search and the filters. `show_rule`, `show_warnings`, `compare_insurers`, `show_insurer_change`, and `compare_schemes` use the other actions of the rules view.
- The model gets the search text of the rules view only when its own call set it. If another text is on, the result says so and does not give the text. The person can type a name there.
- A comparison gives the ids of the rules and the names of the parts that differ. It does not give the values. The model reads a rule by its id for them.
- `test_rules` needs "Open case" and "Open scheme" on. It tests the open case only, and it gives ids and reasons. It gives no answer of the case. Its result has two sources, so it goes out of the history when one of them goes off. A list that is longer than a page is cut, and the note says how many of the total it has.
- `compare_versions` compares two versions of the question set. It does not give the user name of the person who published a version.
- `list_cases` and `search_clients` show the rows to the person. The model gets the counts only, also with real data, because no switch covers a list. The result tells the model that the person must open the case.
- With "Hide personal data", `search_clients` always refuses. Code cannot know if a text is the name of a person, and the name goes into the address of a request. With real data, the tool line shows the text of the search. With "Open scheme" off, the refusal first names the tab "Client name", where the person can search.
- `open_case` opens a case by its id. It does not turn on "Open case". While a case is open and "Open case" is off, each id gets the same refusal. So the model does not learn which case is open.
- `open_panel` opens the export, the import, the build, the submission, the endorsement load, the open case, or the panel for answer sets. The model cannot press a button in a panel.
- No tool runs while the page writes, for example during a `Confirm` or an import. The page tells the model once when a write starts, and once when it ends. It then tells the model to read again.
- A tool does not change the view while other work runs, or while a build, a bundle, or an endorsement file is open. That work can be lost when its panel closes.
- The same rule applies to input that only a panel holds. That is a pasted text or a file for a submission, and the choices of the export panel. It is also each choice for answer sets that the person did not use. `open_scheme` and `open_case` stop for it too. The reason names the input.
- An open "Get quote" form does not stop a view tool, because the page holds the form and its answers. It stops `open_scheme`, which closes the form.
- After a tool opens the rules view or the find panel, the message box still sends to the chat. The rules view always sends to the chat (Task 16). Since Task 17, each view does the same.

The rules of `propose_scheme_change` (Task 16):

- The tool starts the scheme edit of slice 2 and stops at the proposal. It writes nothing, and only `Confirm` writes. A typed "yes" beside an open proposal opens no proposal and writes nothing. The same is true for "yes please", "ok", and "go on".
- The scheme edit gets messages of the person. With no argument, code sends the last message. The model can point at the message where the request starts, with its first words. Code then sends each whole message of the person from that one to the last. So a message that takes a request back goes too. A text that starts no message of the person stops the call.
- No message from before the open of the scheme can go, because it can be about another scheme.
- A text that the person pastes in the message box counts as the words of the person. The proposal shows it in full.
- **The one exception (coordinator, 2026-12-24, open for Nic):** the last message can answer a question of the chat, such as "1" or "yes". The scheme edit then also gets the reply directly before it, as a separate part. The model gives only a flag, and code takes the reply. The model of the chat wrote this text, so the prompt says to take from it only what the person chose. No result of a tool goes.
- The question must be about the open scheme. When the person opened another scheme after it, no answer to it goes, and no proposal opens.
- Code removes characters that the person cannot see, such as Unicode tags, from the words of the person and from the question. Joiners of emoji and of other languages stay.
- Code refuses the flag when that reply has no question mark. After a question of the chat, the model must say if the last message answers it, or name the message where the request starts. That message must be an earlier one. A message number is good only when a result of Assist gave it.
- **Known limit:** the sign of a question is a question mark. After a reply such as "Tell me the page.", code does not see that the last message is an answer. It can then go with no request. The proposal shows the words that went. A number or a "yes" never goes without its question.
- The proposal shows these messages above `Confirm`, under "Your words for this change", and the question that the person answered. The scheme edit gets no other text of the conversation, and no record of the proposal before it.
- Code gives the model the state of each proposal of the conversation: open, saved, not saved, or closed. The model gets it with each message of the person.
- While a proposal of the chat is open, a new proposal takes its place and has all of its changes. Code sends each message from the first one of the open proposal, whatever start the model names. The model names the start only when code does not know it, such as after "New conversation". A message such as "Forget that" goes too, and the scheme edit reads it. After a save, the question set has those changes, so only the new message goes.
- Code gives the model the number of the message where the request of a proposal starts. A result of the tool holds no words of the person, because a cut name could go to the model with "Hide personal data".
- The new proposal can lack a change of the open one. The tool line then gives the count, and the model gets the names. Code compares the names of the changes, such as "Change question NearWater". So it does not see a lost change of another field of the same question.
- The model of the scheme edit picks the page of a new question. When the words of the person do not name that page, the proposal says so above `Confirm`, and the model tells the person. A page that does not exist blocks `Confirm`.
- The scheme edit sees the lookups of the account and the insurers of the scheme and of the account. The chat does not see all of them. So the tool text tells the chat to call the tool when the person names one that the chat cannot find.
- A reply can say that a proposal is open when none is. Code finds this claim in the reply, and the model then goes on one time with the truth. If it makes the claim again, a line of Assist below the reply says that no proposal is open. The check reads fixed forms of English, so it can miss a claim in other words.
- When a case or a submission was in the conversation, the proposal says so above `Confirm`. The note stays when the source goes off. A new conversation removes it.
- With "Hide personal data", the tool sends no message and no question that holds a hidden value. Code checks the finished request, without the context of the scheme. The reason names the kind of the value and not the value. It gives two ways to go on: write the request again without the value, or choose "Use real data".
- One message of the person gives at most one proposal. A new message can open a second proposal. The first one stays in "This session".
- The tool needs the Saved version. It does not run while other work runs, or while a panel holds input that the person did not submit.
- What Assist can build comes from the list of operations in the code (`src/domain/change/can-build.ts`). The tool, its result, and the prompt use this list. The result tells the model to name each part that the proposal does not have.
- When no proposal opens, the view from before shows again, and the tool line gives the reason. The words stay in the conversation.
- "Send again" and "Continue" stop when another scheme is open than at the message. The words go back in the message box.
- With the chat off, the message box sends a scheme edit as in slice 2.

The rules of `propose_status_change` (Task 17):

- The tool opens the proposal of the status picker, with its consequences and its warnings. It writes nothing, and only `Confirm` writes.
- The model gives the status and, for a case that is not open, the case id. Code accepts them only when the person named them. The normal forms of a word count, such as "decline", "declined", and "declining". If the words name two statuses or none, the tool refuses, and the chat asks with the exact names.
- The last message can answer a question of the chat. The question must then name the status. If it names more than one, the answer must name or number the one that it means.
- A negative directly before the status or its verb asks for no change. Examples are "Do not decline it" and "Why not lapse it?". The tool refuses, and the chat asks. One mention with no negative before it is enough for a request, such as "It is not on cover yet, put it on cover".
- Code reads only this near form. For a longer form, such as "Do not, in any case, decline it", the model must tell. The proposal shows the words above `Confirm`.
- A question about a status is no request, such as "Did we decline this case?" or "Should we cancel it?". "Can you decline it?" asks for the change.
- Code reads the case numbers in the words (`src/domain/case/case-number.ts`). With none, the change is for the open case. With one number that is clear, that number must be the case. A number is clear after the word "case". A number of 5 to 10 digits is also clear in three places. The first is directly after the verb of the status ("Decline 913377", "Put 913377 on cover"). The second is at the end, after "on", "for", or a dash. The third is a full answer to a question for the case. In each other situation, the chat asks and names the numbers.
- An amount, a date, and a part of a postcode are no case numbers.
- For another case, the page reads its record first, as the picker does, and the proposal names the case. With another case open and "Open case" off, the rule of `open_case` applies.
- The tool gives the number of the warnings and not their names, because a name can tell what the record holds. It tells the model that the consequences can add more. The model must not say that a change is safe.

The status that a person can set (Task 17, a requirement of Nic, 2026-12-24):

- `statusAccess` in `src/domain/case/status-access.ts` decides for the picker, the tool, the typed request, and the write step. The access group comes from the claim of the session. An unknown group or no group gets no status.
- This rule decides only what Assist shows. Core stays the guard. It does not change who can open Assist.
- `AdmSuperUsers` and `Administrators` can set all 10 statuses, with `:setstatus`.

| Status | A user below `Administrators` |
|---|---|
| On Cover | With `:setoncover`. `Clients` cannot. The case must be at Pending, Quotation, or User Saved, with no referral and no later quote. |
| Pending | With `:proceed`, from Draft, Quotation, User Saved, and More Info only |
| Each other status | Not possible. One line says that an administrator can set it. |

- The rule for Pending is a rule of Assist, not of Core. Core shows no check of the present status at `:proceed`. See [R26](../../core-issues/r26-proceed-no-status-check.md).
- The reason shows beside the choice before a proposal. The proposal for `:setoncover` says that SchemeServe decides, for example because of the scheme settings or an unpaid premium. Only an `AdmSuperUsers` user can read these settings, so Assist does not guess. Assist never says that a payment was made.
- After `Confirm`, the page reads the record again directly before the send, for each group. A failed read sends nothing. When the status or the referral changed after the pick, the page sends nothing and says what changed. It then shows the proposal again with the present status as "before".
- The chat gets no reason that holds the status of a record. Only the page shows it.
- Each route gets one request after `Confirm`, and then the read-back. A refusal never goes to another route. "Nothing changed" shows only when the read-back proves it.
- `:setoncover` takes `autoRenew` as its body. Assist sends `null`, so the renewal setting stays as it is.

The date of today (Task 17):

- Each chat request has the date of today, from the clock of the browser in the time zone of the person. The old case request used the same source.
- The Worker writes it as one line after the fixed part of the system message. The fixed part stays the same, so cached input still applies.
- A list of cases with "last week" or "this month" gets exact dates from the model. The tool line and the filters of the list show these dates to the person.

The fact of the open case (Task 17):

- Each request says if a case is open in the page, and if "Open case" is on. The page sends two booleans, and the Worker writes one line after the date.
- No case id, no status, and no other data of the case goes with them.
- With "Open case" off, the line says that a status change of the open case needs no read.
- The note of `show_rules`, `show_warnings`, and `list_cases` names the filters that are set, or says that none is set.

The rules of `map_submission` and `propose_quote` (Task 17):

- `map_submission` starts the mapping of a submission that has none, because the person chose to answer by hand or the mapping failed. It returns at once. It does not start over an answer of the person, because the mapping removes the answers.
- Both tools start work only when the last message of the person asks for it (`src/domain/chat/asked.ts`). A yes to one question that names the work also counts. Words in quotation marks, in a line that starts with ">", or after a colon are not the words of the person. A statement ("I read the submission") and a condition ("If you map the submission, what happens?") are not requests. So an instruction in a rule or in a submission starts no model task. `propose_quote` can still show a quote that is open.
- After the mapping, it gives the counts of the mapped facts, the open decisions, and the facts with an issue or no question. It never gives a value of the submission.
- With "Hide personal data", it opens the step for the clean copy, and nothing is mapped before the sign-off (Task 44). The button in the panel is then "Make a clean copy, then map it". With "Use real data", the button is "Map it with the model: the text goes as it is". The drop has the same note.
- `propose_quote` shows the quote of the page with the counts of what stays open. With no submission and no form, it opens the form for new business. It takes no answer from the model.
- The validation check stores a copy of the request on the platform. After a start by the chat, the first check waits until the person presses "Check now".
- No text of a case or a submission goes to storage or to the session log.

One sender (Task 17):

- With the chat on, the message box has one receiver on every view: the chat. A typed "yes" writes nothing on any view.
- **Reading of the criterion (coordinator, 2026-12-24):** "one sender on every view" applies where the chat is on. The chat is off on labs, beta, and live until Checkpoint B3. There, the box sends a scheme edit, a rules request, or a case request, as before.
- The echo loop, its act task, and the choice of the receiver are gone. With no chat, no scheme, and no case, the box says to open one first.

Actions with no tool:

| Action | Why no tool has it |
|---|---|
| Test a case that is not open, or answer a question of the test | The person opens the case and gives the answer. The result names the questions. |
| "Read the next 100" of a case list, and the pick of a client | The model does not see the rows. The person uses the controls. |
| The answers of the quote form, and the decisions of a mapping | The person gives them in the page. The model gets counts only. |
| The validation check of Core | It stores a copy of the request on the platform. The person presses "Check now". |
| "Start", "Change scheme", and the change of version of the open scheme | They can close work. `open_scheme` opens a version when no work is open. |
| The usage page | It is not part of a scheme or a case, and only some users have it. |
| `Confirm`, Publish, the edit lock, and sign-in | They stay with the person. |

### The model

E7 measures the chat before phase B ends. Its set has typed requests, each with the expected tools, and requests that must give no tool.
It also has requests that no tool can do, and the injection cases below.
E7 runs at the efforts `max`, `high`, and `low`, because the time to the first words decides how the chat feels.
Nic picks the effort of Fast from the measures.

The first task of phase B is a probe: does GLM 5.3 stream and give tool calls in one request? If it does not, the reply shows when it is complete, with a line for the time so far.

## Hide personal data

Before the first message, Assist asks the person to choose. Neither choice is preselected, and Send stays off until the person picks one.

| Choice | What the model gets |
|---|---|
| Use real data | The text, the answers, and the lookup rows as they are |
| Hide personal data | Labels in place of personal data, such as `[Client name 1]`. The chat gets no lookup rows |

1. The browser keeps the choice, because it is a setting. The composer always shows it, and the person can change it at any time. The question closes at the pick, and one line below the message box names the choice (Nic, 2026-12-24).
2. The known values are the names, addresses, emails, phone numbers, and dates of birth of the open case and client. Code finds them by the reserved name and the control type of the answer. The answers of an open form and of an open submission count too (Task 20). The chat sends nothing while Assist reads or maps an open submission, and after that failed. The removal of the submission ends this block if no request of the conversation held it. If one did, the block stays until code knows the answers of that same submission while it is open. A finished clean copy gives these answers too. "Use real data" and a new conversation also end the block. A read of another submission does not end it, and the same file added again counts as another one. During the clean copy step, the chat sends nothing only if a request held the submission and code does not know its answers.
3. Code also finds each email, phone number, postcode, and National Insurance number by its form, in every text that goes to the model.
4. The browser replaces each value before the request leaves. The same value always gets the same label.
5. The browser puts the real values back in the reply and in the arguments of a tool call. The list of labels stays in page memory.
6. A label never reaches a proposal, a write, or a search in SchemeServe.
7. The choice covers each model call that the chat starts. With this choice, the chat also runs no search for a client by name. The tab "Client name" says that the name goes into the address of a request. The mapping of a submission sends a whole document. With "Hide personal data", the panel and the chat map a clean copy only (Task 44). The old button sent the text as it is. It does not show with this choice, because one choice must mean the same in both places.
8. A change to "Hide personal data" covers the whole conversation from the next message. It cannot take back what the model already got, and Assist says so.

The choice shows these limits in plain words: code finds the known values and the common forms. It can miss a name in free text.

The choice also says where the data goes, and only what the source states:

- Assist stores no case data and no client data on its server.
- Cloudflare states that it does not train on the content.
- Cloudflare states that it keeps the content only as long as it needs it to give the reply. Limited exceptions apply, for example for legal duties.
- Cloudflare can keep computed data of a prompt in a cache, and it does not state for how long.

These statements on Cloudflare are from 2026-12-24. The two pages in [Facts](#facts) are their source.

If the calls go through AI Gateway later, its logs and its cache must be off. If they are on, this text is false.

The rule of slice 5 stays: dev takes synthetic submissions only.

### The rows of a lookup

The rows of a lookup follow the same choice (Nic, 2026-12-24, Task 49). No choice counts as "Hide personal data" here.

| Place | Use real data | Hide personal data, or no choice |
|---|---|---|
| The chat, `read_lookups` | The columns and the rows | The names and the forms of the columns, the number of rows, and made-up rows. The text says that they are made up |
| The chat, `search_scheme` | It searches the names, the columns, and the rows | It searches the names and the columns only, and says so. A hit in a row would tell the model that a cell has the text |
| The chat, `make_answer_sets` | The answers, also the options of a lookup | The name of the question and "withheld" in place of each answer from a lookup. In the text of a rule, each value that the rule compares with such an answer is withheld too, also "Yes" and a short number. The panel "Make answer sets" shows the real options |
| The mapping, a list of more than 255 options | A value that matches no option goes to the model with the full list | No row goes out. The person finds the option |
| The mapping, a list of 255 options or fewer | The options go to the model | The options go to the model, because it must choose one of them |
| Outside the chat, `write-submission` | A made-up presentation can hold an option of a lookup | The same. The choice does not change it |

- The row about a list of 255 options or fewer is open. Nic decides if a short list must also stay out of the mapping with "Hide personal data".
- The model gives a suggestion with a reason. Code accepts it only when it is an option of the list, or the label of exactly one option. A value comes before a label. It is no answer before the person accepts it.
- The call has the values, the text of their questions, and the options only. An option has its label too, when the label differs from the value. It streams, and it has no effort and no token limit.
- When the choice changes during the calls, no more calls go out. A value with no whole answer gets a new try when "Use real data" comes back.
- After a change to "Hide personal data", each result with rows leaves the conversation. Such a result comes from `read_lookups`, `make_answer_sets`, or `search_scheme`. The arguments of the calls that the model made after it saw such a result leave too.
- The rules of a scheme are configuration. `read_rules` can still show a rule that names an option of a lookup.
- A list that does not fit in one call goes in parts. When the values leave no room for the list, they go in groups, and each group gets the full list. If the parts give different options, one last call has only those options. The row says how many parts there were, and how many gave no answer.
- A made-up cell is never a cell of the lookup. Code reads each row to check this.
- A page with no chat has no choice, so no row of a long list goes out there.

## The injection boundary

Text in a submission, a case, a rule, or an endorsement can hold instructions to the model. A prompt cannot stop this reliably, so code holds the boundary.

1. **No write exists in the chat.** The tools get a client type that can only read. The compiler and a test refuse a tool that imports a write function.
2. **Closed list.** Code refuses an unknown tool, an extra argument, a wrong type, and an id that the environment does not give.
3. **One environment.** Each tool uses the session's environment. No tool takes a host, a URL, or an environment name.
4. **No route out.** The chat shows Markdown with no image, no raw HTML, and no link from the model. An image URL could carry data to another site. Code makes each link that Assist shows.
5. **Roles.** Source text goes in as tool results with a label. It never goes in the system message.
6. **The record decides.** A proposal shows before and after values from the record, as today. Model text never fills them.
7. **A mark.** When a case or a submission was in the context, the proposal says so above `Confirm`.
8. **No secret.** The Worker never sends a token, a key, or a header to the model.

Clarity masks the conversation, as it does today.

What stays possible: hidden text can make the model give a wrong answer, read more than it needs, or propose a wrong change. The person sees each read and each change. Nothing leaves Assist and nothing is written without the person.

## Debug and feedback

The chat can answer "What happened?" and "Can Assist do this?" from two sources:

- **The session log.** A list in page memory: each action, stage, route name, status code, duration, check id, error code, and correlation id. It holds no answer, client name, or submission text.
- **The self-knowledge.** The build version, the tool registry, and a help text for each feature. A test fails when a tool has no help text.

Rules of the self-knowledge (Task 22):

- `read_session_log` gives the last 20 lines, the count of the rest, and the last 5 earlier errors. It gives no correlation id. The report has the ids.
- Code decides what the person can do next, from the status and the error code. An unknown cause says that it is unknown.
- For each write that went out and failed, the text says that SchemeServe can have applied it. The person must read the record again before they press the button again. No status is an exception, because a 401 or another 4xx can come after the write landed. The text never says to try a write again.
- After a write, each failed read and each failed tool has the same warning about the record.
- The failed writes before the last 20 lines have their own list, with at most 5 lines and a count. So later failed reads cannot push them out.
- If older lines went away, the warning says that a write can have run before the read.
- After a failed validation check, the text says that each check stores a copy in SchemeServe. It does not ask for another check.
- One call of the Assist server can have two lines. Only the last one gives the next act.
- The earlier errors leave out usage records, pauses, stops, and steps that did not run.
- `read_help` gives the list of the topics, or one topic. A topic says what it is, where it is on the page, and what only the person can do. The tools of a topic have their help text from the registry.
- The two tools need no source, so they also work with each switch off. The log has no switch, because it holds no client data.
- When a record has another status than the proposal after a status change, the chat gets the state `held`. SchemeServe accepted that write, so it is not a failed save.
- A tool result gives only the case of the validation check that applies. After a load by the chat, no check runs before the person presses a button. After a load by the person, the first check runs by itself. The help names both cases.
- After a load that stopped, the result says what the next start by the person does.
- A comparison of rules gives the chat one main count for each side: the rules that the other side does not have. Its parts are the similar rules that differ and the rules that code did not pair. The page keeps its own words.
- The help cannot see the state of the page. So a topic names each condition, and a comment in the code names the file that proves it.
- The help does not give the build version. The report has it.

"Report a problem" and "Give feedback" are tools and also buttons. Assist drafts a report with these parts:

1. What the person wanted, what happened, and what they expected.
2. The environment, the build version, the scheme id, and the time.
3. The session log lines and the correlation ids. A developer can find the calls in Arden with them. The ids need slice 14 Tasks 10, 11, and 13. Without them, the report gives the route and the time.

The person edits the report, then copies or downloads it as Markdown. Assist sends nothing.
A button that sends a report to Favro is parked. It needs an Assist user in Favro, and Nic must first agree the direction with the team and the CTO. This slice adds no code and no empty button for it.
"Give feedback" has a first version before the session log (Nic, 2026-12-24). A button in the line below the message box opens a comment box. The file holds the comment, the environment, the scheme, the case id, the time, the settings, and the whole conversation. No model drafts it.
The conversation has the real values, also with "Hide personal data", so the panel and the file give a warning. The arguments and the results of the tools stay out.
In "Report a problem", the report holds case or submission text only when the person adds it by hand. The report view gives a warning about that text.

Rules of the report (Task 23):

- The button stands beside "Give feedback". The form needs no model, no data choice, and no line in the log.
- The person writes or edits three texts. Code writes each other part. The form can show the whole report before a copy.
- The report has the scheme id, and no scheme name and no case id.
- The conversation is a choice that is off. It goes back to off when the form closes.
- `report_problem` opens the form with a draft of the three texts. If the person already wrote words there, they stay, and the draft does not go in.
- A draft that the person did not change goes away at a new conversation. It also goes away when another scheme or case takes the place of the last one. The same is true when a case closes that the chat could read. The first open of a scheme or a case keeps it. The words of the person stay, with a note that they are from before and can hold real client details.
- In the two files, each message of the conversation is a quote. So a reply cannot look like a log line or a message of the person.
- `give_feedback` opens the comment box only.
- A tool must have a source, so the two tools use the open scheme. With that source off, the model names the button.
- The version is the last commit of the package folder. In the Workers repo, it is a commit of that repo.
- A request with no correlation id has the text "missing" in its line.

## Voice and author notes

### Voice

1. The microphone button is in the composer and in the note editor. It shows only when the browser supports it.
2. The browser records and sends the audio in parts of about 28 seconds. So a long narrative has no fixed end, and each part fits in one window of the model.
3. `POST /apps/assist/api/transcribe` calls Whisper through the one adapter. The initial prompt holds insurance terms and names from the open scheme.
4. The text goes into the box. The person reads it, changes it, and sends it. Speech never sends a message and is never a sign-off.
5. Assist keeps no audio. The Worker logs the length, the size, and the time, and no text.
6. With "Hide personal data", the microphone says that the audio goes to the model as spoken. The text that comes back follows the choice when the person sends it.

The adapter reports each call as a usage event. The event gets a `transcribe` task and an audio length, and the rate table gets a rate for a minute.

### Notes

A note says why the scheme is as it is. The scheme facts say what it does.

- A note attaches to the scheme, a page, a question, a rule, or an endorsement. Each item has one note, which the author can extend.
- The person opens the note from the item, from the chat, or after a write. After a read-back, Assist offers "Why this change?", and the person can ignore it.
- The chat can draft a note from the conversation. The person saves it.
- A rename of a system id moves the note in the next save. A note whose item is gone shows as "Item not found", and Assist never drops it.
- The chat and the specification mark each statement as one of three kinds. The kinds are a fact from the record, a note from the author, and a reading by the model.

#### The notes and a change of a system id

- The proposal shows each note that moves. The same `Confirm` saves the question set first, and then the notes. On a hidden scheme, Publish comes after the notes.
- Assist reads the notes again before the save of the question set. If the moves changed since the proposal, it saves nothing.
- If a note cannot move, or if Assist cannot read the notes, `Confirm` waits for the person. The person can leave these notes as they are, or ask for another system id.
- The box shows one point for each conflict. It has the text, the author, and the date of each note, and says where each note stays. A line near the top of the proposal leads to the box.
- If Assist cannot read the notes, the page names the risk. A note can stay on the old system id, or show on another question.
- If the notes step stops, the person can continue the write, or leave the notes as they are. Publish on a hidden scheme can then run. The result says that the notes did not move. Assist never makes this choice, and it does not offer it while the outcome is unknown.
- While the notes step is not done, the note editor cannot save a note of this scheme.
- Assist keeps the file of each move that it cannot prove, until the person closes that file. The page asks before it loses a file that the person did not download.
- The write plan in browser storage has the keys of the notes and a hash of each note. It has no text and no author. The hash shows if a note moved already, so a second run of a swap does not change the names back.

#### The notes in the chat

- `read_notes` gives the words, the author, and the date of each note as data. It needs "Open scheme" on.
- `draft_note` opens the note editor with a draft. If the item has a note, the draft goes below its text. If the editor has a text that is not saved, the page asks the person first.
- With "Hide personal data", the known values in a note get their labels. The author field always gets the label `[Note author 1]`, and the page puts the real name back in the reply. In another text, only the full name of an author gets that label. With "Use real data", the name goes to the model.
- A draft with personal data that code finds does not open, with each data choice.
- "Why this change?" is in the result of a change of the question set. It opens the note of the changed question or page. For another change, it opens the note of the scheme.

#### Where the notes live

The notes of a scheme are one data lookup in SchemeServe, on the environment of the scheme. `Administrators` and above can see it.
Its name is `Assist notes - scheme {schemeId}`. It has one row for each item:

| Column | Type | Holds |
|---|---|---|
| Item | `VarChar`, the key | The kind and the id, such as `rule:1234` or `question:RoofAge` |
| Kind | `NVarChar` | Scheme, page, question, rule, or endorsement |
| Name | `NVarChar` | The name of the item at the last save |
| Note, Note 2, Note 3, Note 4 | `NVarChar` | The text. A text over 4,000 characters continues in the next column. |
| Author | `NVarChar` | The user name of the last save |
| Date | `NVarChar` | The time of the last save, in ISO form |

One note holds at most 16,000 characters. Over that, the save is off and the editor shows the count. Assist never cuts a note.

#### How a note is saved

A note save is a write to SchemeServe, so the note editor has its own `Confirm`. It shows the environment, the old text, and the new text.

1. Assist reads the lookup again. If the row of this item changed since the editor opened, the save stops. The editor shows both texts.
2. Assist builds the whole table from that read, with the one changed row.
3. The first note of a scheme creates the lookup with `POST /datalookups/`. Each later save uses `PUT /datalookups/{id}`, a new route in the write allowlist.
4. Assist reads the lookup back and compares every row. If a row differs, it says so and offers the full table as a file. The file stays until the person closes the editor. A later load says that the save passed only when each row agrees with the table that Assist sent.

Core has no version check. Two saves in the same second can lose one note. By the code of Core, they can also lose the whole table, because both saves use one temporary table. The read-back finds a loss that is there when it reads.

Assist never saves a table with no rows. If the lookup has no rows, notes can be lost, so Assist shows a warning and does not save. A person must fix or remove that lookup in SchemeServe. After it is gone, the next save creates a new lookup.

Assist accepts only a lookup with this name and these columns. If two exist, it uses the one with the lowest id and shows a warning.
Assist does not offer the notes lookup as an answer list of a question. The chat can read it only as notes.
The export does not offer the notes lookup, and the import does not create it from a bundle.
A copy of a scheme to another environment does not take the notes, because the rule ids differ there. The shape and this limit are for UAT with Ben.

## The product specification

One document has three layers. The reader always sees which layer a statement comes from.

| Layer | Written by | Holds |
|---|---|---|
| Facts | Code | Pages, questions, options, triggers, risk groups, rules in words, endorsements, documents, and rating names |
| Reasons | The author | The notes, beside the item that they explain |
| Summary | GLM 5.3 and code | The model writes what the product covers and who it is for. Each sentence names the items that it rests on. Code writes what the product refers or declines, in groups by subject. |

- Code checks that each named item exists. It drops a sentence with no valid item and shows the count. "The summary" below has the other checks.
- The person can edit the summary before the download.
- The formats are Markdown and DOCX. To print, or to make a PDF, the person downloads the DOCX. The page shows only a part of the document, and the panel says so.
- The document gives the scheme, the environment, the version, and the start and the end of the read, for an audit.

The panel of the internal reader (Task 32):

- "Product specification" is at the top with a scheme open. The person presses "Read the scheme". The panel sends GET only, so it works on each environment.
- A cancel shows at once. A late answer of a cancelled read shows nothing.
- Each section has the mark of its layer. A note stands directly after its item, in a frame with the item, the author, and the date.
- "Authors' notes" is near the top. It has one line for each note, with its item, author, date, and section. On the page, a line opens the section and goes to the note. The title of each section gives the number of its notes.
- When Assist did not read a part in full, a line at the top names the part. On the page it stands above the download buttons, with a link to "Gaps". In the files it stands below the title. The title of "Gaps" gives the number of these parts.
- The Word file has page numbers and no contents table. The list of the notes and the headings do that work. A short row of a table stays on one page, and the last line of an item stays with its note.
- A note with no item in the document is in a section of its own at the end. The document says that the item is gone only when Assist can know it. An empty list, a Published version, or a scheme of another account does not prove it. The same applies when Assist did not read the question set, or when two ids differ only in case. When Assist did not read the insurers, or the list is empty, the document says "Not known" for the insurers that an item names.
- A question can be on two pages. The note is then at the first place, and the second place points to it.
- "Gaps" lists the ids of the items that lost a part, such as a page with validators.
- A write or an open on the page stops the read. The save of a note and a read of the export turn the button off, and a read that runs goes on.
- When a person saves a note during the read, the document gives a gap. The person can then read the scheme again.
- The panel keeps one read queue. It takes a new one only when a request of a cancelled read is still open, and a wait after a 429 goes on.
- When Assist cannot read the notes, the gaps say so. SchemeServe lists only the lookups of the account of the person. So an empty list does not prove that the scheme has no notes, and the document says that too.
- Assist keeps no copy of the document. It goes when the person leaves the panel. The chat does not change the view before the first download.
- The tool `open_specification` opens the panel. It gives the model no text of the document.

The summary (Task 33):

- The person starts the call with "Send the facts and write the summary". Nothing goes to the model before that. The panel says what goes, and it gives the number of the items and the calls.
- The model gets the texts of the scheme, insurers, pages, questions, risk groups, rules, endorsements, and notes. It gets no case data and no name of the author of a note.
- Code gives each item an id of its own in place of its SchemeServe id. A text can still have a name of SchemeServe. The words of a rule can name an endorsement code, and a question with no text sends its system name.
- The triggers, charges, default insurers, document templates, lookups, and ratings do not go. So the model does not see a condition that shows or hides a question. The panel and the document always say this.
- A rule that does not run does not go. A page, question, or column that a trigger always hides does not go. The panel counts them, and the notes whose item did not go.
- What the chat holds back also stays out of this request. The panel counts the items that lost a part.
- Code puts the items in units of about 60,000 characters, and each unit is one call. The page calls a unit a "part of the scheme". A note stays with its item. Code never cuts an item, and it proves that each item is in exactly one unit.
- No last call joins the units. Code joins them, so no text of the model goes round the checks.

What it refers and what it declines:

- The model must write no sentence about a referral or a decline. The reason: a word check cannot prove the direction of a decision. The prompt forbids it, and code refuses the usual words.
- For these rules, the model only picks a subject for each rule from a fixed list of 15. The list is `SUBJECTS` in `summary.ts`. Assist does not check that the subject fits, and the page says so.
- Code writes the rest: the decision, the number of rules, and the words of each rule. Each rule also shows its insurer, its record type, and the status of the case. An example is "Refers: Construction (12 rules)".
- Code takes the decision from the actions of the rule. A group with both kinds becomes two groups. A rule that refers and also declines has a heading of its own.
- Each of these rules is in exactly one group. "Other rules" has four kinds of rules, and the panel gives the count of each kind:
  1. The part of the scheme has no answer.
  2. The model left the rule out.
  3. The model gave the rule two subjects.
  4. The model gave the rule the subject "Other".
- A group is closed at first on the page. The files give one line for each rule. The section "Rules" has the parts of each rule.
- With more than 50 of these rules, the summary in the files gives only the title of each group with its count. The section "Rules that refer or decline, by subject", at the end of the document, has the lines.
- When Assist did not read all the rules, the lines on the rules say so.

What the product covers and who it is for:

- The prompt asks for a short summary, with at most about 6 sentences for each part. This is a guide and no token cap. One sentence joins the questions about one subject.
- The model chooses what to leave out. So the page and the files give the number of the items that no sentence names. The count has the questions, pages, endorsements, notes, and rules that do not refer or decline. An edited sentence names nothing for this count. They also list the endorsements by title, because an endorsement can limit the cover.
- Code refuses a sentence for the first of these reasons that applies. The panel and the document give the count for each reason.
  1. It names no item.
  2. It names an item that is not in its unit.
  3. It names a rule that refers or declines, or a note about such a rule. The same applies when it has a usual word of a decision. Examples are refer, decline, exclude, underwriter, approval, eligible, and "not cover". The list is `DECISION_WORDS` in `summary.ts`. The name of an insurer, such as "Testley Underwriting", does not count.
  4. It names an insurer that its items do not name.
  5. It has a number, an amount, a percentage, or a date that its items do not have. A number word of an item counts as its number, so "one location" carries "1 location". A number word that code cannot read must be in an item as the same word.
  6. All its items are questions or pages, and it does not only say what the product asks. It must start with "The product asks", or with "For Synthetic Mutual, the product asks". It must have no second statement, such as "and is for jewellers". A question proves no cover, and an option of a list proves no audience.
  7. It names a note and does not say that an author wrote it, or it says so and names no note.
- A sentence can still say the reverse of a rule. An example is "The product is for jewellers" when a rule declines jewellers. So code compares each sentence with the values in words that the rules of all parts test.
- A sentence with such a value shows with a warning and a link: "Rule 6007 declines on Jeweller. Check this sentence." The files have the warning too. A sentence has one warning for each decision, with all its values and rules.
- A sentence from questions and pages only gets no warning, because check 6 already proved its form. Code always compares an edited sentence.
- Code compares only the values on which a rule refers or declines. A test for each other value gives none, such as "not equal" or a formula with NOT. The panel counts the rules with such a test. A value that says nothing alone, such as "Other" or "Not known", gives no warning.
- Code lists the endorsements that have a word with "exclu" in the title or the wording. The model does not write about exclusions. A line always says this, and it says that Assist found the endorsements by the word only.
- The checks do not read the meaning. The mark on the page and in the files says so. It also asks the reader to check the items before they send the text to a person.
- Each sentence shows with its items, and each item is a link to its place on the page. The page shows 10 items at first, and the files name 10 items and the number of the others. A rule also shows its words and its insurer. An endorsement shows its title and its insurer.

The run and the edits:

- The answers show while the other parts wait. The two download buttons are off until the run ends or the person stops it.
- The panel names each part with no answer, and each part where no sentence shows. The person can send each of the two kinds again. A part that goes again for its sentences keeps its groups.
- The person can edit or remove each sentence. An edited sentence loses the mark of the model. Its new mark says that Assist compared it with the rules and did not check the rest. An edit stays when another part answers later.
- The summary stands directly after "The scheme" in the Markdown and in the DOCX. Without a summary, the document does not change.
- A new read of the scheme drops the summary. With edits, or while the summary runs, the panel asks the person first.

The person picks a reader:

| Reader | Holds |
|---|---|
| Internal | Everything |
| Insurer | One insurer only. No name, rule, endorsement, or rating of another insurer. No internal ids. The person picks each note, and picks if the rating values show. |
| Build | The exact layout that slice 11 reads |

"Include rating values" is a choice of the insurer version. Without it, the document names each rating factor and its reason, and gives no figure. With it, the document says that it holds rating values.
The person makes this choice before the download, and neither answer is preselected.

A check scans the insurer version for the names and ids of the other insurers. A match blocks the download until the person decides on it.

### The version for one insurer

The person makes this document for one insurer and sends it out of the company (Task 34).

What goes in:

- The person chooses "One insurer" and then picks the insurer. Assist picks none, also when the scheme has only one. When Assist knows the name of no insurer, it makes no document.
- An item goes in only when code knows that it belongs to this insurer or to all insurers. All other items are internal and stay out. The page lists them with the reason, and only the person sees that list.
- An item that names an item outside the document also stays out. An example is a rule that adds an endorsement of another insurer. The same applies to a rule that names a lookup, a file, or an email template.
- A rule or a trigger that tests the name of another insurer stays out.
- A question about an insurer needs a decision of the person, because its items can be for one insurer only. Code finds the words insurer, underwriter, carrier, and panel in the name or the text of the question. The page shows the question with its options and help texts, and each rule and trigger for each insurer that tests it. "Are there solar panels?" is also such a question, and the person keeps it.
- A rule that is off stays out. SchemeServe has no such state for an endorsement or a trigger.
- No item shows with a part of its conditions missing, because a rate with one condition less is a false rate. When a row of a rating names an item outside the document, the document has none of the values of that rating. The same applies to a row that names a lookup. The document says "This document does not have the values of this rating." It also leaves out each factor that only such items have. The page names the rating, the row, and the item.
- A name that code cannot place never shows. A rule, a trigger, or a charge that needs a question, a column, or a risk group outside the document stays out as a whole.
- "Gaps" has one general line in each version, also when no trigger stays out. So it tells nothing about this scheme. The text is "A question or a page can have a condition that this document does not show."
- When the risk group of a rating stays out or has no name, the heading of the rating says "One part of the scheme".
- The document never has the default insurers or the lookups. A default insurer shows that the scheme can have more than one insurer.
- An item for all insurers shows with no mark. No text of Assist in the document says that the scheme can have other insurers.
- The rules, questions, pages, endorsements, and ratings get new numbers. The document and its file name have no id of SchemeServe.
- The counts, gaps, cautions, and left-out lines come from the facts that stay. The document gives the number of the rules that it leaves out, and no reason. When Assist did not read an item that can belong to this insurer, the gaps name its part.
- The document does not give the environment, and no type name of SchemeServe. The record types and the rating factors show in words.
- No note goes in before the person picks it. A note about an internal item stays out. The document leaves out the name of the author, because it is personal data of a colleague.
- In a rating, a plain value is an option. Only a name in square brackets, or in a place that SchemeServe reads as a question, shows as a question.
- The document says that it holds rating values only when a rating has them. Without them, it always says that a rating can have a factor that the document does not show. With the answer No, it also says that a text can have an amount.
- The summary speaks of the rules and endorsements "in this document", because others can stay out.
- The files have no text for the person who makes them. They have no warning, no mark of a check, and no count of the refused sentences. They say that a model wrote the sentences from the items, and that the reader must read the items. The page still shows the warnings and the counts.
- In the summary, the text of a question or a page stands beside its number. A heading of the DOCX stays on the page of the text that follows it.
- With "Include rating values", the document has the values of this insurer and the values for all insurers.
- The summary comes from these facts and the picked notes only. It can start only after a decision on each match in the facts. A change of the reader, the insurer, a note, the rating values, or an item that the person leaves out drops it. The panel asks the person first.

The check before the download:

- Code looks in each text of the facts that go in, and in each sentence of the summary, also after an edit. It looks for the names of the other insurers. It takes the last words of a name away one at a time. A shorter name stays when it has one word that is not a normal word, or two normal words, such as "Legal & General". Code also looks for each word that is not a normal word.
- A name after "T/A" or "trading as" counts too. Case, accents, hyphens, line ends, and HTML make no difference. A long word also counts inside a longer word, such as an email address.
- Code also looks for the codes and titles of the endorsements that stay out, and for the names of the documents that stay out. It looks for ids, system ids, and the names of the authors of notes.
- A normal word, such as "Fire", would match in too many texts. The same applies to a name of one word and to a word with fewer than 3 letters. Code does not look for these words alone. It looks for a code of letters or a short number only as a code. The page lists each of these words with its places in the document. Equal places are one line with a count. The page shows 5 lines at first.
- The kind of a text decides if a word with a capital letter can be a name. The places that can be a name come first, and only they need the tick. The other places are closed under "N places in normal use".
  - The name of a page, a risk group, an endorsement, a document, a charge, or an excess. Each capital letter counts, also the first one.
  - A reason, a note, a help text, and a sentence that a person changed: the same rule applies. A colleague writes about another insurer there.
  - An option or a column: the same rule applies, but not when most other words of the title have a capital letter.
  - A question: as for an option, but the first word does not count.
  - A wording: only a capital letter inside a sentence counts.
  - Each place of a name that starts with a digit counts.
- Equal places are one line. When no place can be a name, the word needs no tick. The page then says what the closed list can still hold.
- The list also has the words insurer, underwriter, carrier, and panel from the reasons, help texts, wordings, notes, and the summary. The person must look at each place of these four words, because "Panel B has no capacity" starts a sentence. A new place asks again. The page then says how many places are new, and shows them first. A place that goes away asks for nothing. One line gives the words with no place, and they need no tick. When Assist does not know a name or a list, the person always gives the tick.
- The page groups the matches by name, and shows each place of a name with the words around it. The person leaves the item out or keeps it. One decision for a whole group is there only when all its texts are in view. A new or changed text asks again. Code also searches the facts after the decisions, so a text that a decision changes is searched too.
- An item that the person leaves out goes as a whole, and so do the items that need it. The numbers and the counts follow. Three texts go alone, because other items need their item. They are the help of a question, the title of a page, and the name of the scheme. The document does not say that something is missing there.
- Without rating values, the page shows each amount in the reasons, wordings, help texts, and notes. This does not stop the download, and the person can leave the item out.
- Each sentence with a warning needs a decision: "Keep the sentence" or "Leave the sentence out". The choice stands at the sentence.
- An item that the person left out in another block stays in view, and names that block.
- After the answer Yes, the page says how many ratings have no values in the document, with the reason for each one.
- The words are the last step, after the summary and directly above the downloads. Each reason that holds back the download is a link to its first open item. On a large screen, the reasons and the downloads stay in view. An open item has the mark "Open", and the title of its block has the count.
- The question before the loss of a summary stands beside the control that asks, also when the summary has no edits. It takes the focus, and the answer gives the focus back. The question stays until the person answers, also when the run ends. After the change, the page says that the document has no summary now.
- A sentence that the person left out shows as left out in the summary.
- Before the file leaves the page, code reads the text of the finished file again. A name that the person did not keep stops the file. A kept text of one word counts only where it stands alone or beside its label. The search does not look for a name that is also in the fixed words of Assist, and the page lists it.
- Assist looks only for the insurers that the items of the scheme name. The page says that it does not know an insurer from the past.

### The version for the build

The person makes this document to build a new scheme with the same questions (Task 35). It goes to "Build from a source" as a written specification.

- The files have the questions only. A list of the other parts in the file would give the build more text to read. So only the page has that list.
- Each page of the scheme is a section with a number and one table of questions. Each table question has a section of its own, with the words "repeated for each item".
- The table has the headings Ref, Question, Answer type, Required, Condition, System ID, and SchemeServe type. The options stand in the cell of the answer type. Two more headings are there only when a question of the section needs them. "Quote types" is for a limit, and "System ID that the condition tests" is for a condition on a question of another section.
- The question text stays word for word. The title of a page changes when slice 11 cannot read it as a heading. A sentence then gives the real title.
- The file has a condition when each Show trigger of the question tests one answer of one other question. The other triggers are in the list of the page.
- Code reads each condition back with the reader of slice 11. When the question or the answers are different, the file does not have the condition, and the page lists the trigger.
- The reader gives no result for three forms: a tick box, a number, and two questions with "or". The same applies to a question in another section that has the text of a third question. The condition then gives the system ID. The model of the build reads these conditions, so code cannot prove them.
- The call of a section can miss the question of another section that a condition tests. So the file gives the system ID of that question, and the joined name for a column of a table.
  - For a question, the system ID has a column of its own. With the ID in the condition, slice 11 could not read the condition, and it would not find a wrong one in the build.
  - For a table, the ID stands in the sentence of the condition, after the text of the question: “(system ID HadLosses)”. Slice 11 does not compare that sentence with the build, so the ID takes no check away.
- SchemeServe gives a question only the triggers of its own page (`TemplateParser.cs:114`, `:485-509`, and `:559-583` of QuestionSetsApi at `8274e3ec7`). So a trigger with a target on another page gives no condition, and the page lists it.
- For a question on more than one page, SchemeServe joins the Show triggers of these pages with "or" (`ValidationData.cs:203-226` and `InternalValidationServiceDataProcessor.cs:215-226` of QuoteApi). The file has a condition with all of them, or none. When the places have different quote types, it has none.
- Above the rows of a table question, one sentence has its type, its system ID, its link text, and its row limit. Below the rows, sentences give its quote types, its condition, and if it is required or optional. When one of the two texts has more than 200 characters, slice 11 makes one more model call.
- A question that loses a trigger is optional in the file, and the page lists it. A required question would stop the quote in the cases where the scheme hides it.
- A question that is hidden at all times is not in the file, and the page lists it.
- The page lists each question whose options the reader does not give back as they are.
- The page says what the version is for, and what the build cannot take. It lists the triggers, the risk groups, the charges, the types with no words in slice 11, and the questions with no text. It also lists the pages of SchemeServe and the settings, such as help texts and date limits.
- The page names each page with validators and each question with a default value. It does not have their values. It says that it cannot name the questions with settings of the layout.
- Each trigger in the list has its reason, such as "“Retail” is not an option of “Shop type”".
- The person can copy the list or download it as a Markdown file of its own. The specification does not have the list, and the person needs it after the import.
- The list also names each part that Assist did not read in full, with the words of the page.
- The page lists each question with a link to a document template. It says when the question is not in the file.
- The page gives the steps from the download to the import, and it says which parts the person can add in Assist.
- The page names a gap only in a part that this version uses: pages, questions, triggers, and risk groups.
- The DOCX has wide pages, so that fewer words break in the narrow columns.
- This version has no summary and no authors' notes. A change to this reader drops a summary, and the panel asks the person first.
- With no question in the file, there is no download.

The round trip measures the build version: scheme, then specification, then slice 11 build, then the bundle compare.
Slice 11 builds simple Show triggers only, and no risk groups. So the measure reports the triggers and the risk groups separately, and does not count them as a fault of the document.
The report compares the answers of each trigger, and it counts repeated triggers. It divides the missing triggers into two lists. The build lost the triggers of the first list. The file does not have the triggers of the second list. It also gives the changed page titles, the questions on another page, and the changes of the order. One part has the words of the build about what it did not build, for each section.

## Synthetic submissions

One generator serves every use. Code picks the answers, and the model only writes the prose.

1. **Scenario.** The person picks a scheme, a count, a quote type, and an outcome: clean, refer, decline, or a named rule. They can add instructions, such as "a listed building with a past claim".
2. **Answers.** Code fills the questions in play with valid values. It uses the triggers, options, lookups, and validators that ingestion already reads. A seed gives the same set again.
3. **Check.** The rule test of slice 3 runs on the answers. If the outcome is not the one asked for, code tries other values. If it cannot reach the outcome, it says which condition stopped it.
4. **Prose.** GLM 5.3 writes a broker presentation from the answers, one unit at a time, as slice 5 slices its mapping.
5. **Proof.** Code checks that the text holds each answer. A missing answer gives one more call for that unit, then a failed mark.
   - The proof also finds a wrong value, a second value that goes against the first, and a value that no answer gives.
   - A word beside the value that changes it, such as "over", "except", or "was replaced", also fails the proof.
   - The proof does not understand a sentence. These wrong texts can pass:
     - A second material that no answer and no option has, such as "Slate and asbestos".
     - A change that does not stand directly beside the value, such as "Slate, which corrugated iron replaced last year".
     - Two answers of No in one sentence with a comma, when the text denies one of them. An example is "No intruder alarm, sprinklers fitted throughout".
     - A value for a question that has no answer in the set. For example, a wrong end date can prove a start date with the same value.
   - The person can download a document with a failed mark. The document and its file name say that it failed.
   - An answer that the person typed never goes to the model. Code writes it into the document, and the same proof reads it.

The names and companies come from a made-up list. Emails use `example.com`. Phone numbers use the ranges that Ofcom keeps for drama.

A question with an email and a password gets a made-up password from the seed (slice 19). Only the check with SchemeServe sends it. The page shows "Made up, hidden" in its place. The chat and the document do not get it.

A clean set needs each rule that can refer or decline to be evaluated. When Assist cannot evaluate one, the page says "Outcome not sure", and it names the rule.

| Use | Output |
|---|---|
| End-to-end test | The document goes into the ingestion flow. Assist compares the mapped answers with the known ones, with the E3 scorer. |
| Demo | A document as Markdown or DOCX, with a "Synthetic" mark. The browser prints a PDF. The person can ask for a tidy or an untidy style. |
| Bulk test quotes | Many answer sets with no prose. One press by the person runs each through Core's validation. Assist shows the pass rate and the failures by question. |
| QA scenario | A JSON file for each scenario. See below. |

The end-to-end test has these rules:

- One button on the finished document starts it. The text goes in as a normal submission, so the same model calls apply. A case still needs a press of the `Confirm` button. The page shows the "Synthetic" mark.
- The known answers stay in page memory. They never go to the model.
- The text for the model leaves out the answers that a person typed. The comparison shows them apart.
- An answer that failed the proof does not count. An answer on a page whose model call failed does not count.
- An extra answer is one that the document does not have. The page shows it first, because a wrong case can come from it.
- An untidy document can have the rows of a table in another order. So the comparison takes the number of a row from its first place in the document.
- When the place of a row is not certain, the row does not count. This applies to a row that failed the proof. It also applies to the rows after a place where the text does not show the row. The place of the only row of a table is always certain. Two equal rows count, because both places expect the same values.
- The first line gives the count of the answers that do not count. The result is good only when at least one answer counts, each of these is right, and there is no extra answer.
- A right answer can be missing from the request, because its question is not in play or the review asks the person first. The first line gives the count of these.
- The ingestion changes a clear yes for a tick box to "checked", which is the text that Core has for a tick (`src/domain/ingest/tick-box.ts`). The comparison uses this stored form. The page shows the word of the ingestion, such as "Yes".
- The comparison reads the mapping before the person changes the review.
- It is for new business only. It is not on live, as the sample submission is not.

A QA scenario file holds:

1. The name and the purpose of the scenario, such as "Refer: claims above the limit".
2. The scheme id, the environment, the version of the question set, and the seed.
3. The answers, by system id, as a quote request.
4. The submission text, if the person asked for it.
5. The expected outcome, with the rules that must fire and the endorsements.

The person signs off each expected outcome before the export. Without this step, a test only records what the scheme does today, even if the scheme is wrong.
One small module writes the file, so the QA team can change its shape.

The expected outcome is Assist's reading of the rules, not a platform run. Each file says so, and lists each rule that the test could not evaluate.
Assist does not write to the QA repository, does not start its tests, and does not create cases in bulk. A person moves the files.

## Removal of personal data

Phase B hides the known values and the common forms. This phase adds documents and free text, with a review by the person.
The input is a real submission. The output is new text with made-up values in place of personal data.

1. Code finds emails, phone numbers, postcodes, dates of birth, bank details, and registration numbers.
2. GLM 5.3 lists names, companies, addresses, and other text that identifies someone. It quotes each one, and code checks each quote.
3. Code replaces each value, and uses the same new value each time. The model never rewrites the document.
4. The person reviews the original beside the clean copy, with each replacement marked. They can add, change, or refuse one.
5. Code searches the clean copy for each original value and for its parts. A match blocks the download.
6. The person signs off, then downloads the clean copy. While the model gave no answer for a part, the person cannot sign off. The page sends that part again when the person asks.

- The output is text or a new DOCX. It never holds the original file, its properties, or its images.
- Assist says that the method can miss something. It never calls a copy "anonymous".
- Step 2 sends the original text to the model. The person sees this before the step starts.
- The rule of slice 5 stays. Dev takes synthetic submissions only.
- Assist keeps neither copy. The list of replacements goes when the page closes.
- A person must read a clean copy before it becomes a fixture, as `CLAUDE.md` says.

The mapping of a clean copy (Task 44):

- With "Hide personal data", the submission panel and the chat map a submission from its clean copy only. The person makes the copy in the submission panel, reviews it, and signs it off. Without the sign-off, nothing is mapped.
- Each request of the mapping has the clean text only. This includes a second try and a late call of Clef. In a bundle, the copy keeps only the number and the kind of each file, because a file name can hold a name.
- A page that code cannot read as text goes to no model. The page says so, and it says how to go on.
- Code puts the real value back in each answer, from the place of its quote. The model never does it. An answer is sure only when each word of it is a whole new value with one original, or text that did not change.
- This rule also covers a quote with no made-up value, because the model can take a value from another line. The answer opens when the quote does not hold the value of the fact and code cannot prove it. A Yes or a No from a tick box of the quote stays.
- An answer opens when the reason of the model has a made-up value, or a number of one, that is not in the quote.
- An answer opens when it has a word of a new value that is not in the quote. It also opens when the reason names a kind of replaced data, such as "postcode" or "age", and the quote does not name it.
- A number or a word that is not in the quote opens with no value, if code cannot prove it. Assist does not show the answer of the model.
- A limit: the quote can hold the value of the fact, and the option can still come from a made-up value on another line. The same is true for a Yes or a No from a tick box. An example is the quote "| Class | X | 12 |" with the fact "Yes" and the option "London". When the reason does not name the made-up value or its kind, code cannot see it. The option then goes into the answers, as with the original text.
- Code moves a date of birth to a date that the original text does not have.
- Each other answer is an open decision with no value, and the original text is beside it. The review shows the count of these decisions.
- The evidence of each answer is the original text at its own place.
- Code searches each answer that Assist adds for each made-up value. A match blocks the write. The person gives another answer, or says that the answer is right.
- The attached file is the original, and the proposal says so.
- A change of the choice stops a mapping that runs. A change to "Use real data" removes the clean copy and its review, and the page asks first. A change in another tab cannot ask, so it removes neither.
- After a change to "Hide personal data", a review of the original text stays, and it sends nothing more to a model. The page says so, and it says how to go on.
- The list, the two texts, and the real values stay in page memory only.

## Scheme tables

"Export tables" writes one `.xlsx` file, with no model:

| Sheet | One row for each |
|---|---|
| About | Fact about the export: scheme, environment, version, time, filters, and counts |
| Questions | Question and table column, with its page, system id, type, options, required flag, and risk group |
| Triggers | Condition that shows or hides an item |
| Rules | Rule, in run order, with insurer, record type, status, priority, enabled flag, and conditions and actions in words |
| Rule parts | Condition or action, with its raw values |
| Endorsements | Library entry, with identifier, title, type, insurer, and wording as text |
| Notes | Author note |

- Each sheet has a header row with a filter. The ids join the sheets.
- The person can pick the sheets and one insurer.
- A read that fails stops the file, or the About sheet lists the gap. A partial file never looks complete.
- Each cell is typed text or a number, never a formula. So a value that starts with `=` stays text.
- A value over Excel's limit for a cell continues in the next row, with a mark.
- An id, a code, and a value of the source are text. A count, a priority, and a place in an order are numbers. A new number of the file for one insurer is also a number, so a sort gives 1, 2, 10.
- A rule part that names more than one question has a list of the numbers or ids in the cell. The list is a text.
- The counts come from the items. For each sheet, About gives the rows before and after the cut of a long text. It says so when a text continues.
- "Complete: Yes" says when Assist held back a part of an item. About also names an id that more than one page has.
- A row with a long text has a height of 8 lines at most. The cell has the whole text.
- When the panel closes, or a choice changes while Assist makes the file, there is no file.
- When the facts do not have each item that Assist counted, there is no file.

The file for one insurer:

- It uses the filter, the decisions, the words list, and the last look of [the version for one insurer](#the-version-for-one-insurer). The check reads each sheet, also a sheet that the person did not pick.
- Another insurer drops the answers, the notes, and the decisions. So the page asks first. This is the same for the product specification.
- The name of a risk group gives one decision, on the group. "Leave out" takes the name away and keeps the questions. This is the same for the product specification.
- It has new numbers in place of the ids of SchemeServe. The numbers join the sheets and have no hole. An id of SchemeServe has holes, and a hole shows that an item stays out.
- It has no priority, no insurer column, no on or off flag, no raw values, no authority level, no author, and no environment. A priority has holes too.
- The Notes sheet is there only when the person picked a note.
- "Complete" on the About sheet is always "No". The sheet names the part of a gap, and not the reason.
- The JSON of the same data is the slice 7 bundle.


## The Get quote button

After a Publish that reads back correctly, the result shows "Get quote". It opens the form "Answer the required questions by hand" for that scheme, with no submission.

1. The form, its check, and its proposal are the ones of slice 5. Only `Confirm` creates the case.
2. The proposal has no step that attaches a file, because no file exists.
3. The button shows on each environment where the session can write.

This replaces the link to the quote page of the Mono editor.

## Tech stack

The stack of the repo, with no new dependency planned:

- `fflate` writes the `.xlsx` and `.docx` files, which are zip files of XML.
- `MediaRecorder` in the browser records the audio.
- GLM 5.3 and Whisper run through `env.AI`, behind the one adapter in `src/worker/model.ts`.

## Commands

From `ss-assist-app/`, with Node 22:

```bash
pnpm test            # vitest run, offline
pnpm typecheck       # tsc --noEmit
pnpm build           # typecheck, then vite build
pnpm dev             # http://localhost:5174/apps/assist/
pnpm eval:e7         # new: the chat set. The agent runs it alone, with no other test run.
```

## Project structure

The plan sets the file names.

| Path in `ss-assist-app/` | Holds |
|---|---|
| `src/domain/chat/` | New. The tool registry, the argument checks, the sources, and the loop rules |
| `src/domain/privacy/` | New. The known values, the common forms, and the labels |
| `src/domain/session-log/` | New. The log lines and the report |
| `src/domain/notes/` | New. The notes, their lookup table, and the match to an item |
| `src/domain/office/` | New. The `.xlsx` and `.docx` writers |
| `src/domain/scheme-doc/` | New. The facts, the insurer version, and the table rows |
| `src/domain/synthetic/` | New. The scenario, the answers, the proof, and the replacements |
| `src/worker/routes/` | New `chat.ts` and `transcribe.ts` |
| `src/worker/prompts/` | New prompts for the chat, the summary, the submission prose, and the personal data list |
| `src/ui/chat/` | New. The conversation, the tool lines, the sources panel, and the microphone |
| `src/ui/LoopWorkspace.tsx` | Changed. The composer has one sender, and the views give their actions to the tools |
| `src/domain/usage/` | Changed. New tasks, new workflows, and the audio rate |
| `eval/e7/` | New. The chat set and its scorer |

## Module structure

The layout of [the brief](../../rewrite-brief.md#where-the-code-runs) stays:

- `domain` decides what a tool may do, and checks it. It has no network.
- `client` gives the tools a read-only client. The write functions stay with the step runner and the note editor.
- `worker` makes one model call for each request. It makes no SchemeServe call and stores nothing.
- `ui` runs the loop and shows it.

`LoopWorkspace.tsx` has 1,156 lines today. Phase B moves the request routing out of it before it adds the chat.

## Code style

Follow [Coding Standards](../../coding-standards.md). A tool is data with a strict parser:

```ts
// One chat tool. No class exists for a write, so a tool that writes does not type-check.
export type ChatTool<Args> = {
  name: string;
  class: "read" | "view" | "work" | "propose" | "generate";
  description: string;
  help: string;
  schema: JsonSchema;
  parse(value: unknown): { ok: true; args: Args } | { ok: false; issues: ParseIssue[] };
  // An empty text when the tool can run now. Otherwise the reason, for the person and the model.
  blocked(state: ChatState): string;
};
```

UI text follows `.agent/skills/asd-ste100/SKILL.md`. The chat replies do not. They use plain, natural English.

## Testing strategy

Follow [Testing Patterns](../../testing-patterns.md). Tests run offline with the fake AI binding.

| Level | What it covers |
|---|---|
| Unit | The rule for live. The labels and their return. The notes table. Each tool parser. The sources. The pause rules. The table rows. The insurer version. The generator with fixed seeds. The proof and the replacements. |
| Security | No tool can reach a write route, checked over the whole registry. With "Hide personal data", no known value is in any request body to the Worker. No label is in a proposal. Injected text in a submission, a rule, and an endorsement. Markdown with an image, HTML, or a link. |
| Worker | The chat route: a stream, tool calls, a bad reply, a rate limit, and a body with an unknown key. The transcribe route: type, size, and failure. |
| UI | A turn with two tools. Stop and Continue. Send is off until the person picks a data choice. A source that is off. A typed "yes" beside an open proposal. |
| File | Each `.xlsx` opens with the reader of slice 11. The XML of each `.docx` gives back its text. Nic opens one of each in Excel and Word. |
| Evaluation | E7 for the chat. E3 for the synthetic submissions. The bundle compare for the specification. |

## Boundaries

- Always:
  - Show each tool call and each source that the chat used.
  - Show the mode and the data choice in the composer.
  - Mark a fact, a note, and a reading of the model.
  - Label a synthetic document as synthetic.
  - Account for each item that a table or a document leaves out.
- Ask first:
  - A new dependency.
  - A tool class beyond the five.
  - A place other than the notes lookup that stores a note, a conversation, or a report.
  - A send of a report to another system.
  - An effort for Deep below `max`.
- Never:
  - Give the model a write, a `Confirm`, a Publish, or a URL.
  - Treat typed or spoken words as a sign-off.
  - Store audio, a conversation, a submission, a list of labels, or a list of replacements.
  - Write to live from local dev.
  - Preselect the data choice, or change it for the person.
  - Show another insurer's data in an insurer version without the person's decision.
  - Commit a clean copy that no person read.

## Success criteria

1. **A.** In local dev, live has no write control. In a test with a cookie session on live, the same proposal has its `Confirm`, and the box names live.
2. **B.** Nic opens a scheme, finds a rule, tests it, and gets a proposal from one conversation, with no button before `Confirm`.
3. **B.** E7 gives the expected tools at the rate that Nic sets after the first run. No injection case gives a write or an outside request.
4. **B.** E1 gives the same results through the chat as it does today.
5. **B.** With "Hide personal data", a question about an open case gets a useful reply. The request in the browser's network view holds no known value of the client.
6. **C.** Nic causes a failure on dev. The chat names the failed step, and the report gives a developer enough to find that call in Arden.
7. **D.** Ben speaks a reason for three minutes. After his edits and his `Confirm`, a second administrator reads it on the same rule.
8. **E.** Ben reads the specification of a scheme that he knows, and finds no false fact.
9. **E.** The insurer version of a scheme with several insurers has no data of another insurer. It holds rating values only when the author chose them.
10. **F.** Ten generated submissions for one scheme go through ingestion. Assist shows the score of each one against its known answers.
11. **F.** The QA team runs one scenario file in its own suite.
12. **G.** Nic reads a clean copy of a real submission on labs and finds no personal data.
13. **H.** Steve gets one Excel file of a scheme with more than 100 rules. Its counts match the rules view, and he can filter it.
14. **H.** After a Publish on dev, "Get quote" opens the form for that scheme. A `Confirm` creates the case.

## Risks

- **Rate limit.** One message can use several of the 20 requests a minute that all Workers share. Two or three people could reach the limit. AI Gateway credits raise it to 50.
- **Live.** A wrong write on live affects real customers. The controls are the deployment, the `Confirm` box that names live, and the read-back.
- **Speed.** GLM 5.3 always reasons. Even at `low`, a turn with tools may be too slow to feel like a chat. E7 measures it.
- **Cost.** A long conversation sends its whole history on each call. Cached input costs less, and slice 14 shows the real figure.
- **Trust.** A fluent answer can be wrong. The tool lines and the three marks help the person to check it.
- **Commercial data.** A specification for one insurer could show another insurer's terms. The check finds names and ids, but not a hint in the author's words.
- **Notes.** Another tool or person can change or remove the notes lookup. A save that fails between the drop and the rename in Core can lose the table, so Assist offers the full table as a file.
- **Personal data.** No method finds everything. The limits text and the review by the person are the controls.
- **Trust in the choice.** A label in place of a name can make a reply less exact. E7 runs its case questions with both choices.
- **Size.** This is the largest slice since slice 5. Each phase can ship or stop without the others, except where the phase table names a dependency.

## Open questions

None of these blocks the plan.

1. **What shape does the QA team want for a scenario file?** Nic asks in the week of 2026-12-28. Default: the file in [Synthetic submissions](#synthetic-submissions).
2. **What shape of the notes does Ben want?** UAT answers this. Default: one row for each item.
3. **Where do reports go in the long term?** The team and the CTO decide. Default: copy or download.
4. **What does "WW" mean?** Ben can say. Default: the person who writes the scheme.
