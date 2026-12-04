---
name: update-docs
description: Adds or updates a concept in docs/. Use when writing new documentation, updating an existing doc, or converting content to OKF format. Ensures every doc is OKF-conformant and index.md stays accurate.
---

# Update Docs

## Overview

All documentation in this repo lives in `docs/` and must conform to the Open Knowledge Format (OKF v0.1). Every concept file needs valid YAML frontmatter with a `type` field. The `index.md` is a directory listing — it must stay up to date whenever a doc is added, renamed, or removed.

## When to Use

- Adding a new documentation page
- Updating or expanding an existing doc
- Converting freeform content into OKF-conformant format
- Removing or deprecating a doc

**When NOT to use:** Answering a question using existing docs — use `query-docs` instead.

## OKF Frontmatter Reference

Every non-reserved `.md` file (i.e. not `index.md` or `log.md`) must open with:

```yaml
---
type: <Type>          # REQUIRED — see type guide below
title: <string>       # display name
description: <string> # one sentence, used in index.md
tags: [<tag>, ...]    # cross-cutting categories
timestamp: <ISO 8601> # date of last meaningful change
---
```

### Type Guide

Pick the type that best fits the content:

| Type | Use for |
|------|---------|
| `Reference` | Factual lookups — structures, lists, type definitions, stack choices |
| `Guide` | How-to content with code examples and step-by-step instructions |
| `Standard` | Rules and conventions the team must follow |
| `ADR` | Architecture Decision Records — a decision, its context, and rationale |

Types are free-form strings. Use these four for consistency unless a genuinely different category is needed.

### Tags

Use lowercase, hyphenated tags. Extend the starter list below as this project's docs grow. Keep tags consistent rather than inventing a near-duplicate. The current list is in the "Common tags" section of `docs/documentation-system.md`. Add a genuinely new tag there when you introduce it:

`architecture`, `api`, `adr`, `auth`, `cli`, `guide`, `patterns`, `permissions`, `reference`, `stack`, `standards`, `state`, `validation`

## The Workflow

### Step 1: Load the index

Read `docs/index.md` to understand what already exists. Check whether the concept you're writing is new or an update to something listed.

### Step 2: Determine placement

- One doc = one concept. Do not combine unrelated topics in one file.
- Use a descriptive kebab-case filename (e.g. `request-batching.md`).
- Concept docs live flat in `docs/`. The only subdirectories are `docs/specs/` (feature spec snapshots) and `docs/intent/` (intent docs from `interview-me`, after the user approves them). Neither holds OKF concept files and neither is listed in `index.md`.

### Step 3: Write the frontmatter

Pick `type`, write a one-sentence `description` (this appears verbatim in `index.md`), choose `tags`, and set `timestamp` to today's date in `YYYY-MM-DDT00:00:00Z` form.

### Step 4: Write the body

Prefer structured markdown — headings, lists, tables, fenced code blocks. Avoid freeform prose where structure works better. These headings have conventional meaning when applicable:

| Heading | Purpose |
|---------|---------|
| `# Schema` | Fields or columns of an asset |
| `# Examples` | Fenced code examples |
| `# Citations` | Numbered external sources |

Cross-link to other concepts using bundle-relative paths:

```markdown
See [Some Other Page](/docs/some-other-page.md) for a related concept.
```

### Step 4b: Add a table of contents (when justified)

Add a ToC immediately after the `# Title` heading when the doc has **four or more second-level headings** (`##`). Use a plain markdown list of anchor links:

```markdown
# Title

- [Section one](#section-one)
- [Section two](#section-two)
- [Section three](#section-three)
- [Section four](#section-four)
```

Anchors are lowercase, spaces replaced with hyphens, punctuation stripped. Do not add a ToC to short docs. If a reader can scan the whole doc in under 30 seconds, the ToC adds noise without value.

### Step 4c: Run the ASD-STE100 linter

Run the linter on the doc before you save it as final. Fix each hard violation and run the linter again until it reports 0.
The `asd-ste100` skill (read `.agent/skills/asd-ste100/SKILL.md`) gives the command, the `STE_LINT` override, and what to do when the script is missing.
Do not commit a doc that has hard violations. `/ship` runs the same check on each changed doc under `docs/`.

### Step 5: Update index.md

`docs/index.md` is a bullet-list directory per OKF §6. When adding a new doc, insert it under the matching section heading in the format:

```markdown
* [Title](filename.md) - description from frontmatter
```

When updating a doc, update the description in `index.md` if it changed. When removing a doc, remove the bullet entry.

Do **not** add frontmatter to `index.md` (the `okf_version` block already present is the only permitted exception at the bundle root).

### Step 6: Commit

Use the `docs` commit type. Keep the subject lowercase:

```
docs: add guide for request batching
docs: update explicit-request-state-pattern with RemoteData usage
docs: remove deprecated patch-requests page
```

## Checklist

- [ ] Frontmatter is present and has a non-empty `type`
- [ ] The ASD-STE100 linter reports 0 hard violations on the doc
- [ ] `description` is a single sentence (used verbatim in index.md)
- [ ] `timestamp` reflects today's date
- [ ] `index.md` bullet updated (added, changed, or removed)
- [ ] Cross-links use bundle-relative paths (`/docs/filename.md`)
- [ ] Commit message uses `docs:` prefix with a lowercase subject

## Red Flags

- Writing a doc with no frontmatter
- A `type` field that is empty or missing
- index.md still showing the old description after a doc update
- Two docs covering the same concept (merge them)
- Frontmatter on `index.md` beyond the root `okf_version` block
