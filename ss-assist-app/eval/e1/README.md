# E1 cases

E1 measures one change to a question set from a request in words. Spec: `docs/specs/doing/slice-1-domain-library.md`, section "E1 evaluation".

- `question-set.json` is one synthetic question set. No name, label, or value comes from `inputs/`.
- `cases.json` holds 30 cases. `cases.test.ts` checks the set and the cases.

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

Task 12 implements these rules in `score.ts`.

- A free form name is not compared. The reply must still pass `checkOneChange`.
- A free question text is not compared.
- A free option key is not compared. It must be unique in its list.
- An option value is always compared, after trim and case fold.
- A control type in `accept.controlType` counts as correct. An accepted type with no options, such as `YesNo`, counts as correct with no options.
- The reason of a `duplicate` reply is never compared.

## Rules for a new case

- The request states each compared field, or `free` and `accept` cover it. `cases.test.ts` checks the form name, the text, the option keys and values, and an updated text value.
- A request for a "yes or no" question accepts `Radio` with the values Yes and No, or `YesNo` with no options.
- The expected change of each case that is not a duplicate passes `checkOneChange`.
