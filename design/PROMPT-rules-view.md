# Prompt for Claude Design: the rules view and the rule test

Paste everything below the line into the Claude Design project of `PROMPT-loop-workspace.md`, so that the frame and components carry over.
Attach nothing. Nic ran it on 2026-11-26. The R artboards are the result. Slice 3 builds from them.

---

Add artboards to the SchemeServe Assist project. Use my design system `SchemeServe`, and the frame, panels, and components of the accepted workspace artboards. Do not change the frame.

## Who and what

Two internal underwriters build and maintain the rules of insurance schemes. One builds bespoke schemes for clients. One builds delegated-authority schemes. They are the experts. Today they see the rules of a scheme only through four selectors and several browser tabs. They test a rule by switching it on, in live, and running a real case.

They asked for two things:

1. "See all the rules." One scheme has 121 rules. Another has 588. Rules sit under four selectors.
2. "Rule testing functionality would be amazing", "even if it just points at a case and tells you what you're going to get".

Both are read-only. No artboard in this brief has a Confirm, a change list, or a write. They work on `LIVE` too.

## What a rule is

A rule belongs to one scheme. It has:

- **Four selectors.** Insurer: "Any insurer" or one named insurer. Record type: `All`, `First Premium`, `Adjustment`, or `Renewal`. Status: the case status at which it runs, such as `Quotation`, `Pending`, `On Cover`, `NTU`, `Cancelled`, `Lapsed`, or `Draft`. Enabled: on or off.
- **A priority and an id.** Both are numbers. Show them in mono.
- **Conditions.** One or more. Each has a type, an operator, and a test value. The rule fires when its conditions are true.
- **Actions.** One or more. Each has a type and parameters.

Common condition types, by use: `Formula` (a C#-style expression, such as `[MP_BuildingSI_Cover] > 500000`), `Get Multipage Child (by name)`, `Get Answer`, `Get Table Column`, `Always Run`, `Table Row Count`. Rarer ones read facts that a case does not hold, such as `Agent`, `Client Status`, or `Sales Type`.

Operators: `Equal_To`, `Not_Equal_To`, `Greater_Than`, `Greater_Than_Or_EqualTo`, `Less_Than`, `Less_Than_Or_Equal_To`, `Contains`, `Not_Contains`, `Regular_Expression`, `In_File`, `In_Sanctions_Data`.

Common action types: `Refer`, `Decline`, `Include Endorsement`, `Remove Endorsement`, `Set Answer`, `Set Rate`, `Set Fee`, `Set Excess`, `Generate Document`, `Generate document and send to agent`, `Send Email Template`, `Add Policy Tag`.

**Run order.** Within one status: any insurer and record type `All` first, then any insurer and a named type, then a named insurer and `All`, then a named insurer and a named type. Within a group, by priority. The order of two rules with the same priority is not confirmed. Show such a tie, so that the person knows the order may differ. A `Set Answer` action changes the answer for the rules after it. So order matters, and the person must see it.

**Real scale, from one dev scheme.** About 1,000 rules over 6 named insurers and any insurer. 360 rules under one insurer at `Quotation`, of which 234 are switched off. Most rules sit at `Quotation` with record type `All`.

## The problem this design must solve

The person must find a rule, read what it does in words, and see where it runs in order. They must do this across all four selectors at once, without a tab for each.

The view must also show **checks**. Each check is a warning, never a block. Each names its source: an underwriter convention, or a fact from the platform. The checks are:

1. The same rule filed under two record types. The convention is one rule under `All`, with a formula on the record type.
2. An `Include Endorsement` action with no `Remove Endorsement` for the same endorsement earlier in run order.
3. An automatic endorsement with no manual twin in the endorsement library, where the scheme uses twins. Example twin pair: `084A` and `084M`.
4. A rule that names an endorsement, lookup, document, or insurer that does not exist on the scheme.
5. Two document rules that can both fire at one status.
6. An insurer on the scheme with far fewer rules than the others.

## The rules view

Place it in the existing frame. The subject bar shows the scheme chip. There is no proposal yet, because nothing changes.

Propose where the view lives. The accepted frame gives part 1 Context a 400 pixel panel, and the proposal column the rest. A rules table needs more width than 400 pixels. Options to consider: the rules view takes the proposal column when no proposal is open, or part 1 widens. Choose one and say why.

The view needs:

- **A summary line.** "1,012 rules: 6 insurer scopes, 4 record types, 7 statuses. 241 switched off. 14 warnings."
- **Group by.** Insurer, status, or record type. Default: status, then run order inside it, because that is how the rules run.
- **Filters** for each selector, and for on, off, or both. Default: on only, with the count of rules that the filter hides.
- **Search** across rule ids, condition text, action text, question names, endorsement codes, and document names. Example: "Which rules touch `MP_BuildingSI`?"
- **A rule row.** Run position, id, the four selectors, a one-line summary in words of what it does ("Refers when buildings sum insured is over 500,000"), the action kinds as small labels, and a warning marker with a count.
- **The rule, open in place.** Each condition in words, with its raw form in mono under it. Each action in words, with its parameters. The run position and the rules just before and after it at the same status.
- **The warnings.** A list in the existing check-list style, with "Problem", "Note", "Not run", and "Passed" states. Each warning links to the rules it names. A rule row shows its warnings when open.
- **What was not read.** Example: "3 lookups not read: the rules name them, but no warning needs their rows."

Words for a condition or an action come from code, not a model. When the code cannot put a condition into words, the row shows the raw form only. It never shows a guess. Design that state.

## The rule test on a case

The person opens a case on the same scheme. The subject bar shows both chips: scheme and case. The person asks "What would the rules do on this case at `Quotation`?"

This is Assist's own reading of the rules. The platform has no test run. The screen must say so on every result, for example: "Assist's reading of the rules, not a platform run."

The test needs:

- **Its inputs.** The case, its record type, the status to test, and the insurer. The person can change the status and the insurer. The person can include a switched-off rule, or one rule that they choose, to test it before it goes live.
- **Questions.** When a condition needs a fact that the case does not hold, Assist asks with the existing question card. Example: "This rule checks if the user is an agent. Which do you want to test? Agent / Not an agent". One answer applies to the whole test.
- **The trace.** Each rule at that status, in run order, with one of three outcomes: fired, did not fire, or not evaluated. Each outcome gives its reason in words: "Buildings sum insured is 620,000, which is over 500,000", or "Condition type `Postcode Area Lookup` is not supported". When a `Set Answer` action changes an answer, later rows show the new value and point back to the rule that set it.
- **The combined result.** Answers set, referrals, declines, endorsements added and removed, rates, fees, and excesses set, and documents and emails that would be produced. Each line names the rule that caused it. For a rate, it reads "sets rate X to Y". It never shows a premium, because the test does not run the rating file.
- **Coverage.** "38 of 44 rules evaluated. 6 not evaluated." A filter shows only those that are not evaluated.

## Artboards

Use the same frame on every artboard. Only the content changes.

1. **Rules view, default.** A scheme with about 600 rules on `DEV`. Grouped by status, `Quotation` open. 14 warnings, the list closed.
2. **Rules view, searched and open.** A search for a question name. 9 matches over three statuses. One rule open, with two conditions in words and raw form, three actions, and one warning: an `Include Endorsement` with no earlier remove.
3. **Rules view, warnings.** The warning list open. Each of the six checks shows a state. Check 6 shows one insurer with 12 rules beside others with over 100.
4. **Rules view, grouped by insurer.** Switched-off rules shown. One condition the code cannot put into words.
5. **Rule test, question.** A case open beside the scheme. The test stops at one question card about the kind of user.
6. **Rule test, result.** The trace with fired, did not fire, and not evaluated rows. A `Set Answer` that changes a later rule's outcome. The combined result: one referral, two endorsements added and one removed, one rate set, one document and one email.
7. **Rule test of a switched-off rule.** The person tests one switched-off rule on a case before go-live. The trace marks that rule as included by the person.
8. **Live, read only.** Artboard 1 on `LIVE`. The view and the test both work. No Confirm anywhere.
9. **Narrow width.** Artboards 2 and 6 at 900 pixels wide, inside a host page.
10. **Dark theme.** Artboards 2 and 6.

## Rules for the artboards

- Use synthetic data only. Invent the scheme, insurer, case, and person names. Use `example.com` for emails.
- Ids, question names, formulas, operators, and endorsement codes are in mono.
- The assistant's words and the record's data never share a style.
- A count always says what it counts.
- Colour is never the only signal for a state. Use a label or an icon too. This applies to fired, did not fire, and not evaluated.
- Every interactive control has a visible focus state.
- Nothing on these artboards writes, so nothing looks like a Confirm.

## What I need back

- The artboards above, in the same project as the workspace artboards.
- New components with their states: rule row, rule detail, condition line, action line, warning row, trace row, combined-result line, test inputs. Add them to the components artboard.
- Where the rules view lives in the frame, and why. The panel behaviour at narrow width.
