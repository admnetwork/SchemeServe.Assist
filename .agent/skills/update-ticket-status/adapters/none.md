# update-ticket-status adapter: none

No external ticket tracker is configured. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "none"`.

## Process

No-op. Skip silently and continue — the task's git branch and PR state are the status signal.

## Verification

- [ ] Skipped without blocking the calling skill/command
