---
name: create-task-cards
description: Pushes a task list from planning-and-task-breakdown to this project's ticket tracker — one ticket per task with dependency links. Use after planning-and-task-breakdown has produced a human-approved task list.
---

# Create Task Cards (dispatcher)

Read `.agent/harness.config.json` and look up `adapters.ticketTracker`.

Read `.agent/skills/create-task-cards/adapters/<that value>.md` and follow it exactly.

If the configured value has no matching adapter file, stop and tell the user the config is invalid.

Available adapters:
- `none` — no external tracker; the local plan document is the record, this is a no-op
- `favro` — creates one Favro card per task, nested under the parent spec card, with dependency links
- `favro-local` — keeps the plan document as the record, then mirrors each task to a card under the spec card with `.agent/tools/favro.py`

See `.agent/adapters-readme.md` for how to add another adapter.
