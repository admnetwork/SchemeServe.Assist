# update-ticket-status adapter: favro

Moves a Favro card to a different column (status). Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro"`.

## Overview

Moves a Favro card to a named column on its board. Column names are board-specific — this skill resolves them via the API rather than assuming names. Call this at the start and end of each task during `incremental-implementation`.

## When to Use

- Before starting work on a task: move the card to the "In Progress" column
- After completing and committing a task: move the card to "Done" or "In Review"
- When a task is blocked: move the card to an appropriate column

**When NOT to use:** When no Favro card exists for the task. Skip silently and continue.

## Prerequisites

Favro credentials are managed centrally by fnox (see `fnox.toml`) and are read inline via `fnox get` in each request below — nothing needs exporting into your shell. The values used:

```
FAVRO_USER_EMAIL   — your Favro login email
FAVRO_API_TOKEN    — Favro API token (from Settings → API tokens)
FAVRO_ORG_ID       — Favro organisation ID (from Settings → Organisation)
```

If `fnox get` returns nothing, check the entry in `fnox.toml` and run `az login` for the vault-backed token.

You need the card's `cardCommonId`. This is logged by `create-task-cards` when planning cards are created. If it is not in context, ask the human for it.

## The Process

### Step 1: Resolve the cardId

The PUT endpoint requires the internal `cardId`, not `cardCommonId`. Fetch it:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/cards?cardCommonId=<cardCommonId>" \
| jq -r '.entities[0] | {cardId, widgetCommonId: .cardMemberships[0].widgetCommonId, parentCardId}'
```

Extract `cardId`, the `widgetCommonId` the card lives on, and `parentCardId` (may be null if the card has no parent). If `cardMemberships` is empty the card is not on any board — report this to the human and stop.

### Step 2: List columns for the widget

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/columns?widgetCommonId=<widgetCommonId>" \
| jq '.entities[] | {columnId, name}'
```

Print the available column names. Match the target status against the list (case-insensitive, partial match is fine for unambiguous names). Common mappings:

| Intent | Likely column name |
|--------|--------------------|
| Starting work | "In Progress", "Doing" |
| Task complete, ready for review | "In Review", "Review", "QA" |
| Fully done | "Done", "Completed" |

If the target name matches more than one column, print the list and ask the human to confirm. Do not guess when ambiguous. In autonomous runs (`/build auto`), do not wait for a human: take an exact case-insensitive match if one exists, otherwise report the ambiguity and stop.

### Step 3: Move the card

```bash
curl -s -X PUT \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/cards/<cardId>" \
  -d '{
    "widgetCommonId": "<widgetCommonId>",
    "columnId": "<columnId>",
    "parentCardId": "<parentCardId>"
  }'
```

If `parentCardId` is null (card has no parent), omit the field entirely — do not send `"parentCardId": null`.

A 200 response with the updated card confirms success. Report the result:

```
Card <cardCommonId> moved to "<column name>".
```

### Step 4: Add a comment (optional but recommended)

After moving the card, add a context comment so the history reflects what triggered the status change:

**On start:**
```bash
curl -s -X POST \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/comments" \
  -d '{
    "cardCommonId": "<cardCommonId>",
    "comment": "Work started."
  }'
```

**On completion:**
```bash
curl -s -X POST \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/comments" \
  -d '{
    "cardCommonId": "<cardCommonId>",
    "comment": "Task complete. Commit: <hash>"
  }'
```

## Error Handling

| Error | Action |
|---|---|
| 401 Unauthorized | Stop. Verify the centralized Favro creds resolve (`fnox get FAVRO_API_TOKEN`) and that `az login` has been run. |
| Empty `entities` on card fetch | Card ID may be wrong or deleted. Ask the human to verify. |
| Empty `cardMemberships` | Card is not on any board. Report to human and skip the move. |
| Column name not found | Print all available columns and ask the human which to use. |
| 422 Unprocessable | Print the full API response for the human to diagnose. |

## Verification

- [ ] `cardId` and `widgetCommonId` resolved via API, not hardcoded
- [ ] Target column confirmed by name match (not assumed when ambiguous)
- [ ] Card moved via PUT — 200 response received
- [ ] Status change comment posted to card
