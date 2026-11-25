---
name: query-docs
description: Looks up information in docs/. Use at the start of any task that may be answered or informed by existing documentation before searching the codebase or asking the user.
---

# Query Docs

## Overview

`docs/` is an OKF v0.1 knowledge bundle. The index provides progressive disclosure — read it first, then drill into relevant concept files. This keeps context lean: load only what answers the question, not the whole directory.

## When to Use

- Before implementing anything that might already be documented (patterns, conventions, stack choices)
- When a task references a concept by name (e.g. "use the explicit request state pattern")
- Before asking the user a question that the docs might already answer
- When reviewing code that uses patterns or utilities described in the docs

**When NOT to use:** Writing or updating docs — use `update-docs` instead.

## The Query Workflow

### Step 1: Read the index

Always start here:

```
docs/index.md
```

The index lists every concept with a one-line description. Scan it to identify which files are relevant to the question. Do not read files the index description already rules out.

### Step 2: Read only the relevant files

Open the files identified in Step 1. The frontmatter `description` and `tags` fields narrow relevance further — if the description doesn't match, skip the file.

Do not read every file in `docs/` speculatively. Read the minimum needed to answer the question.

### Step 3: Answer from the docs

Synthesize the answer from the content you read. When quoting or paraphrasing a specific rule or pattern, cite the source file:

```
Per docs/coding-standards.md: <the specific rule, quoted or closely paraphrased>.
```

### Step 4: Fall back when docs are insufficient

If the docs don't fully answer the question:

1. Check the codebase for concrete examples (docs often reference specific source paths — follow those).
2. If still uncertain, ask the user — state what the docs say and what gap remains.

Do **not** invent answers that contradict or extend beyond what the docs say without flagging it explicitly.

## Type Reference

When scanning results, use the `type` field to route quickly:

| Type | Expect |
|------|--------|
| `Reference` | Factual lookups — structures, lists, types |
| `Guide` | Step-by-step instructions with code examples |
| `Standard` | Rules the team must follow (`Must` / `Should` / `May`) |
| `ADR` | A decision and its rationale — read to understand *why*, not just *what* |

## Common Queries

| Question | Start with |
|----------|-----------|
| What coding rules apply? | `docs/coding-standards.md` |
| What should I check for in a security review? | `docs/security-checklist.md` |
| What should I check for in a performance review? | `docs/performance-checklist.md` |
| How are tests structured in this project? | `docs/testing-patterns.md` |
| How does the branching/PR workflow work? | `docs/trunk-based-development.md` |
| How does the harness stay in step with this project? | `docs/harness-maintenance.md` |

This table is a starting point — as this project grows its own docs (data-access patterns, UI component catalogs, domain-specific conventions, etc.), add a row per doc via `update-docs` so this lookup stays a genuine shortcut instead of going stale.

## Red Flags

- Reading every file in `docs/` when a targeted lookup would suffice
- Answering a question about project conventions without checking the docs first
- Contradicting a `Must` rule from `docs/coding-standards.md` without flagging it as a deviation
- Treating docs as authoritative when the codebase diverges — note the discrepancy and ask the user
