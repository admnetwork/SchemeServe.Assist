---
type: Guide
title: Documentation System
description: How docs/ is structured using OKF, how to query existing docs, and how to add or update a doc.
tags: [guide, reference]
timestamp: 2026-06-30T00:00:00Z
---

# Documentation System

- [Directory layout](#directory-layout)
- [OKF frontmatter](#okf-frontmatter)
- [Querying the docs](#querying-the-docs)
- [Adding or updating a doc](#adding-or-updating-a-doc)
- [Agent skills](#agent-skills)

## Directory layout

All documentation lives flat in `docs/` — no subdirectories.

| File | Purpose |
|------|---------|
| `docs/index.md` | Catalog of every page; read this first |
| `docs/<concept>.md` | One file per concept, OKF-conformant |

`index.md` is the single entry point. It groups docs by topic and provides a one-line description per page. It has no OKF frontmatter of its own (the `okf_version` block at the top is the only exception).

## OKF frontmatter

Every doc except `index.md` must open with this block:

```yaml
---
type: <Type>          # REQUIRED
title: <string>
description: <string> # one sentence — used verbatim in index.md
tags: [<tag>, ...]
timestamp: <ISO 8601> # date of last meaningful change
---
```

### Types

| Type | Use for |
|------|---------|
| `Reference` | Factual lookups — structures, lists, type definitions |
| `Guide` | How-to content with step-by-step instructions and code examples |
| `Standard` | Rules and conventions the team must follow |
| `ADR` | Architecture Decision Records — a decision, its context, and rationale |

### Common tags

Starter list — extend it as this project's docs grow, keeping tags consistent rather than inventing a near-duplicate:

`architecture`, `api`, `adr`, `auth`, `cli`, `guide`, `patterns`, `permissions`, `reference`, `stack`, `standards`, `state`, `testing`, `validation`

## Querying the docs

1. Read `docs/index.md`. Scan descriptions to identify relevant files.
2. Open only the files that match — the `description` and `tags` fields in their frontmatter narrow relevance further.
3. Cite the source when applying a rule:

```
Per docs/coding-standards.md: <the specific rule, quoted or closely paraphrased>.
```

4. If the docs don't fully answer the question, check the codebase for examples. If still uncertain, ask — state what the docs say and what gap remains.

Do not read every file speculatively. Do not answer questions about project conventions without checking the docs first.

## Adding or updating a doc

1. Read `docs/index.md` to check whether the concept already exists.
2. One doc per concept. Use a descriptive kebab-case filename (e.g. `request-batching.md`). All files go directly in `docs/`.
3. Write the OKF frontmatter. Set `timestamp` to today's date (`YYYY-MM-DDT00:00:00Z`).
4. Write the body. Prefer structured markdown — headings, tables, fenced code blocks over freeform prose. Add a table of contents after the `# Title` heading when the doc has four or more `##` sections. Cross-link using bundle-relative paths:

```markdown
See [Some Other Page](/docs/some-other-page.md) for a related concept.
```

5. Update `docs/index.md`. Insert a bullet under the correct section:

```markdown
* [Title](filename.md) - description from frontmatter
```

6. Commit with the `docs:` prefix:

```
docs: add guide for request batching
docs: update explicit-request-state-pattern with RemoteData usage
```

### Checklist

- Frontmatter present with a non-empty `type`
- `description` is a single sentence
- `timestamp` reflects today
- `index.md` bullet added, updated, or removed
- Cross-links use `/docs/` relative paths
- Commit uses `docs:` prefix with a lowercase subject

## Agent skills

Two skills in `.agent/skills/` automate this workflow:

| Skill | Trigger | Path |
|-------|---------|------|
| `query-docs` | Looking up information before searching the codebase | `.agent/skills/query-docs/SKILL.md` |
| `update-docs` | Adding, updating, or converting a doc to OKF format | `.agent/skills/update-docs/SKILL.md` |

Both skills encode the same workflows described above. When working inside this repo, use `query-docs` before touching the codebase and `update-docs` when writing or changing a doc.
