---
type: Standard
title: Model Quality
description: How Assist proves the quality of a model task. An expert approves an answer key, code scores each run against it, and corrections become new cases.
tags: [standards, validation, testing]
timestamp: 2026-12-24T00:00:00Z
---

# Model Quality

- [The intent](#the-intent)
- [The method](#the-method)
- [What to measure](#what-to-measure)
- [Each area](#each-area)
- [Data rules](#data-rules)

## The intent

Nic set this intent on 2026-12-24. It applies to specification builds, data ingestion, and the chat.

- An evaluation must do two things. It shows that a build is not worse than before, and it proves high quality. A low limit that only catches a worse result is not sufficient.
- The people who know the subject define high quality. Ben knows his schemes. Nic knows the submissions, and can compare his manual runs with the automatic runs of Heron.
- So we can test for quality. We use the results of the tests to improve the model runs.

## The method

1. **An expert approves an answer key.** An agent can draft it. The key is a draft until the expert corrects and approves it. Record the name of the expert and the date.
2. **The key comes from the source.** It lists what the specification, the submission, or the scheme says. It gives the accepted alternatives. Do not use one finished example as the key, because a correct result can have other words or names.
3. **Code scores each run.** Give each measure its own score. Do not hide a weak measure in an average.
4. **The worst of three runs must pass.** The results of a model change between runs. The expert sets the pass marks before the runs that decide the gate.
5. **An expert corrects real work.** Count the corrections. Each correction becomes a new case, with the data rules below.
6. **Find the cause before you change a prompt.** A low score can come from the key, the scorer, or the prompt. It can also come from a function that Assist does not have.

## What to measure

| Measure | Question |
|---|---|
| Complete | Is each item of the key in the result? |
| Correct | Does each item have the correct value, type, options, and condition? |
| Nothing invented | Does the result hold an item that the source does not support? |
| Nothing dropped silently | Does each item that is not in the result have a reason? |
| Corrections | How many changes does the expert make before the result is usable? |

## Each area

| Area | Set | The key | State on 2026-12-24 |
|---|---|---|---|
| Specification builds | E4 | The numbered requirements of the specification. Nic or Ben approves it. | Slice 11 Tasks 30, 31, and 23. |
| Data ingestion | E3 | The facts of each submission. For a real submission, the manual run of Nic is the key. Assist and Heron each get a score against it. Heron is a comparison, not the key. | E3 has a key for nine synthetic submissions. No task for real submissions exists yet. |
| Chat, explain a scheme | E7 | The facts that a good explanation must contain, and the statements that are wrong. Ben writes or corrects them for a scheme that he knows well. | Slice 13 Task 18. The made-up scheme has a draft key (`eval/e7/explain-key.json`). The key for the scheme of Ben does not exist yet. Most other E7 checks are signs, such as a name in the reply. |
| Chat, change a scheme | E1 and E7 | The exact result of each change request. | E1 through the chat gives the score (`pnpm eval:e1 --path chat`). A question to the person is right only when the case has `goodReply`. |
| Personal data in a document | `pnpm eval:personal` | Each personal value in four made-up documents. An agent drafted it. | No person approved the key yet, and no pass marks exist yet. Slice 13 Task 42. |
| Suggestions from a long list | `pnpm eval:options` | The right options for each value in two made-up lists, and the values with no right option. An agent drafted it. | [Five runs of 2026-12-25](model-results.md#suggestions-from-a-long-list-slice-13-task-49-2026-12-25). No person approved the key yet, and no pass marks exist yet. Slice 13 Task 49. |
| Summary of a scheme | `pnpm eval:summary` | None. The run gives the refused sentences with the reason and the kind of the decision word, and the share of the sentences with a warning. A person marks each warning as right or false. The run also gives the rules that the model left out, and the share of the rules in "Other rules". A person reads the texts. | Four runs of the normal scheme and one of the large scheme on 2026-12-27 (`model-results.md`). No person gave pass marks. Slice 13 Task 33. |
| Round trip of the build version | `pnpm eval:round-trip` | The made-up scheme itself (`test/round-trip-scheme.ts`). The report gives the questions found, lost, and changed. | Five runs on the real model found each question of one made-up scheme (42 to 45 questions). Two of the five runs lost 1 trigger that the file has: the condition of a table on a question of another section. No pass marks yet. Slice 13 Task 35. |

E4 gave the reason for method step 2. It compared the build with one finished scheme. In run 5 it counted questions as missing that Assist had built with the exact words of the specification. See [Model Results](model-results.md#e4-run-5-the-schemeserve-rules-2026-12-24).

## Data rules

The rules of `CLAUDE.md` do not change.

- A real submission, a case, or an export stays in `inputs/`. So does a key that holds its values. Do not commit them.
- A committed case is synthetic, or it has every identifying feature removed.
- An agent reads Heron case data only after Nic approves the run.
