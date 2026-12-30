---
type: Guide
title: "Assist for James: build a scheme, load endorsements, copy rules, and the fixes from your session"
description: A plain-language page for James, the underwriter who builds schemes and the intended user. What Assist will do with an Acturis workbook, a written specification, or an endorsement file, how it copies rules into a scheme that exists, the fixes from his dev session of 3 December, what stays in his control, and the questions that only he can answer. It covers slices 2a, 10, and 11.
tags: [spec, slice-2a, slice-10, slice-11, build, acturis, rules, underwriter]
timestamp: 2026-12-03T00:00:00Z
---

# Assist for James: build a scheme, load endorsements, copy rules, and the fixes from your session

Status: signed off by James, 2026-12-16.
This page tells you, in plain words, all the work that comes from your sessions of 23 November and 3 December. The build team works from three specs: [Slice 11, build from specification](slice-11-build-from-specification.md), [Slice 10, copy gaps](slice-10-copy-gaps.md), and [Slice 2a, feedback from user](slice-2a-feedback-from-user.md).

- [What it is for](#what-it-is-for)
- [How you will use it](#how-you-will-use-it)
- [Copy rules into a scheme that exists](#copy-rules-into-a-scheme-that-exists)
- [Fixes from your session on 3 December](#fixes-from-your-session-on-3-december)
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

Assist will build the first version of the question set for you, load a client's endorsements in one go, and copy rules from another scheme into a scheme that exists. You check the result, change it, and confirm it.

It works from three kinds of source:

1. **An endorsement file.** A plain file with one section for each endorsement: its code, title, type, insurer, and wording. Assist loads all of them into a scheme in one go. No AI is used.
2. **An Acturis workbook.** Assist reads the "Product risk data capture specification" and builds the set by fixed rules. No AI is used. The same workbook always gives the same set.
3. **A written specification.** Assist uses AI to plan the pages, then builds them. It can be a document with tables, a note in plain English, or a PDF. Assist then compares the result with your document and lists what it is not sure about. You check that list.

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

## Copy rules into a scheme that exists

Assist will copy rules from an export of another scheme into a scheme that already has its question set:

1. Open the import on dev, labs, or beta, and drop the export. An export of the rules only is enough.
2. Choose "Into an existing scheme", and pick the scheme by name or id.
3. Assist reads the scheme: its insurers, its question set, its risk groups, its rules, its endorsements, and its templates.
4. Assist lists each question and each risk group that a rule needs and the scheme does not have. You map each one to a question or a risk group of the scheme, or you leave out the rules that need it.
5. Assist maps each insurer of a rule to an insurer of the scheme.
6. Assist compares each rule with the rules of the scheme. A rule that is the same is skipped. You can add it again.
7. For a rule that is like a rule of the scheme, you can choose Replace. You see each value before and after.
8. You set the priority of each added rule. The default is the priority in the export.
9. The endorsements, lookups, and templates that the rules need come too. If an endorsement has other wording on the scheme, you can update it. You see the wording before and after.
10. Click Confirm. Assist writes each item, reads it back, and shows you what it wrote.

The question set of the scheme does not change.

The same work also fixes these import gaps:

- A lookup that is too large for one request now imports.
- A template that the export does not hold, a template of an insurer that is not on the scheme, a file of the wrong type, and a file that holds an id of another scheme: Assist tells you, and you choose what to do.
- Each endorsement shows its title next to its code.
- When you drop an export, Assist tells you at once if a step needs a role that you do not have.

## Fixes from your session on 3 December

You used Assist on dev on 3 December and found gaps. These fixes come first:

1. When you ask for a change to many questions, Assist lists what matches and what it cannot change. "All Yes/No to Text" now finds the columns of multi-page questions too. Nothing is missed without a mark.
2. You can change a column of a multi-page question, as you change a question.
3. When a request gives many changes, you see the list of all of them, by page, before the first Confirm. Each change still has its own Confirm.
4. Each line of the history names the question and the page that changed.
5. After a save, Assist reads the scheme again, so the page and question counts are correct.
6. When you say "you missed these", Assist knows what its previous proposal did.
7. While the AI works, you see the time that it uses. If the model does not answer, the message says so and says what to do.
8. The rules check does not warn about two document rules that cannot both fire.
9. The rules view tells you when an import of the scheme is not complete.
10. A long import page has a link to each section, a fixed place for the import map, and "Close this import".
11. Assist warns you 5 minutes before your SchemeServe session ends. Your mapping choices stay when it ends.
12. The workspace fills the window, and you can see the pane divider.

## What stays in your control

- Nothing is written until you click Confirm. Typing "yes" does not confirm.
- Every write uses your own sign-in.
- A build from a workbook or a specification makes a new scheme. It does not change a scheme that exists.
- Rules, endorsements, lookups, and templates can go into a scheme that exists. Its question set does not change.
- Each rule that Assist uses to turn the workbook into questions has a named source, such as you, an underwriting convention, or a finished scheme. You can see the list.

## What it will not do

- It does not build rates yet. That work is not specified yet.
- It cannot make every change to a rule that exists. Assist can add a rule and change the values in a rule. Until a SchemeServe fix is in, it cannot switch off, delete, or reorder a rule, or add a condition or an action to a rule that exists. Nic will raise the fix with the Core team.
- It does not set up the Acturis mapping between Acturis questions and SchemeServe answers. We need to understand that step first (question 7 below).
- It does not compare against a scheme on another environment directly. It compares against an export file. This keeps you signed in to one environment at a time.

## How we will know it works

- Every row of the workbook, and every endorsement in the file, has a result. Nothing goes missing without a reason.
- The built set passes the same checks that SchemeServe applies when you save.
- Nic imports a Property Owners build on dev, then compares it with a finished scheme.
- You build one scheme with Assist and tell us whether it saves time against the admin screens.

The AI build from a written specification must also pass marks that Nic set. No basic question can be missing, and nothing can be invented. A build must take at most 15 minutes.

## The order of the work

| Step | What you can try |
|---|---|
| 1 | Export endorsements to a readable file, and load a file into a scheme. |
| 2 | Drop a workbook and see what Assist read. Nothing is written. |
| 3 | See the built set and the coverage list. Import it as a new scheme on dev. |
| 4 | Compare a build with an export of a finished scheme. |
| 5 | Build from a written specification, one page at a time. |

The fixes from your session and the copy of rules are in progress now, beside step 1.

The endorsement load comes first in the build. You named endorsements as one of the two largest costs in a new build. It does not need the workbook steps, and it uses no AI, so it can be ready for you on dev soonest.

## What we need from you

These answers decide how Assist turns a workbook into questions. Your answers become the named rules.
Nic gave a first answer to some of them. James signed off on 16 December 2026, and that accepts those answers. His own answers to questions 2 and 3 are below. No answer to questions 8 and 9 is recorded yet, and the build does not wait for them.

1. **Reference scheme.** Which finished Acturis scheme is the best example of how you build one? We have a question set export of a Newsagents scheme from the Shops and Salons framework. *Nic's answer, for you to confirm: the Newsagents scheme.*
2. **Follow-on questions.** The workbook says when a question follows an answer, such as "Status of entity = Charity". Should Assist add those as triggers? Or does Acturis decide which questions it sends, so the set shows them all? *What the Newsagents set shows: it has no question triggers, and its only page triggers hide fixed pages. That suggests Acturis decides.* **James's answer: Acturis decides which questions it sends. Assist adds no triggers.**
3. **Long lists.** Some answers are very long lists. Commercial Combined has about 15,500 trade answers. Should a long list be a text box that keeps the answer Acturis sends, a drop-down, or a lookup? *Nic's view, for you to decide: the Newsagents set holds Trade and Occupancy as two text boxes each, the description and the Acturis value. It has no lookup. Nic thinks the reason is that Acturis is the master of these lists, so a lookup in SchemeServe needs upkeep. Assist can now update the rows of a lookup. A lookup linked to the Acturis lists could then serve the whole integration. Which do you want?* **James's answer: Nic is right. Assist holds a long list as a lookup.**
4. **Repeated parts.** The workbook allows up to 280 premises, each with up to 20 commercial occupants. How do you hold a repeated part: as a table with one column for each question, or as numbered copies? *Nic's answer, for you to confirm: a table, with one column for each question. The Newsagents set holds its premises this way, with up to 10 rows.*
5. **What the workbook leaves out.** Which pages and questions does every Acturis scheme have that the workbook does not show? For example, the underwriting pages, the commercial adjustments, and the Acturis reference. Should Assist copy them from the reference scheme? *Nic's answer, for you to confirm: copy them from the reference scheme.*
6. **Yes/No answers.** Acturis can send a Yes/No answer as 1 or 0, not as Yes or No. That is why some Acturis sets hold Yes/No questions as text boxes. Must a Yes/No row of the workbook become a text question? *Nic's answer, for you to confirm: a text question.*
7. **The mapping.** After a new question set, you said there is "a new mapping to do". What is that step, and would you want Assist to help with it? *Nic's view: this is the Acturis integration mapping, and it is not part of this work. Tell us if it is something else.*
8. **Endorsement sources.** In what forms do clients send endorsements today, such as one document, an email chain, or a spreadsheet? We do not need a sample yet. Your answer helps us plan the later step that turns them into an endorsement file.
9. **Anything else.** What takes you the longest when you build a scheme from a workbook today?
