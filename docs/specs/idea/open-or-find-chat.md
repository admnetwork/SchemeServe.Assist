---
type: Guide
title: "Spec: Open or find is also the chat"
description: One box finds a scheme or a case, and also takes a question for the chat. The question "How can we use data?" comes first, one time for each start of Assist.
tags: [spec, find, chat, data-choice, v1]
timestamp: 2026-12-31T00:00:00Z
---

# Spec: Open or find is also the chat

Status: draft for Nic, 2026-12-31. No plan and no code yet.
Builds on: [slice 19](/docs/specs/doing/slice-19-v1-design-match.md) Task 30, and [slice 13](/docs/specs/doing/slice-13-chat-and-generation.md).

- [Objective](#objective)
- [What the person sees](#what-the-person-sees)
- [Find or ask](#find-or-ask)
- [The data question](#the-data-question)
- [What goes to the chat](#what-goes-to-the-chat)
- [Not in this work](#not-in-this-work)
- [Project and module structure](#project-and-module-structure)
- [Commands and code style](#commands-and-code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Assumptions](#assumptions)
- [Open question](#open-question)

## Objective

"Open or find" has one box for schemes and cases. The chat has another box. A person must know which one to use.

Nic asked for one box on 2026-12-31. A person can type a number, paste a number, or ask.
A simple request finds the scheme or the case there. A harder request goes to the chat, and the page changes to the conversation.

The users are the SchemeServe staff who build and check schemes, and the in-house underwriters.

## What the person sees

1. The person clicks "Open or find".
2. If there is no data choice yet, the page asks "How can we use data?" first. The person picks one answer.
3. The box shows, with the focus in it. The text above it is "Find something, or ask".
4. The person types or pastes. A line below the box says what `Enter` does:
   - "`Enter` finds “public house and wine bar”."
   - "`Enter` asks in the conversation."
5. A find shows the results in the page, as today. A pick opens the scheme or the case.
6. An ask closes the page and sends the text to the chat. The conversation shows the message and the reply.

The box has two buttons, "Find" and "Ask". The purple button is the one that `Enter` uses. The person can always press the other one.
So a wrong guess of Assist costs one click, and the person sees the guess before they press `Enter`.

## Find or ask

Code decides. It calls no model, so a find stays fast and costs nothing.

| The person types | Assist does | Example |
|---|---|---|
| A whole number | Finds the ids, as today. | `40001` |
| A kind and a number | Finds that kind of id only. | `scheme 40001`, `case 502`, `record 9001` |
| A name | Finds schemes, clients, and agents, as today. | `Harbour Bakery` |
| A simple request with a name or a number | Removes the request words, then finds the rest. The word "scheme" or "case" limits the kinds. | `find me the public house and wine bar scheme` |
| All other text | Asks in the conversation. | `which rules refer a thatched roof?` |

Rules:

- A simple request starts with find, find me, open, show me, get me, look up, or search for. It can also start with go to or take me to.
- A "please" or "can you" before it changes nothing.
- A simple request has one thing to find. A second instruction makes it an ask, such as "open 40001 and add a question".
- "Open" with a number shows the result to pick. It does not open the scheme or the case without a click.
- Text with a question mark, a line break, or a question word at the start is an ask.
- When code is not sure, it takes the text as a name and finds it. A find sends nothing to a model.
- A paste loses the spaces and the line breaks at its ends.

**No match.** SchemeServe matches the whole text as one part of the name (`SchemeServe.SchemesApi/DAL/SchemesDb.cs:98-102`).
So "public house and wine bar" does not find "Public House & Wine Bar". When a scheme search has no match, Assist tries the text one more time with "and" and "&" changed.
With still no match, the page says so and offers the button "Ask in the conversation". It does not send the text to the model without a press, because the text can be the name of a client.

## The data question

**The words.** The title is "How can we use data?". It replaces "How can the chat use personal data?" in the chat also. The two answers and the limits below them do not change.

**The place.** In the chat, the question stays where it is now. In "Open or find", it comes first, before the box.
Both places use one part and one choice. A pick in one place answers the other.

**The time.** Assist asks one time after each start. A start is a sign-in, a new tab, or a reload, because Assist loses its other work then too.
Today the browser keeps the choice for the user, so a person who picked one time is never asked again. This work stops that:

- The choice stays in the memory of the page only.
- Assist removes the old stored value.
- One tab no longer changes the choice of another tab.

The person can change the choice at any time below the message box, as today.
A user setting that keeps the choice can come later. Nic left it out for now.

**Close.** The person can close "Open or find" without an answer. The next open asks again.

## What goes to the chat

- An ask uses the one send function of the chat. So each rule of the data choice, the sources, and the hidden values applies.
- The message in the conversation has the same words that the person typed.
- The focus goes to the message box. A narrow page opens the conversation.
- The chat can still find and open a scheme by itself, with the tools that it has now.
- "Ask" is off, with its reason in view, while the chat cannot send. An example is a reply that still runs. "Find" still works.
- An unsent draft in the message box stays there. An ask does not remove it.
- An ask closes no panel and drops no work. The panel below "Open or find" stays as it was.

## Not in this work

- A user setting for the data choice.
- The conversation inside the "Open or find" page.
- A microphone in the box.
- The two other uses of the page, "Open a scheme to see its rules" and "Open a scheme for the submission". They find a scheme only, so they get no "Ask" and no data question.
- V2.

## Project and module structure

| File | Change |
|---|---|
| `src/jobs/find/intent.ts` (new) | Reads the text and gives a find or an ask. A find has the text and the kinds. It has no React. |
| `src/jobs/find/kinds.ts`, `useFind.ts`, `search.ts` | A search can have a limit on its kinds. The second try with "and" or "&". |
| `src/jobs/find/words.ts` | The new words of the page. |
| `src/ui/find/FindDialog.tsx`, `find.css` | The data question, the two buttons, the line for `Enter`, and the offer after no match. |
| `src/ui/chat/DataQuestion.tsx` (new) | The question, taken out of `ChatSettings.tsx`. Both places use it. |
| `src/ui/chat/chat-settings.ts` | The choice stays in memory. The old stored value goes. |
| `src/ui/chat/useChat.ts` | A send from another place than the message box keeps the draft. |
| `src/ui/LoopWorkspace.tsx` | Joins the page and the chat. |

## Commands and code style

Use the commands in `CLAUDE.md`. Run `pnpm test:changed` and `pnpm typecheck` for each task. Make the pictures with `pnpm designs`.
Logic goes in `src/jobs/`, and layout goes in `src/ui/`. Use the shared parts and the tokens. Each new text follows ASD-STE100.

## Testing strategy

- **`intent.ts`:** a table of at least 60 made-up texts with the expected result. It has each row of the table above, and names that look like requests, such as "Show Homes Ltd" and "Open Door Care".
- **The page:** the data question comes first and one time only. `Enter` does what the line says. Each button works. No match offers the ask.
- **The privacy rule:** a find sends no request to the Assist API. A test proves it with a name, a number, and a simple request.
- **The chat:** the message has the exact text. The draft stays. "Ask" is off with a reason during a reply.
- **The choice:** a new start asks again. The old stored value is gone after the start.
- **Pictures:** the data question, the box, a find, an ask that is off, and no match. Each one in light and dark, and one in a narrow page.

Tests run offline with made-up data.

## Boundaries

**Always**

- Show what `Enter` does before the person presses it.
- Keep a find away from the model.
- Use the send function of the chat for each ask.

**Ask first**

- A model that decides between a find and an ask.
- A change to the two answers of the data question, or to their limits.

**Never**

- Pick a data choice for the person.
- Send text to the model after a search with no match, without a press.
- Write a case, a client, or the typed text to browser storage.
- Open a scheme or a case without a click in the page.

## Success criteria

- [ ] After a start, the first click on "Open or find" shows "How can we use data?". The second click does not.
- [ ] A pick in "Open or find" also turns on Send in the chat, and the other way around.
- [ ] A pasted id gives its result with one press of `Enter`.
- [ ] "Find me the public house and wine bar scheme" lists the scheme. It also does so when the name has "&".
- [ ] "Which rules refer a thatched roof?" closes the page and shows the message in the conversation.
- [ ] No find calls the Assist API.
- [ ] Nic finds one scheme, finds one case, and asks one question from the box.

## Assumptions

Nic can correct each one.

1. A reload counts as a new start, so Assist asks the data question again.
2. The new title applies in the chat too, so the same question has the same words in both places.
3. The person must answer the data question before the box shows, also for a search by number. This is the order that Nic described.
4. "Open 40001" shows the result to pick. It does not open at once.

## Open question

- The answer "Hide personal data" says that the chat does not search for names. A search in "Open or find" sends a name to SchemeServe, not to the model. Must a name search there still work with "Hide personal data"? The draft says yes, as today, and the page keeps its text about the SchemeServe log.
