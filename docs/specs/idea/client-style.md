---
type: Reference
title: "Spec stub: Client style"
description: A stub for a style that an underwriter builds up for one client. It sits between the house style and one scheme, so that Assist does not learn the same habits again for each build. Pick it up when people start to use Assist.
tags: [idea, stub, build, conventions, client, endorsements, rules]
timestamp: 2026-12-30T00:00:00Z
---

# Spec stub: Client style

Status: idea, 2026-12-30. Nic asked for this stub. Pick it up with James, Ben, and the other underwriters when they start to use Assist.

## The need

SchemeServe is very configurable. James, Ben, and the others build similar products in different ways. They often work for a client that has a style of its own. Nic thinks that to build up that style is a part of their process. Assist does not support this yet.

## Four layers

A later layer wins over an earlier one. Layer 1 is the exception, because nobody can override it.

| Layer | Source | Today |
|---|---|---|
| 1. What SchemeServe needs to work | Core and [the rule engine](../../rule-engine.md) | In Assist |
| 2. House style | The grounding documents of Jess, through [the SchemeServe rules](../../schemeserve-rules.md) | In Assist for the question set |
| 3. Client style | Built up with the client | Missing |
| 4. This scheme | The specification, and the changes that the person makes | In Assist, for one build only |

An example of layer 1: an endorsement that a rule adds stays on the case until something removes it. So a build must always remove it before it adds it.

An example of layers 2 and 3 is the code of an endorsement. The house style has four digits, such as `0001`. Some bespoke schemes use an automatic code and a manual twin, such as `084A` and `084M`.

## How a client style can grow

1. The person names the client at the start of a build.
2. Assist starts from the house style, and shows where this client differs.
3. When the person changes something, Assist asks: "Only here, or always for this client?"
4. An existing scheme of the client can give a first draft. The person confirms each habit, because an old scheme can also hold mistakes.

A client style holds configuration habits only, such as code formats, names, and the wording of a referral. It never holds case data.

## Questions for the first users

1. Which habits do you set again for each scheme of the same client?
2. Does the style belong to the client, to the underwriter, or to both?
3. Do you use automatic and manual endorsement codes for each new scheme? Is the letter at the end of the code the full rule?
4. Who may change a client style, and who must see the change?

## Decision for Nic

Where does a client style live? Browser storage may hold scheme configuration today, but then Ben does not see the style that James built. A shared store is a new decision.

## Not now

[Slice 18](../doing/slice-18-rules-from-specification.md) uses the plain default: it keeps the codes of the specification and makes no twins. What people change by hand in those builds is the best input for this idea.

[Learning From Users](learning-from-users.md) has a related idea for ingestion: conventions for each scheme.
