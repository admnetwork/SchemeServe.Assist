---
type: Reference
title: "R19: A paged search of the rows of a data lookup, in a fixed order"
description: A Core request. Assist needs to find rows of a large data lookup without a read of the whole lookup. The contains routes match the start of a value only and have no paging, and the paged read has no fixed row order.
tags: [api, reference]
timestamp: 2026-12-01T00:00:00Z
---

# R19: A paged search of the rows of a data lookup, in a fixed order

Status: stub. Not raised yet. Nic raises it with the Core team. Priority: medium. It depends on [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md), the security fix of the same routes, which comes first.

## Problem

Assist shows a data lookup in its Context panel (plan Task 9af). Some lookups are large, so Assist reads 50 rows at a time and never the whole lookup (Nic, 2026-12-01). The person must be able to find a row in such a lookup. Core cannot do this today:

1. **The contains routes match the start of a value only.** With `AllowPartialMatch`, the filter is `LIKE '{value}%'`. A search for a word inside a value finds nothing.
2. **The contains routes have no paging.** They return every row that matches, in one reply. A short search on a large lookup returns most of the lookup.
3. **The paged read has no fixed row order.** When the lookup has no `OrderBy` column, Core sorts by a row number that it gives with `ORDER BY (SELECT 0)`, which is no order. The next page can repeat a row or miss a row.
4. **The paged read ignores `SortBy`.** The check is true only when `SortBy` is blank and is also a column name, which cannot occur.

## Evidence

Core at commit `96789ef9a`, master, 2026-11-30. Paths are under `SchemeServe.DataLookupsApi/`.

| File and line | What it shows |
|---|---|
| `Controllers/DataLookupsController.cs:203-240`, `:245-279` | The two contains routes. The route by column number gives 404 when no row matches. The route by column name gives 200 with no rows. |
| `DAL/DataLookupDb.cs:215` | A partial match is `LIKE '{value}%'`: a match on the start of the value only. |
| `DAL/DataLookupDb.cs:243` | The contains query returns every matching row. The only limit is `TOP 1` with `ReturnOnFirstMatch`. |
| `Models/DataLookupOptions.cs:5-10` | The contains options have no `Size` and no `Skip`. |
| `DAL/DataLookupDb.cs:137-138` | The `SortBy` check needs a blank `SortBy` that is also a column name, so `SortBy` is never used. |
| `DAL/DataLookupDb.cs:143-150`, `:165-174` | Without an `OrderBy` column, the order is `RowNumber`, from `ROW_NUMBER() OVER(ORDER BY (SELECT 0))`. |
| `Models/DataLookupPageOptions.cs:9-10` | A read with no query string returns up to 100,000 rows. |

## Proposed change

1. Add `Search` (and optionally `Column`) to the paged read `GET /datalookups/{id}`, with `Size` and `Skip`. Match any part of a value: `LIKE '%' + @Search + '%'`, with the value as a parameter, as R17 asks. Escape `%`, `_` and `[` in the value. With no `Column`, match any column.
2. Return the count of the matching rows, so that the person can see how many rows match.
3. Give the paged read a fixed order. Use the `OrderBy` column when there is one. Otherwise use a stable key of the table, such as its identity or physical row order, not `ORDER BY (SELECT 0)`.
4. Correct the `SortBy` check at `DataLookupDb.cs:137` to `!string.IsNullOrWhiteSpace(options?.SortBy) && columns.Any(...)`.

## Effect on Assist

- Until this is done, Assist reads a lookup 50 rows at a time. Its search box filters only the rows already read, and the viewer says that "More" can repeat or miss a row.
- Assist does not call the contains routes (R17).
- When this is done on every environment, the viewer search can send `Search` and page through the matches.

## Related

- [Core requests](/docs/core-issues/README.md).
- [R17](/docs/core-issues/r17-data-lookup-contains-sql-text.md), the SQL text of the same routes.
