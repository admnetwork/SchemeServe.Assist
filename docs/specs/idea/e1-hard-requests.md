---
type: Guide
title: "Spec stub: E1 with harder requests"
description: A stub for an evaluation set of harder one-change requests, in the words that underwriters use. It lets Assist measure accuracy where E1 is saturated.
tags: [spec, idea, model, evaluation]
timestamp: 2026-11-26T00:00:00Z
---

# Spec stub: E1 with harder requests

Status: idea. Nic asked for this on 2026-11-26, after the second E1 run. Not planned yet.
Sources: [Model Results](../../model-results.md#e1-with-the-slice-2-operations-2026-11-26), [Model Analysis](../doing/model-analysis.md#evaluation-sets).

## Why

E1 is saturated. Three output methods score 48 of 48, so E1 shows that GLM 5.3 handles each kind of change, but it cannot measure accuracy.
Nic expects harder requests soon, from the underwriters who will use Assist (Ben for DOA schemes, James for Bespoke schemes).

## What a harder set may hold

These are candidates. The plan for this set chooses from them.

- Requests in an underwriter's own words, with scheme terms and short forms, not the names in the set.
- Requests that name a question by its text or its meaning, where two questions have similar text.
- Near-duplicates that are not duplicates, and duplicates in other words.
- Requests that need a value that the request does not give, where the right answer is a question to the person, not a guess.
- Requests that mix two changes, where the right answer is to say that Assist takes one change at a time.
- Larger question sets, closer to the size of a real scheme.
- Lookup requests where the shortlist holds several close names, or misses the right lookup.

## Candidate: move a column to a single page

Status: not built. Slice 2a Phase A adds this request to the stub. That phase does not build the move.
Sources: [Feedback from James, item 2.3](james-feedback-2026-12-03.md), [Slice 2a, Phase A item 4](../doing/slice-2a-feedback-from-user.md#phase-a-coverage-and-multi-page-columns).

James asked to move a column of a multi-page question to a single page, as a question. His example is a business interruption (BI) limit. It becomes one limit for the whole policy.
James believes that the editor cannot do this today. Assist cannot do it either.

What a case for this request needs:

- The columns in the model context, from slice 2a, so that the model can name the column.
- A remove of the column and an add of a question on the page, as one list of changes in order. Assist has no operation that removes a column yet.
- A check of each trigger and rule that names the column. The move changes the name `<question>_<column>` to the form name of the new question.

## Open questions

1. Can Nic, Ben, or James give real requests from their work, written as synthetic examples with no client data?
2. Does the scorer need a new outcome for "asked the person" and "refused a two-change request"?
3. Which slice needs this set first: slice 2 in use on dev, or slice 11, the build from a specification?
