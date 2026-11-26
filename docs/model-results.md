---
type: Reference
title: Model Results
description: The measured results of each evaluation set run, with the model, the output method, the measures, the duration, and the choice for each task. No case or client data.
tags: [model, evaluation, glm, results]
timestamp: 2026-11-26T00:00:00Z
---

# Model Results

- [How to read this page](#how-to-read-this-page)
- [E1, one change: 2026-11-26](#e1-one-change-2026-11-26)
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

## Choices

| Task | Choice | Evidence |
|---|---|---|
| Slice 2, propose one change | GLM 5.3 with `response_format` and `strict: true`. | 30/30 on every measure, the lowest p95, and the platform enforces the schema. `json` is the fallback, with the same score. |
| Do not use | `tools` with GLM 5.3, strict on or off. | Strict off sends nested values as text. Strict on hangs to the time limit. |

E1 gates slice 2. On this run, GLM 5.3 passes the gate with the chosen method.
