---
type: Guide
title: "Spec: Model Analysis"
description: Which model does which task in Assist, how Clef decision calls fit beside GLM 5.3 generative calls, the evaluation sets that measure each task, and the platform limits that shape slicing. Draft for Nic's review.
tags: [spec, model, clef, glm, evaluation]
timestamp: 2026-11-25T00:00:00Z
---

# Spec: Model Analysis

Status: approved by Nic, 2026-11-25.
Sources: [Rewrite Brief](../../rewrite-brief.md#model-limits), the Workers AI model pages read on 2026-11-25, and a read-only survey of `../ss-intent-assistant`.

- [Objective](#objective)
- [The two model roles](#the-two-model-roles)
- [Platform facts](#platform-facts)
- [Where each role is used](#where-each-role-is-used)
- [Rules for Clef calls](#rules-for-clef-calls)
- [Rules for GLM 5.3 calls](#rules-for-glm-53-calls)
- [Evaluation sets](#evaluation-sets)
- [How a run works](#how-a-run-works)
- [Success criteria](#success-criteria)
- [Open questions](#open-questions)

## Objective

Every model that the experiment measured was retired on 2026-11-20. Assist has no measured model.
This spec decides which model does which task, and how each task is measured, before slice 2 makes the first real model call.

Two results from the experiment are the ones to beat:

- The best build kept 42 of 76 questions, with a simulated Confirm (deepseek-v4-flash).
- No submission mapping reached an accepted proposal in 16 attempts.

Nic's direction: GLM 5.3 is the generative model. Use Clef effectively.

## The two model roles

| Role | Model | Gives | Use it for |
|---|---|---|---|
| Generative | GLM 5.3 | Text, or JSON that code validates | A change that code cannot work out: a question from words, a mapping of free text, a rating draft. |
| Decision | Clef, Clef-flash | A probability for each answer | A narrow judgement with a fixed set of answers: yes or no, one label of up to 255, a score of 2 to 10 levels. |

Code comes first. A model call is used only when code cannot do the task.
Between the two models, prefer Clef wherever the answer is one of a fixed set. A Clef answer is cheap and fast, and its probability tells Assist when to ask the person.

## Platform facts

Read from developers.cloudflare.com on 2026-11-25.

| Fact | GLM 5.3 | Clef | Clef-flash |
|---|---|---|---|
| Id | `@cf/zai-org/glm-5.3` | `@cf/cloudflare/clef` | `@cf/cloudflare/clef-flash` |
| Context | 1,048,576 tokens | 65,536 | 24,576 |
| Output | No maximum stated. `max_tokens` is deprecated. | Answers only | Answers only |
| Reasoning | `reasoning_effort`: `low`, `high`, `max`. Default `max`. Cannot be turned off. | Not applicable | Not applicable |
| Structured output | `response_format`, `tools`, `tool_choice`. The JSON Mode page does not list GLM. | Fixed answer schema | Fixed answer schema |
| Price per M tokens | $1.40 in, $0.26 cached in, $4.40 out | $0.24 in, output free | $0.038 in, output free |
| Median / p95 latency | Not stated | 209.3 / 238.6 ms | 38.8 / 122.4 ms |

Limits that apply to all three:

- 20 requests per minute for each paid model on the account. 50 with prepaid AI Gateway credits. All Workers on the account share it.
- No time limit is known for a call that streams. A call that did not stream stopped at about 235 seconds, so every GLM call streams. See [Model Results](../../model-results.md#streaming-removes-the-time-limit-2026-12-24).
- Clef cuts a `state` that is too long to fit its window, and it does not report the cut.

## Where each role is used

The slice order is from the brief. Rows marked "inferred" are this spec's proposal.

| Slice | Code | Clef | GLM 5.3 |
|---|---|---|---|
| 2 Scheme edit | Apply, diff, checks | Duplicate question: is the new question the same as one that exists? (inferred) | Propose the one change. |
| 3 Rules view and test | All of it, and every comparison | None | Map a typed request to one view action, phase 3. Added 2026-11-26 by Nic's direction. |
| 5 Ingestion and quotes | Extract text, find candidate questions, work out the questions in play, build the answers | Fact to option for a value that fits no option. Yes or No of an implicit gate. Attachment kind (stub #6). Is this fact relevant to this question? (inferred) | Extract facts with their quoted source, and their dispositions. |
| 7, 8, 10 Copies | All of it | None | None |
| 9 Read and compare | All of it | None | None |
| 11 Build from specification | Acturis import, coverage per unit | Duplicate question (stub #1). Not-built sections (stub #7). | Plan from titles, then one call per page. |
| 12 Gaps and rating | Checker, Core's convert route | None | Rating draft, with the checker's failures fed back. |
| 13 The rest | Buttons until then | Action routing, answer or new request (stub #4, #5) | Synthetic submissions |

The largest new use of Clef is option choice in slice 5.
A select question has a fixed list of options. Code finds the question. Clef picks the option with a probability.
The experiment sent this choice to the generative call, and no mapping was accepted. This spec proposes to measure Clef on it first.

Dropped from the experiment's stub, for the reasons it gives: plan config steps (#3), model choice by task (#8). A typed "yes" never confirms, so #9 needs no model.

## Rules for Clef calls

1. Code measures the `state` before each call. If it does not fit the window, code slices it or refuses. Code never sends a `state` that Clef would cut.
2. Each question type has a threshold. The evaluation sets each threshold. The experiment's 0.75 for routing was chosen, not measured.
3. Below the threshold, Assist asks the person with a Question card that shows the top answers. It never falls back to a default action. The experiment fell back to `change` on an error. Assist drops that fallback.
4. On a 429, 502, or 504, Assist shows a blocking issue. It does not guess.
5. Code reads each reply strictly. A missing, extra, or out-of-schema answer is an error, as in `ss-intent-assistant/src/decision.ts:9-12`.
6. Clef by default. Use Clef-flash only where the evaluation shows equal accuracy on that task.
7. An option choice gets one value with its quote, or one gate with its evidence, the option list of its question, and the question text. The state of a misfit holds the fact value and the quote of its fact as evidence. The state of a gate holds the evidence from the submission. Code takes each quote from a fact whose quote the submission proves, never from model text. The quote goes to the Worker for one request, as the submission does, and is not stored. The state never holds other case data or client data. Added 2026-11-27 for slice 5 Task 9. Nic added the quote of a misfit on 2026-11-27 (T9e), after a labs test: one cell answered two questions, and Clef could not tell from the value alone which number belonged to the question.

## Rules for GLM 5.3 calls

1. Send no `max_completion_tokens`. Leave `reasoning_effort` at its default `max`, unless the evaluation shows that another effort gives the same quality in less time or at a lower cost. A call that streams has no known time limit, so time alone does not make a unit too large. The exception is `extract-facts` and `map-submission`: they run at `high` (Nic, 2026-11-27, T9d). In E3 at `max`, 7 of 24 units already sliced small timed out at about 235 s. At `high`, E3 found 301 of 322 destinations with no timeout, with p95 114 s (`docs/model-results.md`).
2. Validate every reply with code. A reply that fails validation never shows as ready.
3. Measure three output methods on each task: `tools` with `tool_choice: required`, `response_format`, and plain JSON that code parses. Keep the method with the highest valid rate.
4. Use cached input for the fixed part of a prompt. Put that part first.
5. Pace the calls under the shared limit of 20 per minute. A sliced job shows its progress per unit while it waits.

## Evaluation sets

Build each set before the slice that uses the task. Each set has fixed inputs, an expected result, and a scorer that measures coverage.

| Set | Before slice | Inputs | Score |
|---|---|---|---|
| E1 One change | 2 | 30 requests, each for one change on a fixture question set | Valid proposal rate, correct target, correct after value, duplicate check accuracy |
| E2 Option choice | Not built | Typed and submission values, each with its select question and the correct option | Clef accuracy, accuracy at each threshold, share that is asked, wrong answers above the threshold |
| E3 Submission mapping | 5 | Synthetic submissions written from the real ones and from the `inputs/` fakes, for the schemes on dev | Accepted proposals, facts mapped, facts with a correct quote, quote check passed, expected clarifications. A separate score for Clef's option choice at each threshold. |
| E5 Rules request | 3 | Typed requests from the underwriters, each with the expected view action on a fixture scheme context | Valid request rate, correct kind, correct ids and fields, wrong action rate |
| E4 Build | 11 | The 76-question specification of the experiment's Task 17 | Questions found, same type, exact, of 76. Risk groups of 8. Triggers of 20. |

Scorer rules:

- Measure by coverage, not by difference count. An empty build scored best on difference count in the experiment.
- The E3 scorer compares the mapped field and value. It does not need the exact quote span or the exact wording of a question. Those two needs gave false omissions in the experiment (`ss-intent-assistant/docs/submission-mapping-results.md:136-150`).
- Each run records the model id, the output method, the prompt hash, the duration of each call, tokens in and out, cost, and each 429.

E1 is in the slice 1 plan and gates slice 2. Nic decided on 2026-11-27 that E3 alone gates slice 5, and E2 is not built. The Clef score of E3 shows whether Clef closes the mapping gap. See [Slice 5](slice-5-ingestion-and-quotes.md).

## How a run works

1. The runner is a script in `ss-assist-app/eval/`. It calls the same adapter code that the Worker uses.
2. Nic runs it with `wrangler dev --remote`, so the AI binding is real. An agent session holds no credential and does not run it, unless Nic approves a run. On 2026-11-26 Nic approved the first E1 run from an agent session. It ran in the sandpit account, with the keychain token passed only to the wrangler child and never printed.
3. The script writes each result to `inputs/eval-runs/<date>/`. Git ignores that folder.
4. The agent reads the results and writes the summary in `docs/model-results.md`, with no case or client data.
5. Unit tests of the runner and the scorers use the fake AI binding and run offline.

## Success criteria

1. E1 and E3 exist, with scorers that have offline tests. Changed from E2 on 2026-11-27.
2. A GLM 5.3 run of E1 records valid rate, accuracy, duration per call, and cost.
3. A Clef run of E3 records option-choice accuracy at each threshold, and the threshold for slice 5. Changed from E2 on 2026-11-27.
4. A Clef-flash run of E3 shows whether Clef-flash is good enough for option choice.
5. `docs/model-results.md` records each run, and the choice per task with its evidence.
6. The adapter rules above are in the model adapter of slice 0 or in the first slice that calls each model.

## Decisions

Nic's answers on 2026-11-25:

1. **Fixtures.** An agent writes a synthetic question set from the shape of the exports in `inputs/`: page, question, and option kinds and counts. No name, label, or value comes from an export.
2. **Rate limit.** 20 requests per minute is enough for now. The adapter paces calls, and each run records every 429. Check the limit again before slice 11.
3. **Gates and order.** E1 goes into the slice 1 plan and gates slice 2. E2 gets its own small plan and gates slice 5. Changed on 2026-11-27: E3 gates slice 5, and E2 is not built.
4. **Fallback.** Below the threshold, Assist asks the person. On an error, Assist shows a blocking issue. Assist never picks a default action.

## Open questions

None.
