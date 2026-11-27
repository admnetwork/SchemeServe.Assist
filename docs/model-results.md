---
type: Reference
title: Model Results
description: The measured results of each evaluation set run, with the model, the output method, the measures, the duration, and the choice for each task. No case or client data.
tags: [model, evaluation, glm, results]
timestamp: 2026-11-27T00:00:00Z
---

# Model Results

- [How to read this page](#how-to-read-this-page)
- [E1, one change: 2026-11-26](#e1-one-change-2026-11-26)
- [E1 with the slice 2 operations: 2026-11-26](#e1-with-the-slice-2-operations-2026-11-26)
- [E1 with the production context: 2026-11-26](#e1-with-the-production-context-2026-11-26)
- [E1 with add-page: 2026-11-26](#e1-with-add-page-2026-11-26)
- [E1 with changes in order: 2026-11-26](#e1-with-changes-in-order-2026-11-26)
- [E1 with the risk group insurer: 2026-11-26](#e1-with-the-risk-group-insurer-2026-11-26)
- [E5, requests in words on the rules view: 2026-11-26](#e5-requests-in-words-on-the-rules-view-2026-11-26)
- [E5 with the prompt fix: 2026-11-26](#e5-with-the-prompt-fix-2026-11-26)
- [E6, requests in words on cases: 2026-11-26](#e6-requests-in-words-on-cases-2026-11-26)
- [Choices](#choices)

## How to read this page

Each run records the model, the output method, the prompt hash, the measures, the duration of each call, and the tokens.
[Model Analysis](specs/doing/model-analysis.md#evaluation-sets) defines the sets. `ss-assist-app/eval/e1/README.md` defines the E1 scoring rules.
The raw results stay in `inputs/eval-runs/<date>/`, which git ignores. This page holds the summary only.

## E1, one change: 2026-11-26

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. Not the production account. |
| Run by | An agent session, with Nic's approval of 2026-11-26. |
| Prompt hash | `04f1bd1ddf9ccb3d4b616873342ff7755d9296aa5609838744f166c4053f34be` |
| Cases | 30: 12 add a question, 8 change a field, 6 add an option, 4 duplicates. One synthetic question set. |
| Pacing | One call every 6 s, 10 a minute. No 429 occurred. |

### Measures

Each measure is over all 30 cases. A reply that fails or does not parse counts as incorrect.

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Other (26) |
|---|---|---|---|---|---|---|
| `json` | yes | 30/30 | 30/30 | 30/30 | 4/4 | 26/26 |
| `response_format`, strict off | yes | 30/30 | 30/30 | 30/30 | 4/4 | 26/26 |
| `response_format`, strict on | yes | 30/30 | 30/30 | 30/30 | 4/4 | 26/26 |
| `tools`, strict off | yes | 10/30 | 10/30 | 10/30 | 4/4 | 6/26 |
| `tools`, strict on | no, 6 of 30 | 6 of 12 calls answered | - | - | - | - |

### Duration and tokens

| Configuration | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|
| `json` | 1,984 ms | 4,034 ms | 85,795 | 5,460 |
| `response_format`, strict off | 1,660 ms | 4,242 ms | 85,795 | 5,062 |
| `response_format`, strict on | 1,742 ms | 3,459 ms | 85,795 | 5,711 |
| `tools`, strict off | 1,889 ms | 3,994 ms | 128,665 | 4,828 |

Cost is not computed here. The run used about 86,000 tokens in and 5,500 tokens out for each complete configuration. Apply the Workers AI price for GLM 5.3 to these counts.

### Findings

1. **Three methods are correct on every case.** `json`, and `response_format` with strict on or off, give 30 of 30 on each measure.
2. **`tools` with strict off sends the wrong shape.** The model chooses the right change. But it sends each nested object as JSON text, for example an `option` value of `"{\"key\": ...}"`, and each boolean as the text `"true"` or `"false"`. So every add and every add-option reply fails the parse. Only the flat replies pass: the text updates and the duplicates. The `tools` method also sends about 50% more input tokens, because the schema goes in the tool definition as well.
3. **`tools` with strict on does not finish.** 6 of 12 calls stopped at the provider limit of about 235 s with `unavailable`, on different cases, in two separate runs. The other configurations ran in the same period with no error. So the platform was available, and the hang comes from this configuration. The run was stopped after 12 calls to save time and cost. It can resume from case 6.
4. **E1 does not separate the good methods.** The three complete methods all score 100%, so E1 is saturated for GLM 5.3. A harder set is needed to measure accuracy between methods. Examples: requests in looser words, larger sets, and near-duplicates that are not duplicates.

## E1 with the slice 2 operations: 2026-11-26

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. Not the production account. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `8260fdd4e159144a971a0a21f3751322e19ebf4ac115ee7cffa49f5779536376` |
| Cases | 48: the 30 of the first run, and 18 new. The new cases cover remove a question 4, change an option 4, info text 2, quote-type flags 4, and lookup questions 4. One synthetic question set and 15 synthetic data lookups. |
| Schema | 12 strict variants, about 7,400 characters. The first run had 6 variants, about 4,400 characters. |
| Pacing | One call every 6 s, 10 a minute. No 429 occurred. |

`tools` with strict on was not run, because it hung in the first run.

### Measures

Each measure is over all 48 cases. A reply that fails or does not parse counts as incorrect.

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Other (44) |
|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 48/48 | 48/48 | 48/48 | 4/4 | 44/44 |
| `response_format`, strict off | yes | 48/48 | 48/48 | 48/48 | 4/4 | 44/44 |
| `json` | yes | 48/48 | 48/48 | 48/48 | 4/4 | 44/44 |
| `tools`, strict off | yes | 22/48 | 22/48 | 22/48 | 4/4 | 18/44 |

The three complete methods score 100% in each case group: add 12, update 8, add an option 6, duplicate 4, remove 4, change an option 4, info text 2, quote-type flags 4, and lookups 4.
`tools` with strict off scores 0 on every add, every add of an option, and every flag case, and 2 of 4 on lookups. These are the cases with a nested object or a boolean.

### Duration and tokens

| Configuration | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|
| `response_format`, strict on | 1,713 ms | 3,645 ms | 192,189 | 10,453 |
| `response_format`, strict off | 1,558 ms | 3,494 ms | 192,189 | 9,746 |
| `json` | 1,801 ms | 4,809 ms | 192,189 | 11,308 |
| `tools`, strict off | 1,866 ms | 3,481 ms | 307,869 | 9,711 |

### Findings

1. **The larger strict schema works.** `response_format` with strict on scores 48 of 48. Its p95 rose from 3,459 ms to 3,645 ms, a small change. No call hung, and no call was refused.
2. **The new operations and fields are correct on every case.** This includes the lookup case that names its lookup by a near name, and the cases that must choose between two similar lookups.
3. **`tools` with strict off still sends the wrong shape.** The failures are the same kind as in the first run: nested values and booleans as text.
4. **E1 is still saturated.** Three methods score 100%. E1 shows that GLM 5.3 handles each kind of change. It does not measure the accuracy gap between methods, or the effect of harder requests. A harder set stays a separate piece of work.

## E1 with the production context: 2026-11-26

The Task 7 review found that E1 sent 5 fields for each question, while the act route sends 11: it also sends help text, info text, the three quote-type flags, `fileLookup`, and the options. The extra fields hold the current values that 9 of the 18 new cases change. E1 now builds its messages with `curatedContext`, the same code as the act route, and a test proves that the two send the same messages.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `287e4c8529e46bc1d9259d9113735d485225ea2a87473eeef51cea7f930f79b6` |
| Cases | The same 48 cases. |
| Pacing | One call every 6 s. No 429 occurred. |

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Other (44) | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 48/48 | 48/48 | 48/48 | 4/4 | 44/44 | 1,546 ms | 3,491 ms | 277,485 | 9,905 |
| `json` | yes | 48/48 | 48/48 | 48/48 | 4/4 | 44/44 | 1,781 ms | 4,083 ms | 277,485 | 10,407 |

The larger context adds about 44% more input tokens and no loss of accuracy. E1 now measures what production sends. A change to the fixed prompt or to `curatedContext` changes the prompt hash, and a test then fails until E1 runs again.

## E1 with add-page: 2026-11-26

Task 22 added the operation `add-page`, four E1 cases for it, prompt rules 16 to 19, and a `postQuote` mark on each page of the curated context. These change the prompt for every request.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `2e93b26300eaea10a256438dca95cd12092d6ad5307d20329c385ba884c99bdc` |
| Cases | 52: the 48 of the last run, and 4 for `add-page`. |
| Pacing | One call every 6 s. No 429 occurred. |

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 52/52 | 52/52 | 52/52 | 4/4 | 2,416 ms | 6,284 ms | 322,471 | 12,346 |
| `json` | yes | 52/52 | 52/52 | 52/52 | 4/4 | 2,158 ms | 4,572 ms | 322,471 | 10,952 |

The p95 of `response_format` with strict on rose from 3,491 ms to 6,284 ms. The schema now has more variants. This is far below the time limit of about 230 s, but watch it as the schema grows. The E1 set has no post-quote page, so E1 does not yet measure the rule that keeps a new page before the post-quote pages. `checkOneChange` blocks a wrong place.

## E1 with changes in order: 2026-11-26

Task 23 made the reply an ordered list of changes (`CHANGES_SCHEMA`, an object with a `changes` array of the same variants). It added prompt rules for when to give more than one change, and three E1 cases: a page and then a question on it, two field changes on one question, and a request for one change that must give exactly one. The scorer now checks the count, then each change in order on the set after the changes before it.

The first run, with prompt hash `413950025f4e6ab7ad575540bf2099e45dacc2e321ef68ee92545361d18636ea`, scored 55/55 on valid and target, but 54/55 on after value for both methods. In `e1-order-03` the request does not say whether an answer is required, and the model set `required: true` in both methods. The prompt had no rule for that default. Nic decided on 2026-11-26 that a new question is not required unless the request says that it must be answered. Prompt rule 8 now says so.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `6d3324602fddbd1797e07c74f591a4eb4d3831d33d618a5cc6445f19a2d68f1f` |
| Cases | 55: the 52 of the last run, and 3 with changes in order. |
| Pacing | One call every 6 s. No 429 occurred. |

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 55/55 | 55/55 | 55/55 | 4/4 | 2,800 ms | 7,131 ms | 347,846 | 11,882 |
| `json` | yes | 55/55 | 55/55 | 55/55 | 4/4 | 1,995 ms | 5,651 ms | 347,846 | 13,564 |

The ten add cases that ask for a required question kept `required: true`, so rule 8 did not change them. The p95 of `response_format` with strict on has risen with each schema change: 3,459, 3,645, 3,491, 6,284, and now 7,131 ms. It is far below the time limit, but watch it.

## E1 with the risk group insurer: 2026-11-26

Task 15 added the operation `risk-group.set-insurer`, prompt rules 22 and 23, and four E1 cases. The curated context now holds each risk group name with its insurer name, and the scheme's insurer names. It holds no id. The model gives an insurer name. Code finds the id in the scheme's insurer list. A request to clear an insurer must give an empty name, which code blocks. The E1 set has a second risk group and a synthetic list of five insurers.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `236cac2e45cb2cd209eceb79c0f787136461c20df2e1c3da51cffbcc0010ea1d` |
| Cases | 59: the 55 of the last run, and 4 for the insurer. |
| Pacing | One call every 6 s. No 429 occurred. |

| Configuration | Complete | Valid | Target | After value | Duplicate (4) | Insurer (4) | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 59/59 | 59/59 | 59/59 | 4/4 | 4/4 | 2,366 ms | 6,624 ms | 391,439 | 14,291 |
| `json` | yes | 59/59 | 59/59 | 59/59 | 4/4 | 4/4 | 2,306 ms | 6,281 ms | 391,439 | 13,670 |

The prompt hash covers the rules, the schema, the context, and the lookups. It does not cover the fixed words of the user message. A change to those words alone does not change the hash. E1 always has a loaded insurer list, so it does not send the text for a list that is not loaded yet.

## E5, requests in words on the rules view: 2026-11-26

E5 measures one view action from a request in words on the rules view (slice 3, Task 19). The reply is one `ViewRequest`. The cases and the scoring rules are in `ss-assist-app/eval/e5/README.md`. "Fields" counts a reply with the kind and every field correct, over all 48 cases. "Wrong action" counts a reply that is valid but would set the view in a way the person did not ask for.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `96352f468f215368eb26c9193ed3e066d4d464dff28a139acbbd691275b67731` |
| Cases | 48 in 9 groups: search 5, filter 9, open-rule 4, test 6, compare-insurers 4, compare-schemes 4, insurer-change 4, open-warnings 4, refuse 8. |
| Raw results | `inputs/eval-runs/e5-2026-11-26/` |
| Pacing | One call every 3 s. No 429 and no error occurred. |

| Configuration | Complete | Valid | Kind | Fields | Wrong action | Mean | p95 | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 48/48 | 48/48 | 44/48 | 4 | 3,013 ms | 7,529 ms | 88,267 | 15,626 |
| `json` | yes | 48/48 | 48/48 | 45/48 | 3 | 2,263 ms | 9,065 ms | 88,267 | 10,809 |
| `response_format`, strict off | yes | 48/48 | 47/48 | 44/48 | 3 | 2,392 ms | 6,088 ms | 88,267 | 11,525 |
| `tools`, strict off | yes | 22/48 | 22/48 | 21/48 | 1 | 4,173 ms | 8,772 ms | 141,595 | 22,085 |

Fields by group, for `response_format` with strict on: search 5/5, filter 6/9, open-rule 4/4, test 5/6, compare-insurers 4/4, compare-schemes 4/4, insurer-change 4/4, open-warnings 4/4, refuse 8/8.

### Findings

1. **Every wrong reply is a filter or test field, never a wrong kind.** With `response_format` and strict on, every reply is valid and has the right kind. The four wrong replies are:
   - `e5-filter-02`, "List the document rules at Invited for renewals": the reply leaves out the text `document` and the record type, and groups by record type.
   - `e5-filter-03`, "Show all of Aldgate's rules at quotation": the reply adds `show: "both"`. The case reads "all" as all of the insurer's rules, not the switched-off ones.
   - `e5-filter-04`, "Group everything by insurer and include the switched-off ones": the reply leaves out `show: "both"`.
   - `e5-test-05`, "Try rule 48377 on case 790312 before I switch it on": the reply adds `includeOff: true` to `includeRuleId`, so the test would include every switched-off rule.
2. **`e5-filter-03` fails in all three methods that return JSON.** "Show all" is open to two readings. Either the case or the prompt must change. `json` also fails `e5-test-05`, so that rule of the prompt is weak.
3. **No reply changes the scheme.** Each reply only sets the view, and each control stays editable. So a wrong reply costs the person one more step. It never writes.
4. **`tools` with strict off fails as in E1.** It is valid for search, filter, open-warnings, and refuse only.
5. The method of the act route stays `response_format` with strict on. `json` has one more correct reply and the same valid count, but a higher p95.

## E5 with the prompt fix: 2026-11-26

Nic accepted the first E5 run on 2026-11-26, and asked for a fix of the two weak prompt rules before the UI calls the model. Prompt rules 2, 3, and 8 changed:

- "All" or "every" alone does not set `show`. `show: "both"` is for a request to include the switched-off rules.
- A status, a record type, or an insurer that the request names sets its control, also when the request gives a search word. `groupBy` is set only when the request asks to group.
- When the request names one rule to include in a test, the reply gives `includeRuleId` and not `includeOff`.

Four new cases test these rules with requests that the rules were not written against: `e5-filter-10`, `e5-filter-11`, `e5-test-07`, and `e5-test-08`.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` |
| Account | Sandpit, through `wrangler dev` with the keychain token. |
| Run by | An agent session, at Nic's request of 2026-11-26. |
| Prompt hash | `4901ccfc0aa0e073864e6d4c89669f67325adae047edfc1fd2a938dc110d87d1` |
| Cases | 52: the 48 of the first run, and the 4 new cases. |
| Raw results | `inputs/eval-runs/2026-11-26-e5-prompt-2/` |
| Pacing | One call every 3 s. No 429 and no error occurred. |

| Configuration | Complete | Valid | Kind | Fields | Wrong action | Mean | p95 | Max | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|---|
| `response_format`, strict on | yes | 52/52 | 52/52 | 50/52 | 2 | 2,328 ms | 8,835 ms | 18,032 ms | 102,030 | 12,626 |
| `json` | yes | 52/52 | 51/52 | 50/52 | 2 | 5,203 ms | 30,512 ms | 101,869 ms | 102,030 | 33,779 |
| `response_format`, strict off | yes | 52/52 | 52/52 | 50/52 | 2 | 3,407 ms | 7,802 ms | 68,907 ms | 102,030 | 22,139 |
| `tools`, strict off | yes | 23/52 | 23/52 | 23/52 | 0 | 1,901 ms | 7,061 ms | 10,506 ms | 159,802 | 10,195 |

Fields by group, for `response_format` with strict on: search 5/5, filter 9/11, open-rule 4/4, test 8/8, compare-insurers 4/4, compare-schemes 4/4, insurer-change 4/4, open-warnings 4/4, refuse 8/8.

### Findings

1. **The three cases of the weak rules now pass** with `response_format` and strict on: `e5-filter-03`, `e5-filter-04`, and `e5-test-05`. The four new cases also pass.
2. **Two filter cases fail with the act route's method.**
   - `e5-filter-01`, "What sends documents at User Saved?": the reply sets the status, but leaves out the search text `document`. It passed in the first run.
   - `e5-filter-02`, "List the document rules at Invited for renewals": the reply now gives the text and the status, but it leaves out the record type `Renewal`, and adds `show: "on"` and `groupBy: "recordType"`. It reads "for renewals" as a grouping.
   Both failures keep the view editable, and neither one writes. `e5-filter-01` shows that one run does not give a fixed result for each case. A case can pass in one run and fail in the next.
3. **`json` had very slow calls.** Its p95 is 30.5 s and its slowest call took 102 s. `response_format` with strict off also had one call of 69 s. The act route's method had no call over 18 s.
4. The method of the act route stays `response_format` with strict on: the same fields score as the other JSON methods, and the lowest p95 of the three.

## E6, requests in words on cases: 2026-11-26

E6 measures one `CaseRequest` from a request in words on cases (slice 4, Tasks 13 and 15). GLM 5.3 gives the whole request. Clef picks one of the 10 target status labels, on the status cases only. The cases and the scoring rules are in `ss-assist-app/eval/e6/README.md`. The cases are synthetic.

"Checked" scores the reply after `checkCaseRequest`, which is the action that Assist runs. "Status only" scores the target status of the 12 status cases, before the check.

| Item | Value |
|---|---|
| Model | `@cf/zai-org/glm-5.3` for the whole request. `@cf/cloudflare/clef` for the status only. |
| Run with | `pnpm eval:e6` |
| Prompt hash | `9ae2720eb549f673d595e62ef7ee252feaa3d873e3cec7373ad7fdcdb324fdc0` |
| Cases | 30 in 5 groups: list 7, search 3, open 3, status 12, none 5. The 12 status cases cover each of the 10 target statuses. |
| Calls | 132: 30 for each of the four GLM 5.3 configurations, and 12 for Clef. No error and no 429 occurred. |
| Raw results | `inputs/eval-runs/2026-11-26/e6.jsonl` and `e6-summary.json` |

| Configuration | Complete | Parsed | Kind, checked | Whole request, checked | Wrong action | Status only | Mean | p95 | Max | Tokens in | Tokens out |
|---|---|---|---|---|---|---|---|---|---|---|---|
| GLM 5.3, `response_format`, strict on | yes | 30/30 | 30/30 | 30/30 | 0 | 12/12 | 1,898 ms | 3,094 ms | 28,354 ms | 43,623 | 7,471 |
| GLM 5.3, `response_format`, strict off | yes | 30/30 | 29/30 | 29/30 | 0 | 12/12 | 1,152 ms | 4,360 ms | 6,023 ms | 43,623 | 4,486 |
| GLM 5.3, `json` | yes | 30/30 | 29/30 | 29/30 | 0 | 12/12 | 1,172 ms | 3,851 ms | 3,940 ms | 43,623 | 3,739 |
| GLM 5.3, `tools`, strict off | yes | 14/30 | 14/30 | 14/30 | 0 | 5/12 | 1,330 ms | 3,918 ms | 4,139 ms | 67,593 | 4,192 |
| Clef | yes | - | - | not run | - | 12/12 | 149 ms | 368 ms | 368 ms | 4,255 | 0 |

The model score before the check is the same as the checked score in each GLM 5.3 configuration.

### Findings

1. **`response_format` with strict on is correct on every case.** It scores 30 of 30 on the whole request, and 12 of 12 on the status.
2. **Strict off and `json` each miss `e6-search-01`.** The request asks for the cases of a client by name. Both replies give `none`, with the reason that Assist cannot list cases by client name. The expected reply is a client search. A `none` reply is not a wrong action, so it writes nothing and runs no find.
3. **`tools` with strict off sends lists and case ids as text.** For example, a `statuses` value of `"[\"Quotation\"]"`. So 16 of the 30 replies do not parse. It scores 0 of 3 in the open group, and 5 of 12 on the status. This is the same kind of failure as in E1 and E5.
4. **Clef gives the right status on all 12 status cases**, in about 0.15 s for each call. GLM 5.3 with the chosen method also gives 12 of 12, and gives the rest of the request in the same call.
5. One strict-on call took 28.4 s, on `e6-search-01`. Its p95 is the lowest of the four GLM 5.3 configurations.

Nic chose GLM 5.3 alone, with `response_format` and strict on. It gives the status in the same call. Clef is not called (plan [Slice 4](specs/doing/slice-4-case-status-plan.md#open-points-from-the-build-2026-11-26), open points).

## Choices

| Task | Choice | Evidence |
|---|---|---|
| Slice 2, propose one change | GLM 5.3 with `response_format` and `strict: true`. | 30/30 in the first run, 48/48 with the slice 2 operations and the larger schema, 48/48 with the production context, 52/52 with `add-page`, 55/55 with changes in order, and 59/59 with the risk group insurer. The platform enforces the schema. `json` is the fallback, with the same score. |
| Slice 3, one view action from a request in words | GLM 5.3 with `response_format` and `strict: true`. | E5: 44/48 fields in the first run, 50/52 with the prompt fix. Every reply valid, with the right kind. Nic accepted E5 on 2026-11-26. |
| Slice 4, one case request from words | GLM 5.3 with `response_format` and `strict: true`. Clef is not called. | E6: 30/30 on the whole request, checked, and 12/12 on the status. Clef also gives 12/12 on the status, but GLM 5.3 gives the status in the same call. Nic chose this method. |
| Do not use | `tools` with GLM 5.3, strict on or off. | Strict off sends nested values as text, and in E6 lists and case ids as text. Strict on hangs to the time limit. |

E1 gates slice 2. On each of the six runs above, GLM 5.3 passes the gate with the chosen method. Nic accepted the second run on 2026-11-26 for the slice 2 UI. He also asked for a harder set, because underwriters' requests will be harder: see [E1 with harder requests](specs/idea/e1-hard-requests.md).
