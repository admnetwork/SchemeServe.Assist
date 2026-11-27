# create-ticket adapter: favro-local

Saves the spec as a local file, then mirrors it to a Favro card. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro-local"`.

The local file is the spec of record. The Favro card is a copy for the team. Never edit the card text by hand. Change the file and sync again.

## Prerequisites

- The `favro` object in `.agent/harness.config.json`. `.agent/tools/favro.py` documents each field. `parentCard` is required.
- Favro credentials in KDE Wallet: `FAVRO_USER_EMAIL`, `FAVRO_API_TOKEN`, and `FAVRO_ORG_ID`, under `favro.wallet.namespace` in folder `favro.wallet.folder`. The tool reads them at run time. Never read, print, or store a value.
- Run `python3 .agent/tools/favro.py check` once in the session. If it fails, stop and give the user the error.

## Process

1. Follow `adapters/none.md` steps 1 to 3, with one change: save the spec where this project keeps specs. `CLAUDE.md` or `favro.specsRoot` names the place. Use `docs/intent/` only if neither names one.
2. Run a dry run: `python3 .agent/tools/favro.py sync <spec file>`. Add `--parent <ref>` when the spec belongs under a card other than `favro.parentCard`. A ref is a map key, `Sch-N`, or a cardId.
3. Show the dry run to the user. Continue only after an explicit yes.
4. Run the same command with `--apply`. The tool creates the card, or updates the card that the map file records. It never makes a second card for the same file.
5. Report the file path and the card link.

## Keeping it in sync

When the spec changes, save the file, then run step 2 to step 4 again. The tool updates only cards whose text changed. A file move between the folders in `favro.folderColumns` moves the card to the matching column.

## Error Handling

| Error | Action |
|---|---|
| Wallet value missing or locked | Stop. Ask the user to unlock KDE Wallet or add the entry. |
| HTTP 401 or 403 | Stop. The token or the org id is wrong, or the user has no access to the board. |
| Network failure on a write | Stop. Run `sync` again without `--apply`. The marker in each card description lets the tool find a card that a failed run created. |

## Verification

- [ ] The spec is human-approved and saved in full as a local file
- [ ] The user saw the dry run before `--apply`
- [ ] The map file (`favro.map`) records the card
- [ ] The file path and the card link were reported
