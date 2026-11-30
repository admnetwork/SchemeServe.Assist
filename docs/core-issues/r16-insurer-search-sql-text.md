---
type: Reference
title: "R16: The insurer search puts its text into the SQL"
description: A Core request, security. GET /insurers/ adds the Search text to its SQL statement as text, not as a parameter. The fix is a parameter, as the lookup search does.
tags: [api, reference, security]
timestamp: 2026-11-30T00:00:00Z
---

# R16: The insurer search puts its text into the SQL

Status: done on master, `96789ef9a` (SCH-9476), 2026-11-30. Nic raised it on 2026-11-30. Priority: high until the fix is on every environment, live included.

## Problem

`GET /insurers/` with a `Search` option builds its `WHERE` clause with the search text inside the SQL text. The text is not a parameter. A user who can call the route can change the statement that the database runs. This is the SQL injection class of defect.

The lookup search of the same platform uses a parameter for the same kind of filter, so the pattern for the fix is already in Core.

## Evidence

Core at commit `e4dafc793`, master, 2026-11-26.

| File and line | What it shows |
|---|---|
| `SchemeServe.InsurersApi/DAL/InsurersDb.cs:59-63` | When `options.Search` is not empty, the code adds `LIKE '%{options.Search}%'` for `Name` and for `Fullname` to the `WHERE` text. |
| `SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:63`, `:95` | The lookup search sets `param["Search"] = $"%{search}%"` and the SQL uses `LIKE @Search`. |

A search of Core for the same pattern (`LIKE '%{`) found it in `InsurersDb.cs` only. A wider search on 2026-11-30 for other forms of request text in SQL found [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md) and [R18](/docs/core-issues/r18-default-setting-key-sql-text.md).

## Proposed change

Pass the search text as a parameter, for example `@Search` with the value `%<text>%`, and use it in both `LIKE` tests. Escape `%`, `_`, and `[` in the text if a literal match is wanted. Then search Core for other SQL that holds request text, not only this pattern.

## Effect on Assist

- None at present. Assist never sends `Search` to `GET /insurers/`. It reads the whole insurer list of the account and compares names in the browser (slice 7 Task 10, found while building it).
- Keep it that way until the fix is on every environment.

## Related

- [Core requests](/docs/core-issues/README.md).
- [Slice 7 plan, Task 10](/docs/specs/doing/slice-7-scheme-export-import-plan.md).
