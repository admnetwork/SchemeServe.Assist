# Prompt for Claude Design: map a submission, check it, and quote

Paste everything below the line into the Claude Design project of `PROMPT-loop-workspace.md`, so that the frame and components carry over.
Attach nothing. Slice 5 builds from the result. See `docs/specs/doing/slice-5-ingestion-and-quotes.md`.

---

Add artboards to the SchemeServe Assist project. Use my design system `SchemeServe`, and the frame, panels, and components of the accepted workspace artboards, the R artboards, and the C artboards. Do not change the frame.

## Who and what

SchemeServe staff who administer insurance schemes. A broker sends a submission: a document that describes a risk to insure. Today a person reads it and types each answer into the quote screens.

Assist reads the submission, maps each fact to a question of the scheme, and shows the evidence for each answer. The platform's own validation checks the answers. Then the person presses Confirm, and Assist creates the quote. Only Confirm writes. A typed "yes" never confirms.

**The main goal of these artboards: the person signs off with the least clicking, scrolling, and searching.** An earlier tool showed about a dozen open decisions as chat questions, each one answered in free text. That was slow and hard to check. Here, each decision is a control in one place, with the answer most likely already selected.

## Words used below

- **Submission.** The broker's document. Text, Markdown, PDF, or DOCX. It shows as a source in part 1 Context, with its name and size.
- **Fact.** One thing that the submission states, such as "Buildings sum insured: £1,250,000". Each fact has a label, a value, and a **quote**: the exact words from the submission.
- **Disposition.** What Assist did with a fact: `mapped` to a question, `not mapped`, `needs clarification`, `not relevant`, or `replaced` by a later fact. These are the states of the existing evidence row.
- **Conversion.** When the answer differs from the fact. For example, a full name split into title, first name, and surname, or "£19k" written as "19000".
- **Misfit.** A value that fits none of a question's options. For example, a liability limit of £19,000 when the options are `NIL` and `£10,000,000`.
- **Gate.** A yes or no question that opens a section, such as "Do you want Legal Expenses cover?" A submission often gives the section's sum insured and does not answer the gate.
- **Clef.** A model that picks one option from a fixed list, with a score from 0 to 100%. Clef proposes the option for a misfit and the Yes or No of a gate. Above a threshold, the control shows Clef's option already selected and marked "Clef". Below it, the control shows nothing selected, with Clef's option and score beside it. The person always decides.
- **Validation check.** The platform's own check of all the answers, with no quote created. It returns `Valid`, or each invalid question with the platform's message. It goes stale when any answer changes.
- **In play.** A question shows only when its display trigger is met. For example, the flood questions show only when "Is the property near water?" is Yes. Assist works out which questions are in play from the answers.

## What happens, in order

1. With a scheme open, the person drops a submission, or pastes text.
2. Assist extracts the facts and maps them. Large question sets go to the model in units of pages. The coverage of each unit shows, as in the existing progress part.
3. The facts review shows. Decisions come first. Mapped facts with no decision come after, grouped by page, folded.
4. The person resolves each decision with the question's own control: an option list, Yes or No, a date, or text. A row that the person changes shows "Changed by you".
5. The validation check runs. It runs again after each change, or on a "Check again" button. Choose one and say why.
6. With `Valid`, the proposal shows the write steps. The person picks the client and, if needed, the agent.
7. Confirm. The result shows the new case, and a read-back of the answers.

## The facts review

Design this first. It is the part that decides whether the person trusts the tool.

- **A summary line at the top**, for example "46 facts. 38 mapped. 6 need you. 2 not relevant." Each count is a link that scrolls to its group.
- **Decisions first.** One row for each fact that needs the person. The row shows the fact's label, its quote, the question text, and the control. A misfit shows the option list with Clef's choice and its score. A gate shows Yes and No with Clef's choice. A conflict shows the two facts side by side, and the person picks one.
- **One action for the Clef choices.** For example "Accept the 4 choices Clef made". Each accepted row stays visible and can still change.
- **A required question with no fact.** The validation check names it. It shows in the decisions group as "No fact in the submission. Answer here", with its control.
- **Mapped facts.** Grouped by page, folded, with counts. Open one page to see each fact: the quote, the question, the value, and any conversion. A value can change through its control.
- **The quote and the source.** Selecting a fact highlights its quote in the submission, in the context panel. The person must not need to search the document.
- **Not relevant and replaced.** One folded group at the end, with the reason for each.
- **Keyboard.** Up and down move between decisions. Enter accepts the selected option. Show the shortcut once, in small text.

## The validation check

- A status line in part 2 Action: `Valid`, `Invalid: 3 questions`, `Not checked`, or `Stale: check again`.
- Each invalid question shows the platform's message in the platform style, and a link to its row in the facts review.
- Confirm is blocked until the check is `Valid` and no decision is open. The blocked reason says what is left, for example "2 decisions and 1 invalid question left".

## The write steps

Four kinds. Each is a proposal with the existing change rows and one Confirm box.

1. **New business.** Step 1: create a quote with N answers. The row folds the answers, and opens to show each one. Before is the scheme's default, and after is the mapped value. Step 2: attach the submission file to the new case. Step 2 depends on step 1 and can be left out. A box "Visible to agents and clients" is ticked by default.
2. **Adjustment.** An `On Cover` case is open. The step shows only the answers that change, with before from the case and after from the submission. An effective date control.
3. **Renewal.** A case of a renewable scheme is open. The step shows the answers that change. If the scheme is not renewable, the proposal is blocked with that reason.
4. **Attach only** is not a separate kind. It is step 2 of each kind.

**Client.** For new business: pick an existing client with the client search from the C artboards, or leave it empty. When empty, the row says "The platform creates the client from the answers: Example Property Holdings Ltd". The client can be a person, a business, or a charity. When a client is picked, the row says "The platform updates this client from the answers."

**Agent.** An optional picker on every scheme. When the scheme sells through agents, the picker says so. When empty, the row says "The platform uses your account as the agent."

**Confirm box.** On `LABS` and `BETA`, it says that the platform sends quote emails to the real recipients.

## The result

- **Done.** The case id, the record id, the status `Quotation`, the premium, and the referred mark. A read-back table: each answer sent, and the answer stored. A row that differs shows both.
- **Held.** The quote was created and referred. The premium is not shown while referred. Show the referral reasons.
- **Failed.** The platform refused. Show each of its messages.
- **Attach.** Done, failed, or outcome unknown. The upload can take a few seconds. Show a waiting state.

## Artboards

Use the same frame on every artboard. Only the content changes.

1. **Drop.** A scheme open on `DEV`. An empty state that asks for a submission: drop a file or paste text. File kinds and the size limit in small text.
2. **Mapping.** The submission as a source, 50,000 characters. Progress: 3 units of pages, 2 done, 1 running.
3. **Facts review.** 46 facts. The summary line. 6 decisions at the top: 3 misfits with Clef above the threshold, 1 misfit with Clef below it, 1 gate, 1 conflict. Mapped facts folded by page. The submission in the context panel, with one quote highlighted. Validation check: `Not checked`.
4. **Decision rows close up.** Every state of the decision row: misfit with Clef above and below the threshold, gate, conflict, required question with no fact, changed by you, accepted.
5. **Validation `Invalid`.** 2 invalid questions with the platform's messages, each linked to its row. Confirm blocked with the reason.
6. **New business proposal.** Validation `Valid`. No client picked, so the platform creates "Example Property Holdings Ltd". No agent. Step 1 with 212 answers, folded. Step 2, attach, ticked visible. Confirm on `DEV`.
7. **New business on `LABS`.** As artboard 6, with a picked client, a picked agent, and the email warning in the Confirm box.
8. **Result, done.** The new case. The read-back table with all answers matching, and one that differs. Attach done.
9. **Result, held and failed.** Two small panels: held with two referral reasons, and failed with two platform messages.
10. **Adjustment.** An `On Cover` case open. A submission with 3 changes. The step with before and after for the 3 answers. The effective date.
11. **Renewal blocked.** A case of a scheme that is not renewable. The blocked reason.
12. **PDF.** A PDF dropped. The source row says it was converted to text. A second panel: a PDF of scanned images that cannot convert, with the reason and what to do.
13. **Live.** Artboard 3 and artboard 5 on `LIVE`. The facts review and the validation check work. No write proposal and no Confirm.
14. **Narrow width.** Artboards 3 and 6 at 900 pixels wide, inside a host page.
15. **Dark theme.** Artboards 3 and 6.

## Rules for the artboards

- Use synthetic data only. Invent the scheme, broker, client, case, and person names. Use `example.com` for emails. The submission is a made-up property owners risk for a limited company.
- Ids, question names, option values, and platform messages are in mono or the platform style.
- The submission's words, the assistant's words, and the record's data never share a style. A quote looks like a quote from a document.
- A count always says what it counts.
- Colour is never the only signal for a state. Use a label or an icon too.
- Every interactive control has a visible focus state.
- Clef's choice is always marked "Clef", with its score. It never looks like the person's choice until the person accepts it.

## What I need back

- The artboards above, in the same project.
- New components with their states: submission drop, decision row, fact row, page group, summary line, validation status, client and agent row, attach step, quote result, read-back table. Add them to the components artboard.
- Where the facts review lives in the frame: the proposal column, the context panel, or both. Say why, and how it behaves at narrow width.
- Whether the validation check runs on each change or on a button, and why.
