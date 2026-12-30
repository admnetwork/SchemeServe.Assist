# create-task-cards adapter: favro-local

Keeps the plan document as the plan of record, then mirrors each task to a Favro card under the spec card. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro-local"`.

## Prerequisites

As in `.agent/skills/create-ticket/adapters/favro-local.md`. The spec card must exist. If the map file has no `spec:<spec file name>` key, run `create-ticket` first.

## Process

1. Follow `adapters/none.md`. The plan document is the record that `/build` reads.
2. Make sure that each task in the plan is a `#### Task N: <title>` heading. N is a number, with an optional letter for a task added later, such as `10b`. The tool makes one card for each heading. It reads `Status: done` and `**Dependencies:** Task 1, Task 3` lines in the task body.
3. Run a dry run: `python3 .agent/tools/favro.py sync <plan file>`. A plan named `<spec>-plan.md` nests its tasks under the card of `<spec>.md`. Use `--parent <ref>` to choose a different card.
4. Show the dry run to the user. Continue only after an explicit yes.
5. Run the same command with `--apply`. The tool creates the task cards, links each dependency, and records each card in the map file.
6. Report the card links.

When the plan changes, run step 3 to step 5 again. The tool updates the cards whose text changed and adds cards for new tasks. It never deletes a card. Tell the user about a task that was removed from the plan, so they can archive its card.

## Verification

- [ ] The human approved the task list
- [ ] The plan document is still the plan of record
- [ ] One card for each task, nested under the spec card
- [ ] The user saw the dry run before `--apply`
