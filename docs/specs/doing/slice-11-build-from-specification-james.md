---
type: Guide
title: "Slice 11 for James: build a scheme from a workbook or a specification, and load endorsements"
description: A plain-language version of the slice 11 spec for James, the underwriter who builds schemes and the intended user. What Assist will do with an Acturis workbook, a written specification, or an endorsement file, what stays in the underwriter's control, and the questions that only James can answer.
tags: [spec, slice-11, build, acturis, underwriter]
timestamp: 2026-12-03T00:00:00Z
---

# Slice 11 for James: build a scheme from a workbook or a specification, and load endorsements

Status: draft, 2026-12-03. Nic reviews it first. Then James signs it off, as he agreed on 3 December.
The full spec for the build team is [Slice 11, build from specification](slice-11-build-from-specification.md). This page tells the same plan in plain words.

- [What it is for](#what-it-is-for)
- [How you will use it](#how-you-will-use-it)
- [What stays in your control](#what-stays-in-your-control)
- [What it will not do](#what-it-will-not-do)
- [How we will know it works](#how-we-will-know-it-works)
- [The order of the work](#the-order-of-the-work)
- [What we need from you](#what-we-need-from-you)

## What it is for

In the session on 23 November, you said that the next Acturis build is Property Owners: "there'll be a new question set, and a new mapping to do".
Today you build that question set from the Acturis workbook. You build it in the admin screens, or you edit a question set export and import the JSON file.
The Property Owners workbook has 190 questions in 24 parts. The Commercial Combined workbook has 338.

In the review session on 3 December, you said that rules and endorsements take the most time in a new build.
A client can bring about 100 endorsements, and the load by hand takes 2 to 3 days.
You also confirmed that you want Assist to build a new scheme from nothing.

Slice 11 lets Assist build the first version of the question set for you, and load a client's endorsements in one go. You check the result, change it, and confirm it.

It works from three kinds of source:

1. **An endorsement file.** A plain file with one section for each endorsement: its code, title, type, insurer, and wording. Assist loads all of them into a scheme in one go. No AI is used.
2. **An Acturis workbook.** Assist reads the "Product risk data capture specification" and builds the set by fixed rules. No AI is used. The same workbook always gives the same set.
3. **A written specification.** Assist uses AI to plan the pages, then builds one page at a time. You check each page.

## How you will use it

With an Acturis workbook:

1. Sign in to Assist on dev, labs, or beta.
2. Choose "Build from a source" and drop the workbook.
3. Assist shows what it read: the product, the parts, the questions, the answer types, and the counts. It lists any row that it could not read.
4. Assist builds the question set and shows it as pages and questions, with the usual checks.
5. Assist shows a coverage list. Every row of the workbook is in it, with its result: built, merged with another row, left out with the reason, or failed.
6. You change what you want, such as the scheme name or how a long list is held.
7. Choose "Import as a new scheme". You pick the insurers, check the proposal, and click Confirm.
8. Assist creates the scheme, reads it back, and shows you what it wrote.

To check the build, you can load an export of a finished scheme as a reference.
Assist then shows each question of the finished scheme as found, found with a different type, exactly the same, or missing.
It also lists the extra questions on each side.

With a written specification, steps 3 and 4 change:

- Assist proposes a list of pages, with the part of the specification that each page comes from. You confirm the list.
- Assist builds one page at a time. If a page fails, it shows as failed and you can run it again. Nothing is dropped without a mark.

About the endorsement file:

- It is a plain text file that you can read and edit. Each endorsement has a heading with its code and its title, such as "LEI001A: Legal expenses exclusion", then its type, its insurer, and its wording.
- You can export the file from any scheme, change it, and load it into another scheme.
- You can also write one by hand from a client's list.
- Clients send endorsements in different ways, such as one document or an email chain. Later, Assist will turn those into this file for you. We will design that step when we have seen more examples.
- Later, you will also be able to ask for a change in words, such as "add a manual twin of each automatic endorsement". Assist will show the change before you confirm it.

To load endorsements:

1. Open the scheme on dev, labs, or beta. It can be a new scheme or one that exists.
2. Choose "Load endorsements" and drop the file.
3. Assist lists each endorsement. Each row shows the code and the title side by side, then the type and the insurer. Assist marks any code that the scheme already has, and any section that it could not read.
4. Open a row to see the wording as it will be saved.
5. Change a title, a type, or the insurer, or leave an endorsement out with a reason.
6. Click Confirm. Assist creates each endorsement, reads the library back, and shows what it wrote and what failed.

## What stays in your control

- Nothing is written until you click Confirm. Typing "yes" does not confirm.
- Every write uses your own sign-in.
- Assist builds a new scheme only. It does not change an existing scheme in this slice.
- Each rule that Assist uses to turn the workbook into questions has a named source, such as you, an underwriting convention, or a finished scheme. You can see the list.

## What it will not do

- It does not build rules, rates, or documents in this slice. That work is in progress in slice 10.
- It does not set up the Acturis mapping between Acturis questions and SchemeServe answers. We need to understand that step first (question 7 below).
- It does not compare against a scheme on another environment directly. It compares against an export file. This keeps you signed in to one environment at a time.

## How we will know it works

- Every row of the workbook, and every endorsement in the file, has a result. Nothing goes missing without a reason.
- The built set passes the same checks that SchemeServe applies when you save.
- Nic imports a Property Owners build on dev, then compares it with a finished scheme.
- You build one scheme with Assist and tell us whether it saves time against the admin screens.

The AI build from a written specification must also beat the old experiment. The best result of the experiment kept 42 of 76 questions.

## The order of the work

| Step | What you can try |
|---|---|
| 1 | Export endorsements to a readable file, and load a file into a scheme. |
| 2 | Drop a workbook and see what Assist read. Nothing is written. |
| 3 | See the built set and the coverage list. Import it as a new scheme on dev. |
| 4 | Compare a build with an export of a finished scheme. |
| 5 | Build from a written specification, one page at a time. |

The endorsement load comes first. You named endorsements as one of the two largest costs in a new build. It does not need the workbook steps, and it uses no AI, so it can be ready for you on dev soonest.

## What we need from you

These answers decide how Assist turns a workbook into questions. Your answers become the named rules.
Nic has given a first answer to some of them. Please confirm or change each one.

1. **Reference scheme.** Which finished Acturis scheme is the best example of how you build one? We have a question set export of a Newsagents scheme from the Shops and Salons framework. *Nic's answer, for you to confirm: the Newsagents scheme.*
2. **Follow-on questions.** The workbook says when a question follows an answer, such as "Status of entity = Charity". Should Assist add those as triggers? Or does Acturis decide which questions it sends, so the set shows them all? *What the Newsagents set shows: it has no question triggers, and its only page triggers hide fixed pages. That suggests Acturis decides.*
3. **Long lists.** Some answers are very long lists. Commercial Combined has about 15,500 trade answers. Should a long list be a text box that keeps the answer Acturis sends, a drop-down, or a lookup? *Nic's view, for you to decide: the Newsagents set holds Trade and Occupancy as two text boxes each, the description and the Acturis value. It has no lookup. Nic thinks the reason is that Acturis is the master of these lists, so a lookup in SchemeServe needs upkeep. Assist can now update the rows of a lookup. A lookup linked to the Acturis lists could then serve the whole integration. Which do you want?*
4. **Repeated parts.** The workbook allows up to 280 premises, each with up to 20 commercial occupants. How do you hold a repeated part: as a table with one column for each question, or as numbered copies? *Nic's answer, for you to confirm: a table, with one column for each question. The Newsagents set holds its premises this way, with up to 10 rows.*
5. **What the workbook leaves out.** Which pages and questions does every Acturis scheme have that the workbook does not show? For example, the underwriting pages, the commercial adjustments, and the Acturis reference. Should Assist copy them from the reference scheme? *Nic's answer, for you to confirm: copy them from the reference scheme.*
6. **Yes/No answers.** Acturis can send a Yes/No answer as 1 or 0, not as Yes or No. That is why some Acturis sets hold Yes/No questions as text boxes. Must a Yes/No row of the workbook become a text question? *Nic's answer, for you to confirm: a text question.*
7. **The mapping.** After a new question set, you said there is "a new mapping to do". What is that step, and would you want Assist to help with it? *Nic's view: this is the Acturis integration mapping, and it is not part of this work. Tell us if it is something else.*
8. **Endorsement sources.** In what forms do clients send endorsements today, such as one document, an email chain, or a spreadsheet? We do not need a sample yet. Your answer helps us plan the later step that turns them into an endorsement file.
9. **Anything else.** What takes you the longest when you build a scheme from a workbook today?
