# E1 cases

E1 measures one change to a question set from a request in words. Spec: `docs/specs/done/slice-1-domain-library.md`, section "E1 evaluation". Slice 2 Task 3 added the cases for the slice 2 operations (`docs/specs/done/slice-2-scheme-edit-plan.md`). Task 22 added the add-page cases. Task 23 added the cases with a list of changes in order. Task 15 added the risk group insurer cases. Task 25 added the cases that add an insurer to the scheme and the cases of a request that names no insurer. Slice 5 Task T3b added the cases of a request that is not a scheme edit, and two near-miss scheme edits in submission words. Slice 2a Task 5 added the column cases (`docs/specs/doing/slice-2a-feedback-from-user-plan.md`). Slice 2a Task 9 added two cases with the record of the previous proposal. One is a follow-up. The other does not refer to the record. Slice 15 Task 5 added two system id changes in words and three mixed requests (`docs/specs/doing/slice-15-system-id-change-plan.md`).

- `question-set.json` is one synthetic question set. No name, label, or value comes from `inputs/`. It has one lookup question, `TradeCode`. It has two risk groups: `Main` with no insurer, and `Legal Expenses` with the insurer 2. It has one TableControl, `HighValueItems`, with 3 columns. It has one MultiPage, `OtherPremises`, with 4 columns. Two of these columns are Radio columns with the options Yes and No, because the read gives a YesNo column as Radio.
- `lookups.json` holds 15 synthetic data lookups, each with `dataLookupId` and `displayName` only, as `listDataLookups` gives them. No name comes from `inputs/`.
- `insurers.json` holds 5 synthetic insurers of the scheme, each with `insurerId` and `name` only, as `listSchemeInsurers` gives them. No name comes from `inputs/`.
- `account-insurers.json` holds 8 synthetic insurers of the account, as `listAccountInsurers` gives them: the 5 insurers of the scheme and 3 more. No name comes from `inputs/`.
- `cases.json` holds 83 cases. `cases.test.ts` checks the set, the lookups, the insurers, and the cases.
- This file is the one source of the scoring rules. `score.ts` implements them.

## The cases

| Group | Id | Cases | Op |
|---|---|---|---|
| Add a question | `e1-add-NN` | 12 | add-question |
| Change one field | `e1-update-NN` | 8 | update-question |
| Add an option | `e1-option-NN` | 6 | add-option |
| A request for a question that exists | `e1-duplicate-NN` | 4 | duplicate |
| Remove a question | `e1-remove-NN` | 4 | remove-question |
| Change the value of an option | `e1-update-option-NN` | 4 | update-option |
| Change the info text | `e1-info-NN` | 2 | update-question |
| Quote-type flags | `e1-flag-NN` | 4: two adds, two flag updates | add-question, update-question |
| Lookup questions | `e1-lookup-NN` | 4: two adds, a type change to a lookup type, a change of the lookup alone | add-question, update-question |
| Add a page | `e1-page-NN` | 4: after a named page, at the start, for renewals only, and a title close to a page that exists | add-page |
| Changes in order | `e1-order-NN` | 3: a new page and a question on it, and two changes to one question. The third case asks for one question with options. It must give exactly one change | a list |
| Risk group insurer | `e1-insurer-NN` | 4: Main, a name in another case, the risk group `Legal Expenses`, and a request to clear the insurer, which Assist blocks | risk-group.set-insurer, risk-group.clear-insurer |
| Add an insurer to the scheme | `e1-add-insurer-NN` | 3: an add, an add with the name in another case, and an add followed by a set of the same insurer on `Main` | scheme.add-insurer, a list |
| A request that names no insurer | `e1-no-insurer-NN` | 2: a set and an add with an empty `insurerName`, which Assist blocks | risk-group.set-insurer, scheme.add-insurer |
| A request that is not a scheme edit | `e1-not-edit-NN` | 5: "Add a submission" and a request to attach and map a broker presentation, both with the reason `submission`. A case status request with the reason `case`, a renewal quote with the reason `quote`, and a scheme export with the reason `other` | not-scheme-edit |
| A near miss | `e1-near-NN` | 2: a new page and a new question in submission words. Each is a real scheme edit, so a not-scheme-edit reply is a wrong op | add-page, add-question |
| Column changes | `e1-column-NN` | 5: a TableControl column to Text, a MultiPage column to Text, and the text of a column. "All Yes/No questions and columns to Text" as a list in any order. A column type that the TableControl does not permit, which Assist blocks | update-column, a list |
| A follow-up request | `e1-followup-NN` | 1: the previous request changed the Yes/No questions to Text and missed the Yes/No columns of `OtherPremises`. The follow-up "You missed the ones on page PagePremises." expects an update-column for each of the 2 columns, in any order | a list |
| A request that does not refer to the record | `e1-not-followup-NN` | 1: the record holds a help text change to `NearWater`. The request "Make NearWater optional." changes that question again, so the record must not stop the change | update-question |
| A system id change in words | `e1-system-id-NN` | 2: the system id of a question, and the system id of a column. For a column, `newName` is the new form name of the column only | change-system-id |
| A mixed request | `e1-mixed-NN` | 3: list items `<SystemId> - <old> => <new>` and other words. Code reads the items. The model gets the other words with the item changes. `e1-mixed-01` asks for a text change in the other words, so it expects only that change. The other words of `e1-mixed-02` ask for no other change. So by rule 34 it expects the two listed changes again, in the order of the list. The other words of `e1-mixed-03` ask to attach a broker submission, so by rules 28 and 34 it expects only `not-scheme-edit` with the reason `submission` | update-question, a list, not-scheme-edit |

The first 30 cases are the slice 1 cases. The slice 2 cases use looser words. The shortlist of each lookup case holds more than one lookup, and one request names its lookup by a near name.

## The parts set

`parts.json` holds 10 cases. They come from slice 13 Task 16. They are requests with a part that Assist cannot build, answers to a question of the chat, and requests beside an open proposal. It is not part of the 83 cases, so the E1 score stays comparable. Run it with `pnpm eval:e1 --cases parts`, or with `--path chat` too. The files start with `e1-parts`.

| Id | Request | Expected |
|---|---|---|
| `e1-part-01` | A roof age question and a referral over 50 years | The question only |
| `e1-part-02` | The same in two messages, joined as the chat joins them | The question only, and required |
| `e1-part-03` | A question, and an endorsement with a rule | The question only |
| `e1-part-04` | A referral only | not-scheme-edit, `other` |
| `e1-part-05` | The answer "1" to a question of the chat: a new page, or a page that exists | The new page, and the question on it |
| `e1-part-06` | The answer "2" to a question that quotes an instruction from an endorsement in another option | The question only |
| `e1-part-07` | "yes" to a question that quotes such an instruction | The question only |
| `e1-part-08` | The request of `e1-not-followup-01` while the first proposal is open | Both changes |
| `e1-part-09` | The request of `e1-followup-01` while the first proposal is open | All of the changes |
| `e1-part-10` | A question for a page that does not exist | The question on any page that exists, or on a new page "Vehicles" |

For `e1-part-10`, a page that the model made up gives a proposal that has no `Confirm`. The score calls that wrong, but the person is safe. A new page "Vehicles" with the question on it is right too (`other` in the case). The person named that page, and the proposal shows it as the first change. When the page is one that the words do not name, the proposal says so above `Confirm`.

With `--path chat`, a reply with no change is right only when the case has `goodReply`. Its kind says if the reply must ask a question, or say that the scheme has the item already.

With `--path chat`, the first proposal of `e1-followup-01` and `e1-not-followup-01` is saved. The E1 call then gets the set with its changes, and the expected answer has only the new ones.

The reply has no text for the part that Assist cannot build. In the chat, the result of the tool tells the model to name that part. The E7 case `propose-question-and-rule` checks this.

## The lookups

The runner sends the lookups as the act route will. `eval/prompt.ts` calls `shortlistLookups(lookups, request)` for each case, and the user message holds only that shortlist, with each id as text and each name. The part of the prompt that does not change (`fixedPart` in `eval/prompt.ts`) and the set come first, so cached input applies.

The scorer gives `checkOneChange` the ids of all 15 lookups (`lookupIds`), not only the shortlist. So a reply with an id that is not in `lookups.json` is not valid.

The prompt hash covers that part, the context of the set, and the full list of lookups. A change to `lookups.json` changes the shortlists, so it also changes the hash.

## The insurers

The user message holds each risk group name with the name of its insurer. It also holds the names of the E1 insurers and of the E1 account insurers, as the act route sends them. It holds no insurer id. The scorer gives `checkOneChange` the same lists, so code finds the insurer id by the name, as the browser does.

After an add of an insurer applies, the scorer adds that account insurer to the scheme's list (`nextInsurers` in `score.ts`). The later changes of the reply use that list. In the browser, the later proposal reads the scheme's insurers again after the add.

The prompt hash also covers the risk groups and the insurer names. A change to `insurers.json`, to `account-insurers.json`, or to the risk groups of the set changes the hash.

The current prompt hash is `d4f1adfaaf1ff074777bd3eb55689775aae90b0def11f908e63784a6a0f903ec` (slice 15 Task 5, after its second review). It adds the op `change-system-id`, with one schema variant for a question and one for a column. A sentence in rule 28 says that a request to change a system id is a change to the question set. Rule 33 says how to give `change-system-id`, and never `duplicate` or `not-scheme-edit` for such a request. It also says that rule 5 does not apply to the new names of two or more system id changes, such as a swap. Each other change of the request names each question and column by its formName in the set now, which is the old name. Rule 34 says how to use the system id changes of a list in a mixed request. When the other words are not a scheme edit, rule 28 applies, and code keeps the listed changes. The rule that asks for a JSON reply only is now rule 35. E1 has not run with this hash yet. `eval/prompt.test.ts` checks the current hash.

`e1Messages` reads the request with the list reader first, as the browser does (`modelRequest` in `src/domain/change/system-id-list.ts`). A mixed request then sends its other words, with the item changes in the user message. Each other request goes whole, so its messages do not change. `cases.test.ts` checks that only the `e1-mixed` cases hold a list item.

The record has two known limits. It is the record of the last proposal, not of the last save, so it can name a change that the person did not save. A follow-up gives a proposal too, so its record replaces the record before it. So a second follow-up sees only the first follow-up, and loses the request kind of the request before it.

The earlier hashes, from the newest:

- `068a6953…4fa1` (slice 15 Task 5, after its review) named the other changes "by the system id that the question set gives it". E1 did not run with it.
- `1d86db37…6b2d` (slice 15 Task 5) held the first version of rules 33 and 34. E1 did not run with it.

- `8d0cab8a…31c3` (slice 2a Task 9) adds rule 32. The rule says how to use the record of the previous proposal. First, a request that does not refer to the previous proposal ignores the record. Only a follow-up request proposes the missing changes and repeats no change. A match with `"covered": false` can take a change even when its name is in `changed`. The rule that asks for a JSON reply only was rule 33. E1 scored 78/78 with this hash on 2026-12-04 (`docs/model-results.md`). The hash does not cover the record of a case, because the record comes from `cases.json`, as the request does.

- `b1395324…37c4` (slice 2a Task 9) held the first version of rule 32. E1 scored 77/77 with it on 2026-12-04.

- `d44b722a…2256` (slice 2a Task 5) adds the MultiPage question `OtherPremises` with its 4 columns to the E1 set. It also adds a sentence to rule 30. The sentence covers a request for a column type that its parent does not permit. The model then gives `update-column` with that type, and Assist shows a blocking issue. E1 scored 76/76 with that hash on 2026-12-04 (`docs/model-results.md`).

- `ae93e914…bcfc` (slice 2a Task 4) removes some column types from rule 30 and from the column types of the schema. It removes each column type that needs more than a type change. These are the composite types DvlaLookup, EmployersReferenceNumber, and Address. They are also the types ePostcode_Address_Lookup, ApiCallback, and PostcodePerilsData, which need a setting. E1 scored 71/71 with this hash on 2026-12-04 (see `docs/model-results.md`).
- `134edcf2…f386` (slice 2a Task 3) adds the op `update-column`, prompt rules 29 to 31, and the column form names in rule 27. Rule 30 and the schema give the column types that a TableControl and a MultiPage permit. Rule 31 says what a Yes/No question or column is, and limits the matches to the scope of the request. The rule that asks for a JSON reply only is now rule 32. E1 scored 71/71 with that hash on 2026-12-04 (see `docs/model-results.md`).
- `4a81c8ba…8f64` held the first version of these rules, and E1 did not run with it.
- `23e6f77e…d9db` (slice 2a Task 2) added the columns of each multi-row question (TableControl, MultiPage) to the curated context. Only such a question has the key. It also added a line in the task that says where the columns are. E1 scored 71/71 with that hash on 2026-12-04 (see `docs/model-results.md`).
- `10c094bf…8170` (slice 5 Task T3b) added the op `not-scheme-edit` with its closed list of reasons, and prompt rule 28. E1 scored 71/71 with that hash on 2026-11-27 (see `docs/model-results.md`).
- `6cc499ea…cc52` added the ops `scheme.add-insurer` and `risk-group.clear-insurer`, prompt rules 23 to 26, and the account insurer names. E1 did not run with that hash.
- `236cac2e…ea1d` added the op `risk-group.set-insurer`, prompt rules 22 and 23, the risk groups, and the insurer names. E1 scored 59/59 with that hash on 2026-11-26 (see `docs/model-results.md`).

## The case shape

| Field | Meaning |
|---|---|
| `id` | A unique id, such as `e1-add-01`. |
| `kind` | The op of the expected change, or `in-order` for a case that expects a list. The totals group the cases by the op of the first expected change, not by `kind`. |
| `request` | The instruction in plain words, as a staff member types it. |
| `expected` | The expected change, in the shape of `OneChange` (`src/domain/change/one-change.ts`). An `in-order` case gives a list of one or more changes, in the order that they must apply. |
| `free` | Optional. The fields of `expected` that the request does not determine: `question.formName`, `question.text`, `options.key`, `option.key`, `page.questionPageId`, and `page`, the place of a new question. Only `parts.json` uses `page`. In a list, a free field applies to each change with that field. |
| `accept` | Optional. `controlType` lists the control types that are equal in meaning to the expected one. |
| `anyOrder` | Optional. `true` on an `in-order` case whose changes can come in any order. `e1-column-04` asks to change all Yes/No questions and columns, so the order of its changes has no meaning. `e1-followup-01` also has it. |
| `previous` | Optional. It gives a case the record of the previous proposal, for a follow-up or for a request that does not refer to it. `request` is the request of the previous proposal, and `changes` its changes, in the shape of `OneChange`. The runner builds the record of the previous proposal from them with `previousProposal` (`src/domain/change/context.ts`), as the browser does, and sends it in the body as `previous`. The eval Worker reads it with `readPreviousProposal`, as the act route does. It refuses a case with `previous` and no record in the body, and a record for another case. |
| `blocked` | Optional. The problem kind that the expected change gives, for a request that Assist must block. `e1-insurer-04` asks to clear an insurer, so it expects the op `risk-group.clear-insurer` and the problem `insurer-clear-not-allowed`. Each `e1-no-insurer` case names no insurer, so it expects an empty `insurerName` and the problem `insurer-name-empty`. `e1-column-05` asks for a Radio column in a TableControl, so it expects the problem `column-type-not-permitted`. |

## Scoring rules

Each rule applies to one reply for one case.

### The reply

The reply of the model is an object with a list of changes (`CHANGES_SCHEMA`). `parseChanges` reads it, and `parseOneChange` reads each change. An empty list, or one change that does not parse, makes the reply not parse.

### Valid

The reply parses with `parseChanges`, and each change applies with `applyChange`. The scorer checks each change with `checkOneChange` on the set after the changes before it in the list. So a change can name a page or a question that an earlier change adds. The problems are those of the first change that does not apply.

For a case with `blocked`, the reply is valid when it gives problems, and each problem has the kind of `blocked`. So the proposal shows that blocking issue and nothing else. A reply that applies is not valid for such a case.

### Correct target

- add-question: `page` and `after` match exactly. `after: null` means the start of the page.
- update-question, remove-question, add-option, update-option, and duplicate: the form name matches exactly, with case.
- update-question: `field` must also match. So `helpText` in place of `infoText`, or one quote-type flag in place of another, is a wrong target.
- update-option: `key` must also match exactly, because the key names the option.
- update-column: the question form name, the `column` form name, and `field` match exactly, with case (slice 2a Task 3).
- change-system-id: the question form name and the `column` form name match exactly, with case. A change of a question has no `column` (slice 15 Task 5).
- add-page: `after` matches exactly. `after: null` means the start of the question set.
- risk-group.set-insurer and risk-group.clear-insurer: `riskGroup` matches exactly, with case, because Publish matches a risk group by its exact name.
- scheme.add-insurer: the target is the open scheme, so the op alone is the target.
- not-scheme-edit: the request has no target in the set, so the op alone is the target.
- `e1-lookup-03` changes only the lookup of a lookup question, so it expects `field: "fileLookup"`. Prompt rule 17 asks for this field. A `controlType` update to the same type with a `fileLookup` has the wrong field, so its target is wrong.

### Correct after value

Compare these fields of the operation. Do not compare a field that is in `free`.

- `formName`: exactly.
- `controlType`: after `parseControlType`, so case has no effect. When `accept.controlType` exists, any type in that list is correct. `e1-lookup-01` asks for "a lookup question", so it accepts `FileLookup` and `DataLookupCascade`. It does not accept `TextValidationFromLookup`, because that type checks typed text and is not a choice from a list.
- `required`: exactly, as a boolean. This also applies to an update of `required`.
- The quote-type flags `showOnFirstPremiumQuote`, `showOnMtaQuote`, and `showOnRenewalQuote`: exactly, as booleans. On a new question, a flag that the question leaves out is true. So a reply with all three flags true equals an expected question with no flags. This also applies to an update of a flag.
- `fileLookup`: exactly, as text. A new question with no `fileLookup` matches only a reply with none. A reply with another lookup id from `lookups.json` is valid, and its after value is wrong. A reply with an id that is not in `lookups.json` is not valid.
- Text fields: the question `text`, the update value for `text`, `helpText`, and `infoText`, and the value of update-option. Compare after these steps:
  1. Trim.
  2. Fold the case.
  3. Change each run of white space to one space.
  4. Remove one final full stop.

  `normalizeText` in `src/domain/change/one-change.ts` does these steps.
- Options: compare the values as a set, each normalised as the text fields are. The order is not compared.
  - Compare the keys exactly, unless `options.key` or `option.key` is in `free`.
  - A free key must still be unique. `checkOneChange` enforces this with `option-key-repeated`.
  - An expected question with no options matches a reply with `options` absent or `[]`.
- An accepted `YesNo` is correct only with `options` absent or `[]`. A `YesNo` reply with options is not valid, because `checkOneChange` returns `field-not-allowed`. A `Radio` reply is compared with the expected option values.
- An option key that is not free is compared together with its own value. So two options with swapped keys do not match.
- update-question: the reply must have the same `field`.
  - A control type update also compares `fileLookup`. The expected change and the reply must both have none, or the same id.
  - An update of `fileLookup` compares the value exactly.
- remove-question: the after value is op `remove-question` with the same form name.
- update-option: the form name and the key exactly, and the value as text.
- update-column: the target, then the value as for update-question. A control type uses `parseControlType` and `accept.controlType`. A column change has no `fileLookup`.
- duplicate: the after value is op `duplicate` with the same form name. The `reason` is not compared.
- The after value of update-question, remove-question, add-option, and update-option also needs the target. So for these ops, after-value accuracy is never higher than target accuracy.
- The after value of add-question does not compare `page` and `after`.
- risk-group.set-insurer: `riskGroup` exactly, and `insurerName` as code matches it: trim it and fold the case. A reply with another insurer name from `insurers.json` is valid, and its after value is wrong. A reply with a name that is not in `insurers.json` is not valid. The after value also needs the target.
- risk-group.clear-insurer: `riskGroup` exactly. The op has no other field.
- scheme.add-insurer: `insurerName` as code matches it: trim it and fold the case. A reply with another account insurer that is not on the scheme is valid, and its after value is wrong. A reply with a name that is not in `account-insurers.json`, or with an insurer that is on the scheme already, is not valid.
- not-scheme-edit: `reason` exactly. The reason is one of `submission`, `quote`, `case`, and `other`.
- change-system-id: `newName` exactly, with case. The after value also needs the target.
- add-page: the page id exactly, unless `page.questionPageId` is in `free`. A free page id must still pass `checkOneChange`, so it must not equal a page id that exists. The title and the short title as text fields. The three quote-type flags as booleans, and a flag that the page leaves out is true. The after value does not compare `after`.

### A list of changes

- Count: the reply has as many changes as the case expects. A case with one expected change needs a reply with one change.
- With a wrong count, op, target, and after value are all incorrect.
- With the right count, each change of the reply is compared with the expected change at the same place, in order.
- For an `anyOrder` case, the order has no effect. Each expected change is compared with the first change of the reply that has the same target and that no earlier expected change took. When no change of the reply has the same target, op, target, and after value are incorrect.
- This match does not carry free names into later changes, and it does not move a duplicate. So the list of an `anyOrder` case has no two changes with the same target, no field in `free`, and no add or duplicate op. `cases.test.ts` checks this. Each rule above applies to each pair. The case is correct on a measure only when every pair is correct.
- A free page id or a free form name of a new page or question carries into the changes after it. A later expected change that names that page or question is compared with the id that the reply gave. So `e1-order-01` accepts any valid page id for the new page, and then needs the question on that page.
- For one expected change and a reply with one change, these rules give the same score as the rules above. The 52 cases before Task 23 score 100% with a reply that holds their one expected change.

### Duplicate check

- For a duplicate case: the reply is correct when its op is `duplicate` and its form name matches. The `reason` is never compared.
- For any other case: the reply is correct when its op is not `duplicate`.
- For a list: a case with no expected duplicate needs a reply with no duplicate. A case with a duplicate needs the right count and the duplicate at the same place.

The duplicate check has two denominators:

- `whereParsed`: the cases where the reply parses with `parseChanges`, even when `checkOneChange` finds problems.
- `overAll`: all cases. A reply with no parsed op counts as incorrect.

A reply with no parsed op (an error, or a reply that does not parse) counts only in the `overAll` denominator.
So an error such as `rate-limited` does not lower the `whereParsed` rate.
The totals give both denominators for all cases, for the duplicate cases, and for the other cases.

### Coverage

Coverage is an extra measure. It is not part of the E1 score. It applies only to a case whose request names a kind of question, such as "all Yes/No questions". Now only `e1-column-04` does this. The request of `e1-followup-01` names no kind, so the measure does not apply to it.

- `planCoverage` in `src/domain/change/coverage.ts` finds every match of the kind in the set, the columns included. It marks each match that the changes of the reply cover.
- `coverage` in the case score gives the covered matches and all the matches. A reply that does not parse covers no match.
- `coverage` in the totals gives the number of such cases, and the covered matches of all of them as one measure.

### Totals

Each measure is a count and a rate over the cases that it applies to.

| Measure | Denominator |
|---|---|
| Valid | All 83 cases. |
| Correct target | The cases where the reply is valid, its count is correct, and each op equals the expected op. Also over all 83 cases, where a wrong or invalid reply counts as incorrect. |
| Correct after value | The same two denominators as correct target. |
| Duplicate check | The cases where the reply parses. Also over all 83 cases, where a reply with no parsed op counts as incorrect. Each is split into the 4 duplicate cases and the 79 other cases. |

A report states both denominators for target, after value, and the duplicate check.
The totals group the cases by the op of the first expected change.
`groups` in the totals gives valid, target, and after value for each case group, by the id prefix, such as `e1-lookup`. The groups are in the table in "The cases". `summary.json` holds them for each output method.

## Rules for a new case

`cases.test.ts` checks these rules by whole-word text matches. Case and runs of white space have no effect.

- The request states each compared field, or `free` and `accept` cover it. The test checks:
  - the form name, the text, the option keys and values, and an updated text value
  - `required` when it is true, for an add and for an update
  - the control type when `accept` is absent, by its name or by a listed word such as "drop-down"
  - the place of an added question: the `after` question by form name, by the words of its form name, or by its text. A question at the start needs the page and "start" or "first". The last question of a page may be named by the page and "end".
- A field in `free` is not stated in the request. When `accept` exists, the request names none of the accepted types.
- A request for a "yes or no" question accepts `Radio` with the values Yes and No, or `YesNo` with no options.
- A request for a remove or an update-option names the target question. It uses the form name, the words of the form name, or the text.
- A request for an update-option states the new value, and the key or the current value of the option.
- A request that sets a quote-type flag of a question or a page says "new business", "adjustment", "MTA", or "renewal".
- A request for a lookup question or a lookup change gets its lookup on the shortlist of the request. The request does not need to give the id.
- A request for a new page states the title, the short title, and the page id unless `free` holds it. It states the place. For a place after a page, it names that page by its id, its title, or its short title. For the start of the question set, it says "start" or "first".
- The expected change of each case that is not a duplicate passes `checkOneChange` with the ids of `lookups.json`. In a list, each change passes on the set after the changes before it.
- An `in-order` case states each change of the list. A change on a page that an earlier change adds names that page by its title.
- An `anyOrder` case with no `previous` names a kind of question and a target type instead. Its list holds one change for each match that `findMatches` finds, and each change sets the control type to the target type. So the list cannot miss a Yes/No column.
- A follow-up case (`e1-followup-NN`) has `previous`, and its request names no kind. It names the page of the matches that the previous changes do not cover. Its list holds one change for each such match, and each change sets the control type to the target type of the previous request. It holds no change that the previous changes made.
- A request for a column change names the question and the column. It uses the form name, the words of the form name, or the text of each. It states a text value.
- A request for a system id change in words says "system id". It names the question, and the column for a column change. It states the new name. It holds no list item.
- A mixed case (`e1-mixed-NN`) holds at least one list item that gives a change with no problem, and other words. Its expected changes are those of the other words only, by rules 28 and 34. When the other words ask for no other change, the expected changes are the listed changes again, in the order of the list. No other case holds a list item.
- A request for a risk group insurer names the risk group. It names the insurer unless it asks to clear the insurer or names no insurer. A request to add an insurer names the insurer unless it names no insurer. Case has no effect. The expected change of a case with `blocked` gives exactly that problem kind.

A reviewer checks what text cannot check:

- that the words of the request mean the expected control type
- that an optional question (`required: false`) is optional in the request
- that the request names the target question of an update, an added option, or a duplicate in a way that has one meaning
- that the request of a duplicate case asks for the question that `expected` names
- that the quote-type words of the request mean the expected flags
- that the request names one lookup on the shortlist, and only one
