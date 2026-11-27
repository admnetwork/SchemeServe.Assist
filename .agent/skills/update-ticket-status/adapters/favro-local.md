# update-ticket-status adapter: favro-local

Moves the Favro card of a task to a column. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro-local"`.

## Process

1. Find the card. Use the map key `task:<plan file name>#<N>`, or the `Sch-N` that the user gave. If the map file has no card for the task, skip silently and continue.
2. Move it: `python3 .agent/tools/favro.py move <ref> "<column>"`. The tool matches the column name on the card's board. Use an exact name when two columns match. Common names: "To do", "Doing", "In Review", "Done".
3. Add a comment: `python3 .agent/tools/favro.py comment <ref> "Work started."` at the start, or `"Task complete. Commit: <hash>"` at the end.
4. Keep the local plan in step. When a task is done, add `Status: done.` and the commit to its section in the plan, as the plan's other tasks do. A later `sync` then keeps the card in the done column.

In an autonomous run (`/build auto`), do not wait for the user. If the column name is ambiguous, report it and continue.

## Verification

- [ ] The card moved, or the task had no card and the step was skipped
- [ ] The local plan shows the same status
