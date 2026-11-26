---
type: Reference
title: "R12: Scheme PATCH always fails"
description: A Core request stub. PATCH /schemes/{id} always returns 500 NotImplementedException after it writes the scheme row, so no route adds an insurer to an existing scheme.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R12: Scheme PATCH always fails

Status: stub. Nic has not raised it with the Core team yet.

## Problem

`PATCH /schemes/{id}` always returns 500 `NotImplementedException`.
The handler applies the patch and writes the scheme row.
Then it always calls `SchemeSettingsService.Update`, and that method only throws.
The code that adds and removes scheme insurers comes after that call, so it never runs.

No other route adds an insurer to an existing scheme.
`POST /schemes/` links insurers only when it creates a scheme.

## Evidence

Core at commit `247c7db`, and again at `e4dafc793`, master, 2026-11-26. The lines are the same. `SA` is `SchemeServe.SchemesApi`.

| File and line | What it shows |
|---|---|
| `SA/BLL/SchemesService.cs:105` | The patch is applied to the scheme in memory. |
| `SA/BLL/SchemesService.cs:106` | `_schemes.Update` writes the scheme row. |
| `SA/BLL/SchemesService.cs:107` | `_schemeSettings.Update` is called for every patch. |
| `SA/BLL/SchemeSettingsService.cs:53-56` | `Update` throws `NotImplementedException`. It has no other code. |
| `SA/BLL/SchemesService.cs:109-125` | The add and remove of scheme insurers. It never runs. |
| `SA/DAL/SchemeInsurersData.cs:28-36` | The insert into `SchemeInsurers`. Only the create and this patch call it. |
| `SA/BLL/SchemesService.cs:48` | `POST /schemes/` links the insurers of a new scheme. |

Calls on dev:

- 2026-10-13, the experiment's config probe: a `replace` of `/policyLengthInMonths` returned 500 `NotImplementedException`. The read after it showed the new term. So the scheme row is written before the 500.
- 2026-11-26, scheme 72154: `[{ "op": "add", "path": "/insurers/-", "value": <id> }]` with `Content-Type: application/json-patch+json` returned 500 `NotImplementedException`. The stack trace names `SchemeSettingsService.cs:55` and `SchemesService.cs:107`. The scheme read after it held the same 9 insurer ids. Only `modifiedLastDate` changed, to the time of the call. So the row write ran and the insurer add did not. Nic saved the responses in `inputs/Assist slice 2 - add an insurer to a scheme.postman_collection.json`, requests 1, 4, and 5.

## Second fault

The patch writes the scheme row before it fails. No transaction covers the two calls.
A caller that gets 500 cannot know if the row changed.
For a `replace` of a scheme field, the change stays.

## Proposed change

`PATCH /schemes/{id}` calls `SchemeSettingsService.Update` only when the patch changes `schemeSettings`, or `Update` is built.
The row write and the insurer change share one transaction.
A smaller option is a route only for scheme insurers, for example `POST /schemes/{id}/insurers` and `DELETE /schemes/{id}/insurers/{insurerId}`.
The Core team chooses the change.

Check one more line when the patch runs: `SchemesService.cs:113-122` casts each insurer value with `(int)op.value`.
Newtonsoft reads a JSON number into an `object` as a `long`, so this cast can throw.

## Effect on Assist

- Slice 2, plan Task 25: `scheme.add-insurer` shows the proposal, but Confirm is blocked with "SchemeServe's API cannot add an insurer to a scheme yet." Part B waits for R12.
- The first panel feature in the [Rewrite Brief](/docs/rewrite-brief.md) attaches an insurer to each scheme. It also waits for R12.
- A scheme copy is not affected. It sends the insurer ids in the `POST /schemes/` body.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R12.
- [Plan: Slice 2, scheme edit](/docs/specs/done/slice-2-scheme-edit-plan.md), Task 25.
