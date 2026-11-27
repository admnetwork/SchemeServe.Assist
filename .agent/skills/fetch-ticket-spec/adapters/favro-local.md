# fetch-ticket-spec adapter: favro-local

Loads a spec from its local file. A Favro card id leads to the same file. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro-local"`.

## Process

1. If the user gives a local path, read that file. It is the spec of record. Go to step 4.
2. If the user gives a card (`Sch-N`, a card link, or a cardId), run `python3 .agent/tools/favro.py show <ref>`. The output names the local doc of the card.
3. If a local doc is named, read that file. If the output says "none", the card is the only copy. Show its description, and offer to save it as a local file with `create-ticket`.
4. Present the spec to the user and get confirmation before you continue.

## Nested task cards (used by `/build`)

`/build` reads the plan document, not the cards. With a card id, run `python3 .agent/tools/favro.py show <ref> --children`, then read the plan file of the listed `task:` keys. The local plan is the record. If a card has no local file, stop and tell the user.

## Verification

- [ ] The spec came from the local file when one exists
- [ ] The user confirmed the loaded spec
