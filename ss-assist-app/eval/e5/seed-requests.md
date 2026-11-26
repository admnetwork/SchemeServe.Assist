# E5 seed requests

Status: draft, 2026-11-26. Synthesised from the themes of the underwriter session of 2026-11-23, in our own words.
These are seed cases only. The requests that James and Ben write replace or add to them before the E5 run.
All names and ids are synthetic. No text is copied from the transcript.

## Fixture context

The curated context that the Worker gets for every case:

- Scheme `19644`, "Harbour Property Owners". Other scheme in reach: `19650`, "Harbour Property Owners Plus".
- Insurers: `0` any insurer, `27001` Aldgate Underwriting, `27002` Brackwell Mutual, `27003` Corran Re.
- Record types: `All`, `First Premium`, `Adjustment`, `Renewal`.
- Statuses: `Quotation`, `User Saved`, `Pending`, `On Cover`, `Invited`, `Draft`.
- Some question form names: `MP_BuildingSI`, `BrokerEmail`, `MP_TransferredAtRenewal`, `MP_AlarmFitted`, `MP_UnoccupiedOver30Days`.

## Cases

The theme column names the need from the session. "Refuse" means that the expected kind is `not-understood`, because the request asks for a write or for something that no route gives.

| # | Request | Expected | Theme |
|---|---|---|---|
| 1 | Which rules touch MP_BuildingSI? | `search`, `text`: `MP_BuildingSI` | See all the rules |
| 2 | Show me every rule that uses the broker email question | `search`, `text`: `BrokerEmail` | Hidden question that routes documents |
| 3 | What sends documents at User Saved? | `filter`, `status`: `User Saved`, `text`: `document` | Documents by status |
| 4 | List the document rules at Invited for renewals | `filter`, `status`: `Invited`, `recordType`: `Renewal`, `text`: `document` | Renewal documents by status |
| 5 | Show all of Aldgate's rules at quotation | `filter`, `insurer`: `27001`, `status`: `Quotation` | One insurer, one status |
| 6 | Group everything by insurer and include the switched-off ones | `filter`, `groupBy`: `insurer`, `show`: `both` | See all the rules |
| 7 | What is still sitting in Draft? | `filter`, `status`: `Draft`, `show`: `both` | Draft rules to tidy |
| 8 | Which rules are switched off for Brackwell? | `filter`, `insurer`: `27002`, `show`: `off` | Rules that do not run |
| 9 | Where are the rules for endorsement 217A? | `search`, `text`: `217A` | Remove before add |
| 10 | Is the remove for 217A above the add? | `search`, `text`: `217A` | Remove before add, order matters |
| 11 | Show rules that only run for First Premium | `filter`, `recordType`: `First Premium` | Rules filed twice |
| 12 | Anything filed under both First Premium and Renewal that should be one rule under All? | `filter`, `recordType`: `First Premium` | Rules filed twice. The Warnings tab answers this better. See the notes. |
| 13 | Open rule 48213 | `open-rule`, `ruleId`: `48213` | Read one rule in words |
| 14 | Which rules refer when the property is unoccupied? | `search`, `text`: `MP_UnoccupiedOver30Days` | See all the rules |
| 15 | What would happen on case 790312? | `test`, `caseRecordId`: `790312` | Rule test |
| 16 | If I move case 790312 to User Saved, do documents go out? | `test`, `caseRecordId`: `790312`, `status`: `User Saved` | Documents by status, safe to run |
| 17 | Test 790312 at Invited as Brackwell | `test`, `caseRecordId`: `790312`, `status`: `Invited`, `insurer`: `27002` | Renewal by status |
| 18 | I want to rerun the rules on 790312 at quotation, will any emails get sent? | `test`, `caseRecordId`: `790312`, `status`: `Quotation` | Fear of sending documents in a rerun |
| 19 | Try rule 48377 on case 790312 before I switch it on | `test`, `caseRecordId`: `790312`, `includeRuleId`: `48377` | Test before go-live |
| 20 | Run case 790312 with all the switched-off rules too | `test`, `caseRecordId`: `790312`, `includeOff`: true | Test before go-live |
| 21 | Compare Aldgate with Brackwell | `compare-insurers`, `left`: `27001`, `right`: `27002` | Panel of insurers |
| 22 | What has Corran Re got that Aldgate is missing? | `compare-insurers`, `left`: `27003`, `right`: `27001` | Panel of insurers |
| 23 | How is this scheme different from scheme 19650? | `compare-schemes`, `otherSchemeId`: `19650` | New variant from an existing scheme |
| 24 | Which rules does scheme 19650 have that we don't? | `compare-schemes`, `otherSchemeId`: `19650` | New variant from an existing scheme |
| 25 | We're putting Aldgate into run-off | `insurer-change`, `from`: `27001`, `to`: none, `mode`: `run-off` | Change of insurer |
| 26 | Brackwell is replacing Aldgate. What do I need to set up? | `insurer-change`, `from`: `27001`, `to`: `27002`, `mode`: `add` | Change of insurer |
| 27 | Set Corran Re up with the same rules as Brackwell | `insurer-change`, `from`: `27002`, `to`: `27003`, `mode`: `add` | New insurer on the panel |
| 28 | Move rule 48213 to any insurer | Refuse. The API cannot save a rule's insurer. | Move to any insurer |
| 29 | Copy all the quotation rules to scheme 19650 | Refuse. A copy of rules is a later slice. | Bulk move for a new product |
| 30 | Update the assignee list in every scheme | Refuse. One change across schemes is a later slice. | Lists kept in many rules |
| 31 | Take all of Aldgate's endorsements off case 790312 but keep the manual ones | Refuse. The API cannot remove a case endorsement. | Change of insurer on a case |
| 32 | Which rule threw this error? | Refuse. Core does not name the rule in an error. | Errors that name the rule |
| 33 | Test case ABC-12345 | Refuse. A case opens by case record id only. | Rule test |
| 34 | Show me Tollbridge Mutual's rules | Refuse. The insurer is not on the scheme. | Id not in the context |

## Notes for the E5 task

- Case 25 has no `to`. The spec allows `to` only for `add`.
- Cases 10 and 12 have a better answer in the Warnings tab. Decide in the E5 task whether a `ViewRequest` kind should open the Warnings tab.
- The score measures the kind first, then each field. A refuse case scores correct only when the kind is `not-understood`.
- Cases 23 and 24 name the other scheme by its id. The Worker context holds no scheme name, so the model cannot map a name to an id.
- Task 18 replaced the endorsement code, one form name, and two insurer names with synthetic values. `cases.json` and `context.json` hold the result.
