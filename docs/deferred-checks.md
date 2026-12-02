---
type: Reference
title: Deferred checks
description: The manual checks that Nic chose not to do yet, mostly unhappy paths. Each one names its slice, its task, and what it would prove. A deferred check does not block its slice.
tags: [reference, testing]
timestamp: 2026-12-02T00:00:00Z
---

# Deferred checks

Nic does not have time for every manual check. He chose to defer the checks below. A deferred check does not block its task, its checkpoint, or its slice. The plan marks each one "Deferred" and links here.

The tests of each task still cover the behaviour offline. A deferred check is the manual check in the UI only.

To do a check later:

1. Do the check in the UI.
2. Change "Deferred" back to "- [x]" in the plan, with the date and the scheme.
3. Remove the row from this file.

## Slice 7, scheme export and import

Plan: [Slice 7, scheme export and import](specs/doing/slice-7-scheme-export-import-plan.md). Deferred by Nic on 2026-12-02.

| Task | Check | What it proves |
|---|---|---|
| Task 3 | Export one risk group in each shape on labs. | A risk-group cut downloads as a zip, as separate files, and with `summary.md`. |
| Checkpoint 1 | Export a risk-group cut on labs in each shape. | The same, at the checkpoint. The whole-set export is done. |
| Task 4 | Export the rules of one insurer on labs and read the summary. | A cut by insurer holds the rules of that insurer and of insurer 0. |
| Task 8 | Edit the proposal on dev and see Confirm blocked, then ready. | An unresolved mapping blocks Confirm until the person resolves it or leaves out each unit that needs it. |
| Task 12 | Import two batches on dev in two sessions. | A later batch adds to the scheme of the first batch through the import map. |
| Checkpoint 4 | Import a large scheme in batches on dev. | The same, at the checkpoint. The whole-scheme import is done. |
| Task 17 | Map the labs bundle of scheme 8258 and switch a lookup between the empty create and the full create. | The person can go back from the empty create to the full create without Undo. |
