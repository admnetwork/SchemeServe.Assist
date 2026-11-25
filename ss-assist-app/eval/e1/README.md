# E1 cases

E1 measures one change to a question set from a request in words. Spec: `docs/specs/doing/slice-1-domain-library.md`, section "E1 evaluation".

- `question-set.json` is one synthetic question set. No name, label, or value comes from `inputs/`.
- `cases.json` holds 30 cases. `cases.test.ts` checks the set and the cases.
- This file is the one source of the scoring rules. Task 12 implements them in `score.ts`.

## The case shape

| Field | Meaning |
|---|---|
| `id` | A unique id, such as `e1-add-01`. |
| `kind` | The op of the expected change. |
| `request` | The instruction in plain words, as a staff member types it. |
| `expected` | The expected change, in the shape of `OneChange` (`src/domain/change/one-change.ts`). |
| `free` | Optional. The fields of `expected` that the request does not determine: `question.formName`, `question.text`, `options.key`, `option.key`. |
| `accept` | Optional. `controlType` lists the control types that are equal in meaning to the expected one. |

## Scoring rules

Each rule applies to one reply for one case.

### Valid

The reply parses with `parseOneChange`, and `checkOneChange` returns no problem.

### Correct target

- add-question: `page` and `after` match exactly. `after: null` means the start of the page.
- update-question, add-option, and duplicate: the form name matches exactly, with case.
- update-question: `field` must also match.

### Correct after value

Compare these fields of the operation. Do not compare a field that is in `free`.

- `formName`: exactly.
- `controlType`: after `parseControlType`, so case has no effect. When `accept.controlType` exists, any type in that list is correct.
- `required`: exactly, as a boolean. This also applies to an update of `required`.
- Text fields: the question `text`, and the update value for `text` and `helpText`. Compare after these steps:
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
- A fixed option key is compared together with its own value. So two options with swapped keys do not match.
- update-question: the reply must have the same `field`.
- duplicate: the after value is op `duplicate` with the same form name. The `reason` is not compared.
- The after value of update-question and add-option also needs the target form name. So for these ops, after-value accuracy is never higher than target accuracy.
- The after value of add-question does not compare `page` and `after`.

### Duplicate check

- For a duplicate case: the reply is correct when its op is `duplicate` and its form name matches. The `reason` is never compared.
- For any other case: the reply is correct when its op is not `duplicate`.

The duplicate check has two denominators:

- `whereParsed`: the cases where the reply parses with `parseOneChange`, even when `checkOneChange` finds problems.
- `overAll`: all cases. A reply with no parsed op counts as incorrect.

A reply with no parsed op (an error, or a reply that does not parse) counts only in the `overAll` denominator.
So an error such as `rate-limited` does not lower the `whereParsed` rate.
The totals give both denominators for all cases, for the duplicate cases, and for the other cases.

### Totals

Each measure is a count and a rate over the cases that it applies to.

| Measure | Denominator |
|---|---|
| Valid | All 30 cases. |
| Correct target | The cases where the reply is valid and its op equals the expected op. Also over all 30 cases, where a wrong or invalid reply counts as incorrect. |
| Correct after value | The same two denominators as correct target. |
| Duplicate check | The cases where the reply parses. Also over all 30 cases, where a reply with no parsed op counts as incorrect. Each is split into the 4 duplicate cases and the 26 other cases. |

A report states both denominators for target, after value, and the duplicate check.
The totals group the cases by the op of the expected change.

## Rules for a new case

`cases.test.ts` checks these rules by whole-word text matches. Case and runs of white space have no effect.

- The request states each compared field, or `free` and `accept` cover it. The test checks:
  - the form name, the text, the option keys and values, and an updated text value
  - `required` when it is true, for an add and for an update
  - the control type when `accept` is absent, by its name or by a listed word such as "drop-down"
  - the place of an added question: the `after` question by form name, by the words of its form name, or by its text. A question at the start needs the page and "start" or "first". The last question of a page may be named by the page and "end".
- A field in `free` is not stated in the request. When `accept` exists, the request names none of the accepted types.
- A request for a "yes or no" question accepts `Radio` with the values Yes and No, or `YesNo` with no options.
- The expected change of each case that is not a duplicate passes `checkOneChange`.

A reviewer checks what text cannot check:

- that the words of the request mean the expected control type
- that an optional question (`required: false`) is optional in the request
- that the request names the target question of an update, an added option, or a duplicate in a way that has one meaning
- that the request of a duplicate case asks for the question that `expected` names
