---
name: fetch-ticket-spec
description: Fetches an existing spec (and, if nested, its task list) from this project's ticket tracker and loads it into context. Use at the start of spec-driven-development or /build when a ticket already exists for the feature being worked on.
---

# Fetch Ticket Spec (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.ticketTracker`.

Read `.agent/skills/fetch-ticket-spec/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `none` — no external tracker; ask the human directly for the spec text, link, or local file path
- `favro` — fetches the spec from a Favro card, including resolving nested task cards for `/build`
- `favro-local` — reads the local spec file; a card id resolves to its local file through the map

See `.agent/adapters-readme.md` for how to add another adapter.
