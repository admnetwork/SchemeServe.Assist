# create-task-cards adapter: favro

Pushes a task list to Favro — one card per task with dependency links. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro"`.

## Overview

Takes an approved task list and creates one Favro card per task under a parent spec card, then links cards together according to the dependency graph.

## When to Use

- After `planning-and-task-breakdown` has produced a confirmed, human-approved task list
- When tasks need to be tracked in Favro with dependency links

**When NOT to use:** Before tasks are approved. Do not create cards for a task list that has not been reviewed.

## Prerequisites

Favro credentials are managed centrally by fnox (see `fnox.toml`) and are read inline via `fnox get` in each request below — nothing needs exporting into your shell. The values used:

```
FAVRO_USER_EMAIL   — your Favro login email
FAVRO_API_TOKEN    — Favro API token (from Settings → API tokens)
FAVRO_ORG_ID       — Favro organisation ID (from Settings → Organisation)
```

If `fnox get` returns nothing, check the entry in `fnox.toml` and run `az login` for the vault-backed token.

The parent spec card must already exist in Favro (created by `create-ticket`). Ask the human for the parent card's `cardCommonId` if it was not logged in this session.

## The Process

### Step 1: Ask which board

```
Q: Which Favro board should the task cards be created on?
GUESS: [same board as the spec card, if mentioned in context — otherwise ask]
```

Wait for an explicit answer before proceeding.

### Step 2: Resolve the widget ID

List widgets and match against the board name the human provided:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/widgets" \
| jq '.entities[] | {widgetCommonId, name}'
```

If no match is found, print available board names and ask the human to pick. Do not proceed with an ambiguous match.

### Step 3: Resolve the spec card's internal cardId

The parent spec card's `cardCommonId` is known from context (or was asked for in Prerequisites). Resolve its internal `cardId` so it can be used as `parentCardId` when creating task cards:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/cards?cardCommonId=<specCardCommonId>" \
  | jq -r '.entities[0].cardId'
```

Record this as `$SPEC_CARD_ID`.

### Step 4: Create one card per task

For each task in order, POST a new card. Use the task title as `name` and the full task block (description, acceptance criteria, verification, files) as `detailedDescription`. Include `parentCardId` to nest the card under the spec card. Record the returned `cardCommonId` against the task number.

```bash
curl -s -X POST \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/cards" \
  -d '{
    "widgetCommonId": "<widgetCommonId>",
    "parentCardId": "<SPEC_CARD_ID>",
    "name": "<Task N: title>",
    "detailedDescription": "<full task markdown>"
  }'
```

### Step 5: Link dependencies

After all cards are created, for each task that lists dependencies, create a card dependency from the dependent task to each task it depends on.

The dependency endpoint requires the internal `cardId` (not `cardCommonId`). Resolve it by querying each card by its `cardCommonId`:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/cards?cardCommonId=<cardCommonId>" \
  | jq -r '.entities[0].cardId'
```

Then POST the dependency. `isBefore: true` means the dependency card must be completed before this card:

```bash
curl -s -X POST \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/cards/<cardId of dependent task>/dependencies" \
  -d '{
    "dependencies": [
      { "cardId": "<cardId of the card it depends on>", "isBefore": true }
    ]
  }'
```

Repeat for every dependency edge in the task graph.

### Step 6: Report back

Print a table of task number → card URL for the human to verify:

```
Task 1: https://favro.com/card/<cardCommonId>
Task 2: https://favro.com/card/<cardCommonId> (depends on Task 1)
Task 3: https://favro.com/card/<cardCommonId> (depends on Task 1)
→ Open and confirm titles, descriptions, and dependency links look correct.
```

## Error Handling

| Error | Action |
|---|---|
| 401 Unauthorized | Stop. Verify the centralized Favro creds resolve (`fnox get FAVRO_API_TOKEN`) and that `az login` has been run. |
| 404 on widget | Board name did not match. Re-run Step 2 and print available boards. |
| 422 Unprocessable | Print the full API response for the human to diagnose. |
| Empty `entities` in widget list | The org ID may be wrong. Ask the human to verify `FAVRO_ORG_ID`. |

## Verification

- [ ] Human approved the task list via `planning-and-task-breakdown` before cards were created
- [ ] Target board confirmed by name (not assumed)
- [ ] Widget ID resolved via API, not hardcoded
- [ ] Spec card's internal `cardId` resolved before creating task cards
- [ ] One card created per task, nested under the spec card via `parentCardId`, `cardCommonId` recorded for each
- [ ] All dependency edges linked via the `card-dependencies` API
- [ ] Card URLs reported and human confirmed titles, descriptions, and dependency links
