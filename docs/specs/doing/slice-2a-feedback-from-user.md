---
type: Guide
title: "Spec: Slice 2a, feedback from user"
description: Fix what James found on dev on 2026-12-03, as the first user who is not an AdmSuperUser. Mostly scheme edit (slice 2) - coverage of multi-page columns, the list of planned changes, history lines, context refresh, the previous proposal, model time - plus the rules check, the import page, the session warning, the layout, Clarity, and R9.
tags: [spec, slice-2a, feedback, question-set, rules, import, session, layout]
timestamp: 2026-12-03T00:00:00Z
---

# Spec: Slice 2a, feedback from user

Status: approved by Nic, 2026-12-03.
Source: [Feedback from James, dev session of 2026-12-03](../idea/james-feedback-2026-12-03.md), and Nic's answers of 2026-12-03 in session. Nic named the slice on 2026-12-03.
The slice 10 and slice 11 items of that feedback are in [Slice 10](slice-10-copy-gaps.md) and [Slice 11](slice-11-build-from-specification.md). This slice does not repeat them.
Depends on: [Slice 2](../done/slice-2-scheme-edit.md), [Slice 3](../done/slice-3-rules-view.md), and [Slice 7](slice-7-scheme-export-import.md).

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Phase A: coverage and multi-page columns](#phase-a-coverage-and-multi-page-columns)
- [Phase B: the change flow](#phase-b-the-change-flow)
- [Phase C: the rules view](#phase-c-the-rules-view)
- [Phase D: the import page](#phase-d-the-import-page)
- [Phase E: session and layout](#phase-e-session-and-layout)
- [Phase F: Clarity](#phase-f-clarity)
- [Core request](#core-request)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

James used the dev build on 2026-12-03. He changed questions on Property Owners v0.1, looked at two imports, and read the rules view of an imported scheme.
The loop worked, and he said that he stays in full control. He also found gaps. The largest: "all Yes/No to Text" changed 16 questions and silently missed the Yes/No columns of the multi-page questions.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`. James is in `Administrators` only on dev.

User stories:

1. When I ask for a change to many questions, the proposal says what matches and what Assist cannot change. Nothing is missed without a mark.
2. I can change a column of a multi-page question, as I change a question.
3. When a request gives many changes, I see the list of all of them, grouped by page, before I confirm the first one.
4. Each line of the conversation history names the question and the page that changed.
5. After a save, the context shows the saved set.
6. When I say "you missed these", Assist knows what the previous proposal did.
7. While the model works, I see the time used. When it stops at the time limit, the message says so and says what to do.
8. The rules check does not warn about two document rules that cannot both fire.
9. The rules view tells me when an import of the scheme is not complete.
10. On a long import page, I can jump to each section and find the import map. I can close an import that I do not want.
11. Assist warns me before my SchemeServe session ends, and keeps my mapping choices when it ends.
12. The workspace fills the window, and I can see that the panes change size.

## Decisions for this slice

| Topic | Decision |
|---|---|
| Name | Slice 2a, feedback from user (Nic, 2026-12-03). Most items are slice 2 follow-ups. |
| Step-through | Keep one Confirm for each change (James and Nic, 2026-12-03, recording 01:09:55 to 01:10:41). People must build trust first. Phase B adds a read-only list of all planned changes. One Confirm for all is a later decision. |
| Previous proposal | The next request gets a short record of the previous proposal only (Nic, 2026-12-03). Names only, no case data. |
| Clarity | Copy the SchemeServe frontend implementation, record to the Clarity project of the SchemeServe platform (Nic, 2026-12-22), and add masks in code. See [Phase F](#phase-f-clarity). |
| Risk groups on a copy | No work (Nic, 2026-12-03). The ids that James saw were the source ids of a bundle. |
| Phase order | A and B, then E, then C, D, and F (Nic took the recommendation, 2026-12-03). A and B fix the silent miss, which costs trust. E stops the loss of work at a session end. |
| Bulk rule read | No new route. The export reads each rule by id because of R9 (`src/ui/bundle/useExport.ts:399`). Raise R9 with the new evidence. |

## Phase A: coverage and multi-page columns

Fact: the one-change shape has no column operation (`src/domain/change/one-change.ts:416`). A MultiPage and a TableControl are multi-row types. Their fields are columns, not questions (`src/domain/question-set/control-types.ts:70-72`).

1. **Coverage statement.** When a request names a kind of question, such as "all Yes/No questions", code finds every match in the set, the columns included. The proposal lists the matches that the planned changes cover, and each match that they do not cover, with the reason. Example: "4 columns of multi-page questions match. Assist cannot change a column yet."
2. **Column update.** Add an operation that updates a column of a multi-row question: its control type, its text, and its options, as for a question. The diff, the checks, and the read-back cover columns.
3. **Model context.** The context of a whole-set request names the columns of each multi-row question, so that the model can propose a column change.
4. **E1.** Add James's request to [E1 with harder requests](../idea/e1-hard-requests.md): move a column of a multi-page question to a single page. This phase does not build that move.

## Phase B: the change flow

1. **List of planned changes.** When a request gives more than one change, the proposal shows all of them above the current change, grouped by page. Each row opens to show its before and after. The current change stays the only thing that Confirm writes.
2. **History lines.** Each history line names the question name, the label, and the page. Example: "Saved change 15 of 16: `PackageAdjustmentYN` on Commercial Adjustments, Yes/No to Text." The conversation shows the latest line and folds the older lines of the same request. Source: `src/ui/change-order.ts:17`.
3. **Context refresh.** After a save passes its read-back, Assist reads the context again. James saw 12 pages and 152 questions after the saved set had 14 pages and 161 questions.
4. **Previous proposal.** The next request of the same subject gets a record of the previous proposal: the request text, the names of the changed questions and columns, and the coverage statement of Phase A. It holds no answer and no case data.
5. **Model time.** The UI shows the time used while the model works. A stop at the platform limit gives its own message: the request took too long, and a narrower request can help. See [The 235 s limit](../idea/james-feedback-2026-12-03.md#the-235-s-limit). Code finds the matches of Phase A, so the model gets the list, not the whole set, where it can.

## Phase C: the rules view

1. **Two document rules.** The check "Two document rules that can both fire at one status" compares the conditions of each pair. Two rules that test the same answer for different fixed values cannot both fire, so the pair passes. James's case: three On Cover rules that test another document version each, and a renewal transfer answer (recording 01:54:58 to 01:56:30). Source: `src/domain/checks/rules/two-document-rules.ts`.
2. **Import not complete.** When the import map of this environment shows that an import of the scheme has not finished, the rules view and its warnings say so.
3. **Tabs.** Make the Warnings tab and its count clear. The rule counts must agree between the tabs, or say why they differ.

## Phase D: the import page

1. A section list at the top of the import page, with a link to each section.
2. The import map has a fixed place. Before the first build, that place says when the map appears.
3. A "Close this import" action. It discards the loaded bundle and the choices. It asks first when the person made choices.

## Phase E: session and layout

1. **Session warning.** In cookie mode, the browser reads the expiry of the `ss_access` token. Assist shows the time left, and warns 5 minutes before the end.
2. **Session end.** On a 401, Assist reads the cookie again before it ends the session. SchemeServe can give a new token in another tab, and a reload of Assist was enough for James (recording 01:47:46). When no new token exists, the message says to reload Assist after a sign-in to SchemeServe.
3. **Keep the choices.** The mapping choices of an import stay in browser storage until the import closes. They are ids and scheme configuration only.
4. **Height.** The workspace fills the window height on every screen size. James's screen showed empty space below it.
5. **Divider.** The pane divider is visible, with a handle. Source: `src/ui/Divider.tsx`.

## Phase F: Clarity

The SchemeServe frontend (`../SchemeServe.Frontend`, branch `trunk`) runs Clarity. Its setup:

| What | Where |
|---|---|
| The package `@microsoft/clarity` 1.0.2. | `package.json:58` |
| `Clarity.init` with the project id from the build variable `SS_CLARITY_KEY`. CI writes it from `CLARITY_KEY`. A bug fix of 2026-10-30 moved the id from a site setting to this variable. | `src/modules/Tracking/initTrackingScripts.ts`, `devops/base-template.yml:83`, `:93` |
| `Clarity.consentV2` with ad storage denied and analytics storage granted. | `initTrackingScripts.ts` |
| `Clarity.identify` with the user id, and tags for the email, the user name, the master account id, the user id, the account id, the access group, and the master URL. | `initTrackingScripts.ts` |
| On only when the GrowthBook flag `enable-clarity` is on, the user is not a client user, and the user is signed in. | `src/services/feauterDecisions.tsx:67-71`, `src/modules/Tracking/index.tsx` |
| No masking in code. Masking comes from the settings of the Clarity project. | - |

Assist copies it:

1. The same package, `Clarity.init`, `consentV2`, `identify`, and the same tags. The tags hold staff data only.
2. Assist records to the project "SchemeServe platform", which covers `*.schemeserve.com` (Nic, 2026-12-22). This reverses his decision of 2026-12-03 for a separate project. The tag `app` is `assist` on a SchemeServe host and `assist-local` in local dev. Use it to filter the Assist sessions. The project id comes from the configuration of the UI Worker in each environment, and that Worker writes it into the page. No id means Clarity is off. Assist has no GrowthBook, so the id is the switch.
3. Clarity loads only after the access check passes, so only `Administrators` and `AdmSuperUsers` are recorded.
4. Assist marks each panel that can show case or client data with `data-clarity-mask="true"`: the context, the proposal, the ingestion views, and the conversation. The project settings can change, so the code enforces the mask. This keeps case and client data out of Clarity.
5. The built CSS files are public (Nic, 2026-12-22). Clarity does not record the CSS. Its replay loads each file from our host with no session. Behind the page gate, the file gives a 401 and the replay has no styles. The UI Worker serves only a real CSS file under `/assets/` without a session. The page, the scripts, and the API stay behind the check. A deploy that changes the CSS replaces the file, so an older recording can lose its styles. A local recording has no styles, because the file is on `localhost`.

## Core request

Raise [R9](../../core-issues/r9-rules-list-deleted-children.md) with new evidence. Because `GET /rules` returns deleted conditions and actions with no marker, the export reads each rule by id. The export of a scheme with 137 rules spent more than 3 minutes on rules, with rate limits (recording 01:35:27). Some DOA schemes have about 2,000 rules. With R9 fixed, the export reads all rules in one call.

## Tech stack

As in the [brief](../../rewrite-brief.md): TypeScript, React with Vite, vitest, Cloudflare Workers, Workers AI through `env.AI`. One new dependency only if Phase F needs one.

## Commands

As in `CLAUDE.md`. Run each command from `ss-assist-app/` under Node 22:

```bash
fish -c 'nvm use 22 >/dev/null; and pnpm test'
fish -c 'nvm use 22 >/dev/null; and pnpm typecheck'
fish -c 'nvm use 22 >/dev/null; and pnpm build'
```

## Project structure

| Path | Change |
|---|---|
| `src/domain/change/one-change.ts`, `one-change-schema.ts`, `apply.ts`, `diff.ts`, `read-back.ts` | Phase A: the column update operation. |
| `src/domain/change/coverage.ts` | New. Phase A: the matches of a request kind and the coverage statement. |
| `src/domain/change/context.ts` | Phase A and B: columns in the context, and the record of the previous proposal. |
| `src/ui/change-order.ts`, `Conversation.tsx`, `Proposal.tsx` | Phase B: the list of planned changes and the history lines. |
| `src/ui/useSchemeEdit.ts` | Phase B: the context refresh, the time used, and the time-limit message. |
| `src/domain/checks/rules/two-document-rules.ts` | Phase C: the compare of conditions. |
| `src/ui/rules/RulesColumn.tsx` | Phase C: the tabs and the note of an import that is not complete. |
| `src/ui/bundle/` | Phase D: the section list, the map place, and Close. Phase E: the kept choices. |
| `src/client/cookie-session.ts`, `src/ui/App.tsx` | Phase E: the expiry, the warning, and the read of the cookie again on a 401. |
| `src/ui/layout.css`, `src/ui/Divider.tsx` | Phase E: the height and the divider. |

## Code style

As in slice 2: comments cite Core by file and line, or Nic's decision with its date. Fixed text comes from code, never from model text. Before and after values come from the record.

## Testing strategy

- vitest, offline. The AI binding is a fake. Fixtures are synthetic.
- `coverage.test.ts`: Yes/No questions and Yes/No columns, a request that covers all, and one that misses the columns.
- Column update: apply, diff, checks, and read-back, for a MultiPage and a TableControl.
- `context.test.ts`: the record of the previous proposal holds names only.
- `two-document-rules.test.ts`: two rules with different fixed values for one answer pass. Two rules with no such difference still warn.
- `change-order` and `Conversation` tests: the history line names the question and the page.
- `cookie-session.test.ts`: the expiry, the warning time, and a new token after a 401.
- Manual checks on dev by Nic at the end of each phase. Repeat James's "all Yes/No to Text" on a copy of Property Owners v0.1.

## Boundaries

Always:

- One Confirm for each change. The list of planned changes writes nothing.
- State each match that a proposal does not cover.

Ask first:

- One Confirm for many changes.
- A Clarity setting that records text or inputs.

Never:

- Send case or client data to the model in the record of the previous proposal.
- Persist case or client data, in browser storage or in Clarity.
- Refresh the SchemeServe token. Assist only reads the cookie again.

## Success criteria

1. On dev, "all Yes/No to Text" on a copy of Property Owners v0.1 lists the columns of the multi-page questions, and changes them one at a time after Confirm.
2. Before the first Confirm, Nic sees all planned changes grouped by page.
3. Each history line names the question and the page. The context shows the saved set after each save.
4. "You missed the ones on page MP" after a proposal gives the missed changes.
5. James's three On Cover rules on Dev Golf give no "two document rules" warning.
6. Nic sees the session warning before the end, and a reload after a SchemeServe sign-in keeps his import choices.
7. Tests pass offline.

## Risks

- **Column writes.** Core checks columns only for a multi-row type (`QuestionSetsService.cs:415`, as `control-types.ts:71` cites). A column change can fail a check that a question change passes. Phase A reads back each column.
- **The record of the previous proposal.** A longer context can take more model time. Measure it in E1 against the 235 s limit.
- **The cookie expiry.** The browser can read `ss_access`, but SchemeServe can change the token in another tab. The warning uses the token that the browser reads at that time.

## Open questions

None. Nic changed the last answer on 2026-12-22: Assist records to the Clarity project of the SchemeServe platform.
