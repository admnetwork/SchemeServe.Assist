# Prompt for Claude Design: the SchemeServe Assist workspace

Paste everything below the line into a new chat in Claude Design.
Attach nothing. This is a new design. The artboards from the `ss-intent-assistant` project are reference only.

---

Create a Design artifact for the main screen of `SchemeServe Assist`. Use my design system `SchemeServe`.

## Who and what

An underwriter or scheme builder at SchemeServe or at a client. They are the subject matter expert. They say, type, or attach what must happen to an insurance scheme or to a case. The assistant loads the data it needs, works out a change, and shows that change. The person reads it and presses Confirm. Confirm is the only thing that writes.

The work ranges from one field to a whole product:

- change one question on a scheme,
- build a scheme of 500 questions from a specification,
- update hundreds of rules,
- copy a scheme from one environment to another,
- quote a case from a broker's submission,
- renew a policy.

## The problem this design must solve

The previous screen grew a different presentation for each kind of work. It had at least eight separate Confirm surfaces. The person could not see what the assistant had read, so they could not judge what it proposed. On a case, the current answers were never shown as context at all.

**The key idea: every piece of work is the same loop, and the screen shows the loop the same way every time.**

1. **Load.** The assistant reads data for context.
2. **Act.** Code or an AI model turns that context into a proposed change.
3. **Apply.** The person signs off the exact change, and the assistant writes it.

One loop produces one **proposal**. A proposal always has the same four parts, in the same places, whatever the work is.

## The four parts of a proposal

1. **Context: what was read.**
   - A list of sources. Each source shows what it is, where it came from (environment and id in mono), when it was read, and its size as a count: "13 pages, 233 questions", "588 rules", "1 attachment, 8 pages".
   - Each source opens in place, so the person can check it. A scheme opens as a page and question tree. A case opens as its records and current answers. An attachment opens as its text.
   - What was not read is listed too: "Pages 9 to 13 not sent to the model". Nothing is hidden silently.
   - A source that came from a different environment is marked read-only.

2. **Action: how the change was produced.**
   - A method badge: `Code` or `Model`. For a model, the model name and the time taken.
   - Coverage for a job in parts: "42 of 53 sections done", with the state of each part: waiting, running, done, failed, needs repair.
   - Evidence. For a fact taken from an attachment: the quoted source text, where it goes, the value, and any conversion ("12 Oct 2026" to `2026-10-12`). Each fact has a state: mapped, not mapped, needs clarification, not relevant, replaced.
   - Questions the assistant needs answered before it can finish, each with answer buttons.
   - Issues that block sign-off, each with its reason.

3. **Change: the exact thing to sign off.**
   - An ordered list of changes. Each change shows its operation and target, the before value and the after value, and where it lands (environment, scheme or case id in mono).
   - Before and after are record data. They are never AI prose. Set them in a different style from the assistant's words.
   - Pills on a change: rule warnings, validation result, dry-run result.
   - For a change that makes the platform do more work, a **consequences** block: the documents and emails that the change will produce. Mark one "may run" when it cannot be known before Confirm.
   - Each change has a switch to leave it out. A change that depends on it greys out and says which change it depends on.
   - Each change has a one-line comment field. A comment makes the assistant propose again. Nothing is edited in place.
   - One Confirm. It names the destination and the count: "Confirm 14 changes on dev". A typed "yes" never confirms.
   - Publish is a second, separate sign-off for a scheme edit. Show it as its own step after the save.

4. **Result: what happened.**
   - Each change gets a result: `Done` (with the new id in mono), `Failed` (with the platform's message as record data), `Held`, or `Not run`.
   - A banner for a stop: "Stopped at change 3. Nothing was rolled back."
   - A state for an unknown outcome: "The platform did not answer. Check before you run this again", with a Check control.
   - Read-back: the record read again after the write, compared with what was intended. Differences are marked.
   - The documents and emails that were actually produced.

## Scale

The same four parts must work for one change and for thousands. Design both ends.

- A large scheme has 525 questions, 462 triggers, and 11 pages. One table can have 180 columns.
- One scheme has 588 rules. A rule sits under four selectors, and today no screen shows all rules together.
- A copy can make 1,789 writes.

Use layers: a summary line, then groups with counts, then single changes, then the raw record. Let the person accept or leave out a whole group. Give the change list a search and a filter by state. A long job shows progress for each part and has a Stop control. A stopped job can resume.

## The frame around the proposal

- **Top bar.** Product name. The environment as a tag: `DEV`, `LABS`, `BETA`, or `LIVE`. The account and user. On `LIVE` the tag reads "LIVE, read only" and no Confirm exists anywhere.
- **Subject bar.** What the work is about: a scheme, a case, or both together. A person can quote a case on a scheme they are building. Show the name and the id in mono, with a control to open or find another. No mode switch between scheme work and case work.
- **Conversation.** The person's requests and the assistant's short replies. The composer takes typing, dictation by microphone, and attachments. A reply never contains the change itself. It points to the proposal.
- **Panels.** The conversation, the context, and the proposal are panels. Each panel can resize and collapse. The person can pin the context open beside the change. Propose the default arrangement.
- **History.** Earlier proposals in this session stay reachable, each with its result.
- **Sign-in.** Two forms. Under a SchemeServe address the person is already signed in, so the screen opens on the workspace. Elsewhere, a sign-in panel asks for the environment, user name, password, and account id.

## Artboards

Use the same frame on every artboard. Only the content changes.

1. **Empty workspace.** Signed in on `DEV`, no subject, starting points for the kinds of work.
2. **Small scheme edit.** One question and one trigger added. Context is the scheme tree with the page open. Two changes, one rule warning, Confirm enabled. Then the Publish step.
3. **Large scheme build, in progress.** A specification attached. Coverage at 42 of 53 sections, one section failed and in repair. Changes grouped by page with counts. One group accepted, one left out.
4. **Large scheme build, ready.** The summary layer: totals of pages, questions, triggers. A list of specification items that the build did not cover.
5. **Rules update.** Context is every rule of the scheme in one view, arranged by the four selectors. Use placeholder names for the selectors. The change list shows rules added, changed, and removed, in run order.
6. **New business from a submission.** A broker presentation attached. Evidence shows facts with their source quotes and states, two that need clarification. Changes: client, quote, status. Dry-run result on the quote. Confirm blocked, with the reason.
7. **Renewal on an open case.** Context is the case: its records, current answers, and last year's claim. The reply explains a suggested premium load. Changes: create the renewal record, set the status to `Invited`. The consequences block lists two documents and one email.
8. **Scheme copy between environments.** Source on `LIVE`, read only. Destination on `DEV`. A dependency review before the run: three insurers on the source, one missing on the destination, with a choice. Then the ordered steps.
9. **Partial failure.** Change 3 failed, change 4 not run, the stop banner, and one change in the unknown-outcome state.
10. **Result and read-back.** All changes done. Read-back with one difference marked. Documents and emails produced.
11. **Live, read only.** A scheme opened on `LIVE`. Context and conversation work. The proposal area explains that changes cannot be applied here.
12. **Narrow width.** Artboards 2 and 6 at 900 pixels wide, inside a host page that already has its own navigation.
13. **Dark theme.** Artboards 3 and 7.

## Rules for the artboards

- Use synthetic data only. Invent the names, addresses, emails, and policy numbers. Use `example.com` for emails.
- Ids, form names, and environment names are in mono.
- The assistant's words and the record's data never share a style.
- Every Confirm names its destination environment.
- Nothing on the screen suggests that a typed reply applies a change.
- A count always says what it counts.
- Colour is never the only signal for a state. Use a label or an icon too.
- Every interactive control has a visible focus state.

## What I need back

- The artboards above as one project.
- A list of the components, with the states of each: source row, evidence row, change row, group row, consequences block, result pill, progress part, banner.
- The panel behaviour in words: default sizes, minimum sizes, and what collapses first at narrow width.
