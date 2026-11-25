# create-task-cards adapter: none

No external ticket tracker is configured. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "none"`.

## Process

This is a no-op. The task list produced by `planning-and-task-breakdown` (the plan document itself, including each task's dependency graph) is the plan of record — `/build` reads directly from it.

Report to the human that no tickets were created, and that the plan document is the record `/build` will execute against.

## Verification

- [ ] Human approved the task list via `planning-and-task-breakdown`
- [ ] Human was told the plan document (not a tracker) is the plan of record
