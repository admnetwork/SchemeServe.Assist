# E6 cases

E6 measures one `CaseRequest` from a request in words on cases. Spec: `docs/specs/done/slice-4-case-status.md`, section "Requests in words". Plan: Task 13 in `docs/specs/done/slice-4-case-status-plan.md`.

- `cases.json` holds 32 cases. The agent drafted 30 of them on 2026-11-26, and 2 for the chat path (slice 13 Task 17). Nic corrects the words and the expected answers.
- `cases.test.ts` checks the cases. `score.test.ts` checks the scorer.
- This file is the one source of the scoring rules. `score.ts` implements them.

The spec asks for two scores: GLM 5.3 on the whole request, and Clef on the status alone. `scoreRun` gives the whole request score, and the status-only score of the same replies. `scoreStatusRun` gives the status-only score alone, for a run that only gives a status.

## The cases

| Group | Id | Cases | Expected kind |
|---|---|---|---|
| List | `e6-list-NN` | 7 | list-scheme-cases |
| Search | `e6-search-NN` | 3 | search-clients |
| Open | `e6-open-NN` | 3 | open-case |
| Status | `e6-status-NN` | 13 | propose-status |
| None | `e6-none-NN` | 6 | none |

The status cases cover each of the 10 target statuses. On Cover, NTU, and Cancelled have two cases each.

## The case shape

| Field | Meaning |
|---|---|
| `id` | A unique id: `e6-`, the group, and a number, such as `e6-status-03`. |
| `request` | The request in plain words, as a person types it. |
| `context` | The fixture context: `environment`, `canWrite`, `schemeId`, `caseId`, and `today` as YYYY-MM-DD. |
| `expected` | The expected `CaseRequest` (`src/domain/case/case-request.ts`). |
| `accept` | Optional. Other answers of the same kind that are also correct. Each one passes `checkCaseRequest`. |
| `refused` | Optional. The request that the words mean, when `checkCaseRequest` refuses it on the fixture context. `expected` is then the refusal that the check gives. |
| `note` | What the case tests. |

All cases use today as 2026-11-26, a Thursday. The relative dates of the list cases come from that date. `today` is for the prompt only. `checkCaseRequest` does not read it.
The model sees the request, `schemeId`, `caseId`, `today`, and the status, type, and date type labels. It does not see `environment` or `canWrite`. Only the browser check uses them.

## Scoring rules

Each rule applies to one reply for one case.

1. Parsed: the reply parses with `parseCaseRequest`.
2. Checked request: the scorer gives the parsed reply to `checkCaseRequest` on the fixture context. The result is the action that Assist runs. A refused reply becomes `none`. Rules 4 to 6 score the checked request. E6 has refusal cases, and their expected answer is the refusal.
3. Refused: the reply parses, and the check refuses it.
4. Kind: the kind of the checked request equals the expected kind.
5. Fields: the kind is correct, and each field of the checked request equals the expected field.
   - The scorer compares the set of fields. A missing field and an extra field are both wrong.
   - `text` is compared after trim and case fold only. The client search sends the text as it is, so a final full stop or a second inner space is a different text.
   - `statuses` and `types` are sets. The order has no effect.
   - `dateType: "CreatedDate"` is equal to no `dateType`. With no date type, Core filters by created date.
   - A `caseId` of `propose-status` that is equal to the open case is equal to no `caseId`.
   - Each other field is compared exactly. A status keeps its case and its spaces.
   - The `reason` of `none` is never compared.
   - When the case has `accept`, the reply is correct if it equals the expected answer or one accepted answer.
   - `wrongFields` names each field that differs from the nearest correct answer, when the kind is correct.
6. Wrong action: the checked request is not `none`, and it is not correct. The UI would run this action, and it is wrong.
7. Model score: `model` scores the parsed reply before the check, with the field rules of rule 5. The checked score hides a model error on a refusal case. For example, any `propose-status` reply on `e6-none-02` becomes the correct `none`.
   - For a case with `refused`, the correct answers are `refused` and a `none` with any reason.
   - For another case, the correct answers are `expected` and `accept`.

An error reply, or a reply that does not parse, is incorrect on every measure. It is never a wrong action.

### The status-only score

The status-only score applies to the cases with the expected kind `propose-status` only.

1. A reply that is a text is a bare status label.
2. A reply that parses as `propose-status` gives its `status`. The scorer does not run the check, and ignores `caseId`.
   - So the status-only score of a whole-request reply is a score before the check. Do not compare it with the checked kind and fields as if both ran after the check.
3. Any other reply, and an error reply, gives no status.
4. The reply is correct when its status equals the expected status exactly. "Pending (Invited)" is not "Pending".

The refusal cases are not in the status-only score, because their expected kind is `none`.

### Totals

| Measure | Denominator |
|---|---|
| Parsed, kind, wrong action, refused | All cases. |
| Fields | The cases where the kind is correct, and all cases. |
| Model kind | All cases. |
| Model fields | The cases where the model kind is correct, and all cases. |
| Status | The status cases. |

`groups` gives kind and fields for each group, by the expected kind.

## The chat path

`pnpm eval:e6 --path chat` gives each request to the chat of the product, with the fixture context as the state of the page (slice 13 Task 17). It makes no call of the case request task.

- The first call that lists cases, searches a client, or proposes a status gives the reply of the case. An open of a case counts only when no such call comes after it.
- The tool checks run as in the page. A status that the words of the person do not name opens no proposal, so it gives no reply.
- A turn with no such call gives `none`. A reply in words, such as a question, is thus correct for a case that expects `none`.
- The lines go to `e6-chat.jsonl`, with the text and the tools of each turn. The totals go to `e6-chat-summary.json`.
- The chat gets the date `today` of the fixture, as it gets the date of the person in the page. It also gets the facts `caseOpen` and `caseShared`, from the open case of the fixture. "Open case" is off in each case.

## Rules for a new case

`cases.test.ts` checks these rules:

- The expected request parses with `parseCaseRequest` with no change, and `checkCaseRequest` accepts it on the fixture context.
- For a refusal case, `checkCaseRequest` refuses `refused` with the expected answer.
- The request text names each case id of the expected request.
- A case id has 6 digits from 9. A scheme id has 4 digits from 99.
- A search text is a part of an invented client name of the case design handoff, and the request names it.
- The status cases cover at least 8 of the 10 target statuses.

A reviewer checks what a test cannot check:

- The case holds no real client name, person, case id, or scheme id. Check a new value against `inputs/` before you add it.
- The words of the request mean the expected kind and fields, with one meaning.

## Open points for Nic

- `e6-list-01`: "last week" expects Monday to Sunday of the week before, 2026-11-16 to 2026-11-22 (7 days). It accepts the last 7 days with today, 2026-11-20 to 2026-11-26 (7 days, `to` inclusive). Choose one, or keep both.
- `e6-list-04`: a renewal date in December has no type filter. A person may mean the Renewal records instead.
- `e6-list-05`: "from 1 October" has no end date. A reply with `to` set to today is wrong now.
- `e6-none-04`: a change to Imminent expects `none`. A model may give a list of Imminent cases.
- No case tests a status change on live. The model does not see the environment. On live, `canWrite` alone decides, as on each environment. `cases.test.ts` checks each status case on live with `canWrite` true and false.
- No case tests the "No scheme is open" refusal of a list, or a date range that ends before it starts.

## Notes for later tasks

- Task 16: `to` is a calendar date and includes the whole day. The list code must convert `to` to the end of that day, or to the start of the next day, before it calls Core.
- Task 16: a 413 from `/api/act` has three error codes. `too_large` is the body size limit. `too_large_for_model` is the GLM 5.3 estimate of the prompt. `too-large` is the Clef window, from the case-status task. Task 16 must map all three.
- Task 15: the runner gives the highest-probability answer of Clef as `{ value: "<label>" }`. The runner gives Clef the 10 labels of `TARGET_STATUSES`, not the picker text. So Clef gives "Pending", not "Pending (Invited)".
