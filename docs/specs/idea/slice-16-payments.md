---
type: Reference
title: "Slice 16: Payments"
description: The idea for a payments slice. An own provider layer in place of Spreedly, with Opayo and Stripe behind it, and a first test payment on dev. It has the facts of Core, the ways that people pay, and the questions to answer before the spec.
tags: [idea, payments, opayo, stripe, spreedly]
timestamp: 2026-12-24T00:00:00Z
---

# Slice 16: Payments

Status: idea. Nic asked for this slice on 2026-12-24. It has no spec and no plan yet.

## What Nic wants

- An own layer that does the work of Spreedly: a wrapper in the style of an SDK.
- Two providers behind it: Opayo of Elavon, and Stripe. A site or an instance can change its provider with no change to the rest.
- A proof of concept that takes a payment on dev.
- Support for each way of payment. A broker can pay, and an agent in arrears can pay one large sum. A direct client can pay, and there are mixes of these.

Nic has full developer access to Spreedly and Opayo, and recently built with Stripe in another place. Nic has no key or document on the local machine yet. Keys never go into this repo or into an agent session.

## Why it matters for cover

A broker can have to prove a payment before a case goes on cover. Core checks this for each user below Administrators, on `POST /quote/{id}:setoncover` (`QuoteApi/BLL/CaseRecordCreationService.cs:2522`). Administrators skip the check. The status choices for each user are part of slice 13 Task 17.

## What Core has now

The source is commit `8274e3ec7`. We made no call.

| Fact | Source |
|---|---|
| `POST /payments/external` records a payment that another system took, for one or more case records | `PaymentsApi/Controllers/PaymentsController.cs:55` |
| `POST /payments/opayo` stores an Opayo transaction for one case record. It takes no money. | `PaymentsController.cs:70`, `Services/OpayoTransactionsService.cs` |
| Elavon has site settings and a transaction model. A search found no Stripe and no Spreedly in the C# source. | `Core.Common/Models/SiteSettngKeys.cs:52-54` |
| The cover check refuses only when the unpaid amount is the full premium or more. So a part payment passes. | `CaseRecordCreationService.cs`, end of `CanGoOnCover` |
| The scheme settings hold deposits, instalments, monthly card payments, and invoices | `SchemesApi/BLL/SchemeSettingKeys.cs` |

The experiment has an approved spec to record a payment with no charge: `../ss-intent-assistant/docs/specs/doing/case-payments.md`. Its facts on allocation are useful here. It has no provider layer.

## The ways to pay

| Who pays | What is different |
|---|---|
| A direct client, by card | One payment for one case, and cover can follow at once |
| A broker, for one case | The broker pays, and the client is another party |
| An agent in arrears | One large payment covers many cases. It needs an allocation to each case, and a rule for a rest amount. |
| An agent on invoice | Cover comes before the money. The scheme and the agent both need the setting. |
| Deposit and instalments | One agreement, many payments, and a rule for a payment that fails |
| A mix | Part from the client and part from the agent, on the same case |

A refund, a cancellation, and an adjustment that gives money back need the same table.

## Limits for the design

- Card data never touches Assist, its Worker, or a log. The page of the provider takes it. This also keeps the PCI scope small.
- The layer is our own design from public documents and our own accounts. It does not copy Spreedly code.
- A provider sends its result to a server, with a signature. So this slice needs a server part. The rule of Assist says that the Worker never calls SchemeServe, apart from the usage events. A payment result needs another home, or a new exception.
- Only the person starts a payment, with `Confirm`. The chat can prepare one, and it can never take money.
- A call that gets lost must not charge two times. Each payment needs one key that the provider knows.
- Dev uses the test accounts of the providers only.

## Questions before the spec

1. Where does the layer live: in `SchemeServe.PaymentsApi`, in a new service, or in a Worker? This is for Nic and the CTO.
2. Does Spreedly run in the product today, and for which sites? What must the own layer do that Spreedly does: store cards, choose the provider, retry?
3. Must saved cards move from Spreedly to the new layer?
4. Which provider comes first? Core already has Opayo parts. Nic knows Stripe from recent work.
5. Is a part payment enough for cover, as the check in Core permits now?
6. Which way to pay comes first in the proof of concept? One card payment by a direct client is the smallest.
7. How do shared schemes work, when the site that sells is not the site that owns the scheme? The setting `UsePaymentDetailsFromMasterNotSharer` shows that a choice exists.

## First step

One case on dev, one card payment on a test account, and one result that Core records. Then the case goes on cover through the check of Core, as a user below Administrators.
