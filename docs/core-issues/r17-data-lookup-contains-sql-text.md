---
type: Reference
title: "R17: The data lookup contains routes put the route value into the SQL"
description: A Core request, security. The two DataLookupsApi contains routes add the route value to their SQL statement as text, not as a parameter. The guard rejects the wrong character.
tags: [api, reference, security]
timestamp: 2026-11-30T00:00:00Z
---

# R17: The data lookup contains routes put the route value into the SQL

Status: stub. Not raised yet. Nic raises it with the Core team. Priority: high, because it is a security defect of the same class as [R16](/docs/core-issues/r16-insurer-search-sql-text.md).

## Problem

SchemeServe.DataLookupsApi has two routes that find the rows of a data lookup where a column holds a value:

- `GET /datalookups/{id}/column/{column}/contains/{value}`
- `GET /datalookups/{id}/column/{position:int}/contains/{value}`

Both routes build the `WHERE` clause with the route `value` inside the SQL text, between single quotes. The value is not a parameter. A user with read access to data lookups can put a `'` in the value and change the statement that the database runs. This is the SQL injection class of defect.

The service has a guard, but it rejects `]` only. The value sits between `'` characters, so `]` is the wrong character to reject.

## Evidence

Core at commit `96789ef9a`, master, 2026-11-30.

| File and line | What it shows |
|---|---|
| `SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:203`, `:245` | The two routes. Both use `ReadAuthorise` and pass the route `value` to the service. |
| `SchemeServe.DataLookupsApi/BLL/DataLookupService.cs:187` | The guard throws when the value holds `]`. It does not check `'`. |
| `SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:215` | With `AllowPartialMatch`, the code adds `LIKE '{value}%'` to the `WHERE` text. |
| `SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:219` | Otherwise the code adds `= '{value}'` to the `WHERE` text. |
| `SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:63` | The list search of the same file sets `param["Search"]` and uses a parameter. This is the pattern for the fix. |

The column name in the same clause is safe. The code takes it from the table's own column list (`DataLookupDb.cs:192-201`), and the create routes reject `]` in a column name (`DataLookupService.cs:99`, `:165`).

## Proposed change

1. Pass the value as a parameter, for example `@Value`.
2. Use `= @Value` for an exact match, and `LIKE @Value + '%'` for a partial match.
3. Escape `%`, `_`, and `[` in the value if a partial match must treat them as literal characters.
4. Keep the `COLLATE` clause for a case-sensitive match. It works with a parameter.
5. Remove the `]` guard on the value, or keep it only if a caller needs it for another reason.

## How this was found

Nic raised R16 on 2026-11-30, and the Core team fixed it the same day (`96789ef9a`, SCH-9476). Assist then searched Core more widely for request values in SQL text. The search found this defect and [R18](/docs/core-issues/r18-default-setting-key-sql-text.md). The search used patterns and a manual trace, so it does not prove that no other case exists.

## Effect on Assist

- None at present. Assist does not call the contains routes.
- Do not use these routes in Assist until the fix is on every environment.

## Related

- [Core requests](/docs/core-issues/README.md).
- [R16](/docs/core-issues/r16-insurer-search-sql-text.md), the same class of defect in SchemeServe.InsurersApi.
