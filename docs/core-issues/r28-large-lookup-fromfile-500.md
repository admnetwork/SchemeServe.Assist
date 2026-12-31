---
type: Reference
title: "R28: The create of a large lookup from a file gives a 500"
description: A Core request stub. POST /datalookups/fromfile gave a 500 for each of three lookups of 1.77 to 2.55 million rows, and no lookup was there after it. No route adds rows to an existing lookup in parts.
tags: [api, reference]
timestamp: 2026-12-31T00:00:00Z
---

# R28: The create of a large lookup from a file gives a 500

Status: stub. Not raised yet. Nobody read the Arden log of the three requests yet, so the cause is not known.

## Problem

An import into dev on 2026-12-31 had three lookups of 1.77 to 2.55 million rows. Their create bodies are about 76, 76, and 122 MB. `POST /datalookups/` cannot take a body of this size, because the server default is about 30 MB. So Assist used the route from a file:

1. `POST /fileuploads/upload` took each file.
2. `POST /datalookups/fromfile` gave a 500 for each file.
3. Assist read the lookups by name after each 500 and found none.

Nic then searched the lookups of the dev account by hand, with all folders open. None of the three is there, not even as an empty name.

We know of no import where this route worked for a lookup of this size.

## What the screen of SchemeServe does

Nic reported this on 2026-12-31:

- In SchemeServe's own screen, the person adds the lookup with its name first. Then the person adds the rows.
- The step that adds the rows times out in the page for such a file. After a refresh of the page, the rows are there.

- On 2026-12-31 the page showed a Cloudflare 520 for one such upload, with Ray ID `a72608676a938eb4`. The page says that there is an unknown error, and tells the person to try again in a few minutes. Nic saw the same page before for such files, and the rows did go in. The row count of this upload is not checked yet.

That page can mislead a client. The upload can still be in progress, and a second try sends the file again. We do not know what a second upload does to the rows.

The route from a file does all of this in one request, and it reads the file first. We do not know that the two have the same cause.

## Evidence

Core at commit `e08358c00`. `DL` is `SchemeServe.DataLookupsApi`.

| File and line | What it shows |
|---|---|
| `DL/BLL/DataLookupService.cs:71` | The create from a file reads the whole file as one string (`GetStringAsync`). |
| `DL/BLL/DataLookupService.cs:79` | It then deserialises the string to the whole lookup. |
| `DL/BLL/DataLookupService.cs:81`, `:96` | Only then does it start the create. |
| `DL/DAL/DataLookupData.cs:48-60` | The create writes the record of the lookup, saves the file archive, and then fills the table with the rows. |
| `DL/BLL/DataLookupService.cs:98`, `:132-136` | After the create, Core reads the lookup with no paging. A lookup of more than 250,000 rows then gives a 400, although the lookup is there. |
| `DL/Controllers/DataLookupsController.cs:34-55` | `POST /datalookups/fromfile`. |
| `DL/Controllers/DataLookupsController.cs:283-318` | `PUT /datalookups/{id}` replaces the whole lookup from one body. |
| `DL/Controllers/DataLookupsController.cs:320-323` | `PATCH /datalookups/{id}` always gives a 404. No other route of the controller adds rows. |

The record of the lookup is written first in the create, and no record was found. So the request most likely failed before the create, in the part that reads and deserialises the file. The log must confirm this.

## What nobody proved

- The cause of the 500. The Arden log of the three requests has it.
- The largest file that the route takes.
- The 400 after the create of a lookup of more than 250,000 rows. It comes from the source only.

## Requested change

One of these two:

1. A route that adds rows to an existing lookup in parts. Assist then creates the lookup with its columns and sends the rows in bodies below the size limit.
2. A `fromfile` that creates the lookup first, loads the rows in the background, and gives a status to read. It must not hold the whole file as one string.

The screen has the same need. It must accept the file, load the rows in the background, and show the progress and the final row count. Then no person sees an error page for an upload that works.

In both cases, the answer to a create must not read all rows again. A lookup of more than 250,000 rows must give a success.

A test creates a lookup of 2.5 million rows and reads its row count.

## What Assist does until then

Assist does not send the rows of a lookup whose create body is over 25 MB (slice 19 Task 28).
It creates the lookup empty, with its columns, and runs the rest of the import. The result names each such lookup, and the person uploads its rows in SchemeServe.
Assist gives one CSV file for each lookup. On 2026-12-31 Nic uploaded the file of 2,548,474 rows on dev, and SchemeServe showed that row count. Nobody compared the values.

## Related

- [R19](/docs/core-issues/r19-data-lookup-paged-search.md), a paged search and a fixed row order for a lookup.
- [Core requests](/docs/core-issues/README.md).
