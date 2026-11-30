---
type: Reference
title: Learning From Users
description: The ways Assist can learn from what people do, so that mapping, Clef and the model get stronger; for Nic to prioritise. Draft of 2026-11-30.
tags: [idea, ingestion, learning, clef, conventions]
timestamp: 2026-11-30T00:00:00Z
---

# Learning From Users

Status: draft for Nic to prioritise (2026-11-30). Nic asked for "a high level list now of all the ways Assist can learn from users", with two aims: catch up with Heron quickly, and record data that makes Clef and the model (GLM) stronger.

## The constraint to decide first

The rules of this repo say: do not persist case or client data; job state holds ids and scheme configuration only. Most learning below needs a record of what a person did. Each item says what it must keep:

- **Config only**: scheme configuration (question names, option values, conditions). No case or client data. Allowed today.
- **Counts**: numbers per scheme, question and option. No text of a submission, no case id. Allowed today if the counts are not tied to a case.
- **Case data**: submission text, fact quotes, client values, case ids. Not allowed today. It needs a decision by Nic and the data owners (a store, a retention period, a legal basis, and who can read it), or synthetic copies made from it.

## The list

| # | What Assist learns | From which action | What it keeps | Makes stronger | Effort |
|---|---|---|---|---|---|
| 1 | **Scheme conventions** (Heron's pattern): a value for a question that the submission does not answer, prefilled like a Clef choice and accepted by the person | an Administrator adds a row; the first set comes from Heron's answers on past cases | config only, in a data lookup on the scheme | catch-up with Heron | small |
| 2 | **Suggested conventions**: when people pick the same option for a question with no fact N times, Assist suggests a convention row | the person's pick on a Required decision with no fact | counts | conventions (1) | small |
| 3 | **Clef threshold per question**: the share of Clef choices that people accept or change, per scheme and question, to set the 80% threshold per question | accept or change of a Clef choice | counts | Clef | small |
| 4 | **Clef label hints**: a synonym list per option ("Tenanted" means Public House) from the person's corrections, sent to Clef as option descriptions | a person changes a misfit or Clef choice | config only (option label and the synonym the person confirms) | Clef | medium |
| 5 | **Map rules from repeated corrections**: when people change the same mapped value the same way (for example ERN exempt), a report proposes a rule or a convention | the person changes a mapped value | counts of (question, from-value, to-value), values only for choice questions | GLM prompt (rules), conventions | medium |
| 6 | **"Not needed" facts per scheme**: facts that people mark not needed on a scheme become a scheme list that Assist resolves by itself | Mark as not needed | config only (fact label pattern per scheme) | fewer open facts | small |
| 7 | **Missed mappings**: a fact that a person maps by hand to a question (comment, or a pick with the fact shown) is a mapping the model missed | the person's comment or pick | case data (the fact text) unless only the label and question are kept | GLM prompt, E3 cases | medium |
| 8 | **E3 cases from real runs**: a run that a person finished becomes a synthetic E3 case (labels and values replaced) | Confirm | case data before the synthetic copy is made | GLM and Clef measured; regressions caught | medium |
| 9 | **Layouts that fail**: pages that go to the vision model, and why (box own line, column shift, form field) | each drop | counts and the reason code; no page text | PDF transcript (code) | small |
| 10 | **Unit failures**: platform error codes and retry outcomes | each run | counts and codes | model calls (reliability) | small, partly done (Task 9o) |
| 11 | **Training or fine-tuning data** for Clef or GLM: pairs of (fact, question, the person's final value) | Confirm | case data | Clef and GLM directly | large; needs the data decision |
| 12 | **Heron comparison as a score**: for each Heron case, Assist's values against the final case answers, per question | an ss-query pull that Nic approves | case data in `inputs/` only, never committed | a measure of the catch-up | small, manual today |

## Proposed order

1. **Now (catch up with Heron):** 1 (conventions in a scheme lookup, first set from the Heron pull), 3 (Clef threshold per question), 9 and 10 (counts only).
2. **Next:** 2, 6, 5 (suggestions and reports from counts), 4 (Clef hints).
3. **After the data decision:** 7, 8, 11.

## What "record" means for items 2, 3, 5, 9, 10

A small event record per action, kept without case or client data: environment, scheme id, question name, event kind (accepted, changed, marked, refused page), option value for choice questions only, the Clef score band, the reason code. Where it lives (Worker KV, a SchemeServe table, or the logs) is an open decision.
