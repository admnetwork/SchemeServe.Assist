---
type: Reference
title: "R10: Case records list fails on a sort column"
description: A Core request stub. GET /cases/caserecords/ returns 500 when SortBy names a column that its table variable already has, such as EndorsementId.
tags: [api, reference]
timestamp: 2026-11-26T00:00:00Z
---

# R10: Case records list fails on a sort column

Status: stub. Nic has not raised it with the Core team yet.

## Problem

`GET /cases/caserecords/?Cases=<id>&Skip=0&Size=100&SortBy=EndorsementId&SortDirection=ASC` returned 500 on dev on 2026-11-26.
`GetList` declares a table variable with a fixed set of columns.
When `SortBy` names a property of `DboCaseRecord`, Core adds that column to the table variable again.
A `SortBy` that names one of the fixed columns gives a duplicate column, and the SQL fails.
The fixed columns are `EndorsementId`, `AccountId`, `MasterAccountId`, `SharedToMasterAccountId`, `SchemeId`, `SchemeSiteId`, and `ClientId`.

## Evidence

Core at commit `247c7db`. `CA` is `SchemeServe.CasesApi`.

| File and line | What it shows |
|---|---|
| `CA/DAL/CaseRecordsDb.cs:208` | `GetSortBy<DboRecord>` gives the sort column when `SortBy` names a property. |
| `CA/DAL/CaseRecordsDb.cs:210-211` | `sortColumnDefinition` and `sortColumnSelect` add the sort column to the table variable and to its `SELECT`. |
| `CA/DAL/CaseRecordsDb.cs:216-218` | The table variable already declares the fixed columns, `EndorsementId` first. |
| `SchemeServe.Libs/SchemeServe.Core.Data/DataMapper/Db.cs:418-424` | With no `SortBy`, Core uses `ORDER BY 1`, the first column. |
| `CA/DAL/CaseRecordsDb.cs:95-119` | The endorsements route of a case record has no table variable. It does not have this fault. |

## Proposed change

Add the sort column only when the table variable does not already have it.
Or sort by the column that the table variable already holds.
The Core team chooses the change.

## Effect on Assist

`getLatestCaseRecord` in `ss-assist-app/src/client/cases.ts` sends no `SortBy` and no `SortDirection`.
The default order is `ORDER BY 1`, which is by `EndorsementId`, the case record id.
The choice of the latest record does not use the order. So Assist needs no change when R10 ships.

## Related

- [Core requests](/docs/core-issues/README.md) lists R1 to R10.
- [Core Contract Questions](/docs/core-contract-questions.md), question 47.
