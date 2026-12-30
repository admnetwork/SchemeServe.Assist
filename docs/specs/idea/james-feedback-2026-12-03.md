---
type: Reference
title: "Feedback from James, dev session of 2026-12-03"
description: What James found when he used Assist on dev on 2026-12-03, as the first user who is not an AdmSuperUser, and where each item fits in the slices. For Nic to sort into slices 10 and 11, follow-up tasks, and Core requests.
tags: [idea, feedback, underwriter, slice-2, slice-3, slice-7, slice-10, slice-11]
timestamp: 2026-12-03T00:00:00Z
---

# Feedback from James, dev session of 2026-12-03

Status: sorted by Nic, 2026-12-03. The slice 10 and slice 11 items went to the sessions that draft those specs. The other items go into a new follow-up slice.
Source: the Zoom recording of 2026-12-03 in `inputs/zoom-rec/` (`GMT20261203-120342`), from 00:57:20. Times below point into that recording.
James used the build on dev. He is in `Administrators` on dev, not in `AdmSuperUsers`. He is an AdmSuperUser on labs and live.

- [What he did](#what-he-did)
- [What worked](#what-worked)
- [Slice 11](#slice-11)
- [Slice 10](#slice-10)
- [Scheme edit, follow-ups of slice 2](#scheme-edit-follow-ups-of-slice-2)
- [Rules view, follow-up of slice 3](#rules-view-follow-up-of-slice-3)
- [Import, follow-ups of slice 7](#import-follow-ups-of-slice-7)
- [Session and layout](#session-and-layout)
- [Core request](#core-request)
- [Labs release](#labs-release)
- [Out of scope](#out-of-scope)

## What he did

1. Opened Property Owners v0.1 on dev and changed one Yes/No question to Text.
2. Asked for all Yes/No questions to become Text. Assist proposed 16 changes, one at a time. He confirmed each.
3. Found that the Yes/No columns of the multi-page questions did not change. Two follow-up requests failed.
4. Imported a DOA bundle, then a bundle of Dev Golf from labs, and looked at the mapping review.
5. Looked at the rules view and its warnings on the imported Dev Golf, and found a false warning.

## What worked

Keep these. James named them.

- Each change waits for his request and his Confirm. He said that he stays "in full control".
- The question search shows the page of a question.
- The copy button next to each question name.
- The choice to save without Publish.
- Scheme copy. He said that a scheme copy takes "a couple of hours" today, and that dev-to-live copies need manual risk group fixes.
- He agreed with the step-through of one change at a time for now, so that people can build trust first. Bulk confirm can come later (01:09:55 to 01:10:41).

## Slice 11

| # | Feedback | Proposal |
|---|---|---|
| 11.1 | Acturis can send a Yes/No answer as `1` or `0`, not as Yes or No. That is why some Acturis sets hold Yes/No questions as text boxes (01:04:06). | Add this as a question for James in [Slice 11 for James](../doing/slice-11-build-from-specification-james.md): "Must a Yes/No row of the workbook become a Text question?" The answer becomes a named convention. |
| 11.2 | Rules and endorsements take the most time in a new build. A client can bring about 100 endorsements, and the load takes 2 to 3 days by hand (01:24:18 to 01:24:42, 01:40:55). | Decided: a new phase of slice 11 (Nic, 2026-12-03). It builds endorsements from a client document and writes through the slice 7 endorsement create. |
| 11.3 | James asked whether Assist will build a scheme from nothing. Nic offered him a spec in plain words to sign off (01:44:51 to 01:45:27). | The James version of the spec exists. Send it to him for sign-off. |

## Slice 10

| # | Feedback | Proposal |
|---|---|---|
| 10.1 | A copy from dev bespoke to live gets other risk group ids. Today the team fixes them by hand (01:47:04 to 01:47:31). | No change (Nic, 2026-12-03). In the call, "dev" sometimes meant a client's dummy site on live. The ids that James saw were the source ids of a bundle. Ben reported no risk group problem on the 6 or 7 copies of this week. |
| 10.2 | Nic expects that some documents hold ids that the import copies as they are (01:49:50). | Add to Part C: find template and document text that holds a source id, and warn or map it. |

## Scheme edit, follow-ups of slice 2

| # | Feedback | Proposal |
|---|---|---|
| 2.1 | "All Yes/No to Text" changed 16 questions and missed every Yes/No column of the multi-page questions. Nothing said that they were left out (01:13:44 to 01:14:27). The one-change shape has no column operation (`src/domain/change/one-change.ts:416`). | Two parts. First, the proposal must state what it does not cover, such as "4 columns of multi-page questions match, and Assist cannot change columns yet". A silent miss breaks the coverage rule. Second, add a column update operation. |
| 2.2 | "You missed the Yes/No questions on this page MP" gave no change. The model read `MP` as a question name and said that it holds no Yes/No questions (01:19:35). The model does not know the previous proposal. | Decided: give the next request a short record of the previous proposal only (Nic, 2026-12-03): its request, the changed names, and what it did not cover. Names only, no case data. Test it in E1. |
| 2.3 | James's hardest request: move a question from a multi-page question to a single page, for example a BI limit that becomes one limit for the whole policy (01:16:55 to 01:18:48). He believes that the editor cannot do this today. | Add it to [E1 with harder requests](e1-hard-requests.md). It needs the column operation of 2.1 and a remove plus add, with the rules that name the column. |
| 2.4 | James wants to see all 16 changes in one list, grouped by page, with each change open on request, then confirm once. He agrees to keep the step-through for now (01:09:04 to 01:10:41). | Keep the step-through. Add a read-only list of all planned changes, grouped by page, above the current change. Decide later on one Confirm for all. |
| 2.5 | The conversation history says "SchemeServe saved change 15 of 16 (proposal 17)", which does not say what changed (01:12:21 to 01:13:21). | Put the question name and the page in each history line. Show the latest line and fold the older ones. |
| 2.6 | After the saves, the context pane still showed 12 pages and 152 questions. The saved set had 14 pages and 161 questions (01:14:01, frame at 01:25:21). | Read the context again after each save that passes its read-back. |
| 2.7 | One request took 215 s. The next request failed with "The model service did not answer" (01:19:35, 01:25:21). A call that did not stream stopped at about 235 s. | Check what the context sends for a whole-set request. Send less where code can do the work, for example a list of the Yes/No questions found by code. Show the time used while the model works. See [The stop at 235 s](#the-stop-at-235-s). |

## Rules view, follow-up of slice 3

| # | Feedback | Proposal |
|---|---|---|
| 3.1 | "Two document rules that can both fire at one status" named three On Cover rules. Their conditions differ: each tests another document version, and a renewal transfer answer (01:54:58 to 01:56:30). Nic called it a bug. | Compare the conditions. Two rules that test the same answer for different fixed values cannot both fire. Mark such a pair as passed. |
| 3.2 | James looked at the rules of Dev Golf while the import was still at the rules step. The view showed fewer rules and an insurer with 0 rules (01:51:31 to 01:53:13). | When the import map shows a running or partial import of the scheme, say so on the rules view and on its warnings. |
| 3.3 | The Warnings tab was hard to find, and the rule counts were not clear (01:53:13 to 01:53:33). | Name the count of each tab more clearly. Consider an open Warnings summary on the Rules tab. |

## Import, follow-ups of slice 7

| # | Feedback | Proposal |
|---|---|---|
| 7.1 | The import of Dev Golf stopped at the proposal: "Blocked: Scheme settings need an AdmSuperUser" (01:42:04, 01:42:12). James did all the mapping first. | Check the role when the bundle loads. Tell the person before the mapping, and offer to leave out the scheme settings step. |
| 7.2 | Endorsements show as identifiers only, such as `LEI001A`. James could not tell a code from a title. Each endorsement has a code and a title (01:31:29 to 01:31:37, 01:40:20 to 01:40:48). | Show the title next to the identifier in the mapping review and in the proposal. |
| 7.3 | Nic could not find the import map download on the long page, and used Ctrl-F (01:42:29 to 01:43:09). The map exists only after a build. | Add a section list or jump links to the import page. Say where the map appears and when. |
| 7.4 | James asked how to leave an import that he does not want (01:32:42 to 01:33:04). | Add a clear "Close this import" action. |

## Session and layout

| # | Feedback | Proposal |
|---|---|---|
| S.1 | The SchemeServe session ended in the middle of an import mapping, with no warning, and the mapping was lost (01:38:36 to 01:38:55). James: "it's the problem you don't know". Nic agreed to add a warning. | Show the time left on the session, and warn some minutes before the end. Keep the person's mapping choices in browser storage. They are ids and scheme configuration, so the storage rule allows them. |
| S.2 | A reload of the Assist page alone was enough after the session ended (01:47:46). The message tells the person to sign in to SchemeServe again. | Tell the person to reload Assist first, and to sign in to SchemeServe only when the reload fails. Confirm this with the `ss_access` flow first. |
| S.3 | The workspace does not fill the window height on James's screen. The space below stays empty. Nic said that the bug "is still there" (01:33:47, frames at 01:33:49 and 01:42:12). | Fix the height of the workspace. |
| S.4 | The panes can change size, but neither James nor Nic remembered it (01:03:42, 01:34:58). | Make the divider visible. |

## Core request

| # | Feedback | Proposal |
|---|---|---|
| C.1 | The export of Dev Golf spent more than 3 minutes on 137 rules, one call for each rule, with rate limits. Some DOA schemes have about 2,000 rules (01:35:27 to 01:36:05). | Raise a Core request for a read of all rules of a scheme, with conditions, actions, and parameters, in one call. Check first whether R9 or another request covers it. |

## Labs release

| # | Feedback | Proposal |
|---|---|---|
| L.1 | Nic wants Microsoft Clarity at the labs release, for heat maps and use data (01:58:47). | Decided: copy the Frontend.Mono implementation (Nic, 2026-12-03). The local Mono checkout has no Clarity code in its files or its git history, so Nic must name where it is. Session recording captures the screen, so copy its masking settings too. |
| L.2 | A shorter, planned demo for the wider team before the labs release (01:58:02 to 01:58:47). | No change to the code. |

## The stop at 235 s

**Update of 2026-12-24:** the stop applies only to a call that does not stream. Every model call now streams (slice 11 Task 36). See [Model Results](../../model-results.md#streaming-removes-the-time-limit-2026-12-24). The text below is the analysis of 2026-12-03.

Assist sets no time limit on a model call. `src/worker/model.ts:355` and `:384` call `ai.run` with no abort signal. The UI sets no time limit on the act request.
`ai.run` throws after 235.0 to 235.3 s with an "unavailable" error. `errorKind` (`src/worker/model.ts:301-312`) maps that error to `unavailable`, and the UI shows "The model service did not answer".
The E3 runs measured the same limit on many calls (`docs/model-results.md`, lines 79, 347, and 389). So the limit comes from the Workers AI platform, after the binding. The exact layer is not known.
To find the layer, read the text of the error in Arden or in the Worker logs, and check the Workers AI limits for the model. The 2-minute limits in `src/ui/save-step.ts` apply to SchemeServe saves only.

## Out of scope

- The SchemeServe sign-in: the user name is the full email address, and a password reset email did not arrive. This is not Assist.
