---
type: Reference
title: "Spec: Add a value to a data lookup"
description: A decision on a lookup question gets an "Add to the list" action. Assist reads the lookup, adds one row, replaces the lookup when the person agrees, reads it back, and runs `validate-all` again.
tags: [spec, slice-5, ingestion, lookup]
timestamp: 2026-12-30T00:00:00Z
---

# Spec: Add a value to a data lookup

Status: built, 2026-12-30, on the branch `feat/add-lookup-row`. Nic has not tested it on dev yet.

## The need

A submission can name a value that the lookup of a question does not hold, such as a current insurer. The person then cannot give the true answer. The person must leave Assist to change the lookup.

Case 16837811 shows it on `CurrentInsurer` (labs, lookup 1428). The default "Other / Unknown" is in the lookup, but the platform refuses it ([R25](/docs/core-issues/r25-lookup-answer-with-slash.md)). A row "Other or Unknown" gives a true answer that has no "/".

## What the person sees

1. A decision on a lookup question has the action "Add a value to this list". The value of the fact fills the text box, if there is one.
2. The decision itself shows the lookup name and id, the new row, and the row count before and after. It says that each scheme that uses this lookup gets the value.
3. Confirm writes the lookup. Nothing else writes it.
4. The decision takes the new value as the person's answer. `validate-all` runs again.

## How it works

The save of a note already does steps 1, 3, and 4 (`src/ui/notes/save-note.ts`).

1. Read every row of the lookup just before the write.
2. Stop if the lookup already holds the value. The comparison ignores case and outer spaces.
3. Send `PUT /datalookups/{id}` with the rows of that read and the new row. Send it one time only.
4. Read the lookup again, and compare each row. Show a difference, and offer the file of the sent rows.
5. Put the new options in the open review. Then run `validate-all` again.

`replaceNotesLookup` accepts only a notes lookup. So this task adds a second function with its own guard: the same name, directory, and columns as the read, and exactly one more row.

## Rules

- **Permission:** SchemeServe decides with `UpdateAuthorise` on the route. Assist shows a 403 as "You cannot change this lookup".
- **Overlap:** two persons can change one lookup at the same time, and the last write wins. Nic accepts this risk (2026-12-30).
- **Columns:** the first version adds a row only to a lookup with one column. For a lookup with more columns, Assist does not know the other cells.
- **Column type:** the column must hold text. Core sends each cell as text, so a date or a number can change on its way back.
- **Changed lookup:** if the lookup is not the one that the person saw, Assist sends nothing. It shows the new counts and waits for Confirm again.
- **Characters:** refuse "]" and warn on "/", because Core refuses such an answer (R17, R25).
- **Environments:** the same write rules as other writes. Local dev does not write to live.

## Acceptance

- [x] A test proves that the body holds each old row, in the same order, and one new row.
- [x] A value that the lookup holds sends no write.
- [x] An incomplete read sends no write.
- [x] After Confirm, the option is in the list, and `validate-all` runs again with it.
- [ ] Nic adds "Other or Unknown" on dev, on his copy of scheme 2313, and `validate-all` accepts it.

## Not in this version

- A change or a removal of a row.
- A lookup with more than one column.
