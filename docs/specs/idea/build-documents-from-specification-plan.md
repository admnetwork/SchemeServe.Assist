---
type: Guide
title: "Plan: Build the documents of a scheme from a specification"
description: Draft plan. Eight tasks for the Statement of Fact and the Policy Schedule, from a token test on dev to the import and the test by Nic.
tags: [plan, build, specification, documents, templates]
timestamp: 2026-12-31T00:00:00Z
---

# Plan: Build the documents of a scheme from a specification

Status: draft. The manager started Tasks 1 to 3 on 2026-12-30, and Tasks 4 and 5 on 2026-12-31. Nic did not approve the spec or this plan yet. Spec: [Build the documents of a scheme](build-documents-from-specification.md).
The plan has no `cardLabel`, because the work has no slice number.

- [Phase 1: The tokens and the first document](#phase-1-the-tokens-and-the-first-document)
- [Phase 2: The schedule and the specification](#phase-2-the-schedule-and-the-specification)
- [Phase 3: Review and hand over](#phase-3-review-and-hand-over)

## Phase 1: The tokens and the first document

### Task 1: Test the tokens on dev

The files are in `inputs/documents-token-test/` of the primary checkout. Git ignores them. `README.md` there has the steps for Nic.

- [x] One file has each token form, with its expected result beside it.
- [x] The wrong ids are in a second file, and the wrong formula is in a third. A wrong formula stops the whole document, so it would hide the result of the wrong ids.
- [ ] Nic saves the PDFs of a quote and of an adjustment.
- [ ] The results are in the token table of the spec, and `tokens.ts` agrees with them.

**Dependencies:** none. **Size:** S.

### Task 2: The layout, the file, and its check

`layout.ts` holds the words and names of a document. `write.ts` makes the QSD file from it, and `check.ts` reads the file again. All are in `src/domain/build/documents/`.

- [x] Only `tokens.ts` holds token syntax.
- [x] Text with `[`, `]`, or `##` prints as it is, and never becomes a token.
- [x] The check refuses an unknown name, a column outside its block, and a form that does not fit the type.
- [x] The check refuses an open block, and a formula that Assist does not write.
- [x] A notice with no wording prints the mark "Wording needed".

**Dependencies:** none. **Size:** M.

### Task 3: The Statement of Fact

`statement-of-fact.ts` makes the layout from the question set. It calls no model.

- [x] Each page has a section, and each property has a block.
- [x] Each question and each column is in the document or in the list of the parts left out, one time. Each left-out part has a reason.
- [x] The file of a correct build of the test specification has no fault in the check.
- [ ] A PDF from dev shows the same (Nic, with `4-statement-of-fact.qsd` of Task 1).

Notes for the later tasks:

- The heading of a page shows also when each of its rows is empty. No token form for this is proved.
- SchemeServe prints each column of a table that is not excluded, also a column that never shows.
- The statement of reliance has only its subject until a person gives the wording. Task 6 asks for it.

**Dependencies:** Task 2. **Size:** M.

### Checkpoint 1

- [ ] Nic looks at the PDFs of Task 1.

## Phase 2: The schedule and the specification

### Task 4: The Policy Schedule

`policy-schedule.ts` makes the layout from the question set and from the things that the specification names. It calls no model.

- [x] The document has the 10 sections of section 11, or a reason for each one that it does not have.
- [x] The standard excesses are the table of the specification.
- [x] The endorsements of the policy print one time, and those of a property print in its block.
- [x] On an adjustment, a line says if the figures are for the whole policy or for the change.
- [ ] The result of Task 1 agrees with that line. If it is wrong, change `PREMIUM_BASIS` in `policy-schedule.ts` only.

Notes for the later tasks:

- `isOff` on a section or a row is the switch of the person. The referral notes and the commission are off by default.
- The limits, the special excesses, and each notice have only a subject until a person gives the wording. Task 6 asks for it.
- A property table with no key column has no block of endorsements, because SchemeServe prints nothing there.

**Dependencies:** Task 2, and the premium result of Task 1. **Size:** M.

### Task 5: The items that the specification asks for

`requested.ts` reads the items, matches them by their words, and gives each one a state.

- [x] Each item of sections 9 to 11 for these two documents has a state, as the spec says. The counts add up.
- [x] Code matches the items by their words. A match by some words only has the mark "not certain", and the review must show it.
- [x] A text that code cannot use has an item too. A test compares the words of several made-up specifications with their items.
- [x] No model call (decision 6 of the spec). The person picks the question in the review. Look at this again when a second specification has many items with no match.

The test is the saved build of the test specification. The two documents have 63 items:

| State | Items |
|---|---|
| Built, and the match is certain | 34 |
| Built, and the person must check the match | 15 |
| Needs a decision | 10 |
| Not built | 4 |

Of the 10, three have no match. The other seven need the wording of a person.

Limits of the match in code:

- Code finds the sections by the name of the document in the title. A specification with other titles gives no items. The review lists each other text that names a document.
- "Not built" with the reason "rules" stays for the two rows on when SchemeServe makes a document. Task 7 changes them.

**Dependencies:** Tasks 3 and 4. **Size:** M.

## Phase 3: Review and hand over

### Task 6: The review

`review.ts` applies the choices of the person to the two layouts. `DocumentsReview.tsx` shows them. No page of the app has the view yet.

- [x] The person sees a preview of each document with two made-up properties and the mark "Made-up answers".
- [x] The person can change the name, a heading, a label, and a notice, and can leave out a row or a document.
- [x] The person can add a question to each section of the schedule, also to an empty one.
- [x] Each item that needs a decision has its action: pick a question, write the text, or leave it out. A match that is not certain shows, and the person can change it.
- [x] A test compares the text of the preview with the text of the file.
- [x] A click that drops the changes asks first.

The join, after slice 18 changes the build panel:

1. The view that holds the build calls `useDocumentsReview({ set, sections, report })`. The choices then stay when the person opens another step.
2. The panel shows `<DocumentsReview review={state} />` before the hand-over step.
3. The panel gives the count of `report` to `InProgress.documents` in `src/jobs/leave.ts`. The question before a leave then names the changes.
4. Task 7 takes each document with `isOut` false from `state.review.documents`, and writes it with `writeDocument`.

Limits:

- The choices are only on the page. A reload drops them.
- The person cannot change the heading of a property block or the amount of a standard excess.
- "Leave out" on a matched item adds nothing, and the rows that Assist chose stay. The person switches a row off in the parts.

**Dependencies:** Tasks 3 and 4. **Size:** M.

### Task 7: The bundle and the rules

- [ ] The built bundle has both templates and their rules. A bundle with no document stays the same as today.
- [ ] Each rule sends no email, and names its template exactly.
- [ ] The import proposal names each notice with no wording before `Confirm`.

**Dependencies:** Task 6, and slice 18 Task 9. **Size:** M.

### Task 8: The test on dev and the docs

- [ ] Nic checks the success criteria of the spec on dev.
- [ ] The docs and [the brief](../../rewrite-brief.md) agree with the result.

**Dependencies:** Task 7. **Size:** S.
