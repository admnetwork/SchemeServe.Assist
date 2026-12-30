# Prompt for Claude Design: long panels that a person can navigate

DRAFT for Nic, 2026-12-30. The notes for the build, the export, and the import each come from one recording. The list of import decisions comes from the code of the panel.

In the export recording, Nic compared the app with the page "v2: product design language" of the Claude Design project "Overall Assist Design". He prefers its export, import, build, and start screens. So this prompt now starts from v2, and not from the frame of 2026-11-25. Nic must confirm this. The current UI stays: v2 is a second UI beside it, with a switch (Nic, 2026-12-30). This prompt is for the design only. No v2 code starts before Nic agrees the approach.

Paste everything below the line into the Claude Design project that has the v2 page, so that its frame and components carry over.
Attach the screenshots that Nic picks from the recordings. Use synthetic data only.

---

Add artboards to this project. Start from the page "v2: product design language", with its frame, panels, and components, and my design system `SchemeServe`. Keep what works there. Change the frame only where this prompt asks for it.

## The problem

The proposal column is the third pane. It holds the big jobs: a build from a specification, an import, and an export. Each job is now one long page. The person must scroll to find the current step, the open decisions, and the main button.

SchemeServe staff use this column. They know insurance schemes well. They are not developers.

**The main goal: the person always sees three things with no scrolling.** They are the current step, the open decisions, and the next button. They can go back to an earlier step and return to the same place.

## What we saw in the recording of a build

The specification has 41 sections. The window was 1920 by 1080. The browser tools were open, so the column was short.

1. **The button is at the bottom.** "Confirm the plan and build" is below 35 sections that Assist does not build. The person needed about 40 seconds to scroll to it, and did not press it.
2. **35 notes say almost the same.** Each one is a card with the label "Assist says". One example is "It lists validation warnings and asks no question of the person." The 6 sections that matter have less space than these 35.
3. **The important message is lost.** The 35 sections include the referral rules, the decline rules, and the endorsements. Assist cannot build those yet. The page does not say so.
4. **Finished steps stay open.** "Reference scheme" is above the plan, and "Drop a workbook or a specification" is below it. Both keep their full size after the person passes them.
5. **The wait says little.** The plan took almost 3 minutes. The page showed "The model is thinking" and a timer.
6. **The space is not used.** Conversation and Context were almost empty, and took half of the width.

## What happens in an import

An import moves a scheme from one environment to another, for example from `LABS` to `DEV`. The ids are different on each environment. So the person must decide what each insurer, lookup, and template becomes on the target. **These decisions are the main work.**

1. **The decisions are in many sections of one page.** Three of them are the target scheme, the mappings, and the proposal. An import into an existing scheme adds the rule match, the question names, and the new pages.
2. **Open decisions are mixed with finished ones.** The mappings are in groups by kind, such as insurers and lookups. A row that needs a choice sits between rows that match. A row that matches still shows its picker and buttons.
3. **The count goes nowhere.** The text says "2 mappings not resolved, and 3 choices open". It does not go to them.
4. **The section links have no state.** Links at the top go to each section. They do not say which section has open decisions, and they scroll out of view.
5. **The cause and the effect are apart.** The proposal says which units an open mapping blocks. The person fixes the mapping in another section above it, then must find the way back.
6. **One choice can change later sections.** The proposal builds again after each choice. The person does not see what changed.

### What we saw in the recording of an import

The bundle went into a new scheme. It gave 329 mappings: 28 matched, 293 to create, 2 with a choice, 1 not resolved, and 5 broken on the source. So **8 of 329 needed a look**.

1. **The person looked for red.** They scrolled through all the mappings and said "I've just kind of lost what I'm actually doing". Each matched row is as large as an open one, with a picker and buttons.
2. **They missed the 2 open choices.** The choices were far up the page. The text at the end said "0 mappings not resolved, and 2 choices open", with no link. The person thought that everything was complete.
3. **The block did not lead to its fix.** The proposal said "Needs a mapping". The person searched the page for the word "mapping", and found only a button to leave the units out. The button that solves it was in the review above. They did not find it, and left out 6 rules that they wanted to keep.
4. **"Broken on the source" was not clear.** The person did not believe it. The label covers two different cases: an item that nobody can find, and an item that the account may not read.
5. **A pick from a long list was a guess.** One lookup had no name, only a number. The picker had a long list with no search. The page did not show which questions use the lookup, or what they test.
6. **A warning on a normal row is noise.** Most matched lookups have two bold lines of warning, so a real warning does not stand out.
7. **The run gives one line of text.** It shows the current step and its count. It does not show the 9 steps, what is complete, or how long the full run takes. The line is between the `Confirm` button and two cards about import maps.

These are the decisions of an import:

| Decision | Choices |
|---|---|
| Where it goes | A new scheme, or an existing scheme that the person finds |
| Insurer | Use one of the target, or create it from the source |
| Lookup | Use one of the target, create it from the bundle, or create it empty |
| Template that the bundle does not hold | Pick another one, or leave out the units that need it |
| Condition or action type | Confirm the same id |
| Category | Keep the id, or give another one |
| Rule, for an existing scheme | Add or skip, and its priority |
| Question name that the target does not have | Pick a question of the target, or leave out the rules that test it |
| Question of a new page whose name the target has | Give a new name, or leave out the page |
| Units that an open mapping blocks | Go to the mapping, or leave them out |
| Scheme name and insurers of a new scheme | Edit, add, or remove |
| Each step of the run | Include or leave out |

## What we saw in the recording of an export

The scheme has 357 rules, 265 endorsements, 16 lookups, and 13 templates. The person took the full scheme.

1. **The wait is long, and the page is empty.** The read took 7 minutes and 44 seconds. The count and the bar were clear. But each kind starts its own bar at 0%, so the page never says how much of the whole read is left. Context said "No export yet" for the full time.
2. **Context does not help with the choice.** After the read, it lists what Assist read, with a time and a count. The person wants to know what exists now, to decide what to take. Examples are the historic insurers, the risk groups, and the old rules. The v2 tab "What Assist read" has the same problem, and the person called its name misleading.
3. **All the choices are one long page.** It has the risk groups, the insurers, the historic items, and the lookups. Then come a second list of all 261 lookups of the account, the batch limits, and the plan. The "Download" button is at the end.
4. **An empty choice means everything.** "Choose no insurer to export every insurer" is under empty tick boxes. The person ticked every box to be sure.
5. **A choice reacts late.** The person saw a delay after a tick, two times. The page must show at once that it has the choice, and that the plan is being made again.
6. **Text takes the space.** Most groups have a paragraph of rules below them. The person called the page noise. "Export only reads" shows two times.
7. **A second job is on the same page.** "Export endorsements" gives a different file. It starts directly below the "Download" button of the first job.
8. **Too many buttons at the top.** The bar has 11 buttons beside the scheme. The person called it very busy.
9. **No clear way home.** The person expected a click on the product name, or a home symbol, to open the first page. Today it is a button with the name "Start". The v2 navigation does not solve this yet.
10. **The look is not finished.** The indentation, the space between groups, the colours, and the icons do not agree with the designs. In the question set in Context, long lists have small text and little space.

The person liked the calm layout of v2, and its first page with "What would you like to do?". Keep also the three steps at the top of the v2 export.

## What works today, and must stay

- **The facts review of a submission.** This page was hard to use, and it is now much better. Decisions come first. The rest is in groups that open and close. A count goes to its group. Up and Down move between decisions, and Enter accepts one. Start from this pattern.
- **The end of a build.** A status stays at the top, with buttons that go to the problem and to the suggestions.
- **The progress of a read.** It gives the count, the time, and a bar.
- **The loop strip.** Load, Act, Apply, each with a short state.

## The jobs to cover

| Job | Steps | Long lists |
|---|---|---|
| Build from a specification | Reference, read, plan, build, suggestions, faults, hand over to the import | 41 sections, 63 questions, about 12 suggestions |
| Import | Load the bundle, choose the target, decide, review, Confirm, progress, result | More than 1,000 rules, and hundreds of endorsements, lookups, and templates |
| Export | Read, choose what goes, plan of the files, download | 1,555 rules on one scheme, of which 869 are old |

## What to design

1. **A step list for the job.** It shows each step with its state. The person can go to each step that has content. It is always in view. Say if it replaces the loop strip or extends it.
2. **One bar for the next action.** It stays in view at the bottom of the column. It holds the main button, and what blocks it, such as "2 decisions left". Each part of that text goes to its place.
3. **Finished steps fold to one line.** For example "Reference scheme: none" with "Change". A change that loses work says so first.
4. **Long lists start as counts.** Group the items by what they mean for the person, not by the order in the file. Search and filter come with more than 20 items. For such a list, the search field is the first thing that the person sees.
5. **"Not built" is a clear state.** For example: "Not built yet: 22 referral rules, 12 decline rules, 6 warnings, 10 endorsements". Sections that need no build, such as "Purpose", are apart from these.
6. **Back and forth.** The person opens an item, reads its source text, and returns to the same row. Show how the source text can use the Context panel.
7. **One place for all the decisions.** Use it in the import first, and in the build where it fits. Put the open decisions of all kinds in one list, with the ones that block the most units first. The person decides one and moves to the next one. The finished ones fold to a count, and the person can open and change them.
8. **Each decision shows enough to decide.** Show the source item, the suggested target item, the reason for the suggestion, and what uses it. A long list of target items has a search. For example: "Used by 214 rules". A choice with a risk says so beside the choice, such as an empty lookup that changes the result of a rule.
9. **A block has its fix beside it.** Each blocked item shows the same choices as its mapping, in the same place. To leave a unit out is the last choice, and never the only one that the person sees. The page says what the scheme loses.
10. **The effect of a choice.** Show what a choice opened, closed, or left out. Offer Undo.
11. **The same choice for many items.** For example, skip all rules that are equal to a rule of the target. Show the count before the person applies it.
12. **The wait.** Show what is complete, what runs now, and what comes next. Show how long this step usually takes. Do not invent a percentage. For a read of many kinds, show each kind with its count, so that the person sees how much is left. Say if the person can do other work during the wait.
13. **Context for the current decision.** Give this panel a name that says what it is for. Show what exists now for the choice that the person makes. In an export, this is the insurers, the risk groups, and the old rules, with the number of rules that use each one. In a submission, it is the question that the person answers. The list of what Assist read stays available, but it is not the first view.
14. **Clear words for "all".** The page shows "All insurers" as a choice of its own. An empty list never means everything.
15. **Navigation.** The product name or a home symbol opens the first page. Group the actions of a scheme, so that the bar shows only the ones that people use most. The other actions stay easy to find.
16. **Help text on demand.** One short line stays below a choice. The rest opens when the person asks for it. A warning about safety always stays in view.

## Rules that do not change

- Only the Confirm button writes. A typed "yes" never confirms.
- The build Confirm starts model calls and writes nothing. The import Confirm writes to SchemeServe. The two must look different.
- The person must be able to see the exact change before a Confirm that writes. A closed list has a count and can open.
- A bar that stays in view never covers a field, a focus ring, or an error.
- Nothing hides a problem. A folded group with a problem shows the count of its problems.
- Colour is never the only signal for a state.

## Artboards

1. **Build, plan ready.** 6 sections to build, 35 not built, the button in view. Column height 680.
2. **Build, running.** 3 of 6 sections done, one running.
3. **Build, ended.** 1 problem that blocks the import, 12 suggestions.
4. **Import, decisions.** 46 decisions, 5 open: 1 insurer, 2 lookups, 1 template, 1 question name. Show one decision open, and the state after the last one. Among them is a type that has a new name on the target, with "Same type, new name" as the suggestion.
5. **Import, ready to confirm.** 1,240 rules, 210 endorsements, 18 lookups, on `DEV`.
6. **Import, running, then stopped by a failure.** 640 of 1,240 rules written. The person can continue.
7. **Export, choose what goes.** 1,555 rules, of which 869 belong to insurers that are not on the scheme. Context shows these insurers and their rules.
8. **Go to a source and return.** Two frames for a build. Two more for an import: from blocked units to their mapping, and back.
9. **The step list and the action bar.** Every state, close up.
10. **Narrow width.** Artboards 1 and 5 at 900 pixels wide.
11. **Dark theme.** Artboards 1 and 5.
12. **Export, during the read.** 173 of 357 rules read, with other kinds complete and still to come. Show what Context has at this time.
13. **Export, ready to download.** 6 files, 3 items left out with their names and reasons, and the button in view.
14. **Import, running.** 9 steps, with the third one in progress, and the time that is left for the full run.
15. **The top bar.** The way home, the open scheme, and the grouped actions. Show it at 1920 and at 900 pixels wide.

## Rules for the artboards

- Use synthetic data only. Invent each scheme, insurer, and person.
- Ids, form names, and platform messages are in mono or the platform style.
- A count always says what it counts.
- Each control has a visible focus state. The person can use the step list and the lists with the keyboard.

## What I need back

- The artboards above, in the same project.
- New components with their states: step list, action bar, folded step, grouped list with counts, decision list, decision card, "not built" group. Add them to the components artboard.
- One pattern for all three jobs. Say where a job needs an exception, and why.
- What happens to the chat and Context when they are empty during a long job.
- A list of what changed from v2, and why.
