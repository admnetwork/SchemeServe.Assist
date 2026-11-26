# Prompt for Claude Design: find a case and change its status

Paste everything below the line into the Claude Design project of `PROMPT-loop-workspace.md`, so that the frame and components carry over.
Attach nothing. Slice 4 builds from the result. See `docs/specs/doing/slice-4-case-status.md`.

---

Add artboards to the SchemeServe Assist project. Use my design system `SchemeServe`, and the frame, panels, and components of the accepted workspace artboards and the R artboards. Do not change the frame.

## Who and what

SchemeServe staff who administer insurance schemes. They find a case, read it, and move it to another status. A status change is how an underwriter issues documents after a referral is cleared: `User Saved` for a first premium, `Invited` for a renewal.

This is the first case write in Assist. The person sees the exact change, then presses Confirm. Only Confirm writes. A typed "yes" never confirms.

## What a case is

- A **case** is one policy. It has a case id, a scheme, and a client.
- A case has one or more **case records**: the first premium, then each adjustment and renewal. Each record has a record id, a type (`First Premium`, `Adjustment`, `Renewal`), a status, an inception date, an expiry date, a total premium, and a referred flag.
- The **latest record** is the one that a status change acts on.
- **Statuses** that Assist can set: `Quotation`, `User Saved`, `Pending`, `More Info`, `On Cover`, `Draft`, `Declined`, `NTU`, `Lapsed`, `Cancelled`. Two more appear on read only: `Error`, `Imminent`.
- **Answers**: the values of the question set on the record. One row per answer, with the question text and the value. Table answers come one row per cell.
- **Referrals**: the reasons why the rules referred the record, each with an authority level.

## How to find a case

Three ways, in one find panel:

1. **Cases of the open scheme.** A list of case records, newest first, one row per record. A case with three records can show three times. Filters: status, type, and a date range on created, modified, inception, or renewal date. The list reads 100 at a time and shows "Showing 100 of 4,213 case records" with a control for the next 100.
2. **Client name search.** The person types part of a name. A list of clients with the client reference. The person picks one, and the list shows that client's case records. A full page says "More clients match. Type more of the name."
3. **Case id.** A box for the case id from the SchemeServe case screen.

## The case as context

When a case opens, the subject bar shows the case chip beside the scheme chip. Part 1 Context lists the sources, each with its time and size: the latest record, the history (every record of the case), the answers, and the referrals. Show the answers in a table that the person can search. Show the history as a short list with type, status, dates, and the referred mark.

## The status change

The person picks a target status. The proposal shows:

- **One step.** Operation "Set status". Target: case id and record id in mono. Before: the status from the record. After: the target.
- **Warnings.** Each is a note with its source, never a block. The list:
  - The case is referred, and the target is `On Cover`. "Core lets an Administrator set it On Cover anyway."
  - The target is `On Cover` from a status other than `Pending`, `Quotation`, or `User Saved`.
  - The target ends the case: `Cancelled`, `Lapsed`, `NTU`, or `Declined`. "Assist cannot undo it."
  - The target is `Draft`. "Draft moves the case back."
  - The target equals the current status. "The rules run again, and documents and emails go out again."
  - The environment is `LABS` or `BETA`. "Emails go to the scheme's own recipients."
  - The consequences block has something it cannot evaluate.
- **The consequences block.** Assist runs its own reading of the rules at the target status. It lists the referrals, declines, endorsements, documents, and emails that the rules would give, each with the rule that causes it. A line Assist cannot evaluate says "may run". The block says "Assist's reading of the rules, not a platform run." A document line opens the template in the document viewer. If a rule needs a fact that the case does not hold, the existing question card asks.
- **The Confirm box.** It says what the platform does: the rules run, and documents and emails go out unless the case is referred or declined. On `LABS` and `BETA` it says that these emails are real.

## The result

After Confirm, Assist sends the change, then reads the record again. Three outcomes:

- **Done.** The record has the target status. Show before and after from the new read.
- **Held.** The platform accepted the change, and the record has another status. Show where it is, the referred flag, and the referral reasons.
- **Failed.** The platform refused. Show its message.

If the history shows a new record after the change, show it as a side effect.

## Typed requests

The person can type "Find the Quotation cases from last week", "Cases for Smith", "Open case 790312", or "Put case 790312 on cover". Assist sets the find controls, opens the case, or builds the proposal. The reply says what it did, with the model id and the time. It never confirms.

## Artboards

Use the same frame on every artboard. Only the content changes.

1. **Find, scheme list.** A scheme open on `DEV`. The find panel shows 100 of about 4,000 case records, filtered to `Quotation`, with a date range.
2. **Find, client search.** A search for part of a surname. Six clients. One picked, and its four case records below.
3. **Case open.** The case chip beside the scheme chip. Context shows the latest record, a history of three records, about 80 answers in a table with a search, and two referrals.
4. **Status proposal.** Target `User Saved` from `Quotation`. One step. Two warnings. The consequences block: one document and one email, one rule "may run", and one question card answered.
5. **Status proposal on `LABS`.** Target `On Cover` on a referred case. The referred warning and the email warning. The Confirm box with the real-email text.
6. **Result, done.** Before and after from the read-back. The documents that the platform produced are not known, so the result says "Check the case screen for documents."
7. **Result, held.** The platform answered, and the case stayed at `Quotation` because the rules referred it. The referral reasons.
8. **Typed request.** "Put case 790312 on cover". The reply, the model badge, and the proposal from artboard 5.
9. **Live, read only.** Artboard 3 on `LIVE`. No status control and no Confirm.
10. **Narrow width.** Artboards 1 and 4 at 900 pixels wide, inside a host page.
11. **Dark theme.** Artboards 3 and 4.

## Rules for the artboards

- Use synthetic data only. Invent the scheme, client, case, and person names. Use `example.com` for emails.
- Ids, record ids, question names, and status values from the record are in mono.
- The assistant's words and the record's data never share a style.
- A count always says what it counts.
- Colour is never the only signal for a state. Use a label or an icon too.
- Every interactive control has a visible focus state.
- Warnings look like notes, never like blocks. Confirm stays enabled with warnings.

## What I need back

- The artboards above, in the same project.
- New components with their states: find panel, case record row, client row, history row, answers table, status step, consequences block, status result. Add them to the components artboard.
- Where the find panel lives in the frame, and why. The panel behaviour at narrow width.
