---
type: Guide
title: "Spec: Slice 19, V1 matches its designs, with the logic split from the view"
description: Match each panel of the current UI to its accepted design, one panel at a time. Before each match, move the logic of the panel out of its view, so that a second UI can use it. The recorded test loop gives the list of differences.
tags: [spec, slice-19, design, ui, refactor, v1, v2]
timestamp: 2026-12-30T00:00:00Z
---

# Spec: Slice 19, V1 matches its designs, with the logic split from the view

Status: approved by Nic, 2026-12-30. The tasks are in [the plan](slice-19-v1-design-match-plan.md).
Depends on: the handoff in `design/handoff/assist-main-screen/`, and the test checklist on the Favro card Sch-9288.

- [Objective](#objective)
- [Decisions](#decisions)
- [The loop for each panel](#the-loop-for-each-panel)
- [The split](#the-split)
- [The match](#the-match)
- [Panels and order](#panels-and-order)
- [Project and module structure](#project-and-module-structure)
- [Commands and code style](#commands-and-code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

On 2026-12-30, Nic recorded an export and an import of a real scheme. The jobs worked, but the panels are far from the accepted designs.
Nic also wants a second UI, V2, beside the current UI, V1. A person can switch between them.

This slice has two results:

1. Each V1 panel with an accepted design matches that design, or a listed difference that Nic chose.
2. The logic of each panel is apart from its view. V2 can then use the same logic with another view.

The users are the SchemeServe staff who build and check schemes. The first users are the in-house underwriters.

## Decisions

| Decision | From |
|---|---|
| V1 stays. V2 is a second UI with a switch. This slice writes no V2 view. | Nic, 2026-12-30 |
| V1 matches its designs before the V2 build starts. | Nic, 2026-12-30 |
| The split of a panel comes just before its design match, so each panel changes once. | Nic, 2026-12-30 |
| The input is the recorded test loop over the parts of the checklist on Sch-9288. | Nic, 2026-12-30 |
| The first V2 job is the build of a scheme from a specification. It gets its own spec after the split of the V1 build panels. | Nic, 2026-12-30 |
| V1 needs no long-panel design round. The brief `design/PROMPT-long-panels.md` goes to the V2 build. | Nic, 2026-12-30 |
| The V2 build can start after step 4, because the logic of the build is then ready. | Nic, 2026-12-30 |
| Finished tasks collect on the branch `feat/slice-19`. They go to `main` when Nic is not in a test. | Nic, 2026-12-30 |
| A click must not drop work in progress without a question. This rule applies to each panel, in V1 and V2. | Nic, 2026-12-30 |

## The loop for each panel

1. Nic records the checklist part for the panel.
2. The agent lists each difference between the recording, the current panel, and the artboard.
3. Nic marks each difference: fix it, keep it, or leave it for V2.
4. The agent splits the logic from the view, with no visible change.
5. The agent matches the view to the artboard, and makes pictures of both side by side.
6. Nic looks at the panel once in the UI. Then the task is complete.

Nic can record a later part while the agent works on an earlier panel.

A recording also shows problems that no artboard solves. One example from the import: the person did not find the two open choices among 329 mappings. Such a problem goes on the same list. Nic decides if V1 fixes it, or if it waits for V2.

## The split

Much of the logic is already in hooks, such as `useExport`, `useMapping`, and `useIngest`. Two places still mix logic and view:

- `src/ui/LoopWorkspace.tsx` has 1,948 lines. It connects every job to the V1 layout, and decides when each action is off.
- Some panels hold job state themselves. `ImportPanel.tsx` and `BuildPanel.tsx` have the most, after the note editor.

After the split of a panel:

- **One job hook** gives the state of the job and its actions. It holds each choice that changes the result, such as the kinds of an export.
- **The view** gets that state and those actions. It makes no API call and starts no model call. It holds only view state, such as an open list or a search text.
- **The rules for "off"** are in one module. It says which action is off and why. V1 and V2 read the same answer.
- **The words** of a result, a failure, or a reason stay with the job. The labels of the layout stay with the view.

A split changes no behavior. The existing tests of the panel pass with no change to what they check.

### The hooks of the build

This note is the input for the V2 spec. Each file is in `src/jobs/build/`. A second UI uses these hooks and gives only layout and labels. `build-from-spec.test.tsx` shows the full path with no view.

| Hook or file | What it gives |
|---|---|
| `useBuild` | The state of the panel: the file, a refused file, the pages of the read, the reference scheme, and the name of the scheme. It also gives the choices of a workbook, the question before work is lost, and the actions for each of them. It holds `useSpecBuild` as `spec`. |
| `useSpecBuild` | The build from a specification: the plan, the build of each section, the corrections, and the suggested questions. It gives the work in progress, stop, go on, "Run again" for a section, and the options that the person adds. |
| `useSpecHandOver` | The reasons that block the import, the faults of the reference scheme, and the points to check. |
| `useSpecLists` | The pages with their counts and one state, the totals, and the one list of what the build does not cover. |
| `usePageFolds` | The pages that are open. The choice of the person wins, and no page opens by itself while a build runs. |
| `useSpecContext` | The specification for Context: its sections, their states, and the section with its text open. |
| `spec-outcome.ts` | The one state of the build, the state of each page, and the number of open points. The status, the title, the strip, and the pages read it, so they agree. |
| `spec-checks.ts` | What Assist did not check in the compare, by section. `useSpecFaults` and the number of open points use the same lists. |
| `spec-compared.ts` | The pages that the person compared with the specification, the points that each answer closes, and when a change removes the answer. |
| `spec-open-facts.ts` | The points of the plan, the suggestions, the rules, the rates, and the documents that are open and block nothing. |
| `useSpecFaults` | The open faults after the corrections, the matches that are not certain, and the parts that code cannot check. |
| `spec-progress.ts` | The counts: sections built, failed, not run, and left out, parts lost from a reply, and questions on a page. |
| `useLongCall` | The longest model call after 2 minutes, and the action that makes only this call again. |
| `useRatingRead`, `useSpecRatings` | The read of the rates, its problems, the prices, and the choice to go on without ratings. |
| `useRuleMatch` | The match of the rules to the questions, with stop and "Run again". |
| `useDocumentsReview` | The documents and the endorsements of the specification, with the edits and the decisions of the person. |
| `useHandOver` | The hand over to the import, the download of the zip, and the summary. It writes nothing to SchemeServe. |
| `useCompare` | The compare of a finished scheme with the build, or with the export of the new scheme. |
| `useActurisBuild`, `useBuildJob` | The build from an Acturis workbook, and the usage record of the build. |
| `useEndorsementReview`, `useEndorsementLoad`, `useEndorsementWrite` | The edits of an endorsement file, the reason that `Confirm` is off, the read of the target scheme, and the write after `Confirm`. |
| `build-words.ts`, `endorsement-load-words.ts` | The words of a refusal, a failure, or a result. |

Some logic is still in `src/ui/build/`:

- `useRulesReview.ts`, `rules-review-list.ts`, `rules-review-groups.ts`, and `repeat-question.ts` hold the review of the rules.
- `SpecRules.tsx` holds the hooks that put the rules, the rates, and the documents in the build for the hand over.
- `SpecCorrection.tsx`, `SpecPlan.tsx`, and `SpecSectionNotes.tsx` make the sentences of the corrections and of the plan. V2 needs the same sentences, so its spec must decide where they go.

V2 needs the first two before it can build a scheme with rules. The import takes the bundle from the action `onImport`.

### The hooks of the workspace

This note is the input for the V2 spec too. Each file is in `src/jobs/workspace/`. These hooks connect the jobs of the page. `LoopWorkspace.tsx` has the layout, the words, and which view shows. `workspace-job.test.tsx` shows the path with no view: open a scheme, make a change, and select `Confirm`.

A second UI calls the hooks in the order of `LoopWorkspace.tsx`. The effects of a later hook use the state of an earlier hook.

| Hook or file | What it gives |
|---|---|
| `useSchemeWork` | The scheme edit, the rules, the compare, the write that did not finish, and the step runner of `Confirm`. |
| `useCaseWork`, `useCaseRequests`, `useCaseOfScheme` | The open case, the rule test, the status change, the requests in words, and the close of a case when another scheme opens. |
| `open-case-by-id.ts` | The open of a case and then of its scheme. |
| `useSubmissionWork`, `submission-edits.ts`, `get-quote.ts` | The submission, the quote write, the edits of the submission, and "Get quote" after a Publish. |
| `useBuildWork`, `useTransfers`, `useEndorsements` | The build, the export and the import, and the endorsement load, with the time when each one goes. |
| `useRunState`, `page-off.ts` | The facts of this moment for `src/jobs/off.ts`, and the answers for the controls of the page. |
| `useLeaveDoor`, `leave-to.ts`, `leave-actions.ts` | The one question before a click drops work, what each control closes, and what it does after the answer. |
| `useUnsentInput`, `work-now.ts` | The work that the person did not finish. |
| `panel-openers.ts`, `useFinding`, `find-reads.ts` | What the button of each panel does, the state of the search, and what the find panel read. |
| `confirm-edit.ts`, `confirm-status.ts`, `continue-write.ts` | The `Confirm` of a scheme edit and of a status change, what a finished write reads again, and the end of a write that stopped. |
| `useNotesScheme`, `useRulesControl`, `useTopBar` | The scheme for the notes, the Rules control of a source card, and the History and the product name of the top bar. |

These connections are still in `src/ui/`, because their panels have no split:

| File | What stays there, and why |
|---|---|
| `chat/usePageChat.ts`, `chat/page-blocks.ts`, `chat/known-now.ts` | The connection of the chat with the jobs, and the reasons that block the chat. Task 21 moves the reasons to `src/jobs/off.ts`. |
| `voice/usePageVoice.ts` | The two microphones, and the reasons that block them. This is also part of Task 21. |
| `notes/useNotes.ts`, `notes/NotesFilePanel.tsx`, `notes/useNoteWarnings.ts` | The notes and their warnings. |
| `synthetic/useAnswerSets.ts` | The made-up answer sets, their check, and the test of the ingestion. |
| `useComposerSender.ts`, `useHeadingFocus.ts` | Where the message box sends a text, and the focus on the heading of the panel in view. |

## The match

A panel matches when these agree with its artboard:

- The order of the parts, and the parts that are present.
- The cards, buttons, icons, badges, colors, and text sizes.
- The spacing between and in the parts.
- The labels, unless a later decision changed them.
- The light and the dark theme, and the narrow width when an artboard shows it.

The match is not exact to the pixel. The artboards have sample data, and real data has other lengths.

Each difference has one row in `design/DIFFERENCES.md`: the panel, the artboard, the difference, the decision, and the date. `design/README.md` has the older list. Its rows move to the new file.

## Panels and order

| Step | Panels | Checklist parts | Artboards |
|---|---|---|---|
| 1 | The shared frame and parts | 4 (recorded) | `Main`, `B02` |
| 2 | Export and import | 4 (recorded) | `E01` to `E19b` |
| 3 | Submission and quote | 2, 14 | `S01` to `S15b`, `A06`, `A07` |
| 4 | Build from a specification | 1, 11, 13 | `A03`, `A04` |
| 5 | Rules, cases, and scheme edit | New parts, 16 to 18 | `R01` to `R10b`, `C01` to `C11b`, `A02`, `A05`, `A09` to `A13a` |
| 6 | Chat, notes, product specification, tables, made-up submissions, and personal data | 3, 5 to 10, 12, 15 | None that covers the full panel |

- **Step 4** is smaller than the others. Much of the build came after `A03` and `A04`, and V2 replaces its look first. So V1 gets the split, and only the fixes that Nic marks.
- **Step 6** uses the shared parts of step 1. It needs no new design.

## Project and module structure

| Path in `ss-assist-app/` | Content |
|---|---|
| `src/jobs/<job>/` | The hooks and the step logic of one job. No JSX, no CSS, and no import from `src/ui/`. |
| `src/jobs/off.ts` | Which action is off, and why. |
| `src/ui/` | The V1 views, as today. |
| `scripts/designs.mjs` | Makes the side-by-side pictures. |
| `test/designs/` | The synthetic states of the panels for the pictures. |

`src/domain/`, `src/client/`, and `src/worker/` do not change.
A hook moves to `src/jobs/` only in the split task of its panel. This keeps each change small.

## Commands and code style

Run each command from `ss-assist-app/` with Node 22.

```bash
pnpm designs E03 E10      # new: pictures of these artboards beside the V1 panel
pnpm test:changed         # the tests of a task
pnpm typecheck            # in the queue
pnpm gate                 # once for each commit of main
```

Styles use the tokens of `tokens.css`. A view adds no color or size of its own when a token exists.

## Testing strategy

- **Split:** the existing panel tests pass with the same checks. New tests run the job hook with no view.
- **Limits of the modules:** one test fails when a file in `src/jobs/` imports from `src/ui/`, or when a split view imports a client call. The test holds a list of the panels that are not split yet. The list gets shorter with each split.
- **Match:** a person compares the pictures. No test compares pixels.
- **Speed:** a tick or a choice in a large job shows in less than 50 ms of script. The export was at 271 ms before the fix of 2026-12-30.
- **Data:** tests and pictures use synthetic data only. Tests run offline.

## Boundaries

**Always**

- Keep every V1 job working on `main` after each task.
- Put the split and the match in separate commits, so that a fault is easy to find.

**Ask Nic first**

- A change to what a job writes, or to its `Confirm` button.
- A new screen, or a part that no artboard has.
- A fix that only V2 needs.

**Never**

- Start a V2 view, a switch, or a feature flag in this slice.
- Put a frame, a name, or a text of a recording in the repo.
- Remove a function because the artboard does not show it. List it as a difference.

## Success criteria

1. Each panel of steps 1 to 3 and step 5 matches its artboards, or has a row in `design/DIFFERENCES.md`.
2. Each job of steps 2 to 5 runs from its hook in a test, with no V1 view.
3. `LoopWorkspace.tsx` contains layout only.
4. Nic completes the recorded loop again, and no open difference has the mark "fix it".

## Risks

| Risk | Action |
|---|---|
| A split breaks a job without a visible sign. | No behavior changes in a split. The panel tests and the e2e tests run before each merge. |
| An artboard is older than the function. | List each such part. Nic decides before the match starts. |
| The accepted design keeps a problem of the recording. | Put the problem on the list. Nic chooses V1 or V2. |
| A merge reloads the page while Nic tests. | Ask before a merge when Nic runs a job. |
| Other slices change the same panels. | Do one panel at a time, and merge each task when it is complete. |

## Open questions

None. The two questions of the draft are now in [Decisions](#decisions).
