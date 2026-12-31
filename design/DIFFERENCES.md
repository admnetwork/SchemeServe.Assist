# Differences between V1 and the artboards

Date: 2026-12-30. This is the one list of differences for slice 19. It covers the frame, the export, the import, the submission, the quote, the build, the rules, the cases, and the scheme edit. Later tasks add the other panels.

## How to mark

1. Each question has an answer. The last ones, for "Build from a specification" and "Rules, rule test, cases, and scheme edit", are from 2026-12-31.
2. For all other rows, an empty decision means that you agree with the proposal.
3. To change a row, write **fix**, **keep**, or **V2** in its last column, with the date.

- **fix**: V1 changes to match the design.
- **keep**: V1 stays as it is.
- **V2**: V1 stays as it is, and V2 solves it.

No row removes a function.

| Section | fix | keep | V2 | Rows |
|---|---|---|---|---|
| Frame and shared parts | 15 | 2 | 1 | 18 |
| Export | 10 | 1 | 0 | 11 |
| Import | 16 | 2 | 1 | 19 |
| Submission | 14 | 6 | 0 | 20 |
| Quote, adjustment, and renewal | 9 | 4 | 1 | 14 |
| Build from a specification | 13 | 2 | 3 | 18 |
| Rules | 7 | 4 | 1 | 12 |
| Rule test | 8 | 1 | 2 | 11 |
| Cases | 8 | 3 | 2 | 13 |
| Scheme edit | 8 | 3 | 4 | 15 |
| Problems of the recordings | 17 | 0 | 4 | 21 |
| Problems of the submission recordings | 7 | 0 | 2 | 9 |
| Panels with no artboard | 32 | 3 | 3 | 38 |
| Total | 164 | 31 | 24 | 219 |

Nic answered the 8 questions on 2026-12-30, and agreed with each proposal.

### The 8 rows that need your decision

| Id | Question | Proposed |
|---|---|---|
| I2 | Can V1 fold a finished step of the import? This is the largest change of the list. | fix |
| I6 | Can the `Confirm` area change its look? The spec says to ask you first. | fix |
| I7 | Is one short line enough for a reused lookup? The long warning was a decision of slice 11. | fix |
| I10 | Is the import a card with numbered parts now, and a full proposal in V2? | fix |
| I17 | Can the buttons for an unknown answer wait for V2? | V2 |
| X3 | Do the Read card and the Cut card fold after the download? The artboard is not clear. | fix |
| P6 | Is "All insurers" a choice of its own in V1? | fix |
| P11 | Do the buttons of the bar stay in one flat list until V2? | V2 |

## How this list was made

- We compared the artboards with pictures of V1 for `Main`, `E01`, `E03`, `E06`, `E07`, `E09`, `E10`, `E12`, `E13`, `E18a`, `E18b`, `E19a`, and `E19b`.
- `E02`, `E04`, `E05`, `E08`, `E11`, and `E14` to `E16` have no picture of V1 yet. For these, we compared the artboard with the code. Compare them again in Tasks 6, 8, and 9.
- `S01` to `S11`, `S14a` to `S15b`, `A06`, and `A07` have pictures of V1. The data in them is made up.
- `S12`, `S13a`, and `S13b` have no picture. We compared them with the code. `S12` needs a made-up PDF with image pages, and the other two need a live sign-in that can only read.
- In each table, the rows with the most effect for a user are first.

## Frame and shared parts

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| F1 | `E01` to `E16` | One band across the full width, above Context and the panel. It holds the title and the Load, Act, Apply strip, with an icon for each state and arrows between them. | The title and the strip are inside the panel column. The strip has no icons and no arrows. The export has no strip. | **fix** | |
| F2 | `E01` to `E13` | The next step is one large purple button: `Read`, `Download`, `Map to`, `Build the proposal`, `Confirm`. | Each of these is a small white button, equal to the other buttons beside it. | **fix** | |
| F3 | `E03`, `E10` | Purple check boxes and radio buttons. Text boxes and select lists have the border and height of the design. | The browser draws the check boxes, radio buttons, and select lists. Ticks are blue. | **fix** | |
| F4 | All | Cards with radius 10 and small gaps. Notes are 11 px and grey. | Cards with radius 8 or 10. Notes are 13 px paragraphs with a margin of their own, so the pages are longer. | **fix** | |
| F5 | `B02`, `E09`, `E12` | A message has a thin coloured border, an icon, and a bold first line. | A message is a filled colour block with no icon. | **fix** | |
| F6 | `B02`, `E10` | Each state pill has a dot. "Needs a choice" is amber, and "Create" is blue. | The pills have no dot. "Needs a choice" and "Create" are both blue, so an open choice does not stand out. | **fix** | |
| F7 | `E01` to `E16` | Each source in Context has an icon, an id, a read time, and a count. A press on the row opens it. All that was not read is in one card. The number of Context is in a dark circle, beside the words "what was read". | Each source has a `Show` button and no icon. Each item that was not read is a card of its own. The number of Context is purple, with no words beside the title. | **fix** | |
| F8 | `E18a`, `E18b` | Below 1000 px, Context folds to a thin rail. | Context keeps its width in the export and the import. Only the rules view and the find panel fold it. | **fix** | |
| F9 | `Main`, `E07` | No Context column on the first page or on the import entry. | An empty Context column, with "Nothing read yet." on the first page. | **fix** | |
| F10 | `Main` | Start cards in 3 columns, each with an icon. The loop shows as three boxes, and the four parts as four boxes. | Cards in 2 columns at 1440 px, with no icons. One card holds the loop and the parts as plain lists. | **fix** | |
| F11 | `B02`, `Main` | Assist speaks in a light purple bubble. The name is purple, with a time. | The bubble is grey. The name is black, with no time. | **fix** | |
| F12 | `Main`, `E01` | A button folds the conversation. Context has a pin button and a fold button. | No such buttons on a wide window. | **V2**. It is a new function, and V2 changes the columns. | |
| F13 | `E03` | Buttons with icons, and a mark on the open job. The scheme shows an icon and the word "Scheme". | Up to 12 buttons in two lines. Only `Open or find` has an icon, and no button shows the open job. | **fix**. Change the look only. Every button stays. See P11. | |
| F14 | `E19a`, `E19b` | The dark pages use the same shapes, with a lighter purple. | The dark pages have the differences of F3, F5, F6, and F11. | **fix** | |
| F15 | `Main` | The top bar has the logo and the account name. | No logo and no account name. V1 adds `Debug` and the theme switch. | **fix**. Add the logo. Keep the two controls. Show the account name from `GET /agents/{id}`. Debug adds the account id. With no name, the bar shows the id (Nic, 2026-12-30). | |
| F16 | `Main`, `E03` | The message box has an attach button and one line of help. | The message box has Fast and Deep, and the choice for personal data. It has no attach button. | **fix**. Nic called this box very poorly laid out (2026-12-30). Use the layout of the artboard, and keep each control of slice 13. | |
| F17 | `E01` to `E06` | The tag says "LIVE, read only". | The tag says "LIVE" in a session that can write. | **keep**. Assist can write to live since 2026-12-23. | |
| F18 | `Main` | The handle between two columns is a thin line near the top. | The handle is larger, with a border, in the middle. | **keep**. Slice 2a Task 14 set this handle. | |

## Export

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| X1 | `E03` | Check boxes in 2 or 3 tight columns. One short grey note is under each group. | Wide gaps, and a paragraph under most groups. The choices take much more height. | **fix** | |
| X2 | `E03`, `E04` | The plan table lines up its numbers on the right. An empty cell has a dash. A purple link shows the other batch files. | The heads `Units` and `Size` are on the left, above numbers on the right. A small button shows the other files. | **fix** | |
| X3 | `E06` | After the download, the page shows the Bundle card only. | The Read card and the Cut card stay open above the Bundle card. | **fix**. Fold the two cards to one line each. The artboard may only leave them out to save space. | **fix** (Nic, 2026-12-30) |
| X4 | `E02` | A failed read shows a box with a bold title, the reason, and a `Read` button. | One message with the reason. The `Read` button is above it, with the kinds. | **fix** | |
| X5 | `E04` | The row of a split lookup says "Lookup 77, part 1 of 3. Load all 3 parts in the same import." | The table does not say that the file is a part. | **fix** | |
| X6 | `E01` | Before a read, a dashed box says that the cut and the plan come after the read. | The box shows only during the read. | **fix** | |
| X7 | `E03` | A cleared lookup says beside its name that the manifest lists it as not held. | One long note above the list says so for all items. | **fix** | |
| X8 | `E03`, `E05`, `E06` | The two safety notes are small, on one line, with icons. A bad limit gives one red line below the fields. The green message after a download also names the items that did not move. | Each safety note has its own line, with no icon. A bad limit gives a full message block. The green message and the items that did not move are apart. | **fix** | |
| X9 | `E03` | Context counts the pages, questions, triggers, and rules. It says that cases, quotes, and clients were not read. | Context gives one count of units, and has no such line. | **fix** | |
| X10 | None | Not drawn. | "Export endorsements" is directly below the export card, with the same safety note again. | **fix**. Add space and remove the second note. The function stays. | |
| X11 | `E03` | Four kinds: question set, rules, endorsements, lookups. | V1 adds templates, ratings, historic items, and other lookups of the account. Endorsements are in a closed list. | **keep**. These are real functions, and real schemes have more than 1,000 endorsements. | |

## Import

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| I1 | `E10` | A matched item is one line: name, source id, arrow, target id, "Matched". | A matched item has its list of uses, a select list, and its buttons, the same as an open item. | **fix**. Put the choices behind a `Change` control. | |
| I2 | `E09`, `E10`, `E12` | One step fills the page. The proposal links back with "Open the mapping review". | All steps stay open in one long page: files, target, mapping, proposal, import map, drop zone. | **fix**. Fold each finished step to one line that opens again. | **fix** (Nic, 2026-12-30) |
| I3 | `E10` | An open item has its choices as radio buttons in the row. The suggested item is first. | Buttons and select lists in two lines, and the suggested item is one of the buttons. | **fix** | |
| I4 | `E10` | The counts are purple links: "2 need a choice", "2 not resolved". | The counts are plain text. | **fix** | |
| I5 | `E12` | One red box says "Blocks sign-off", with the reason and a link to the mapping. | The same block shows in up to 4 places. Most of them have no link to the mapping. | **fix** | |
| I6 | `E12`, `E13` | A box with a purple border says what the button does. The button is large: `Confirm 7 steps on dev`. One line says that only this button writes. | A small button after a long paragraph. | **fix**. The rules that turn `Confirm` on do not change. | **fix** (Nic, 2026-12-30) |
| I7 | `E10` | A matched lookup says "reused, not created again" in small grey text. | A bold amber warning of 3 lines, on every reused lookup. | **fix**. Use one short line: "reused, rows not compared". Keep the full text behind it. | **fix** (Nic, 2026-12-30) |
| I8 | `E12`, `E13` | Each step is one line with a number, an arrow that opens it, and a switch. | Each step is a card with a check box and its details always open. | **fix** | |
| I9 | `E14` | A table of what Assist sent and what it read back. Each done step has a green pill. | Plain text for the state of each step. Only the first 20 differences show. | **fix**. Show the differences first, and the matches behind a control. | |
| I10 | `E12` to `E16` | The proposal has the numbered parts Action, Change, and Result. "Proposal 1" is in the list of the session. | The proposal is a card in the import page, with no numbers and no entry in the history. | **fix**. Add the three numbered parts. An entry in the history goes to V2. | **fix**, numbered parts only (Nic, 2026-12-30) |
| I11 | `E10` | "Blocks 2 endorsements and 96 rules." | A list of 10 ids, and "Show 99 more". | **fix**. Show the count, with the ids behind it. | |
| I12 | `E10` | Action types, risk groups, and endorsements take one line for each group when nothing is open. | Each of these items has its own row. | **fix** | |
| I13 | `E07` | The drop zone is first, with `Choose a file` and `Load an import map` side by side. | The "Import map" cards are above the drop zone, before the person loads a file. | **fix**. Show the map cards only when a map exists. | |
| I14 | `E12`, `E13` | The insurers are small chips in one line. The name shows its count of characters beside it. | Each insurer is a full row with `Remove`. | **fix**. Change the look only. `Remove` and the select list stay. | |
| I15 | `E11` | After an edit, the fields of a new insurer fold to one line with `Edit fields`. | All the fields stay open. | **fix** | |
| I16 | `E08`, `E09` | A problem has a full red border and an icon. The facts of the manifest are in one box, and the counts are chips. | Each problem has a red line at its left. The facts and the counts are plain lines. | **fix** | |
| I17 | `E15` | An unknown answer gives three buttons: `Check on dev`, `Send it again`, `Leave it`. A failed run gives "Propose again from step 7". | The result says that the outcome is unknown. A second `Confirm` continues from the import map. | **V2**. New buttons change how Assist writes, and slice 19 changes no write rule. | **V2** (Nic, 2026-12-30) |
| I18 | `E10` | `Build the proposal` is off until every item has an answer. | The button is on, and the proposal names the open items. | **keep**. The person can leave out the blocked units (2026-11-30). Show the open count in red beside it. | |
| I19 | `E09`, `E10` | Only a new scheme, and four groups of items. | V1 adds an existing scheme, the rule match, question names, new pages, ratings, templates, and units left out. | **keep**. These are real functions. Use the shared parts for their look. | |

## Submission

### The rows of Task 10 that need your decision

These rows cover the submission and the quote. Nic answered them on 2026-12-31:

- **P22, Q2, N2:** fix, as proposed.
- **N1:** keep. The result of the check stays below the decisions, because the work of the person comes first.
- **Q1:** keep. The `Confirm` box shows only when the check is Valid.
- **P26:** V2, as proposed.

An empty decision on each other row means that Nic agrees.

| Id | Question | Proposed |
|---|---|---|
| P22 | When SchemeServe refuses an answer, does its decision open again and count as open? | fix |
| N1 | Does the result of the check move to the top of Action when a check exists? | fix |
| Q1 | Does the `Confirm` box show from the start, off, with the reason and the count of what is left? The rules that turn it on do not change. | fix |
| Q2 | Does Action fold to one line after the write, so that the result is first? | fix |
| N2 | Does the wait show one row for each unit and a percentage, with no Stop button? | fix |
| P26 | Can the view with one decision at a time wait for V2? | V2 |

### The rows

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| N1 | `S05`, `S06` | The result of the check is first in Action. It has a coloured border and an icon. | The result is last, below the decisions, the facts, the coverage, and the model calls. It has no coloured border. | **fix**. The person must see first what stops the quote. | **keep**. The result stays below the decisions (Nic, 2026-12-31) |
| N2 | `S02` | A progress bar with a percentage, and one row with a state for each unit. | One line, such as "3 of 4 units done", and the time. | **fix**. The wait was 4 to 5 minutes in the recordings. Stop stays out, as for `E02`. | **fix** (Nic, 2026-12-31). Done in Task 12 |
| N3 | `S01`, `S04`, `S11` | The chosen purpose and the chosen option are light purple with a purple border and dark text. | Both are solid purple with dark text. The words are almost impossible to read in the light theme. | **fix**. `ingest.css` uses `--selected`, a line colour, as the background. | **fix** (2026-12-31). Done in Task 12 |
| N4 | `S02` to `S11` | The title names the proposal and its kind, with its state: "Proposal 1: new business from a submission". | The title is always "Quote from a submission: no proposal open", also when a proposal is ready or complete. | **fix** | **fix** (2026-12-31). Done in Task 12 |
| N5 | `S05`, `S06`, `S09` | The strip shows the true state: "2 invalid questions" in red, or "Valid, 2 changes drafted". Apply shows a block in red. | Act shows "0 decisions open" in green, also when the check is Invalid. Apply is grey for held and failed. | **fix**. See P22 and P27. | **fix** (2026-12-31). Done in Task 12 |
| N6 | `S03`, `S04` | The quote of the submission is in a cream box with a line at its left. Two quotes that conflict are side by side. | Quotes are plain text, one below the other. | **fix** | **fix** (2026-12-31). Done in Task 12 |
| N7 | `S03`, `S04` | "Needs you" is amber with an icon. "Clef chose" is purple with an icon. Rows have space between them. | Both are bold black text. Each open row has a thick purple line, and rows touch the groups below them. | **fix** | **fix** (2026-12-31). Done in Task 12 |
| N8 | `S04`, `S05` | A message of the platform shows the question text, then the form name. The link to the decision is at the end of the row. | The message shows the form name only. The link is in the middle of the line. | **fix** | **fix** (2026-12-31). Done in Task 12 |
| N9 | `S01` | A drop zone with an icon, one line about the file kinds, and a clear button. | No icon, a long text about the file kinds, and a small button. | **fix**. Keep the full text behind a control. | **fix** (2026-12-31). Done in Task 12 |
| N10 | `S01` | The reason why Adjustment or Renewal is off is inside its button. | The reasons are loose lines below. The first line does not say which button it is for. | **fix** | **fix** (2026-12-31). Done in Task 12 |
| N11 | `S03` to `S06` | The submission is one open card in Context, with its text inside. | The source row and the text are apart. The text is a box below all the sources. | **fix**. The line locator stays. | **fix** (2026-12-31). Done in Task 12 |
| N12 | `S02` | The text of the submission shows in Context during the mapping. | The text shows only after the mapping. | **fix**. The person can read during the wait. | **fix** (2026-12-31). Done in Task 12 |
| N13 | `S14a`, `S14b` | Below 1000 px, Context folds to a thin rail. | Context keeps its width. F8 covers only the export and the import. | **fix**. Use the same rail. | **fix** (2026-12-31). Done in Task 12 |
| N14 | `S03`, `S05` | `Accept the N choices` is a clear button. `Remove the submission` is a small control. | The accept button is small. `Remove the submission` fills the full width, and the button to view the file is apart from its source. | **fix**. Change the look only. | **fix** (2026-12-31). Done in Task 12 |
| N15 | `S15a`, `S15b` | The dark pages use the same shapes. | The dark pages have the differences of N1 to N8. | **fix**. F14 has the shared parts. | **fix** (2026-12-31). Done in Task 12 |
| N16 | `S01` | A drop zone and a text box only. | V1 adds "How Assist reads", a sample, a request body, emails, and several files. | **keep**. These are real functions. | |
| N17 | `S03`, `S04` | Three groups of facts. An accepted decision stays in its place. | More groups, a Done group, a copy control, and a search in Context. | **keep**. These are decisions of slice 5. | |
| N18 | `S12` | A page that is only an image is refused. | The vision model reads the page, and the fact says so. | **keep**. The artboard is out of date. | |
| N19 | `S13a`, `S13b` | A submission on live is read only. | Live accepts a write in a session that can write. | **keep**. The reason is the same as for F17. | |
| N20 | None | Not drawn: a way to add a value to the list of a decision. | `Add a value to this list` on a decision with a data lookup (branch `feat/add-lookup-row`). It has a `Confirm` box of its own. | **keep**. In the code, it uses the button, text box, notes, and `Confirm` box of the other parts. N7 and the look of `Confirm` apply to it too. No picture exists yet. | |

## Quote, adjustment, and renewal

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| Q1 | `S03`, `S05`, `S06` | The `Confirm` box always shows. When it is off, it says in red what is left: "Blocked: 6 decisions and the validation check". | Before a Valid check, one line says that the proposal shows later. After it, the box has a grey border. | **fix**. The new look follows I6. | **keep** (Nic, 2026-12-31) |
| Q2 | `S08` | After the write, Action is one line that opens again. A green banner is first, with the case, the record, the status, and the premium. | All parts stay open. The result is at the end of a long page. | **fix**. This follows I2. | **fix** (Nic, 2026-12-31). Done in Task 13. One difference is intended: the banner is amber when the record differs from what Assist sent. `S08` shows green |
| Q3 | `S09` | Held and failed each have a banner with a colour, an icon, and the message of the platform in a box. | Plain text with bullets. The state pill fills the full width of the column. | **fix** | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q4 | `S08` | The result names the person who pressed `Confirm`, with the time. The new case is a source in Context, and a chip opens it. | None of these. | **fix** for the line and the link to the case. The source in Context goes to V2. | **fix** (Nic, 2026-12-31). Done in Task 13. The source in Context is V2 |
| Q5 | `S06`, `S14b` | The client and the agent each take one row, with an icon, the facts as chips, and a button at the right. | Two tall cards with a table. The matches of the search have no heading, so the button is not clear. | **fix**. The new client fields stay (slice 5 Task 20). | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q6 | `S06`, `S10` | Each step shows what is there before and after, in two boxes. | Plain lines with bullets. | **fix** | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q7 | `S10`, `A07` | The table of changes has the question text, the quote, and the values before and after. | The table has form names only. | **fix**. The values before come from the record. | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q8 | `S10` | The proposal gives the policy period, says if the date is inside it, and counts the answers that stay. | A date control only. | **fix**. Code has these values. | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q9 | `S06`, `S07` | A step has one switch. | A step has a check box and also a pill that says "Included". | **fix**. Use the switch of I8. | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q10 | `S06` | The client and the changes show only when the check is Valid. | The client card shows in part 3 before the check is Valid. | **keep**. The person can pick the client during the review. | **keep** (Nic, 2026-12-31) |
| Q11 | `S08` | The table shows each answer that was sent and read back. | The table shows only the differences. | **fix**. Put the matches behind a control, as in I9. | **fix** (Nic, 2026-12-31). Done in Task 13 |
| Q12 | `S11` | The drop happens first. Then the page says that a renewal is not possible. | `Renewal` is off before the drop, with the reason. | **keep**. The person learns it before the wait. | **keep** (Nic, 2026-12-31) |
| Q13 | `A06`, `A07` | A premium before the quote exists, a step to set the status, a premium load, and claims. | None of these. | **keep**. The platform gives no premium before create. The other parts are not in this job. | **keep** (Nic, 2026-12-31) |
| Q14 | `S06`, `A06` | A comment on a change, and "Ask the broker". | Neither control. | **V2**. Each one is a new function. | **V2** (Nic, 2026-12-31) |

## Build from a specification

Date: 2026-12-31, slice 19 Task 14. Only `A03`, `A04`, and `A13a` show a build. They are from 2026-11-25, before the build existed.

In the design, the build writes each change into an open scheme. In V1, the build makes a bundle, and the import writes it.
So part of the artboards does not apply. The rows below compare the rest.

**Slice 18** changes the same pages now (`SpecBuild.tsx`, `HandOverStep.tsx`, `BuildPanel.tsx`). It adds parts for the rules, the ratings, and the documents. The mark "18" in a row says that this work can change the row. Do these fixes after slice 18 is on `main`.

### The build rows that need your decision

| Id | Question | Proposed |
|---|---|---|
| BU1 | Can the build show one line for each page, with its sections behind it? This is the largest change of this list. | fix |
| BU2 | Does the build get the numbered parts 2 Action and 3 Change, as the import has? | fix |
| BU3 | Does the text of the specification move to Context, so that it is beside the build? | fix |
| BU4 | Does "Accept" and "Leave out" for a page that is built wait for V2? | V2 |

For BU5 to BU14, one answer is enough: "agree with the fixes of the build". They follow decisions that you made for the import and the submission.

### The build rows

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| BU1 | `A03`, `A04` | One line for each page: an arrow, the counts, and one state. The person opens a page to see its content. | Each section is an open card with two stacked buttons. "Sections" and "Built question set" list the same pages two times. With 41 sections, the page is very long. | **fix**. Show one line for each page. Its sections and its questions are behind it. A page with a problem starts open. Slice 18 adds more parts below, so the length matters more (18). | done: fix (Nic, 2026-12-31) |
| BU2 | `A03`, `A04` | Part 2 is Action, with the sections and what is not covered. Part 3 is Change, with the result to check. | Up to 10 cards in one list, with no numbers. | **fix**. Action has the plan, the sections, and the checks. Change has the built question set and `Import as a new scheme`. Part 4 stays in the import, because only the import writes (18). | done: fix (Nic, 2026-12-31) |
| BU3 | `A03`, `A04` | The specification is the first source in Context, with its sections and the text of the open one. | Context has no source. It says only "Assist reads the source file only". The text is behind a button on each section. | **fix**. This follows N11 and N12. The person can then read a section beside its result. `Open the text` shows the text in Context. | done: fix (Nic, 2026-12-31) |
| BU4 | `A03`, `A04` | Each page has `Accept group`, `Leave out`, and `Undo`. Each question has a switch and a comment. There is a search, with filters by state. | The person can give a reason not to build a section, but only when the section failed or gave no question. A page that is built always goes into the bundle. | **V2**. It is a new function, and code must know which questions depend on a page that is left out. | V2 (Nic, 2026-12-31) |
| BU5 | `A03`, `A04` | Only the current step fills the page. | The reference scheme, the drop zone, and "What the specification holds" stay open at full size. The drop zone is below the import button. | **fix**. Fold each finished step to one line that opens again, as in I2 (18). | done: fix (Nic, 2026-12-31) |
| BU6 | `A03` | A progress bar with a percentage, and a small box with a state for each section. | One line, such as "building 6 of 7", and a timer. | **fix**. Use the bar and the rows of N2. Below them, one line gives the count of each state. | done: fix (Nic, 2026-12-31) |
| BU7 | `A03`, `A13a` | The box of a running build has no fault. | A solid black square shows before the text while the model works. In the dark theme it is white. It is the place of an icon that has no picture. | **fix**. This is a fault of `.spec-status--working`, which has no icon. Add the working icon. | done: fix (Nic, 2026-12-31) |
| BU8 | `A03`, `A04` | The title names the scheme and the job, and the strip shows the true state. | The title is always "Build from a source: no proposal open". The strip says "nothing to apply" when the build is ready. | **fix**. Name the file and the state, as in N4. Apply says "ready to import" or "blocked" (18). | done: fix (Nic, 2026-12-31) |
| BU9 | `A04` | "Specification items the build did not cover" is near the top. Each item has the quote, the reason, and an amber mark. | The same facts are in 4 places: the section, "Sections on no page", "What to check", and the notes of the import. The status is green when a part is missing. | **fix**. Put one list first in Action, with a link to each place. The status is amber when a part is missing. Slice 18 moves rules out of this list (18). | done: fix (Nic, 2026-12-31) |
| BU10 | `A04` | Large counts of pages, questions, and triggers. | No total. The person must add the counts of each page. | **fix**. Show the pages, the questions, the conditions, and the open points in one row. Code has these values (18). | done: fix (Nic, 2026-12-31) |
| BU11 | `A03` | A failed section says what is wrong and what Assist does next. | A failed section shows `Open the text`, `Run again`, a note, and a box for a reason. The page below it has a second box "Reason" with no name for what it covers. | **fix**. Put the buttons in one row. Show the box for the reason only after `Do not build`. The box of a page says "Do not build these 2 sections". | done: fix (Nic, 2026-12-31) |
| BU12 | `A03` | A button `Stop build`, with the words "Stopping keeps every finished section". | `Stop` is small, below a note that says what the person can lose. It does not say that the results stay. | **fix**. Use the words of the artboard. `Go on with the build` is there already. | done: fix (Nic, 2026-12-31) |
| BU13 | None | Not drawn: the plan. | `Confirm the plan and build` is below all sections on no page. Many of these cards say almost the same. In the build recording, the person needed about 40 seconds to find the button. | **fix**. Fold the sections on no page to one line with their count. A section that asks for something stays open. The button is then near the plan (18). | done: fix (Nic, 2026-12-31) |
| BU14 | `A03`, `A04`, `A13a` | Buttons side by side, one colour for each state, and short notes. | Small differences of look: stacked buttons, a purple line beside an amber mark, and plain lists. The drop zone and the reference scheme have long texts. The dark theme has the same ones. | **fix**. Change the look only. Put each long text behind a control, as in N9. | done: fix (Nic, 2026-12-31) |
| BU15 | `A03`, `A04` | The build changes the scheme that is open, and has its own `Confirm`, then `Publish`. | The build makes a new scheme through the import. | **keep**. Slice 11 decided this. One write path is safer. | keep (Nic, 2026-12-31) |
| BU16 | `A03`, `A04` | A box with before and after for each question. | A list of the questions of each page. | **keep**. Everything is new, so "before" is always empty. | keep (Nic, 2026-12-31) |
| BU17 | `A03`, `A04` | The chat starts the build, leaves out a page, and reports the progress. The list of the session has the running build. | The start card or the build panel starts it. The chat has no message about it. | **V2**. I10 made the same decision for the import. | V2 (Nic, 2026-12-31) |
| BU18 | `A04` | The page says which model made the build, and how long it took. | No model name and no total time. | **V2**. The person does not need it to decide. The usage page has the calls. | V2 (Nic, 2026-12-31) |

### Parts of the build with no artboard

These parts have only the shared cards and buttons as their design. No row above removes one of them.

| Part | Where it shows |
|---|---|
| The drop zone and the two file kinds | First page of the build |
| Reading the pages of a PDF as pictures | After the drop of a PDF with pages that have no text |
| The reference scheme | Above the build |
| The sections that the model finds in a text with no headings | "What the specification holds" |
| The page plan, its warnings, and its button | Before the build |
| "Compare with the specification": corrections, faults that stay, and options that the person gives | After the sections |
| "Questions that the specification needs but does not ask for" | After the compare |
| "What to check": tables, columns, conditions, and rules of SchemeServe | After the suggestions |
| The name of the scheme, the limits, and the notes before the import | Last card |
| "Compare with a finished scheme" | End of the page |
| The whole build of an Acturis workbook: failed rows, choices, page split, and `MultiPage` settings | After the drop of a workbook |
| The load of an endorsement file, with its own `Confirm` | Button of an open scheme |
| All of slice 18: the review of the rules, the ratings, and the documents | On a branch, not on `main` yet |

- With pictures of V1: the drop, the plan, a running build, a failed section, a complete build, and the dark theme.
- With the code only: the PDF pages, the suggestions, the faults that stay, the Acturis workbook, and the endorsement load.

## Rules, rule test, cases, and scheme edit

Date: 2026-12-31, slice 19 Task 17. There is no recording of these panels. We compared the artboards with pictures of V1 with made-up data.

`C01`, `C02`, and `C10a` show the old find panel. Task 30 replaced it on 2026-12-31, so they are not in this list.
The rows F1 to F18 apply here also, and this list does not repeat them.

### The rows of Task 17 that need your decision

| Id | Question | Proposed |
|---|---|---|
| RU1 | Can the `Warnings` tab show one card for each check, with one sentence and the ids of all its rules? The full text of each warning then stays in the open rule. | fix |
| RU2 | Does each warning stay a "Note"? The design calls some of them a "Problem". | keep |
| SE1 | Does a request with several changes keep one proposal for each change? The design has all changes in one proposal, each with a switch. | V2 |
| SE2 | Does one `Confirm` still save and publish? The design has a second button for the publish. | keep |
| SE3 | Does the change of many rules from a table wait for V2? V1 has no such function. | V2 |

For the other rows with **fix**, one answer is enough: "agree with the fixes of Task 17". RT1, CA1, and SE4 are faults, so do them first.

### Rules

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| RU1 | `R03` | One card for each of the 6 checks. It has a number, a state, a count, a source, one sentence, and the rule ids in one line. | One block of text for each warning. The same sentence shows again for each rule, and one pair of rules shows two times. On a real scheme, this list is very long. | **fix**. Group the warnings by check. A press on an id opens the rule, which has the full text. Show a pair one time. | done: fix (Nic, 2026-12-31) |
| RU2 | `R02`, `R03` | A warning is a "Problem" or a "Note". | Each warning is a "Note". | **keep**. The checks read conventions. Code cannot know that a rule is wrong. | keep (Nic, 2026-12-31) |
| RU3 | `R03` | A search and filters by state. | No search and no filter. Passed checks are behind "Show the 3 checks that passed". | **keep**. With RU1 there are 6 cards at most, so a filter has little use. | keep (Nic, 2026-12-31) |
| RU4 | `R03` | Bars show the number of rules for each insurer, and "Far fewer rules" marks an outlier. | No bars and no mark. The insurer groups of the `Rules` tab have the counts. | **V2**. It is a new view. | V2 (Nic, 2026-12-31) |
| RU5 | `R01`, `R09a` | One line of counts, then the search. | Three bold lines of counts, below a large gap. | **fix**. Use one line. Put the formula count behind a control, as in N9. The link to the warnings stays. | done: fix (Nic, 2026-12-31) |
| RU6 | `R01`, `R02` | The open rule has a purple border. The warning mark is at the right, with an icon. "3 more rules" is a purple link. | The open rule has a grey border. The warning mark is beside "On". "3 more rules" is a small box. The arrow has a box of its own. | **fix**. Change the look only. | done: fix (Nic, 2026-12-31) |
| RU7 | `R02` | The values of an action have names, such as "Message:" and "Endorsement:". | The values have no names: `Refer`, a text, and `2`. | **fix**. Show the name of each parameter. The rule data has the names. | done: fix (Nic, 2026-12-31) |
| RU8 | `R01`, `R02` | Numbers have separators, such as 1,000,000. | "over 1000000". | **fix**. Change the sentences only. The raw values stay as SchemeServe has them. | done: fix (Nic, 2026-12-31) |
| RU9 | `R02` | A rule that is off has a dashed "Off" and the words "Switched off: does not run." | A grey "Off", and "-" for the position. | **fix**. Add the words. | done: fix (Nic, 2026-12-31) |
| RU10 | `R01` | "Not read" in Context names the lookups and the rating file. | Context does not say that they were not read. | **fix**. Add the box, as the other panels have. | done: fix (Nic, 2026-12-31) |
| RU11 | `R01` | A note says that the order of rules with the same priority is not certain. | No such note. | **keep**. The order by rule id is now known. | keep (Nic, 2026-12-31) |
| RU12 | `R08` | The live view says "read only". | The live view has no such tag. | **keep**. This is the same as F17. | keep (Nic, 2026-12-31) |

V1 also has `Raw form`, "Assumption", `Add a note`, and the search of the sources. No artboard shows them, and no row removes them.

### Rule test

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| RT1 | `R05` to `R07` | Two switches with a label beside each: "Switched-off rules at this status" and "One rule you choose". | The two labels are on top of each other and of the switches. You cannot read them. | **fix**. This is a fault. `import.css` and `rule-test.css` both use the class `.switch`, and the import wins. Give one of them a new name. | done: fix (Nic, 2026-12-31) |
| RT2 | `R06`, `R09b` | The result title is first. The case, the status, the insurer, and the main button are in one card. | The box for the case id and a long text are first. `Run the test` is a small white button below the card. | **fix**. Put the button in the card, as the main button. After the read, fold the case box to one line. | done: fix (Nic, 2026-12-31) |
| RT3 | `R05` to `R07` | The title is "Rule test on CAS-790312". | The title stays "Rules of Harbour Property Owners". | **fix**. Name the case, as in N4. | done: fix (Nic, 2026-12-31) |
| RT4 | `R06` | One line for each reason: "Buildings sum insured is 620000, which is not over 1,000,000". | Two lines that say the same: "is 4: true" and "is 4, which is 4". For a formula, the second line is only "The formula gives false". | **fix**. Show one line, with the value of the case. For a formula, name each value that it read. | done: fix (Nic, 2026-12-31) |
| RT5 | `R06` | "Changes the risk band from Standard to Enhanced. Rule 48217 below now fires because of this." | "Rule 48217 below reads a value that this rule changed." | **fix**. Add the old value and the new value. Do not say "because", unless code ran the test without the change. | done: fix (Nic, 2026-12-31) |
| RT6 | `R06` | The combined result uses plain words, an icon for each line, and the rule id at the right. | Raw names: `Set Answer`, `QuestionName`, `Harbour4_4`, `AnswerValue`. | **fix**. Use the words of the rule view. The raw names stay in Debug. | done: fix (Nic, 2026-12-31) |
| RT7 | `R05` | A question has buttons: "Agent", "Not an agent", and "Test both". | A text box and `Use this answer`. | **V2**. Code does not know the possible values, and "Test both" is a new function. | V2 (Nic, 2026-12-31) |
| RT8 | `R05` | No trace before the answer. | The trace and the coverage show at once, for the rules that need no answer. | **keep**. The person sees more, and the coverage says what is missing. | keep (Nic, 2026-12-31) |
| RT9 | `R06` | The case is first in Context, with the answers that the rules read. | The case is one line in Context, with no answers. | **fix**. The test already has these answers. | done: fix (Nic, 2026-12-31) |
| RT10 | `R06` | A search in the trace. | Filters by state, and no search. | **V2**. It is a new function. | V2 (Nic, 2026-12-31) |
| RT11 | `R05` to `R10b` | "Assist's reading" is a light purple outline. Each pill has a dot. | "Assist's reading" is a filled blue block, and shows three times. The pills have no dot. | **fix**. This follows F5, F6, and N7. | done: fix (Nic, 2026-12-31) |

### Cases

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| CA1 | `C04`, `C06`, `C07` | The strip says "4 sources read". For a held case, Apply is red: "held at Quotation". | The strip says "0 sources read" beside a full Context. For a held case, Apply says "done". | **fix**. Both texts are wrong. Show the true count and the true state. | done: fix (Nic, 2026-12-31) |
| CA2 | `C06`, `C07` | A banner gives the result first: green for "Done", amber for "Held". | A small pill and plain text. | **fix**. Use the banner of Q3. | done: fix (Nic, 2026-12-31) |
| CA3 | `C04` to `C07` | Only the latest record is open in Context when a proposal is open. | The history, the answers, and the referrals are open also. Context is much longer than the proposal. | **fix**. Fold them when a proposal opens. One press opens each one. | done: fix (Nic, 2026-12-31) |
| CA4 | `C04`, `C05` | A consequence is plain: "Email Quote to agent, from rule 48305", with an icon and a state. | Raw names: `Generate Document`, `DocumentTemplate`, `501`. The same reason shows for each line. | **fix**. Use plain words, with the name of the template when Assist read it. Show a reason that is the same one time. | done: fix (Nic, 2026-12-31) |
| CA5 | `C04`, `C05` | `Open template` beside a document. | No such button. | **V2**. It is a new function. | V2 (Nic, 2026-12-31) |
| CA6 | `C04`, `C05` | The notes are below the change, beside `Confirm`. Each note names the rule and its source. | The notes are in Action, above the change. "Some consequences may run. Assist cannot say." names no rule. | **fix**. Move the notes to the change, and name the rules. | done: fix (Nic, 2026-12-31) |
| CA7 | `C04` | A question from Assist, such as "Is the user an agent?", with an answer that you can change. | No question. The line says "May run". | **V2**. The rule test has the question. A second place for it is a new function. | V2 (Nic, 2026-12-31) |
| CA8 | `C06`, `C07` | The result names the person who pressed `Confirm`, with the time and the environment. | No name and no time. | **fix**. This follows Q4. | done: fix (Nic, 2026-12-31) |
| CA9 | `C07` | The referral reasons close up to their list. | An empty space is below the reasons. "Referrals" in Context has an empty box when there are none. | **fix**. Remove the empty space. | done: fix (Nic, 2026-12-31) |
| CA10 | `C04` | Before and after are two boxes, and the step has a switch. | Before and after are two small marks. The step has no switch. | **keep**. The one value is easy to read. A switch has no use with one step. | keep (Nic, 2026-12-31) |
| CA11 | `C03` | Client, question set, and documents are not in Context. | V1 has all three, with a wide `Show` button on two of them. | **fix**. Keep the three sources. Use the row of F7 in place of the button. | done: fix (Nic, 2026-12-31) |
| CA12 | `C08` | After a typed "yes", Assist says that only `Confirm` writes. | A typed "yes" writes nothing in V1 also, and the help line says so. | **keep**. | keep (Nic, 2026-12-31) |
| CA13 | `C09` | A live case is read only. | A live case can change. | **keep**. This is the same as F17. | keep (Nic, 2026-12-31) |

### Scheme edit

| Id | Artboard | The design | V1 now | Proposed | Decision |
|---|---|---|---|---|---|
| SE1 | `A02` | All changes are in one proposal. Each has a switch, and "Depends on change 1" where it applies. | One proposal for each change. "Planned changes" lists the rest, and the next one opens after the save. | **V2**. You decided "one proposal, one change" on 2026-11-26. | V2 (Nic, 2026-12-31) |
| SE2 | `A02` | The publish has its own button after the save. | The publish is a check box beside `Confirm`, and it is on. | **keep**. Slice 2 decided this. The person can leave it out. | keep (Nic, 2026-12-31) |
| SE3 | `A05` | A person drops a table, and Assist proposes a change for many rules. | No such function. | **V2**. | V2 (Nic, 2026-12-31) |
| SE4 | `A09` | After a failure, the strip says in red "stopped at change 3". | The strip says "Apply done" with a tick, but the save failed. | **fix**. This is a fault. Show the true state. | done: fix (Nic, 2026-12-31) |
| SE5 | `A09`, `A10` | A banner gives the result first: red for a stop, amber for an unknown result, green for done. | Small pills and plain text. | **fix**. Use the banner of Q3. | done: fix (Nic, 2026-12-31) |
| SE6 | `A02` | The title is short: "add a question and a trigger". | The title is the text of the request, cut at the end of the line. | **fix**. Name the change, as in N4. For example, "Add question Do you work at height". | done: fix (Nic, 2026-12-31) |
| SE7 | `A02` | The page that changes is open and marked "change lands here". | Context shows all pages closed, with no mark. | **fix**. Open the page and mark it. | done: fix (Nic, 2026-12-31) |
| SE8 | `A02` | One card for each change. | The same change shows in "Planned changes", in three count boxes, and in the step. With one change, the boxes say 1, 1, and 1. | **fix**. Hide the counts for one change. Fold "Planned changes" to one line, with the list behind it. | done: fix (Nic, 2026-12-31) |
| SE9 | `A02` | A new question has a box with one line for each field. | One long sentence has all the fields. | **fix**. Use the box that V1 has for a change of a question. | done: fix (Nic, 2026-12-31) |
| SE10 | `A10` | A table compares each field: intended, read back, and "Matches" or "Differs". | "Read-back: matches", with no fields. A difference shows its values. | **keep**. When all fields match, the table adds length and no fact. | keep (Nic, 2026-12-31) |
| SE11 | `A09`, `A10` | `Check`, `Propose again from change 3`, `Keep the platform value`, and `Propose a correction`. | For a publish that failed, a button opens the published set. For the rest, the person types a new request. | **V2**. These are new functions. | V2 (Nic, 2026-12-31) |
| SE12 | `A09`, `A10` | The result names the person who pressed `Confirm`, with the time and the environment. | No name and no time. | **fix**. This follows Q4. | done: fix (Nic, 2026-12-31) |
| SE13 | `A02` | A box for a comment on each change. | The person types in the chat. | **V2**. This follows Q14. | V2 (Nic, 2026-12-31) |
| SE14 | `A10` | Buttons have the width of their text. | `Get quote` fills the full width, with its text at the left. | **fix**. Change the look only. | done: fix (Nic, 2026-12-31) |
| SE15 | `A11` | A live scheme is read only. | A live scheme can change. | **keep**. This is the same as F17. | keep (Nic, 2026-12-31) |

`A09` and `A10` show a case. We used them for the look of a failure and of a result only.

### New parts of the test checklist

The checklist on Sch-9288 has no part for these panels. These are the new parts. Each write uses a scheme or a case that is for tests, on dev.

**Part 16: rules and the rule test.** It writes nothing.

1. Open a test scheme on dev, and press `Rules`.
2. Search for a question, and open one rule that matches.
3. Open `Warnings`, and go from one warning to its rule.
4. Open `Test on a case`, and read a test case of this scheme.
5. Run the test. Then turn on "Switched-off rules at this status", and run it again.

**Part 17: cases.** It writes to a test case on dev.

1. Open a test case with `Open or find`. Use a case with no real client.
2. Read the history, the answers, and the referrals in Context.
3. Pick a status, and read the consequences before `Confirm`.
4. Press `Confirm`. Compare the result with the case screen of SchemeServe.
5. Set the case back to its first status.

**Part 18: scheme edit.** It writes to a test scheme on dev.

1. Open a test scheme on dev at "Saved".
2. In the chat, ask for one new question on a page.
3. Clear the check box of the publish, and press `Confirm`.
4. Ask for two changes in one request. Press `Confirm` for the first one, and look at the second one.
5. Ask Assist to remove the new question. Then press `Confirm` with the publish on.

## Problems of the recordings that no artboard solves

These come from the export and import recordings of 2026-12-30. BU13 has the main problem of the build recording.

| Id | What the recording showed | The artboards | Proposed | Decision |
|---|---|---|---|---|
| P1 | The person missed the open choices, because the count does not lead to them. | The counts of `E10` are links to a group. | **fix**. The count goes to the next open choice, and then to the one after it. | |
| P2 | A block gave only "Leave out the units". The person left out rules that they wanted. | `E12` has a link to the mapping, but no choice beside the block. | **fix**. Show the choices of the item beside the block. Put "Leave out" last. | |
| P3 | The run shows one line of text. The person cannot see what is complete. | `E14` shows the steps after the run only. | **fix**. Show all steps with their state and count during the run. Add a percentage of the full run. | |
| P4 | A long list of target items has no search. | `E11` has a search for insurers only. | **fix**. Add a search to each long list. This replaces the older decision on `E11`. | |
| P5 | "Broken on the source" was not clear. It covers an item that is gone, and an item that the account may not read. | Not drawn. | **fix**. Use different words for the two cases. | |
| P6 | No tick means every insurer. The person ticked every box to be sure. | `E03` uses the same rule. | **fix**. Add "All insurers" as a choice of its own. | **fix** (Nic, 2026-12-30) |
| P7 | A second list shows all the lookups of the account, and makes the page long. | Not drawn. | **fix**. Fold the list, with its count. | |
| P8 | A click on the product name does not open the first page. | Not drawn. | **fix**. It does the same as `Start`. | |
| P9 | The main button is at the end of a long page. The person cannot see what is still open, or what a choice changed. | Not drawn. | **V2**. It needs a fixed bar, one list of decisions, and Undo. | |
| P10 | Context does not help with the choice. A lookup with no name does not show the questions that use it. | Not drawn. | **V2**. The new Context panel answers this. | |
| P11 | The bar has too many buttons. The person called it very busy. | The artboards draw 4 buttons. | **V2**. Group the buttons by job. F13 improves the look in V1. | **V2** (Nic, 2026-12-30) |
| P12 | Each kind starts its own bar at 0%, so the person cannot see how much of the export is left. | `E02` draws one bar for one kind. | **V2**. It needs a list of all kinds with their counts. | |
| P13 | The person asked the chat to close the build panel. The chat refused, and the person did not find how to close it. | Not drawn. | **fix**. The reply gives a `Close the build` button, which asks first. | |
| P14 | Before the summary of a specification, the person could not see how many rules the scheme has. So they could not judge the wait. | Not drawn. | **fix**. Show the count of rules and the expected time beside the button. | |
| P15 | A click on `Start` or the product name leaves an import with no question. The person can lose choices by accident. | Not drawn. | **fix**. Ask first, on each panel with work in progress. Plan Task 24. | **fix** (Nic, 2026-12-30) |
| P16 | The person did not know what `Strip table` does, or if a rating fails without it. The text does not say that the rating file keeps every table. | Not drawn. | **fix**. Say first what happens to the rating: a post, or a file with every table. Then say that a strip lets Assist post the rating without that table. | |
| P17 | The step of the ratings said `Done`, but the scheme had no rating. The person did not see the small button for the rating files. | Not drawn. | **fix**. End the result with one box, such as "Not finished: upload 3 rating files in the admin site". Put the button and the steps in it. | |
| P18 | The person dropped the zip of the rating files into the import. The message said that `manifest.json` is missing. | Not drawn. | **fix**. Name the zip as rating files, and say where to upload them. | |
| P19 | SchemeServe refused a rating with empty values after `Confirm`. The proposal gave only a warning about empty items. | Not drawn. | **fix**. Say before `Confirm` that SchemeServe refuses an empty value, so the rating goes in a file. Core proved this on 2026-12-30. | |
| P20 | Assist never posts a rating into a scheme that an earlier run created. It does not read the live ratings of that scheme. | Not drawn. | **fix**. Read the live ratings of the scheme, and then use the same post rule. This changes a write path, so it needs its own review. | |
| P21 | The person saw an import map after a full reload, and thought that the page had old code. | Not drawn. | **fix**. Say which run made the map, which scheme it created, and that a reload does not clear it. | |

The artboards already solve these problems of `PROMPT-long-panels.md`, or part of them:

- Matched items are as large as open ones: `E10`, rows I1 and I12.
- Most matched lookups have a warning: `E10`, row I7.
- The cause of a block is far from its effect: the link of `E12`, row I5. P2 has the rest.
- Text takes the space in the export: `E03`, rows F4 and X1.
- The main button does not stand out: rows F2 and I6. P9 has the rest.
- The indentation, colours, and icons do not agree: rows F1 to F7.

One problem needs no row yet. A tick in the export reacted late. A fix of 2026-12-30 removed the slow redraw, but it does not explain the full delay of the recording. The next recording must show if the delay is still there.

## Problems of the submission recordings

These rows come from two recordings of 2026-12-30: one DOCX and one PDF. "Open" and "fixed" describe `main` on 2026-12-31.

| Id | What the recording showed | The artboards | Proposed | Decision |
|---|---|---|---|---|
| P22 | Open. SchemeServe refused an answer, but its decision stayed in Done. The page said "0 decisions open" in green, and the check was Invalid. | `S05` puts the invalid questions first and open. | **fix**. The decision opens again, with the message, and counts as open. | **fix** (Nic, 2026-12-31). Done in Task 12 |
| P23 | Open. A refused answer also got a second decision with a new number. Done had the same question two times. | `S05` has one row for each question. | **fix**. Use the first decision, and add the message to it. | **fix** (2026-12-31). Done in Task 12 |
| P24 | Open. A number box takes any text. SchemeServe refused the text only at the check, after the last decision. | Not drawn. | **fix**. Check a number or a date in the row, before the decision closes. | **fix** (2026-12-31). Done in Task 12 |
| P25 | Open in part. `Go to D<n>` opens the row, but no control goes to the next refused answer or back to the check. The person searched a list of 36 closed decisions. | Not drawn. | **fix**. Add "Next" and "Back to the check" to a refused row. | **fix** (2026-12-31). Done in Task 12 |
| P26 | Open. The DOCX gave 32 open decisions, and the PDF gave 22. All are open at full height, and the list moves each time that one closes. | `S03` draws 6 decisions. | **V2**. Show one decision at a time, with groups. Slice 5 Tasks 30 to 32 can make the list shorter now. | **V2** (Nic, 2026-12-31) |
| P27 | Open. Facts with an issue and facts with no question also block `Confirm`. The strip does not count them. | Not drawn. | **fix**. Count them in the strip, with a link to each group. | **fix** (2026-12-31). Done in Task 12 |
| P28 | Open. The coverage list has one line for each page, all "covered". It pushes the check far down. | Not drawn. | **fix**. Show one line, such as "19 pages covered". List only the pages that are not covered. | **fix** (2026-12-31). Done in Task 12 |
| P29 | Open. A required question with no fact says only that the submission has no fact. The person typed a dot to continue. | Not drawn. | **V2**. A clear way to say "not known" needs a rule for what Assist sends. | |
| P30 | Open. Parts of an address show form names with no question text. Some notes about a value repeat, in technical words. | Not drawn. | **fix**. Use the question text, and show each note one time. | **fix** (2026-12-31). Done in Task 12 |

One recorded problem is fixed. A question for a date or a number offered only a list of choices, so the person could not finish.
Commit `59b8751d` ignores the old list for these types. Unit tests prove it, but it has no test in the UI on the real scheme.

One reported problem was not as described. The check does run again after each change: the count of invalid answers went down after a correction. P22 is the true cause.

## Panels with no artboard

Nic approved this list on 2026-12-31: 32 rows to fix, 3 to keep, and 3 for V2. The last column has the board of `pnpm designs` that shows the row. "code" means that no picture shows it. Each fix uses the shared parts, and no row makes a new layout.

All 32 fixes are done in Task 21 (2026-12-31), with two choices:

- **P15:** the shared dialog asks for "Read again" and for the close of a note. A change of reader, insurer, or rating value still asks beside its control, as slice 13 Task 34 chose. A draft of the chat over a note that is not saved asks in the page. A dialog would take the focus from a person who types.
- **P2:** the text of a button that is off has a contrast of at least 4.5:1. It has at most 60% of the contrast of a button that is on. `src/ui/mark-contrast.test.ts` checks both themes.

| # | Panel | What a user sees now | Change | Decision | Size | Board |
|---|---|---|---|---|---|---|
| P1 | Specification, tables | The bold line "This panel only reads" covers the second line of the introduction. | Set the shared space between the two lines. | **fix**, done | S | SpecStart, TablesRead |
| P2 | All five | A button that is off looks almost like a button that is on. In dark, the picture shows no clear difference. | Give the small button the grey "off" look of the Send button. | **fix**, done | S | PersonalListDark, SpecWriting |
| P3 | Notes | A refused save, a conflict, and a good save all show as the same plain text. | Use the shared banner: red for refused, amber for a conflict or a difference, green for saved. | **fix**, done | S | NoteRefused, NoteConflict, NoteDiffers, NoteSaved |
| P4 | Notes | The proposal says "No questions for you. No issues block sign-off." The same page needs a decision about the notes, and `Confirm` is off. | Count the decision as a question in that line. | **fix**, done | S | NotesDecide |
| P5 | Chat | Before the choice about personal data, Send is off. The page shows no reason beside it. | Show the existing reason text below the message box. | **fix**, done | S | ChatFirst |
| P6 | Chat | A failed reply and a cut reply show as small grey text. They look like a normal note. | Use the amber box that the microphone errors have. | **fix**, done | S | ChatFailed, ChatDeepEnds |
| P7 | Answer sets, personal data | The large text box is wider than its card and crosses the right border. | Keep the box inside the card. | **fix**, done | S | SetsForm, PersonalEmpty |
| P8 | Personal data | The frame of each "New text" field runs below the "Your decision" column, so its right side is not in view. | Make the columns fit, or make the "Places" column narrower. | **fix**, done | S | PersonalList |
| P9 | Tables | The "Details" column of "About this file" is cut at the right edge. No sign shows that the table scrolls. | Let the text wrap in the card width. | **fix**, done | S | TablesRead |
| P10 | Specification, tables, answer sets, personal data | The main action of each step is a small white button, the same as each other button. The export panel has a purple main button. | Use the shared main button for one action in each step, such as "Read the scheme" and "Make". | **fix**, done | M | SpecStart, SetsForm, PersonalText |
| P11 | Personal data | The panel has no title bar and no environment tag. Its title is inside the card. | Use the shared panel header. | **fix**, done | S | PersonalEmpty |
| P12 | Personal data | The file button is the plain button of the browser. "Add a submission" has a drop area. | Use the shared drop area. | **fix**, done | M | PersonalEmpty |
| P13 | Specification | "Do not send it to an insurer or a broker" is small grey text. The tables panel shows the same warning in amber. | Show it as the shared amber line in both panels, above the downloads. | **fix**, done | S | SpecRead, TablesRead |
| P14 | Microphone | With "Hide personal data" on, the audio still goes to the model as spoken. This text is small, grey, and last on the page. | Put the text directly below the recording line, in amber. | **fix**, done | S | VoiceOn |
| P15 | Specification, notes | The question before a loss has two other forms: plain amber text, and a box in the page. Answer sets and personal data use the shared dialog. | Use the shared dialog, with "Stay here" as the main button. | **fix**, done | M | SpecReadAgain, NoteLeave, SetsAgain |
| P16 | Answer sets | "Read again" is as wide as the panel, with its text at the left. | Give it the normal button width. | **fix**, done | S | SetsForm |
| P17 | Answer sets, personal data | Help text stops at about half of the card. One text has 13 short lines. | Remove the narrow width limit. | **fix**, done | S | PersonalList, SetsMade |
| P18 | Specification, tables, answer sets, personal data | The space between texts is uneven. Some gaps are large, and some titles touch the box above. | Use the shared card spacing. | **fix**, done | M | SpecRead, SpecInsurer, PersonalList |
| P19 | Specification | The box to edit a sentence has the plain square frame of the browser. | Use the shared text field. | **fix**, done | S | SpecReadAgain |
| P20 | Specification | The parts open with "+" and "-". The other panels have an arrow. | Use the shared arrow. | **fix**, done | S | SpecRead |
| P21 | Specification | Each closed part repeats the same sentence about its source. | Say it one time above the parts. Keep the "Facts" label on each part. | **fix**, done | S | SpecRead |
| P22 | Chat | In a narrow window, the last reply shows table marks such as "--- \| ---". | Remove the marks from that one line. | **fix**, done | S | ChatReplyNarrow |
| P23 | Chat | A quote in a reply shows its ">" mark as text. | Show it as a quote, as the file viewer does. | **fix**, done | S | ChatReply |
| P24 | Chat | "Send again" and "Try in Fast" push Send to a second row. | Put the button below the error text. | **fix**, done | S | ChatFailed, ChatDeepEnds |
| P25 | Notes | In Context, the note on the scheme has no label. It looks like text of the scheme. | Add the label "Note" above it. | **fix**, done | S | NotesList |
| P26 | Notes | Two parts with a `Confirm` button show at the same time: one for the note, and one for the proposal with 0 changes. | Hide the empty one while a note is open. | V2 | M | NoteEdited |
| P27 | Specification, tables, answer sets, personal data | Context has only a "Not read" box and takes about a third of the work area. | Decide in V2 if these panels need Context. | V2 | L | SpecRead, SetsMade |
| P28 | Chat | The report form is long. In a normal window, the person must scroll to see all of it. | Decide its place in V2. | V2 | M | ChatReport, ChatReportNarrow |
| P29 | Specification, tables | For one insurer, the page has a long list of what stays out before the download. | Keep it. The person must read it before the file goes out. | keep | S | SpecInsurer, TablesInsurer |
| P30 | Chat | A line for each read opens to show what the model sent and got. | Keep it. | keep | S | ChatTools |
| P31 | Answer sets, personal data | The shared dialog asks before the work goes. | Keep it. It is the pattern for row 15. | keep | S | SetsAgain, PersonalRemove |
| P32 | Chat | One click on "New conversation" clears the conversation. | Ask first. | **fix**, done | S | code |
| P33 | Microphone | One click on "Throw away" drops the recording. | Ask first. | **fix**, done | S | code |
| P34 | Tables | "Read again" drops the decisions for one insurer. Only a grey note says it. | Ask first. | **fix**, done | S | code |
| P35 | Specification | "Read again" drops a finished summary with no edits. | Ask first. | **fix**, done | S | code |
| P36 | Notes | "Throw away the file" closes the file at once, also when the person did not download it. | Ask first when the person did not download it. | **fix**, done | S | code |
| P37 | Answer sets | "Make" is off while SchemeServe tests the sets, with no reason beside it. | Add the reason. | **fix**, done | S | code |
| P38 | Microphone | Only a screen reader gets the reason why it is off. | Show the reason, as in P5. | **fix**, done | S | code |

## Values for the match

V1 has the names of its CSS classes. A size with no unit is in pixels.

| Id | Part | The design | V1 now |
|---|---|---|---|
| F1 | Band | Padding 12px 20px, white, line below. Title 16px bold. Strip: gap 8, padding 5px 10px, radius 5, 14px state icons, 12px arrows | `.panel__body--proposal` padding 24. Title 16px bold. `.loop-strip` gap 14 |
| F2 | Main button | Padding 9px 18px, 14px bold, radius 5, primary-500. Off: neutral-100 with neutral-400 text | `.small-button`: 4px 8px, 12px, weight 500. `.primary-button` exists: 38px high, 0 16px, 14px, weight 500 |
| F3 | Check box, radio button | 16px, radius 3, white tick on primary-500. Radio button 16px with an 8px dot. Label 12px, gap 6, padding 3px 4px | Browser default. `accent-color` is set only in `usage.css` |
| F3 | Text box | 32px high, padding 0 10px, radius 5, 13px | Browser default in the import. `.export-limit input` is 120px wide |
| F4 | Panel | Gap 22, padding 14px 20px 24px. Title 18px bold, lead 12px | `.proposal` gap 22, `.proposal__title` 16px, padding 24, lead 13px |
| F4 | Card | Radius 10, padding 12px 14px, gap 10, title 14px bold, subtitle 12px, label 12px bold, note 11px | `.export-card` radius 8, padding 14px 16px, gap 12, title 15px, label 13px. `.compare__note` 13px with a margin of 12px |
| F5 | Message | 1px border in the state colour, radius 5, padding 8px 12px, bg-subtle, 15px icon, title 13px bold, text 12px | `.banner` padding 10px 14px, filled, browser margins |
| F6 | Pill | Padding 3px 12px, 12px, round, 6px dot, gap 6. Amber: warning-100 with #8A5500 | `.mapping-pill` padding 1px 8px, 12px, no dot |
| F7 | Source row | Radius 5, padding 10px 12px, gap 8, 14px arrow, 16px icon in primary-600, name 13px bold, time 11px, count 12px | `.source-row` radius 5, padding 10px 12px, gap 6 |
| F7 | Not read | Dashed border, icon in #8A5500, title 12px bold, list 12px | One `.source-row` for each item |
| F8 | Rail | Below 1000 px | 44px, only with `contextRail` |
| F10 | Start page | Padding 28px 30px, width at most 1040, gap 22, 3 columns, card padding 14, icon 20px, title 14px, example 12px, reads 11px | Gap 20, width at most 920, columns of 240px or more, title 13px |
| F11 | Bubble | primary-25, border primary-100, radius 10px 10px 10px 2px, padding 8px 11px, width at most 94%. Name 11px bold in primary-600 | Radius 10, padding 10px 12px, grey |
| F7 | Part number | 22px, fg-strong, white 12px bold | `.part-number` 20px, 11px, accent |
| F3 to F11 | Colours | primary-25 #F6F3FC, primary-100 #E4DAF6, primary-500 #6A35D0, primary-600 #5427AA, bg-subtle #FBFBFB | No token for primary-25, primary-100, primary-600 as text, or bg-subtle |
| X1 | Grid | 2 or 3 columns, gap 2px 12px | `.export-grid` columns of 200px or more, gap 6px 18px |
| X4 | Progress bar | 8px, round, on border-soft. Text 12px bold | 6px |
| X6 | Dashed box | 1px dashed, radius 5, padding 10px 12px, 12px grey text | The same part exists as `pending` |
| I1 | Mapping row | 1px border, radius 5, padding 7px 10px, 15px state icon, name 13px bold, 13px arrow. Not resolved: border #B81C1C | `.mapping-row` 3px line at the left, radius 6, padding 8px 12px |
| I1 | New item | A chip "new": 1px dashed primary-500, 11px bold | The word "new" as text |
| I6 | `Confirm` box | 1px primary-500, radius 10, padding 12px 14px, gap 10. Text 12px, last line 11px | `.confirm-box` exists: radius 10, padding 14, grey border. The import does not use it |
| I8 | Step row | Radius 5, padding 8px 12px, number box 22px. Switch 34px by 20px with a 16px knob | `.mapping-row` with a check box |
| I9 | Table | Heads 11px bold grey, cells 12px mono, padding 5px 8px | A list of `.mapping-row` |
| I13 | Drop zone | 2px dashed, radius 10, padding 36px 24px, icon 32px, title 16px bold, text 13px | `.submission-drop__zone` padding 28px 20px, title 15px, no icon |
| I14 | Chip | Padding 1px 6px, radius 5, 11px, gap 6 | `.mapping-row` |
| I16 | Problem, facts, counts | Problem: 1px #B81C1C on #FDF1F1, padding 9px 12px, 16px icon. Facts: neutral-50, 12px mono, padding 7px 10px. Count: 12px, padding 3px 9px | `.mapping-row` and plain text |

## Decisions from earlier slices

This table was in `README.md`. The decisions stay valid, except where a row above gives a new one.
The artboards are right about layout and components. Some of their sample content shows things that the platform cannot do.
The build follows the rules in `docs/rewrite-brief.md` in these places.

Some rows describe an early task of slice 7, and V1 now does more. These parts are out of date:

- `E07`, `E08`, `E13`: a later batch and the import map now work.
- `E09`: `Map to` is now on.
- `E12`, `E13`: `Confirm` now writes, and templates have a step.

| Artboard | Shows | Build |
|---|---|---|
| `E03` | All endorsements as check boxes in the Cut card. | Real schemes have more than 1,000 endorsements. The endorsements are in a closed list under the lookups, with a count of the cleared ones. The lookups show their row count and size, largest first (slice 7 Task 5b). |
| `E03`, `E04` | Every batch in the plan table. | The table shows the first 10 batches and a control for the rest. A real scheme gave 20 batches. |
| `E03` | No historic items. | The Cut card has a "Historic items" group, from slice 7 Task 5a, which came after the handoff. |
| `E06` | `summary.md` open beside the panel in a text editor. | The browser saves the file. `View summary` also shows it in Assist, formatted and as source (Nic, 2026-12-30, plan Task 25). |
| `E02` | A Stop control, a time estimate, and a notice when the read ends out of view. | The designer named these as not asked for. They are not built. |
| `E07`, `E08` | "Load an import map", and "A later batch can load with the manifest alone." | Not built in slice 7 Task 6. A later batch and the import map come in Task 12. Until then, every batch file that the manifest lists must load. |
| `E07` | A greeting about the import when the panel opens. | The greeting stays the general one. Assist adds one line to the conversation after each check. |
| `E08` | The title "This bundle cannot be used as loaded", and "Nothing was read from the target and nothing was written." | Active voice: "Assist cannot use this bundle", and "Assist did not read or write anything on the target." |
| `E07` | No limit on the size of a zip. | The drop says that a zip suits a bundle below 50 MB, and that a larger bundle loads as its JSON files. Assist refuses a zip whose JSON files unzip to more than 512 MB. |
| `E08` | "This Assist reads versions 1 to 3." | Assist reads format version 1 only, and the text names that version. |
| `E08` | A split lookup with a missing part as its own problem, beside "A file is missing". | `checkBundle` gives one missing-file problem for the batch. When that batch holds a part of a split lookup, the panel shows "A split lookup is not complete". It also names the batches of the group. |
| `E09` | "Hash of each file against the manifest" in Context, with each hash. | Context shows the bundle id, the counts, and the note on browser storage. The panel says that every check passed. A changed hash shows as a problem. |
| `E09` | "Map to labs" as the next step. | The control shows, but it is off until the mapping review of Task 7. A note under it says so. |
| `E09` | No drop zone after a whole bundle loads. | The drop zone stays under the result, so the person can load another bundle. |
| `E10` | The primary category as a choice from a list of the target. | The category keeps its source id, because the scheme type ids are the same on every environment (Nic, 2026-11-29). The row shows "Matched". The person can type another id. Core has no route that lists the categories. |
| `E10` | Condition and action types read from the target account, mapped by name. | Each type keeps its source id (Nic, 2026-11-29). Core has no route that lists them (contract question 22). On dev, Assist checks the name against a committed table from Nic's query of 2026-11-25. A new name needs `Confirm the same id`. An id that is not in the table is not resolved. On labs and beta, each type is matched with a note that Assist could not check the name. |
| `E10` | A held lookup with an exact name match is reused. | It is reused only with the same columns. Else the row needs a choice: pick another lookup, or "Create it from the bundle" (Nic, 2026-11-29). |
| `E10` | "Assist's reading" note on a digits-only RiskGroup parameter. | Not built in Task 7. The risk groups show as created by the question-set save. |
| `E10` | No rows for the ids that SchemeServe sets on create. | A group "Set by SchemeServe on create" lists each such id kind with its count, so that the review covers every id kind. |
| `E10` | A reference-only lookup with no match on the target is not drawn. | The row offers "Pick a lookup" and "Create it empty, with its columns" (Nic, 2026-11-29). An empty create shows a warning and names each rule and question that uses the lookup. |
| `E10` | "Build the proposal" as the next step. | The control builds the import proposal of Task 8 under the review. The note under it gives the open counts. |
| `E11` | "Search the 14 insurers of labs". | A select list of the insurers of the target, with no search. |
| `E10` | No state for a reference that is broken on the source. | A group "Broken on the source too" lists each endorsement, document name, and unreadable lookup that was broken before the export (Nic, 2026-11-30). It does not block. |
| `E12`, `E13` | The proposal as a full loop view: Context, Action, Change, and Result parts, with a history entry. | The proposal is a card in the import panel, under the mapping review. Context stays in the context column. The card shows the name, the insurers, the steps, the blocked units, the units left out, the broken references, and the checks. |
| `E12`, `E13` | `Confirm` is on when the proposal is ready. | `Confirm` stays off in slice 7 Task 8, also when the proposal is ready. The note says that `Confirm` writes nothing yet. Tasks 10 and 11 add the writes. |
| `E12` | The insurer step lists an insurer that is not resolved. | The insurer step lists only the insurers to create. An insurer that is not resolved shows as "not resolved" in the insurer list and blocks the scheme step. |
| `E12`, `E13` | "Add or remove insurers" as one control. | Each insurer has a Remove control, and a select adds an insurer of the target. A removed insurer can come back. Each unit of a removed insurer is left out. |
| `E12` | Blocked by mappings only, with no way past them in the proposal. | Each open mapping lists the units that it blocks, with "Leave out the units that need it" (Nic, 2026-11-30). The proposal lists each unit left out, with the reason, and each can come back. |
| `E13` | Publish included. | Publish is off by default (Nic, 2026-11-29). A check box turns it on. |
| `E12`, `E13` | Categories read from the target, and a template step absent with no note. | Core has no route that lists the categories. Templates have no step until Task 14: each template unit is left out, and each unit that needs a template is blocked. |
| `E13` | "Loaded: 4 of 6 batch files". | Not built in Task 8. A later batch comes in Task 12. |
| `E13` | A note on triggers that test a question on a left-out page. | A warning names each kept rule that tests a question on a left-out page, and the page. It does not block, as the export keeps a rule with the missing-question signal (manager's decision, 2026-11-30). |
| `E12` | Insurers removed with no effect on the question set. | An insurer that a risk group names as its default insurer, or in an insurer value, blocks the question-set settings when the person removes it. The reason names the risk group. The person puts the insurer back or leaves out the question-set step (manager's decision, 2026-11-30). |
| `A05` | Rules removed, and existing rules changed in place. | The API cannot remove a rule or save its filing fields. Show create, and edits to condition and action rows only. A new rule can take a priority at create. |
| `A05` | Selectors named A to D. | The real selectors: insurer, record type, status. |
| `A06`, `A07` | A premium from a dry run "on the platform" before the quote exists. | The platform returns no premium before create. Show valid or not valid, and "Premium after create". |
| `A06` | A status named "Quoted". | Use real statuses: Quotation, User Saved, Pending, On Cover. Invited is the admin screens' name for Pending ("Pending / Invited"). |
| `A07`, `B02` | Consequences marked "will run". | The list comes from Assist's rule test. Mark it as Assist's reading. Keep "may run" for what the test cannot evaluate. |
| `A09` | Change 3 ran after change 2 had no answer. | Stop at an unknown outcome. Check it before any later change runs. |
| `A03`, `A09` | "Held" used for two things. | Held means the platform accepted the step and the record is not in the intended state. A change that was left out shows "Not run". |
| `A03` | A group marked "accepted". | A review mark only. It does not gate `Confirm`. |
| All | Fonts from Google, and the model name `ss-assist-large-2`. | Load fonts as the other SchemeServe apps do. Show the real model id. |
| `A13a`, `A13b` | Dark theme by swapped values and some fixed colours. | Use semantic colour tokens from the start, so dark is a token set and not a second stylesheet. |
| Several | Ids in titles and buttons in the text font. | Ids are in mono everywhere. |
| `R01` to `R10b` | Ids in the form `SCH-19644` and `CAS-790312`. | Show the number, as slice 1 does. |
| `R02`, `R06` | Rule summaries with question words, such as "buildings sum insured". No question set among the sources. | The words come from the question text. So the question set is a source in Context. When code cannot find the text, it uses the form name. |
| `R02`, `R04` | "Fires when both conditions are true." | Core stores no AND or OR between conditions. All conditions true is Assist's assumption. The slice 3 spec decides how the view says so. |
| `R02` | A `Refer` action with its message only. | A `Refer` also has an `AuthLevel` parameter on 762 of 762 uses (query D). Show it. |
| None | A `deleted` condition under a live rule. | Query D found one on dev. The list route returns it. The slice 3 spec decides how Assist finds and ignores it. |
| `C01` to `C11b`, `B02` | A client name on a case record row, the case chip, the summary card, and the model's reply. | A case record holds `clientId` only. On 2026-11-27 Nic decided that the case page shows the client name in the summary card. Assist reads it once with `GET /clients/{id}` when a case opens. The name stays in React state only. The client Source holds the client id and a count only. The model context holds ids only (`case-request-context.ts`). The conversation line holds counts only. The find list rows and the case chip show the client id. A client search shows the names that it read. |
| `C02`, `B02` | "N case records" on each client row. | The client list has no count. Show the count only for the picked client, after its records are read. |
| `C02` | No mark on a client's records on another scheme. | Mark them. A client's records can be on other schemes. |
| `B02` | "Showing the first 50 clients". | One page of 100. |
| `B02` | "No case has the id N on this scheme". | The case id lookup is not limited to the open scheme. A case on another scheme opens that scheme. |
| `C07`, `B02` | Each referral reason names its rule, and the held result says which rule Assist misread. | `GET /cases/caserecords/{id}/referrals` gives the reason and the authority level, with no rule id. Show no rule id, and make no rule comparison. |
| `C05`, `C08` | A referred case with documents and an email marked "Would run", and "Referrals: none read". | Core calls `SetStatusNoDocumentsIfReferredOrDeclined` (`QA/BLL/CaseRecordCreationService.cs:2481`), whose source is not in Core. Mark each document, and each email without "(Even if Referred)", as "May not send" in three cases. The record is referred, the target is Declined, or a rule of the test refers or may refer the case. An email with "(Even if Referred)" still sends (Nic, 2026-11-27). Reading `REFERRED_OR_DECLINED_SENDS`. |
| `B02` | "Ends the case" and "Draft" notes labelled a platform fact. `on-cover-from-status` labelled an underwriter convention. | The first two are assumptions. `on-cover-from-status` comes from Core. Use the source of each warning in the slice 4 spec. |
| `C04`, `C10b`, `C11b` | The `Confirm` box says only "On beta these emails are real". | Use the full text of `C05`: emails go to the scheme's own recipients. |
| `C05`, `S07` | "On labs these emails are real: they go to the scheme's own recipients, not to a test inbox." | Say `On labs the emails that the platform sends are real: they go to the scheme's own recipients, not to a test inbox.` The same warning shows for a status change and a quote. In a quote, "these emails" has no earlier sentence about emails. A quote sends emails only when the scheme sets `EmailOnCreation`. The warning shows on labs and beta, not on dev, and names no recipient. `ConfirmBox` (`emailWarning`) holds it. |
| `C04`, `C05`, `C10b`, `C11b` | The `Confirm` box says "Documents and emails go out unless the rules refer or decline the case". | Say `Documents and emails may not go out while the record is referred or declined, except emails marked (Even if Referred).` Core calls `SetStatusNoDocumentsIfReferredOrDeclined` (`QA/BLL/CaseRecordCreationService.cs:2481`), whose source is not in Core. Nic stated on 2026-11-27 that emails marked (Even if Referred) still send. Reading `REFERRED_OR_DECLINED_SENDS`. Assist cannot tell from a read why the record is referred. |
| None | The `Confirm` box on dev. | The same text as `C04`, with the last sentence "Documents and emails go to the scheme's own recipients." Core does not read `sendAllEmailsTo` (R11). |
| `C07` | The held reply says "the case is still at Quotation: the rules referred it". | Say "SchemeServe accepted the change, but the record read again is at X, not Y." A read shows the status, not the reason for it. The rules may not be the cause. |
| `B02` | A failed state with Core's error text. | Show the read-back sentence first, then "SchemeServe said: <text>". The text is only the `title` of a ProblemDetails body or the `Message` of an Error body, up to 500 characters. The outcome comes from the read, not from this text. |
| `C01` to `C09` | The model id `ss-assist-large-2`. | Show the real model id. |
| `C01` to `C11b`, `B02` | `SCH-19644`, `CAS-790312`, and a client shown by `CL-118402`. | Show the number. Show `clientRef` as a field, not as a source name. |
| `B02` | "After Invited", and "Status: Invited". | Invited is Pending. Show "Pending (Invited)", and send `Pending`. |
| `B02` | A failed state with "409 StatusChangeNotAllowed ... locked by another user". | Show Core's real error. That message is invented. |
| `C06`, `C07`, `B02` | "Check the case screen for documents" labelled a platform fact. | It is Assist's words. Use the assistant style. |
| `C04`, `B02` | "If it does, the platform holds the case and sends nothing", in the platform style. | It is Assist's reading. Use the assistant style. |
| `C04` | The consequences block as its own list of lines. | The block uses its own line list (`Consequences.tsx`), not `CombinedResult` of `R06`. `CombinedResult` shows every action group and needs the rules view to open a rule. The block shows the referrals, declines, endorsements, documents, and emails only. |
| `C04` | The answered question in part 2, Action, in words such as "checks if the user is an agent". | The question card and the answered question show inside the consequences block. The answered row names the `Agent.<field>` that the rule reads. |
| `C04` | An "Open template" button on a document line. | No button. Assist does not open a document template in this slice. |
| `C04` | Consequences lines from the rules at the target status only, with no group mark. | The block also runs the rules filed under On Save Questions, because the platform runs them when the status change is written (Nic, 2026-11-27). Each line shows its group mark: "at <target>" or "on save questions". The target status lines come first, then the On Save Questions lines, each in run order. In the On Save Questions group, `[Record.Status]` reads the target status. The rules filed under Referral never show. The heading says "what the rules would give when the status change to <target> is written". The label of each line for a screen reader also names its group mark. Reading `ON_SAVE_QUESTIONS_ON_STATUS_CHANGE`. |
| None | An insurer choice for the consequences. | The block uses the one insurer of the case's matrix. The test can need an insurer when the matrix names none or more than one. The block then shows the refusal of the rule test, with no insurer picker. |
| `C01` | Find with a scheme open only. | "Open or find" opens one search for schemes and cases over the page, with or without an open scheme (Nic, 2026-12-31). C01 does not draw this state. The panel of C01 shows with "List the cases of this scheme". |
| `C01`, `canvas.json` | The note `findpanel`: the find panel takes the column when no case is open. | With a case open, "List the cases of this scheme" also shows the find panel in place of the case view. The case chip in the subject bar shows the case again. |
| `C01` | One value for each filter, such as "Status: Quotation". | The status and type filters take more than one value, as check boxes, so that a typed request can set them. The status filter offers all 12 statuses that a record can have. The status proposal offers the 10 target statuses only. |
| `C02` | A client row with no mark. | A client with `badClient` set shows the badge "Marked as a bad client". |
| `C03` | A table cell in "row 1". | Show "row 0". Core starts rows at 0 (`QuoteApi/BLL/MultiRowIterator.cs:112`). |
| `C03` | The answers source counts the answers and the table cells. | The answers source gives the count of answers only. |
| `C08` | A "How the typed request was read" block that repeats the typed text. | No such block. The typed text can hold a client name. |
| `C08` | A code badge and a model badge. | The model badge only. |
| `C08` | `The case is referred; see the notes.` | Two sentences: "The case is referred. See the notes." |
| `C08` | No reply of the kind `none`. | The model's reason in a `none` reply shows in its own quoted block. Code removes quote marks, control characters, and format characters from it. A reply that arrives after the view, the scheme, or the case changed does not run. |
| `S01` to `S15b`, `B02` | `SCH-19644`, `CL-131877`, `AG-0192`, `ATT-55102`, and the model `ss-assist-large-2`. | Show the numbers. Show `clientRef` as a field. Show the real model id. |
| `S01`, `B02` | "One file, up to 10 MB", with PDF and DOCX from the start. | Show the character limit of the submission. Phase 1 takes `.txt` and `.md`. PDF and DOCX come in phase 6. |
| `S01` | "Renewal: open a case first". | Say both conditions: an On Cover record, on a renewable scheme. |
| `S02`, `S03`, `S12` | Page numbers in a DOCX, and in a converted PDF. | A DOCX has no pages, and the converted text may keep no page breaks. Use a locator that the text can prove. |
| `S12` | Two files dropped at once. | One submission at a time. Slice 5 Task 18f changed this: see the bundle row below. |
| `S03` to `S14a` | Options for a `FileLookup` question. | The question set holds none. Read them from the question's data lookup. |
| `S03`, `S04`, `B02` | The option `10000000`. | Show the option label, such as `£10,000,000`. Send the option value, such as `10000000`. Core's check compares the answer with the values only (spec A11, Nic, 2026-11-27). |
| `S03` to `S10`, `B02` | Multi-page answer names with no row. | Use `<MP>_<Child>_Row#<n>`. Link a validation message in either name form to its one row. |
| `S05`, `S13b` | "Value must be at least 1000 when MP_NearWater is Yes". | Show Core's `validationError` text. That message is invented. |
| `S06`, `S07`, `S14b`, `B02` | "212 questions at the scheme's defaults", each with its default as "before". | A default can be a token, such as `Today`, or a placeholder, such as `- Select -`. Mark it so. Never show it as a "before" value without a note. |
| `S06`, `S07`, `B02` | Client kind "Business". | Core stores no client kind. Mark it as Assist's reading of the answers. |
| `S07`, `B02` | "The quote is created for this agent." | A master user may name any permitted agent. Others may name only their own account. Show Core's refusal when it comes. |
| `S07` | Emails go to the agent and to the client's email in the answers. | Core has no email redirect, and sends only when `EmailOnCreation` is set. Use the `C05` text. Do not name recipients. |
| `S06` | The client row with no pick says only that the platform creates the client. | With no pick, the row shows the new client card. The card has the fields that the platform sets from the answers, with a value, and no edit control. One client search goes with the proposed name, and its matches show with a Pick button. A name of `TEMP` or of spaces only blocks `Confirm` (slice 5 Task 20). |
| `S08` | A client name on the case chip. | A case record holds `clientId` only. Show the name only after Assist reads the client. |
| `S08`, `B02` | The read-back compares every answer sent with the answer stored. | Turn `Today` into its date, and `_Row<n>` into `_Row#<n>`, before the compare. |
| `S08` | "The platform stores postcodes in capitals." | No source proves it. Show it as Assist's reading. |
| `S08` | "Documents the platform produced not read. Check the case screen." | Keep the words. Use the assistant style. |
| `S09`, `B02` | Referral reasons "from rule 48190". | The referral reply has no rule id. Show the reason and the authority level only. |
| `S09`, `B02` | Held shows referred only. | Also show held for status `Declined`. A referred quote returns the figures as 0. Never show them as figures. |
| `S09`, `B02` | Failed with "400 QuoteRejected: ...". | A validation failure is a 200 with `validationErrors` and no record. Show each entry. That message is invented. |
| `S10` | The check runs on the case answers with 3 changes. | The adjustment check body is an open question in the slice 5 spec. |
| `S10` | The effective date comes from the submission, with no control. | Show a date control, filled from the fact. |
| `S10` | The attach lands on the case. | The attach takes the record id of the new record from step 1. |
| `S11` | "Mapped 5 facts", and "Question set not sent to the model". | The two contradict. Say that the mapping did not run. |
| `S13a`, `S13b` | "Read only on live", while the check runs. | The check is a POST that saves a copy of the request on the platform. Say so. |
| `S01`, `S12` | One file for each drop. | A drop takes several files at once, including `.eml` and `.msg`, as one bundle. Each attachment of an email is a file of the bundle. Each file has its own source row, and a bundle row gives the totals. Each line of the review names its file. A file that Assist cannot read shows as "not read" with its name (slice 5 Task 18f). A quote request body goes on its own. |
| `S12` | "PDF converted" on the platform. | The browser reads a PDF with pdf.js and writes a transcript in layout mode, with each tick box as `[x]` or `[ ]`. A page that code cannot place is not read (Task 18b). An image of each such page goes to the vision model, also inside a bundle. A fact quoted from such a page shows "read from an image". A vision page that code cannot check against a known state of each box shows "Not checked" (Tasks 18c and 18g). DOCX still converts on the platform. |
| `S02` | Each unit as its own row, with its state. | "Model calls" folds to one summary line, with the counts of calls, retried units, and failed units, and the model time. It starts open only when a unit failed for good (Task 9ae). A unit that fails with the kind `unavailable`, `rate-limited`, `failed`, or `bad-reply` gets one more call by itself. The kinds `session-ended`, `forbidden`, and `too-large` get none. Its failure line adds "platform error <code>" when the platform gives a code (Task 9o). |
| `S03` | The groups: decisions, mapped facts by page, then not relevant and replaced. | Three more groups. The first is "Facts with an issue". The second is "No question in this scheme takes these facts", with "Mark all as not needed" (Task 9n). The third is "Facts that a failed unit may take". Each fact with an issue has "Mark as not needed" and "Undo". An open fact blocks `Confirm`. Each group folds, with its counts in the header, and starts open only when it holds an open fact (Task 9ac). |
| `S03`, `S04` | An accepted decision stays in its place in the list. | Closed decisions move to a group "Done" at the end of the decisions, folded, one line each, with the same number. When SchemeServe refuses the answer, the decision opens again (P22). A fact whose value came from a closed decision shows one line, "<label>: <value>, from D<n>" (Task 9z). |
| `S03` | No copy control. | "Copy the review as text" copies each fact, decision, source, and dropped fact as plain text, from memory only (Tasks 9q and 9ad). |
| `S04` | A Required decision with no reason. | A Required or Invalid decision shows "Shown because <question> (<name>) is <value>". It gives the source of that answer: a fact, the scheme default, the person, or Clef (Task 9s). |
| `S04` | Clef is the only source of a prefilled choice. | A scheme convention can prefill a decision with no answer. It shows a dashed option marked "Convention" and its basis, and is never sent until the person accepts it. "Accept the N conventions" is separate from "Accept the N choices Clef made" (Task 9u). |
| `S04` | One answer for each fact. | A fact with several answers that code cannot prove becomes an "Answers" decision. Each answer is a row with "Accept" and "Not this", and the decision has "Accept all" (Task 9aa). |
| `S03` | Each source in Context as its own card. | Data lookups that a job reads one by one fold into one row, "N data lookups read" (Task 9ae). A card opens to its content with "Show", one page at a time, with "More". A search box filters the cards by name, id, and path, and reads no data. A filter in an open viewer filters only the rows read so far (Task 9af). |
| None | A quote request body as the submission. | The drop also takes the JSON body of a `POST /quote/`, `/quote/adjustment`, or `/quote/renewal` call, with no model call. Each issue row has "Leave out". A note lists the differences from a Postman call. The result has "Run again" and keeps one line for the previous run (quote request input, Tasks 21 to 25). |
| The conversation | A reply in the conversation links to its proposal. | A reply has no proposal link, and a ready proposal gets no "Proposal N is ready." line. History in the top bar lists the proposals of the session and selects one. Nic decided this on 2026-11-27. |
| `canvas.json` | The check "writes nothing ... no cost to running it". | It saves request and response copies each time. See the slice 5 spec for how often it runs on live. |

Not drawn, so the first spec that needs each must decide it: Publish enabled and its result, a stopped build and its resume.
History opened is not drawn. The build shows a list under the button, with the number and the title of each proposal.

Not drawn, so the first spec that needs each must decide it: Publish enabled and its result, a stopped build and its resume.
History opened is not drawn. The build shows a list under the button, with the number and the title of each proposal.
