# fetch-ticket-spec adapter: favro

Fetches an existing spec from a Favro card and loads it into context. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro"`.

## Overview

Retrieves the spec stored in a Favro card's `detailedDescription` and loads it into the current session context. This is the counterpart to `create-ticket` — it reads rather than writes.

## When to Use

- At the start of `spec-driven-development` when the human confirms a Favro card already exists
- When resuming work on a spec from a previous session
- When you need the current spec content before updating the card via `create-ticket`

**When NOT to use:** When no card exists yet. In that case, write the spec fresh and use `create-ticket` to create the card.

## Prerequisites

Favro credentials are managed centrally by fnox (see `fnox.toml`) and are read inline via `fnox get` in each request below — nothing needs exporting into your shell. The values used:

```
FAVRO_USER_EMAIL   — your Favro login email
FAVRO_API_TOKEN    — Favro API token (from Settings → API tokens)
FAVRO_ORG_ID       — Favro organisation ID (from Settings → Organisation)
```

If `fnox get` returns nothing, check the entry in `fnox.toml` and run `az login` for the vault-backed token.

## The Process

### Step 1: Ask how to locate the card

```
Q: Do you have the Favro card ID or URL, or should I search by name?
```

- If the human provides a **card ID or URL**: extract the `cardCommonId` and skip to Step 3.
- If searching by **name**: proceed to Step 2.

A card URL has the form `https://favro.com/card/<cardCommonId>` — extract the ID from the path.

### Step 2: Resolve the card by board and name

Ask which board the card is on:

```
Q: Which Favro board is the card on?
```

List widgets to find the board's `widgetCommonId`:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/widgets" \
| jq '.entities[] | {widgetCommonId, name}'
```

If no match is found, print the available board names and ask the human to pick from the list.

Once the widget is resolved, list cards and match by name:

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/cards?widgetCommonId=<widgetCommonId>" \
| jq '.entities[] | {cardCommonId, name}'
```

If multiple cards match, print the list and ask the human to confirm which one. Do not guess.

### Step 3: Fetch the card

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/cards?cardCommonId=<cardCommonId>" \
| jq '.entities[0] | {cardCommonId, name, detailedDescription}'
```

### Step 4: Load the spec into context

Extract `detailedDescription` from the response and present it as the current working spec:

```
Spec loaded from Favro card: <card name> (<card URL>)
---
<detailedDescription content>
---
→ This is now the working spec for this session. Confirm it looks correct before continuing.
```

Ask the human to confirm the loaded spec is correct before proceeding.

### Step 5: Continue with spec-driven-development

Return to `spec-driven-development` Phase 1 with the loaded spec as the starting point. The human may choose to edit it, or proceed directly to planning if it is already complete.

## Fetching nested task cards (used by `/build`)

A spec card's task list may live as child cards nested under it (created by `create-task-cards`). `/build` needs this when it's passed a ticket ID instead of a locally-written plan.

1. **Resolve the spec card**, extracting its internal `cardId` and board:
   ```bash
   curl -s -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
     -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
     "https://favro.com/api/v1/cards?cardCommonId=<ticketId>&unique=true" \
   | jq '.entities[0] | {cardId, name, detailedDescription, widgetCommonId: .cardMemberships[0].widgetCommonId}'
   ```

2. **Fetch nested task cards.** `parentCardId` is not a documented GET filter — fetch the board's cards and filter client-side on the `parentCardId` response field:
   ```bash
   curl -s -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
     -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
     "https://favro.com/api/v1/cards?widgetCommonId=<widgetCommonId>" \
   | jq '.entities[] | select(.parentCardId == "<cardId>") | {cardCommonId, name, detailedDescription, cardMemberships}'
   ```
   If the board has more than one page of cards, follow the API's `page`/`requestId` pagination until every page has been filtered.

3. **Use the child cards as the task list.** Each child card is one task — its `name` is the task title, `detailedDescription` contains acceptance criteria. Order them by dependency (check each card's dependency links if needed). If no children exist, the plan hasn't been created yet (`/plan` first) or the wrong ticket ID was passed — stop and tell the user.

When the spec and task list live on two separate cards (`<specTicketId> <planTicketId>`), resolve the spec card as in Step 1 above using `<specTicketId>`, then resolve the plan card's internal `cardId`/`widgetCommonId` the same way using `<planTicketId>` before running Step 2 against it.

## Error Handling

| Error | Action |
|---|---|
| 401 Unauthorized | Stop. Verify the centralized Favro creds resolve (`fnox get FAVRO_API_TOKEN`) and that `az login` has been run. |
| Empty `entities` on card fetch | The card ID may be wrong or the card may have been deleted. Ask the human to verify. |
| Empty `detailedDescription` | The card exists but has no spec content. Confirm with the human whether to start fresh. |
| Multiple name matches | Print all matches with their card IDs and ask the human to pick one. |

## Verification

- [ ] Card was located by ID or confirmed from a name search (not guessed)
- [ ] `detailedDescription` was extracted and presented in full
- [ ] Human confirmed the loaded spec is correct
- [ ] Session continues with the loaded spec as the working document
