---
type: Reference
title: "R11: Status change ignores the email redirect"
description: A Core request stub. POST /quote/{id}:setstatus accepts sendAllEmailsTo, action, and reRunRating, and reads none of them. So a status change on labs or beta emails the scheme's own recipients.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R11: Status change ignores the email redirect

Status: stub. Nic has not raised it with the Core team yet.

## Problem

`POST /quote/{caseRecordId}:setstatus` takes a `SetStatusRequest` with `status`, `action`, `reRunRating`, `sendAllEmailsTo`, and `autoRenew`.
The service reads only `status` and `autoRenew`.
It always calls the legacy status change, which runs the rules and sends documents and emails, unless the record is referred or declined.
So a status change on labs or beta sends emails to the scheme's own recipients, such as a broker or a client.
A person who sets `sendAllEmailsTo` gets no error and no redirect.

## Evidence

Core at commit `247c7db`. `QA` is `SchemeServe.QuoteApi`.

| File and line | What it shows |
|---|---|
| `QA/Models/SetStatusRequest.cs:7-30` | The request fields and the three `StatusChangeActions` values. |
| `QA/Controllers/QuoteController.cs:198-205` | The route passes the whole request to the service. |
| `QA/BLL/CaseRecordCreationService.cs:2449-2496` | The service reads `request.Status` and `request.AutoRenew` only. |
| `QA/BLL/CaseRecordCreationService.cs:2481-2485` | It calls `SetStatusNoDocumentsIfReferredOrDeclined` with no email or action argument. |
| `ss-intent-assistant/docs/api-shape.md:1170-1173` | The experiment found the same on the branch deployed to dev, 2026-10-14. |

## Proposed change

Pass `sendAllEmailsTo` to the legacy call, so that every email of the change goes to that address.
Honour `action`: `Change_Status_Only` makes no document and no email.
Honour `reRunRating`, or remove it from the request.
The Core team chooses the change.

## Effect on Assist

Slice 4 sends `{ "status": "<label>" }` only, because the other fields have no effect.
The Confirm box and the `emails-are-real` warning say that emails go to the scheme's recipients on labs and beta.
When R11 ships, Assist can send `sendAllEmailsTo` with the signed-in user's email and drop the warning. That change needs Nic's approval.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R11.
- [Core Contract Questions](/docs/core-contract-questions.md), questions 10 and 19.
- [Spec: Slice 4, case status](/docs/specs/doing/slice-4-case-status.md).
