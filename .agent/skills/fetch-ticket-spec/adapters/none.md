# fetch-ticket-spec adapter: none

No external ticket tracker is configured. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "none"`.

## Process

1. Ask the human: "Do you have the spec as a local file (e.g. `docs/intent/<slug>.md`), or should I ask you for it directly?"
2. If a local file path is given, read it and load its content into context as the working spec.
3. If not, ask the human to paste or describe the spec directly.
4. Present what was loaded back to the human and confirm it's correct before continuing.

If `/build` is invoked with a ticket ID under this adapter, there is nothing to fetch — tell the user this project has no ticket tracker configured, and ask them to point at the local plan document instead.

## Verification

- [ ] Spec content was obtained (from a local file or directly from the human), not guessed
- [ ] Human confirmed the loaded spec is correct
