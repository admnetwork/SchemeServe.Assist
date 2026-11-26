---
type: Guide
title: "Spec stub: Scheme context and checks design"
description: A stub to revisit the design of the open-scheme view, part 1 Context and part 2 Checks, after slice 1. It lists what the build added or changed beside design A02 and B02, and the questions for a design pass.
tags: [spec, idea, design, scheme, checks]
timestamp: 2026-11-26T00:00:00Z
---

# Spec stub: Scheme context and checks design

Status: idea. Nic asked for this stub on 2026-11-26, after his dev test of slice 1 phase 5. Not planned yet.
Sources: design `A02` and `B02` in `design/handoff/assist-main-screen/`, [Plan: Slice 1](../doing/slice-1-domain-library-plan.md) Tasks 15 to 19.

## Why

The handoff designs a scheme source as context for a change. Slice 1 uses it to open a scheme with no change, and adds a check list that the handoff does not design.
The build follows A02 where it can. The items below were decided during the build, not in a design pass.

## What the build has now

- Part 1: one scheme row, open in place. Page rows, and one line for each question: plain text, form name, type label.
- The two pages that SchemeServe generates, `PageCalculation` and `PageUnderwriting`, show only in Debug.
- Part 2: the Code badge with a summary line, then problems, notes, and checks that did not run. A closed list holds the checks that passed. A row shows 5 findings, then "Show N more".
- A Debug switch for local dev and `AdmSuperUsers`. It shows Core sources, API paths, field names, and finding targets.
- A theme control with System, Light, and Dark. The handoff has none.

## Departures from A02 and B02 to review

1. No "N more questions on this page" or "N more pages" rows. Each open page lists every question.
2. No "change lands here" marker, because opening a scheme makes no change. Slice 2 needs it.
3. The scheme id shows as the number, not in the form `SCH-20418`.
4. The check list has no component in B02. Its states, "Problem", "Note", "Not run", and "Passed", have no designed style.
5. A cut question text shows in full only through `title`. A keyboard user cannot see it.
6. The Debug switch and the theme control in the top bar have no design.

## Questions for the design pass

- Should the check list be a component in B02, with its states in light and dark?
- What should the scheme row show when a change is open on it, as in slice 2?
- How should a person read a cut question text from the keyboard?
- Where should Debug and theme sit when the frame is narrow?
- Should a Claude Design brief cover these, as `design/PROMPT-loop-workspace.md` did for the frame?

## Not in scope

The checks themselves, their rules, and their Core sources. Those stay in [Spec: Slice 1](../doing/slice-1-domain-library.md).
