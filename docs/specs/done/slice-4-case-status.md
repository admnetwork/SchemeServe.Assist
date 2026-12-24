---
type: Guide
title: "Spec: Slice 4, case status"
description: Find a case by the open scheme's list, a client name search, or a case id. Show its records, answers, and referrals as context. Then one status change with a consequences block from the rule test, one Confirm, and a read-back. Then a model that turns a typed request into a find or a status proposal.
tags: [spec, slice-4, cases, status, write, model]
timestamp: 2026-11-27T00:00:00Z
---

# Spec: Slice 4, case status

Status: approved by Nic, 2026-11-26.
Note, 2026-12-24: the statuses that a user can set now follow the access group, with the routes `:setoncover` and `:proceed` below `Administrators`. See [slice 13, Tools](../doing/slice-13-chat-and-generation.md#tools).
Source: slice 4 in [Rewrite Brief](../../rewrite-brief.md#slice-order). Core facts cite `../SchemeServe.Core` at commit `247c7db`.
Design: the C artboards in `design/handoff/assist-main-screen/`, from `design/PROMPT-case-status.md`, received on 2026-11-26. The canvas note `findpanel` in `canvas.json` says where the find panel lives. The build follows [design/README.md](../../../design/README.md#where-the-build-differs-from-the-artboards) where an artboard shows what the platform cannot do.
Depends on: [Slice 2](slice-2-scheme-edit.md) for the Confirm surface and the step runner. [Slice 3](slice-3-rules-view.md) for the case reads and the rule test. Phase 3 also depends on [Model Analysis](model-analysis.md) and a new evaluation set, E6.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Facts from Core](#facts-from-core)
- [The status warnings](#the-status-warnings)
- [Requests in words](#requests-in-words)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [The loop](#the-loop)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)
- [Follow-ups](#follow-ups)

## Objective

The smallest full case loop: find a case, see it, change its status once, and read it back.
Slice 3 opens a case by case id, read-only. Slice 4 adds the search, the context, and the first case write.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`. Core lets only an Administrator call `:setstatus` (`QuoteApi/Controllers/QuoteController.cs:198`).
A status change is how the Bespoke underwriters issue documents after a referral is cleared: User Saved for first premium, Invited for renewal. Invited is the admin screens' name for Pending. See [Underwriter needs](../../rewrite-brief.md#needs-and-what-assist-does-about-each).

User stories, phase 1, find and open a case:

1. With a scheme open, I open "Cases". Assist lists the case records of the scheme, newest first. Each row shows the case id, the record id, the type, the status, the inception date, and a referred mark. I can filter by status, type, and a date range.
2. I type part of a client name. Assist lists the clients that match, with the client reference. I pick one, and Assist lists the case records of that client.
3. I type a case id, as in slice 3. This is the first task of the slice, so that Nic can test the case context early.
4. When I open a case, the subject bar shows the case chip beside the scheme chip. If the case is on another scheme, Assist opens that scheme too.
5. Context shows the case: the latest record, the history of all records of the case, the answers of the latest record with their question text, and the referrals of the latest record. Answers show in the browser only.

User stories, phase 2, one status change:

6. With a case open, I choose a target status. Assist builds a proposal with one step: the operation, the target record, the status before (from the record), and the status after.
7. The proposal shows the status warnings. A warning never blocks Confirm.
8. The proposal shows a consequences block. Assist runs the slice 3 rule test on the case at the target status. The block lists the referrals, declines, endorsements, documents, and emails that the rules would give. It says "Assist's reading of the rules, not a platform run". What the test cannot evaluate shows "may run".
9. The Confirm box says what Core does: the rules run, and documents and emails go out to the scheme's own recipients. On labs and beta it says that these emails are real.
10. After Confirm, Assist sends the change, then reads the record again. The result is done, held, failed, or unknown. See `status-read-back.ts` in [domain/case](#domaincase) for the rules.
11. A held result shows the referral reasons of the record that the person's authority level can read. When none is readable, it says so.

User stories, phase 3, requests in words:

12. I type a request, such as "Find the Quotation cases from last week", "Cases for Smith", "Open case 790312", or "Put case 790312 on cover". Assist sets the find controls, or opens the case, or builds the status proposal. The reply says what it did. I can change each control after it.
13. A typed "yes" never confirms. Only the Confirm button writes.

Out of scope: a quote, an adjustment, a renewal, a change to an answer, `:setoncover`, `:save`, `:proceed`, a payment, a client create or edit, a referral clear, and the history check of the rule test.

## Decisions for this slice

Nic's answers on 2026-11-26:

| Topic | Decision |
|---|---|
| Shape | One spec, three phases. Phase 1 is find and open, with a UI checkpoint. Phase 2 is the status change, with a UI checkpoint on dev. Phase 3 is requests in words. |
| Environments | Status writes on dev, labs, and beta, as for scheme writes. Live is read-only. The Confirm box says that emails go to the scheme's recipients, because Core ignores `sendAllEmailsTo`. |
| Target statuses | All 10 that `:setstatus` accepts. Some targets give a warning. See [The status warnings](#the-status-warnings). |
| Find a case | The case records of the open scheme with filters. A client name search. The case id box from slice 3, as the first task. |
| Extras | The consequences block, typed requests through a model, the referral reasons on a held result, and the case history. |
| Design | A Claude Design pass first. `design/PROMPT-case-status.md` holds the prompt. The C artboards arrived on 2026-11-26. |
| Email redirect | Raise R11 for `:setstatus` to honour `sendAllEmailsTo`. See [R11](../../core-issues/r11-setstatus-ignores-email-redirect.md). |
| Scheme list rows | One row for each case record, as the API returns them. A case with three records can show three times. |
| E6 status choice | E6 measures GLM 5.3 on the whole request, and Clef on the status alone. Assist keeps the better one for the status. |
| E6 inputs | The agent drafts 30 synthetic requests with the expected `CaseRequest`. Nic corrects the words and the expectations. |

Assumptions that Nic confirmed on 2026-11-26:

| Topic | Assumption |
|---|---|
| Target record | The latest case record of the case. Assist offers no change to an older record. |
| Request body | `{ "status": "<label>" }` only. Assist does not send `action`, `reRunRating`, or `sendAllEmailsTo`, because Core ignores them. Sending them would suggest an effect that does not happen. Assist does not send `autoRenew`. |
| Status label | Assist sends the label with spaces, such as `On Cover`, as the experiment did on dev. The enum converter reads it. The read-back compares the record's `status` text with the same label. |
| Scheme of the case | Opening a case on another scheme opens that scheme. Slice 3 refused this in the rule test. Slice 4 changes that behaviour for the case flow only. |
| The model | GLM 5.3, as in slice 3 phase 3, with Clef measured for the status. It returns a `CaseRequest`. Code checks it and runs it. The model sees the typed text, the open scheme id, the open case id, and the status list. It sees no answer, no client name from a search result, and no record list. |
| Invited | The picker shows `Pending` as "Pending (Invited)", because the admin screens show "Pending / Invited". The request body sends `Pending`. Nic showed this on 2026-11-26. |
| Same status | A target equal to the current status is allowed, with a warning. It is the way to issue documents again. |
| Storage | Case data, client names, and answers stay in memory. Nothing new goes to browser storage. |

## Facts from Core

`CA` is `SchemeServe.CasesApi`. `QA` is `SchemeServe.QuoteApi`. `CL` is `SchemeServe.ClientsApi`.

| Fact | Detail | Source |
|---|---|---|
| Status route | `POST /quote/{caseRecordId}:setstatus`, Administrator access. Returns a `CaseRecordResponse`: `caseId`, `caseRecordId`, `recordType`, `recordStatus`, dates, figures, `referred`. | `QA/Controllers/QuoteController.cs:198-205`, `QA/Models/CaseRecordCreation/CaseResponse.cs:17-40`, prefix `RoutePrefixes.cs:62` |
| Fields that Core reads | `status` and `autoRenew` only. `action`, `reRunRating`, and `sendAllEmailsTo` are accepted and not read. This answers contract questions 10 and 19. | `QA/BLL/CaseRecordCreationService.cs:2449-2496`, `QA/Models/SetStatusRequest.cs:7-30` |
| What a change does | Core calls the legacy `SetStatusNoDocumentsIfReferredOrDeclined`. The legacy library has no source here. Nic stated on 2026-11-27 that the rules run. Documents and emails may not go out while the record is referred or declined, except emails marked "(Even if Referred)" (Nic, 2026-11-27). | `CaseRecordCreationService.cs:2481-2485` |
| Target statuses | Quotation, Cancelled, Declined, Draft, Lapsed, More Info, NTU, On Cover, Pending, User Saved. Any other value throws. | `CaseRecordCreationService.cs:2458-2471`, `CaseResponse.cs:53-66` |
| Status text written | `More Info`, `On Cover`, and `User Saved` with spaces. The others as the enum name. | `CaseRecordCreationService.cs:2458-2471` |
| On Cover guard | Not referred, a status of Pending, Quotation, or User Saved, no later quote, and the scheme's on-cover user mode. An Administrator skips every part of the guard. | `CaseRecordCreationService.cs:2498-2560` |
| A 200 is not success | The experiment saw a referred case stay at Quotation after a 200. The reply's `recordStatus` and a read of the record say where the case is. | `ss-intent-assistant/docs/api-shape.md:1059-1062` |
| Case record read | `GET /cases/caserecords/{id}`: `status` as text, `type`, dates, `referred`, `schemeId`, `clientId`, figures. | `CA/Models/CaseRecord.cs:14-32`, `:69-117` |
| Records of a scheme | `GET /cases/caserecords/?Schemes={id}`, with `Statuses`, `Types`, `DateType`, `StartDate`, `EndDate`. Paged, 100 a page. With no `SortBy`, the order is the case record id, newest first, because `SortDirection` defaults to `DESC`. Do not send `SortBy` (R10). | `CA/Models/CaseRecordsSearch.cs:45-59`, `Core.Data/DataStructures/PageOptions.cs:25-50`, `Core.Data/DataMapper/Db.cs:418-428` |
| Read statuses | The read enum also has `Error` and `Imminent`. Assist shows them, and cannot set them. | `CA/Models/CaseRecordsSearch.cs:21-42` |
| Client search | `GET /clients?search={text}`. It matches `Name` or `FullTextSearch` with `LIKE %text%`. Items: `clientId`, `clientRef`, `name`, `title`, `firstname`, `surname`, `badClient`. This answers part of contract question 16. | `CL/Controllers/ClientsController.cs:34-61`, `CL/DAL/ClientsDb.cs:45-64`, `CL/Models/ClientListItem.cs:6-18` |
| Records of a client | `GET /cases/caserecords/?Clients={id}`. | `CA/Models/CaseRecordsSearch.cs:56` |
| History | `GET /cases/{id}/history`, paged: every record of the case. | `CA/Controllers/CasesController.cs:102-127` |
| Referrals | `GET /cases/caserecords/{id}/referrals`: `referralId`, `reason`, `referralAuthLevel`, `deletedDate`. A bare list. It returns only the referrals at or below the signed-in user's `ReferralAuthLevel`. It also returns deleted referrals. A live referral has `deletedById` 0 and `deletedDate` null. Items also have `masterAccountId`, `caseRecordId`, and the created and modified fields. A rule referral can have `createdById` 1. The reason text can hold case data, such as a postcode, so it stays in memory and never goes to the Worker. | `CA/Controllers/CaseRecordsController.cs:134-143`, `CA/Models/Referral.cs:7-26`, `CA/DAL/CaseRecordsData.cs:148-153`, `CA/DAL/CaseRecordsDb.cs:487-519` |
| Referred flag | `referred` is true when the record has a referral that is not deleted, at any authority level. So a referred record can return an empty referrals list. Seen on dev, 2026-11-26: one record gave an empty list with one token, and one referral at level 9 with a token of a higher level. | `CA/DAL/CaseRecordsDb.cs:70`, `:354` |
| Saved dev responses | Nic saved them on 2026-11-26 in a Postman export in `inputs/`. The scheme list is newest first by case record id. `Statuses` and `Types` filter. Status and type text has spaces: `On Cover`, `First Premium`. History items come oldest first, although the reply says `DESC`. History items have `caseRecordRiskGroups` and `tags` as null. A client's records can be on other schemes. | Postman export, requests 1 to 7a |
| A 403 on a list | A list route returns 403 when one item fails the access check. | `CasesController.cs:40-53`, `ClientsController.cs:52-58` |

## The status warnings

Each warning names its source. None blocks Confirm.

| Id | When | Words | Source |
|---|---|---|---|
| `referred-to-on-cover` | Target On Cover and the record is referred. | "This case is referred. Core lets an Administrator set it On Cover anyway." | `CaseRecordCreationService.cs:2502-2505`, `:2514-2516` |
| `on-cover-from-status` | Target On Cover and the status is not Pending, Quotation, or User Saved. | "Core refuses this for a user below Administrator. Check that this is intended." | `CaseRecordCreationService.cs:2507-2511` |
| `ends-the-case` | Target Cancelled, Lapsed, NTU, or Declined. | "This status ends the case. Assist cannot undo it." | Assumption. Nic decided on 2026-11-26 to warn on these. |
| `back-to-draft` | Target Draft. | "Draft moves the case back. Check that this is intended." | Assumption. |
| `same-status` | Target equal to the current status. | "The status does not change. The rules run again, and documents and emails go out again." | `CaseRecordCreationService.cs:2481-2485` |
| `emails-are-real` | The environment is labs or beta. | "Emails go to the scheme's own recipients." | `CaseRecordCreationService.cs:2449-2496` |
| `rule-test-open` | The consequences block has a rule that is not evaluated, or a question with no answer. | "Some consequences may run. Assist cannot say." | Slice 3 rule test |

## Requests in words

The model turns one typed request into one `CaseRequest`. Code checks it against the context and runs it.

| Kind | Fields | Code does |
|---|---|---|
| `list-scheme-cases` | `statuses?`, `types?`, `dateType?`, `from?`, `to?` | Sets the filters of the scheme list and reads it. |
| `search-clients` | `text` | Sets the client search box and runs the search. |
| `open-case` | `caseId` | Opens the case. |
| `propose-status` | `caseId?`, `status` | Opens the case if needed, then builds the status proposal. It never confirms. |
| `none` | `reason` | Shows the reason. For example, a request for a quote says that quotes come in slice 5. |

The curated context: the request text, the open scheme id, the open case id, the status labels, the 3 type labels, the date types, and today's date.
The `statuses` filter of `list-scheme-cases` takes all 12 statuses: the 10 target statuses, then `Error` and `Imminent`. A list is a read.
The `status` of `propose-status` takes only the 10 target statuses. Nic decided this on 2026-11-26.
The context holds no answer, no client name from a search result, no record list, and no figure.
The typed text can hold a client name. The Worker receives it for one request, stores nothing, and logs no field of the body.

## Tech stack

No change. TypeScript, React with Vite, Cloudflare Workers, vitest. Workers AI through `env.AI` and the one adapter. GLM 5.3 for phase 3. No new dependency.

## Commands

No change. See CLAUDE.md. Run each command from `ss-assist-app/` with Node 22.

```bash
pnpm test
pnpm build
pnpm dev
npx wrangler deploy --env dev --dry-run
```

## Project structure

New files only. The slice 1, 2, and 3 layouts stay.

```
ss-assist-app/src/
  domain/case/
    statuses.ts         # the 10 target labels, the read-only labels, the 3 types
    record-list.ts      # parseCaseRecordList(json): items and problems. Strict.
    clients.ts          # parseClientList(json)
    history.ts          # parseHistory(json)
    referrals.ts        # parseReferrals(json): live referrals and deleted ones apart
    status-proposal.ts  # buildStatusProposal(record, target, environment): the proposal with one step
    status-read-back.ts # compareStatus(change, reply, readBack): done, held, failed, or unknown, with the reason
    record-reply.ts     # parseCaseRecordReply(json): checks the 16 fields of the setstatus reply, ignores other fields
    case-request.ts     # CaseRequest, parseCaseRequest, checkCaseRequest(request, context)
    case-request-schema.ts
  domain/checks/case/
    types.ts
    *.ts                # the seven status warnings, each with its test
    run-status-checks.ts
  client/
    cases.ts            # gains listCaseRecords(filter, page), getCaseHistory, getReferrals
    clients.ts          # searchClients(text, page)
    quote.ts            # setStatus(caseRecordId, label): POST only
    allowlist.ts        # gains POST /quote/{id}:setstatus
  worker/routes/act.ts  # gains the case-request task
  worker/prompts/case-request.ts
  ../eval/e6/           # cases.json, score.ts: the case-request evaluation set
  ui/case/
    CasesColumn.tsx     # Find and Case tabs
    FindCase.tsx        # scheme list with filters, client search, case id box
    CaseContext.tsx     # record, history, answers, referrals as sources
    StatusProposal.tsx  # target picker, step, warnings, consequences, Confirm
    Consequences.tsx    # the rule test at the target status, as a block
    useCaseList.ts
    useOpenCase.ts
    useStatusChange.ts
    useCaseRequest.ts
```

## Module structure

The import rule stays: `domain` imports nothing from the other parts.

### domain/case

- `statuses.ts`: `TARGET_STATUSES` holds the 10 labels in Core's order. `READ_ONLY_STATUSES` holds `Error` and `Imminent`. Each label cites `CaseRecordCreationService.cs:2458-2471`.
- `status-proposal.ts`: the step has the operation `set-status`, the target `{ caseId, caseRecordId }`, `before` from the record's `status`, `after` the target label, and the warnings. `before` never comes from model text.
- `referrals.ts`: keeps the referrals with `deletedById` 0 and no `deletedDate`. When `referred` is true and no live referral is readable, the source says "Referred. The reasons are above your referral authority level, so Assist cannot read them." It never says "no referrals".
- `status-read-back.ts`: `compareStatus(change, reply, readBack)` gives the outcome. `change` holds the target label, the status before the change from the record, the case record id, and the record ids of the history before the change. `readBack` holds the record read after the change and the record ids of the history after the change. The status compares as exact text. A read of another case record counts as no read. An unknown outcome stops the run, as in slice 2.

  | Reply | Read shows the target | Read shows another status | No read |
  |-------|-----------------------|---------------------------|---------|
  | Not sent (refused by the client) | failed | failed | failed |
  | 2xx, parsed or not | done | held | unknown |
  | Time-out, network failure, 401 after the send, ended session, or an unknown kind | unknown | unknown | unknown |

  After a 4xx or a 5xx, Assist judges the read against the status before the change and the target:

  | Reply | Read shows the status before, which is not the target | Read shows the target, which is not the status before | Any other read, or the target equals the status before | No read |
  |-------|------|------|------|------|
  | 4xx | failed: the status did not change. | unknown: SchemeServe refused, but the status changed. Documents and emails may have gone out. | unknown: no claim about a change. Open the case again. | failed: SchemeServe refused the change. No claim about the status. |
  | 5xx | unknown: SchemeServe reported an error. The status did not change, but SchemeServe may have sent documents or emails. Open the case again. | unknown: the status changed, but SchemeServe reported an error. Documents and emails may be incomplete. | unknown: no claim about a change. Open the case again. | unknown |

  A 4xx can come after the status changed. The legacy write calls other services (`QA/BLL/CaseRecordCreationService.cs:2481-2485`), and `BaseApi/Middleware/ExceptionWriter.cs:137-139` keeps the status of any `ISchemeServeException`. So Assist says "did not change" only when a read shows the status before, and "changed" only when a read shows the target. The rules can leave a third status, and the `same-status` warning does not stop a target that equals the status before.
  A referred record is not held by itself. On dev on 2026-11-26, a referred record changed to User Saved, and `referred` stayed true. That is done.
  A done or held result lists each new record in the history after the change as a side effect. On dev, the change made no new record.
- `record-reply.ts`: `parseCaseRecordReply(json)` checks the `CaseRecordResponse` of `:setstatus`. It never throws. A 2xx reply that does not parse gives `bad-json`, and the read decides the outcome.

### client

- `setStatus(api, caseRecordId, label)`: refuses an id that is not a whole number (`bad-path`) and a label not in `TARGET_STATUSES` (`bad-status`). It sends `POST /quote/{id}:setstatus` with `{ "status": label }` only. A body with `autoRenew` changes `DoNotAutoRenew` (`CaseRecordCreationService.cs:2489-2493`).
- `allowlist.ts`: one new route, `^/quote/([1-9][0-9]{0,9}):setstatus$`, with `id: true`. `canWrite` already refuses live and a read-only session.
- `getCaseHistory`: sorts the items by `caseRecordId` in code, because Core returns them oldest first and says `DESC`.
- `listCaseRecords`: reads one page at a time, with no `SortBy` and no `SortDirection`. The UI shows `totalItemCount` and a "Next 100" control. It never claims the page is the whole list.
- `searchClients`: reads one page of 100. A full page says "More clients match. Type more of the name."

### worker

- `routes/act.ts`: a new task, `case-request`. The Worker calls GLM 5.3 through the adapter. It parses the reply with `parseCaseRequest`. It returns the request, the model id, and the duration. If the reply does not parse, it returns null and one blocking issue.
- The Worker stores nothing from the body and logs no field.

### ui/case

- Context lists the sources: the record, the history, the answers, and the referrals, each with its time and size. The answers show in a table under the source, with question text from the published set. A `Source` record holds counts only, as in slice 3.
- The proposal uses the slice 2 parts: `Proposal`, `ConfirmBox`, `BlocksSignOff`, `useConfirm`. One step runner and one Confirm surface.
- The consequences block reuses `runRuleTest`, `CombinedResult`, and `QuestionCard` from slice 3. It reads the rules of the case's scheme when the proposal opens.

## The loop

Open a case:

1. **Load.** Read the latest record, the history, the answers, and the referrals. Read the scheme and its published set if another scheme was open.
2. **Act.** Nothing. The case shows as context.
3. **Apply.** Nothing.

Change the status:

1. **Load.** The case is already read. Read the rules of the scheme for the consequences block.
2. **Act.** Code builds the proposal, runs the warnings, and runs the rule test at the target status. In phase 3, the model gives the `CaseRequest` first, and the Model badge shows the model id and the duration.
3. **Apply.** After Confirm, send `:setstatus`. After any reply to a call that was sent, read the record and the history again. Compare. A new record in the history shows as a side effect. On held, read the referrals and show them.

## Code style

Same as slice 3. In addition:

- Each warning is one file with one test file. Each cites its Core line or says "assumption".
- Words for the UI come from fixed templates. A case value shows in the record style.
- A client name or an answer never goes into a log line, an error message sent to the Worker, or a test fixture.

```ts
// Done only when the record that Core returns on a new read has the target status.
// A 200 alone is not success: rules can refer the case and leave the status
// (../ss-intent-assistant/docs/api-shape.md:1059-1062). A 4xx alone is not "did not change".
export function compareStatus(change: StatusChange, reply: StatusReply, readBack: StatusReadBack): StatusResult {
  const read = readOf(change, readBack);
  if (reply.ok) return fromRead(change, read);
  if (NOT_SENT.has(reply.kind)) return { kind: "failed", reason: READ_BACK_TEXT.notSent };
  if (reply.kind === "bad-json" && inRange(reply, 200, 299)) return fromRead(change, read);
  if (reply.kind === "http" && inRange(reply, 400, 499)) return fromRefusal(change, reply.status, read);
  if (reply.kind === "http" && inRange(reply, 500, 599)) return fromServerError(change, reply.status, read);
  if (reply.kind === "timeout") return { kind: "unknown", reason: READ_BACK_TEXT.timeout };
  return { kind: "unknown", reason: READ_BACK_TEXT.unclear };
}
```

## Testing strategy

- vitest. Tests sit beside the code.
- Fixtures are synthetic. A fixture copies the shape of a saved dev response, never its values. Client names in fixtures come from the sample names in `design/README.md#sample-data`, checked again.
- `domain/case`: each parser with each missing and wrong field. The proposal for each target. The read-back for done, held, failed, and unknown.
- `domain/checks/case`: each warning with a case that gives it and a case that does not.
- `client`: each read and the write with a fake `fetch`: the path, the method, and the body. A test proves that the body holds only `status`.
- `allowlist`: the new route passes on dev, labs, and beta. It fails on live, on a read-only session, with a leading zero, with a query, and with an id above `MAX_ID`.
- `ui`: find by scheme list, by client, and by id. The case context. A proposal with a warning and a consequences block. Confirm, then done. Confirm, then held with referrals. A live session shows no status control.
- `worker`: the `case-request` task with the fake AI binding: a valid reply, a reply that does not parse, and a model error. A test proves that the body holds no answer, no record list, and no client name from a search result.
- E6: the cases are scored offline. Nic runs E6 with `wrangler dev --remote`. The scorer reports GLM 5.3 on the whole request, and Clef on the status alone.
- A test proves that no case, client, or answer data goes to browser storage.

## Boundaries

Always:

- Keep the product rules in CLAUDE.md.
- Read the record again after each write, and compare.
- Show the email warning in the Confirm box on every status change.
- Say "Assist's reading of the rules, not a platform run" on the consequences block.
- Run `pnpm test` and `pnpm build` before each commit.

Ask first:

- Add a write route other than `:setstatus`.
- Send `autoRenew`, `action`, `reRunRating`, or `sendAllEmailsTo`.
- Turn a warning into a block.
- Add a `CaseRequest` kind, or a field to the curated context.
- Read more than one page of a list without a person's action.

Never:

- Change a status on live.
- Confirm from typed text.
- Show a status change as done from the reply alone.
- Send an answer, a client name from a search result, or a record list to the Worker.
- Store case, client, or answer data in browser storage or in the Worker.
- Send `SortBy` on `/cases/caserecords/` (R10).
- Call SchemeServe from an agent session. Nic saves each response in `inputs/`.

## Success criteria

1. `pnpm test` and `pnpm build` pass.
2. On localhost, signed in to dev, Nic opens a scheme, lists its case records with a status filter, and opens a case from the list.
3. Nic finds a case by a client name search, and opens it.
4. The case context shows the latest record, every record of the history, the answers with question text, and the referrals.
5. Nic changes the status of a dev case. The step shows before and after from the record. The consequences block shows the rule test at the target status. After Confirm, the result is done, and the read-back shows the new status.
6. Nic changes the status of a referred dev case to a status that the rules hold. The result is held, and the referral reasons show.
7. On live, the case views work, and the client sends no call other than GET.
8. E6 has a GLM 5.3 run recorded in `docs/model-results.md`. Nic accepts its result before the UI calls the model.
9. On dev, Nic types "Put case N on User Saved". Assist opens the case and shows the proposal. It writes nothing until Confirm.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A status change on labs or beta emails a real broker or client. | High | The Confirm box and the `emails-are-real` warning say so. The consequences block lists the emails that the rules would send. Nic decides each Confirm. A Core request for a working email redirect is an open question. |
| The legacy library changes the status in a way that the read-back does not see, such as a new record. | Medium | The read-back also reads the history. A new record after the change shows as a side effect. |
| The scheme list is large. | Low | One page at a time, newest first, with filters. The count shows. |
| A client search returns 403 because one client fails the access check. | Medium | Show the 403 with Core's reason. Ask the person to type more of the name. |
| The consequences block differs from the platform. | Medium | The block says it is Assist's reading. The read-back and the referrals show what the platform did. |
| The model picks the wrong kind or status. | Medium | Code checks every field. The proposal shows before Confirm. E6 measures the rate before the UI calls the model. |

## Open questions

1. Entry checks, not blockers. Nic approved the spec on 2026-11-26 with these two still to run:
   - Before the phase 1 task for the scheme list: request 3 with `StartDate` 2026-11-20. If `totalItemCount` stays at 139, Core ignores the date filter, and the find panel drops the date controls.
   - Before phase 2: folder 2, one status change on a dev test case. It confirms the reply shape, the status text after the change, and whether a change makes a new record.
   - Results, 2026-11-27. The date filter applies: 73 of 139 records. Folder 2: the reply is a `CaseRecordResponse`, `recordStatus` is display text, and the change makes no new record. See questions 48 and 49 in [Core Contract Questions](../../core-contract-questions.md#cases-and-quotes).

Answered on 2026-11-26:

1. 7b: with Nic's first token the referred record returned an empty list. With a token of a higher referral level it returned one referral at level 9. See the Referrals and Referred flag rows in [Facts from Core](#facts-from-core).
2. A client's records on another scheme: show them, with a mark. Nic decided this on 2026-11-26.
3. Invited: the admin screens show one status, "Pending / Invited". So Invited is `Pending`, and the renewal convention is a status change to `Pending`. The status picker shows "Pending (Invited)". Nic showed this on 2026-11-26.
4. Design: a Claude Design pass first. See [Decisions for this slice](#decisions-for-this-slice).
5. R11: yes. The stub is in `docs/core-issues/`.
6. Scheme list rows: one row for each record.
7. E6 inputs: the agent drafts, and Nic edits.
8. Clef: E6 measures both.

## Follow-ups

1. Rule statuses that are not case statuses. The admin status list of a rule also has "Referral" and "On Save Questions". `:setstatus` does not accept them. In this slice, check how the slice 3 rules view, its run order, and its rule test handle a rule filed under either one. The slice 3 domain code has no match for either name. Nic asked for this on 2026-11-26.
