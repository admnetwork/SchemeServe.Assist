---
type: Reference
title: "Spec: Change the answer of any question"
description: The submission review and the by-hand form list every question in play with its answer and its source. The person can change any answer, also one that a fact, a default, Clef, or a convention gave.
tags: [spec, slice-5, ingestion, review]
timestamp: 2026-12-31T00:00:00Z
---

# Spec: Change the answer of any question

Status: built, 2026-12-31, on the branch `feat/change-any-answer`. Nic has not tested it yet.

## The need

The model can map a fact to the wrong answer. The person could change a decision, but not a mapped fact or a scheme default.
A wrong Yes brings other questions into play. The person then had to answer questions that do not apply, or change the submission file.

## What the person sees

1. The group "All questions" lists each question in play by page, with its answer and where the answer came from. A search finds a question by its text, its name, or its answer.
2. "Change" opens the control of the question. A pick from a list saves at once. A typed answer saves with "Save".
3. "Remove the answer" empties the question. "Take back my answer" brings back the earlier answer: the fact, the case, the quote request, or the default.
4. A mapped fact has the link "Change the answer". It then shows the answer of the person beside the value of the fact.
5. A "Shown because" line has a link to each question that puts its question into play.

## Rules

- The answer of the person goes over each other answer in the body. The questions in play and `validate-all` then use it.
- A table with no row offers its first row, because a quote cannot hold a cell with no row. Core does not check that row ([R24](/docs/core-issues/r24-empty-table-lookup-column-fails.md)).
- The list leaves out headings, hidden questions, files, and figures that Core works out.
- A date takes a year of four digits only.
- The answers stay in React state. Assist stores nothing.
- Assist asks before a click closes a question with typed text that is not saved.
- "Remove the answer" also closes a decision on an optional question. A required question stays open.
- When the person changes the inception date question of a quote request, the request sends that date too.

## Limits

- "Remove the answer" on each cell of a table row leaves an empty row in the quote. "Take back my answer" removes a row that the person added.
- "Take back my answer" does not bring back a choice of Clef, a convention, or a derived value that the person accepted. The decision opens again.

## Where it is

- `src/domain/ingest/all-questions.ts`: the list, and the answers of the person in the draft.
- `src/jobs/submission/question-list.ts`: the words, the search, and the answer line.
- `src/ui/ingest/AllQuestions.tsx`: the view.

## Acceptance

- [x] A change of a mapped fact goes to `validate-all`, and the person can take it back.
- [x] A change of a gate takes its questions out of play.
- [x] The by-hand form has the same list.
- [ ] Nic changes "any loss in the last five years" to No on the Thatch submission, and the claims questions go.
