# create-ticket adapter: favro

Creates or updates a ticket (Favro card) from spec output. Selected via `.agent/harness.config.json` → `adapters.ticketTracker: "favro"`.

## Overview

Takes the output of `spec-driven-development` and creates or updates a Favro card. The spec is the source of truth — this skill is responsible for getting it into Favro accurately without manual copy-paste.

## When to Use

- After `spec-driven-development` has produced a confirmed, human-approved spec
- When a ticket needs to be created or updated to reflect the agreed spec
- When the spec changes and the Favro card needs to stay in sync

**When NOT to use:** Before a spec exists. Do not use this skill to create placeholder tickets or tickets without a confirmed spec.

## Prerequisites

Favro credentials are managed centrally by fnox (see `fnox.toml`) and are read inline via `fnox get` in each request below — nothing needs exporting into your shell. The values used:

```
FAVRO_USER_EMAIL   — your Favro login email
FAVRO_API_TOKEN    — Favro API token (from Settings → API tokens)
FAVRO_ORG_ID       — Favro organisation ID (from Settings → Organisation)
```

If `fnox get` returns nothing, check the entry in `fnox.toml` and run `az login` for the vault-backed token.

## The Process

### Step 1: Confirm the spec exists in context

Verify that `spec-driven-development` has been run this session and the human has approved the spec. The spec must be present in the conversation context — no local file is required. If no approved spec is in context, stop and run `spec-driven-development` first.

```
ASSUMPTION: The spec currently in context is the confirmed, human-approved spec for this ticket.
→ Confirm before continuing.
```

### Step 2: Ask which board

Ask the human which Favro board (widget) the ticket should be created on. Do not guess or default to a previously used board.

```
Q: Which Favro board should this ticket be created on?
GUESS: [board name if previously mentioned in context, otherwise state "no guess — please provide the board name"]
```

Wait for an explicit answer. If the human provides a partial name (e.g. "the frontend board"), confirm the full board name back before proceeding.

Also ask whether this is a **new ticket** or an **update to an existing card**:

```
Q: Is this a new ticket or are you updating an existing Favro card?
GUESS: New ticket, since no card ID has been mentioned.
```

If updating, ask for the card ID or card URL.

### Step 3: Resolve the widget ID

Use the Favro API to list widgets in the organisation, then match against the board name the human provided.

```bash
curl -s \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  "https://favro.com/api/v1/widgets" \
| jq '.entities[] | {widgetCommonId, name}'
```

If no match is found, print the available board names and ask the human to pick from the list. Do not proceed with an ambiguous match.

### Step 4: Build the card content

Derive the card fields from the confirmed spec:

| Favro field | Source |
|---|---|
| `name` | `[SPEC]: <one-line summary of the ## Objective>` — this prefix is the standard format for spec cards |
| `detailedDescription` | Full spec content (markdown) |

Format the `detailedDescription` as the complete spec markdown. Do not summarise or truncate it — the card is the spec.

### Step 5: Create or update the card

**New card:**

```bash
curl -s -X POST \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/cards" \
  -d '{
    "widgetCommonId": "<widgetCommonId from Step 3>",
    "name": "<one-line objective>",
    "detailedDescription": "<full spec markdown>"
  }'
```

**Updating an existing card:**

```bash
curl -s -X PUT \
  -u "$(fnox get FAVRO_USER_EMAIL):$(fnox get FAVRO_API_TOKEN)" \
  -H "organizationId: $(fnox get FAVRO_ORG_ID)" \
  -H "Content-Type: application/json" \
  "https://favro.com/api/v1/cards/<cardId>" \
  -d '{
    "name": "<one-line objective>",
    "detailedDescription": "<full spec markdown>"
  }'
```

Capture the response and extract the card URL from `entity.cardCommonId`. Report it back to the human.

### Step 6: Confirm success

Print the card URL and ask the human to verify the card content in Favro looks correct:

```
Card created: https://favro.com/card/<cardCommonId>
→ Open and confirm the title and description match the spec.
```

If the human reports a mismatch, diff the spec in context against what was sent, correct it, and re-run Step 5 as an update.

## Error Handling

| Error | Action |
|---|---|
| 401 Unauthorized | Stop. Verify the centralized Favro creds resolve (`fnox get FAVRO_API_TOKEN`) and that `az login` has been run. |
| 404 on widget | The board name did not match. Re-run Step 3 and print available boards. |
| 422 Unprocessable | Print the full API response for the human to diagnose. |
| Empty `entities` in widget list | The org ID may be wrong. Ask the human to verify `FAVRO_ORG_ID`. |

## Keeping the Card in Sync

When the spec changes, re-run this skill to push the updated spec to the existing card. Always update the card, never create a duplicate.

Use the card URL logged from the first run. If it was not saved in this session, run `fetch-ticket-spec` to locate the existing card by board and name before updating.

## Verification

- [ ] Spec exists in context and has been human-approved via `spec-driven-development`
- [ ] Human confirmed the target board by name (not assumed)
- [ ] Widget ID was resolved via API, not hardcoded
- [ ] Card name uses the `[SPEC]: <objective summary>` format
- [ ] `detailedDescription` contains the full spec, not a summary
- [ ] Card URL was returned and reported to the human
