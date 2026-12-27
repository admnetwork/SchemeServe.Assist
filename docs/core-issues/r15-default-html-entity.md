---
type: Reference
title: "R15: A choice default stored with an HTML entity fails Core's own options check"
description: A Core request stub. The 2313 set on labs stores the default of two DropDown questions with an HTML entity in place of the pound sign. The options have the sign itself, as in "£2,500". :initialise sends the stored default, and :validate-all refuses it.
tags: [api, reference]
timestamp: 2026-11-30T00:00:00Z
---

# R15: A choice default stored with an HTML entity fails Core's own options check

Status: stub. Nic has not raised it with the Core team yet. Found in Nic's fourth labs run of a real pub presentation on scheme 2313 (Task 9q).

## Problem

The published 2313 set on labs gives two DropDown questions, `Signs` and `PropertyOpen`, the default `&#163;2,500`.
Their options are `£2,500` to `£20,000`, with no HTML entity.
`:initialise` returns the default as the set stores it.
`:validate-all` then refuses it with "Value is not a valid option (£2,500|…)", because the options check compares the value with the option values.
So a quote that keeps the scheme default is invalid, and the person sees two "Invalid" decisions that no fact caused.

The cause of the encoding is not known. A save of the default through a form that encodes HTML is one possible cause.

## Evidence

Core at commit `e4dafc793`, master. `VD` is `SchemeServe.QuoteApi/DAL/ValidationData.cs`.

| Source | What it shows |
|---|---|
| `VD:254`, `VD:266` | The default of a question or a column is `DefaultValue` as stored, with no decode. |
| `VD:358`, `VD:364`, `VD:370` | The options check joins the option values and refuses any other value with "Value is not a valid option". |
| The 2313 set exports of labs, 2026-11-28 and 2026-11-29 (in `inputs/`, not committed) | `defaultValue` is `&#163;2,500` on both questions. The option keys and values are `£2,500` and up. |
| The labs `:initialise` reply of 2313 (in `inputs/`, not committed) | The default goes out as `&#163;2,500`. |

## Proposed change

Store the default as plain text, the same as the option values, or decode it before `:initialise` returns it.
Check the other sets for defaults with an HTML entity.
The Core team chooses the change.

## Effect on Assist

Task 9q works around it.
Before a scheme default of a DropDown, a Radio, or a FileLookup goes into the body, Assist checks it against the options.
When the default is not an option, and its decoded HTML entities give exactly one option, the body sends that option.
Any other default goes out as before.
The before value of a proposal still shows the default as Core sent it.

## Related

- [Core requests](/docs/core-issues/README.md) lists every request.
- [Plan: Slice 5, Task 9q](/docs/specs/doing/slice-5-ingestion-and-quotes-plan.md#task-9q-values-that-fit-no-option-a-second-fact-with-the-same-answer-and-a-copy-of-the-review).
