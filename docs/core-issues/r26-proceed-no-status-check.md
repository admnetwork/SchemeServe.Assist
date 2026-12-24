---
type: Reference
title: "R26: The proceed route shows no check of the present status"
description: A Core request stub. POST /quote/{id}:proceed sets a case record to Pending for each group down to Clients, and the Core source shows no check of the status before.
tags: [api, reference, quote, security]
timestamp: 2026-12-24T00:00:00Z
---

# R26: The proceed route shows no check of the present status

Status: stub. Not raised yet. Not proved with a call.

## Problem

`POST /quote/{caseRecordId}:proceed` sets a case record to Pending, runs the rules, and makes the documents.
Each access group from Clients up can call it.
The Core source shows no check of the status that the record has now.
So a broker or a client can possibly move a case from On Cover, Cancelled, or Declined back to Pending.

## Evidence

Core at commit `8274e3ec7`. `QA` is `SchemeServe.QuoteApi`. `BA` is `SchemeServe.BaseApi`.

| File and line | What it shows |
|---|---|
| `QA/Controllers/QuoteController.cs:156-170` | The route has `ClientAccess`. It reads the record, then it calls `SetStatus` with Pending. |
| `BA/PermissionsJson/Clients.json`, `AgentPowerUsers.json` | The two groups have the permission `/quote/{caseRecordId}:proceed`. |
| `QA/BLL/CaseRecordCreationService.cs`, `SetStatus` | Only the target On Cover gets a check. The target Pending gets none. |
| `QA/BLL/CaseRecordCreationService.cs:2522-2551`, `CanGoOnCover` | For comparison: On Cover refuses a wrong status, a referred record, and a case with a later quote. |

## What nobody proved

- `SetStatus` calls `SetStatusNoDocumentsIfReferredOrDeclined`. The source of this method is not in the Core repository. It can hold a check.
- The first line of the route reads the record with the token of the user. That read stops a record that the user may not read. It does not look at the status.
- No call to the route was made for this request.

## How to prove it

The read-only way shows only if it occurred before. It cannot prove that Core permits it now.

1. On dev, Nic opens the history of a synthetic case that a broker or a client used, with `GET /cases/{id}/history` or on the case screen.
2. Look for a record that went from On Cover to Pending, and for the user who changed it.

Only a write can give the full proof. Nic decides if he does it, with a synthetic case on dev and a scheme that sends no email to a real person:

1. Sign in as an agent user. Read the record of a synthetic case that is On Cover.
2. Call `:proceed` one time.
3. Read the record again. The status On Cover shows that Core has a check. The status Pending shows that it has none.

A developer with the source of the library can also read the method. That needs no call.

## Requested change

Make `:proceed` refuse a record whose status cannot go to Pending, with status 400 and a message, as `CanGoOnCover` does.
The Core team decides the statuses, because other clients can use the route.

## What Assist does until then

Below Administrators, Assist offers Pending only from Draft, Quotation, User Saved, and More Info.
This is a rule of Assist, not of Core. It is in `ss-assist-app/src/domain/case/status-access.ts`.
It does not stop a call that another client makes.

## Related

- [R11](/docs/core-issues/r11-setstatus-ignores-email-redirect.md), the other request about a status change.
- [Core requests](/docs/core-issues/README.md).
