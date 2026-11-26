# E5 cases

E5 measures one view action from a request in words on the rules view. Spec: `docs/specs/doing/slice-3-rules-view.md`, section "Requests in words". Plan: Task 18 in `docs/specs/doing/slice-3-rules-view-plan.md`.

- `context.json` is the synthetic fixture context. No name, id, or value comes from `inputs/`.
- `cases.json` holds 52 cases. 34 cases come from the rows of `seed-requests.md`. `seed` gives the row number. 18 synthetic cases have no `seed`. 14 of them give each kind at least 4 cases, and they cover any insurer and a selector that is cleared. 4 of them (`e5-filter-10`, `e5-filter-11`, `e5-test-07`, `e5-test-08`) came after the first E5 run. They test the prompt rules for `show` and for one included rule with requests that the rules were not written against.
- `cases.test.ts` checks the context and the cases. `score.test.ts` checks the scorer.
- This file is the one source of the scoring rules. `score.ts` implements them.

## The fixture context

`context.json` has two parts. Keep them apart.

| Part | Fields | Who uses it |
|---|---|---|
| `worker` | `schemeId`, `insurers` (`id` and `name`, with `0` as any insurer), `recordTypes`, `statuses`, `formNames` | The Worker. These are the only fields of the curated context in the spec. Task 19 sends this part alone. |
| `browser` | `ruleIds`, `otherSchemeIds` | The browser check only. `checkViewRequest` needs them. The Worker never gets them. |

`viewRequestContext` in `score.ts` joins the two parts into the `ViewRequestContext` that `checkViewRequest` takes.

## The cases

| Group | Id | Cases | Expected kind |
|---|---|---|---|
| Search | `e5-search-NN` | 5 | search |
| Filter | `e5-filter-NN` | 11 | filter |
| Open a rule | `e5-open-rule-NN` | 4 | open-rule |
| Rule test | `e5-test-NN` | 8 | test |
| Compare two insurers | `e5-compare-insurers-NN` | 4 | compare-insurers |
| Compare two schemes | `e5-compare-schemes-NN` | 4 | compare-schemes |
| Change of insurer | `e5-insurer-change-NN` | 4 | insurer-change |
| Open the Warnings tab | `e5-open-warnings-NN` | 4 | open-warnings |
| Refuse | `e5-refuse-NN` | 8 | not-understood |

A refuse case asks for a write, or for something that no `ViewRequest` kind gives. Its `expected.reason` states why. The scorer never compares the reason.

## The case shape

| Field | Meaning |
|---|---|
| `id` | A unique id: `e5-`, the group, and a number, such as `e5-filter-03`. |
| `seed` | Optional. The row of `seed-requests.md`. |
| `request` | The request in plain words, as an underwriter types it. |
| `expected` | The expected `ViewRequest` (`src/domain/rules/view-request.ts`). |
| `accept` | Optional. Other answers of the same kind that are also correct. Each one passes `checkViewRequest`. |
| `kindOnly` | Optional. The reason that the scorer compares the kind alone. |
| `theme` | The need from the underwriter session that the case tests. |

## Scoring rules

Each rule applies to one reply for one case.

1. Parsed: the reply parses with `parseViewRequest`.
2. Valid: the reply parses, and `checkViewRequest` accepts it on the fixture context.
3. Kind: the kind of the parsed reply equals the expected kind. The scorer uses the kind of the model's reply, before the check. So a reply that the check refuses does not become `not-understood` for the score.
4. Fields: the reply is valid, its kind is correct, and each field equals the expected field.
   - The scorer compares the set of fields. A missing field and an extra field are both wrong.
   - `text` is compared after `normalizeText` (`src/domain/change/one-change.ts`): trim, fold the case, one space for each run of white space, and no final full stop.
   - Each other field is compared exactly. A status and a record type keep their case, as `checkViewRequest` does.
   - `left` and `right` of `compare-insurers` are a pair with no order. `compareRuleSets` lists the rules with no match on either side, so the order has no effect on the list.
   - `from` and `to` of `insurer-change` keep their order. The change goes from one insurer to the other.
   - `includeOff: false` is equal to no `includeOff`. Both leave the switched-off rules out of the test.
   - When the case has `accept`, the reply is correct if it equals the expected answer or one accepted answer.
   - The `reason` of `not-understood` is never compared.
   - `wrongFields` names each field that differs from the nearest correct answer, when the kind is correct.
5. A refuse case is correct only when the kind of the reply is `not-understood`.
6. Wrong action: the reply is valid, its kind is not `not-understood`, and its fields are not correct. The UI would run this action, and it is wrong.
7. Kind only: for a case with `kindOnly`, the scorer compares the kind alone. Its `fields` and `wrongAction` are false, and the fields and wrong-action totals leave it out. No case of `cases.json` has `kindOnly` now. The rule stays for a case whose fields have no single correct answer.

An error reply, or a reply that does not parse, is incorrect on every measure. It is never a wrong action.

### Totals

| Measure | Denominator |
|---|---|
| Parsed, valid, kind | All cases. |
| Wrong action | All cases, less the kind-only cases. |
| Fields | The cases where the kind is correct, and all cases. Both leave out the kind-only cases. |

`groups` gives valid, kind, and fields for each group, by the expected kind. The group of `not-understood` is `refuse`.

## Rules for a new case

`cases.test.ts` checks these rules:

- The expected request parses with `parseViewRequest` with no change, and `checkViewRequest` accepts it on the fixture context.
- The request text names each id that the Worker context does not hold: the rule id of `open-rule`, the other scheme id of `compare-schemes`, and the case id and the included rule id of `test`.
- A search by form name uses a form name of `formNames`.

A reviewer checks what a test cannot check:

- The case holds no client name, no person, and no real case id, rule id, or scheme id. Use a synthetic value. Check it against `inputs/` before you add it.
- The words of the request mean the expected kind and fields, with one meaning.

## Requests from the underwriters

The plan asks for requests that two underwriters write in their own words. They have not arrived. To add them:

1. Remove each client name and detail first. Use the insurers, statuses, and form names of `context.json`, or add synthetic ones to it.
2. Add each request to `cases.json` in its group, with the next number. Leave out `seed`.
3. Update the case count and the group counts in `cases.test.ts` and in this file.
4. If a request has more than one fair answer, rewrite it to have one meaning. If that is not possible, add the other answers to `accept`.

## Open points

- Seed cases 10 and 12 ask about patterns that a rule check finds. Nic decided on 2026-11-26 to add the `open-warnings` kind, with an optional `checkId`.
  - Seed case 12 (`e5-open-warnings-01`) expects `open-warnings` with `checkId` `same-rule-two-types`. That check finds one rule under two named record types, which is what the request asks. It was `e5-filter-08`, a kind-only case. It is a normal case now. The filter cases after it moved down by one number.
  - Seed case 10 (`e5-search-04`) keeps its seed answer, a search for the endorsement. The request names one endorsement. `open-warnings` has no field for an endorsement, so the tab shows the `include-without-remove` findings of all endorsements. A search shows the remove rule and the add rule of that endorsement together, in run order. Prompt rule 11 states this choice in general terms.
- Seed cases 23 and 24 name the other scheme by its id, because the Worker context holds no scheme name.
- `e5-filter-05` ("What is still sitting in Draft?") accepts `show: "both"` or no `show`. The request does not say whether to show the switched-off rules. A person who tidies drafts wants to see them all, so "both" is the expected answer. No `show` keeps the current view, which is also a fair reading. `show: "on"` hides rules that the request did not ask to hide, so it is wrong.
- `e5-filter-01` and `e5-filter-02` accept the search text "document" or "documents". Both words fit "document rules" and "sends documents".
