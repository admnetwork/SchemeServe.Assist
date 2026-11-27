---
name: update-ticket-status
description: Moves a ticket to a different column (status) in this project's ticket tracker. Use at the start of a task to move it to "In Progress" and at completion to move it to "Done" or "In Review". Called by incremental-implementation and the ship flow.
---

# Update Ticket Status (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.ticketTracker`.

Read `.agent/skills/update-ticket-status/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `none` — no external tracker; no-op (git branch/PR state is the status signal)
- `favro` — moves the Favro card to the matching column and posts a status comment
- `favro-local` — moves and comments on the task card with `.agent/tools/favro.py`, and keeps the local plan's status in step

See `.agent/adapters-readme.md` for how to add another adapter.
