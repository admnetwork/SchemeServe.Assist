---
name: create-ticket
description: Creates or updates a ticket in this project's ticket tracker from spec output. Use after spec-driven-development has produced a confirmed spec.
---

# Create Ticket (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.ticketTracker`.

Read `.agent/skills/create-ticket/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `none` — no external tracker; offers to save the spec as a local file instead
- `favro` — creates/updates a Favro card
- `favro-local` — saves the spec as a local file, then mirrors it to a Favro card with `.agent/tools/favro.py` (credentials from KDE Wallet)

See `.agent/adapters-readme.md` for how to add another adapter (e.g. Jira, Linear, GitHub Issues).
