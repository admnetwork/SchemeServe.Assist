# create-ticket adapter: none

No external ticket tracker is configured. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "none"`.

## Process

1. Confirm the spec exists in context and has been human-approved via `spec-driven-development`. If not, stop and run that skill first.
2. Offer to save it as a local file: `docs/intent/<kebab-case-slug-of-the-objective>.md`, with the same OKF frontmatter `update-docs` uses for other docs (`type: Guide`, a `title`, a short `description`, `tags`, `timestamp`).
3. Write the full spec markdown to that file — do not summarize or truncate it, the file is the spec.
4. Report the file path back to the human.

## Keeping it in sync

When the spec changes, re-run this skill and overwrite the same file (confirm the path with the human if it might have moved).

## Verification

- [ ] Spec exists in context and has been human-approved via `spec-driven-development`
- [ ] Spec was saved to `docs/intent/<slug>.md` in full, not summarized
- [ ] File path was reported to the human
