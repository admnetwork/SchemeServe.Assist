# SchemeServe Examples & Evidence Pack

Document version: v23
Original split date: 2026-06-30
Latest update: 2026-09-22 (Rules API screenshot, payload example, type-ID mappings, and evidence boundaries)
Owner: Jess
Source history: originally split from an earlier combined grounding draft; that source name is historical and does not change this document's v22 status.

Version note: references to Versions 12-23 later in this document identify the rule revision that an example relates to. They do not represent the current document version; this file is v23 throughout.

## Document Map

| Document | Owns | Cross-Reference Prefix |
| --- | --- | --- |
| SchemeServe Core Grounding | Stable platform concepts, terminology, entity relationships, workflow skeletons, guardrails, governance, and open gaps. | `CORE:` |
| SchemeServe Build & Configuration Standards | Practical product-build order, question-set/system-ID standards, rating-file standards, Rules & Referrals standards, permissions, reports, and build rules. | `BUILD:` |
| SchemeServe Examples & Evidence Pack | Uploaded examples, screenshots, runtime CSV evidence, worked mappings, and source register. | `EXAMPLES:` |

Maintenance rule: one fact should have one owner. Other documents should reference that owner instead of copying the full explanation.

## Scope

This document owns concrete evidence and examples used to support the grounding set. Examples should not be treated as universal rules unless the rule has been promoted into `BUILD:` or `CORE:`.

## EXAMPLES:demo-question-set-json

### Demo Question-Set JSON Evidence

The uploaded demo Property Owners question-set JSON export shows how question-set structure appears in source form. It should be treated as an example of a configured question set, not as a universal template for every SchemeServe product.

#### Review Correction for Future JSON Generation

Later review feedback on generated Property Owners question-set JSON identified several issues in the earlier generated/example pattern. Keep the JSON as evidence of structure, field names, triggers, required flags, risk groups, and rating targets, but do not treat every design choice in it as the preferred pattern for the next generated output.

| Feedback Area | Evidence-Pack Treatment |
|---|---|
| Tooltips/help text | Earlier examples include many `helpText` values, including internal underwriting outcomes. Future generated JSON should default help text to blank and use it only for neutral question clarification, answer basis, evidence, or completion guidance. Never expose referral, decline, pricing, endorsement, authority, or similar internal logic in broker-facing tooltips. |
| Insurers | Risk groups and Matrix-related outputs should have insurer/default-insurer values where the JSON structure requires them. Existing insurer IDs are evidence only for that environment and must not be invented for upload-ready output. |
| Percentage fields | Fields such as flat roof percentage should be generated as Percentage controls/types, not Number controls, where the business concept is explicitly a percentage. |
| Add-on follow-ups | Add-on Yes/No questions should include required follow-ups where the cover needs limits, coverage amounts, employee basis, referral detail, or other rating/document/BDX inputs. |
| Calculation naming | Where a money/cover question feeds a calculation row, prefer the money question plus `Calc`, for example `BuildingsSI` and `BuildingsSICalc`, or `MP_BuildingsSI` and `MP_BuildingsSICalc` in MultiPage references. Existing configured Matrix IDs still win where evidenced. |
| Required questions | Required and conditional-required questions should be preserved in generated JSON. Triggered follow-ups should be required when their trigger condition is met. |
| Manual dropdowns | Earlier generated/example JSON may start a manually configured dropdown with a substantive answer. Future generated JSON must put `- Select -` first. Each required manual dropdown must validate `answer = - Select -` and show `Please complete question`. Lookup-file dropdowns are outside this specific rule. |
| Question-page flow | Earlier examples may place add-ons before the main MultiPage risk questions. Future generated question sets should normally use: Client details; main risk/MultiPage pages; Add-ons on their own page; Claims; Additional information. |
| Property Owners cover logic | Standard Property Owners JSON should not make buildings cover optional. Use a dropdown such as `PropertyCoverSelection` with `Buildings only` and `Buildings and contents`; make `BuildingsSI` required and trigger `ContentsSI` only for buildings and contents. |

This correction is promoted into `BUILD:Question-Set JSON Generation Corrections` and summarised in `CORE:Version 13 Feedback Addendum`.

| Evidence Area | Example from JSON | Grounding Lesson |
| --- | --- | --- |
| Pages | 9 question pages, including `General Details`, `Risk Details`, `Additional Cover`, `Assumptions`, `Hidden Questions / Calculations`, `Risk Groups`, and underwriting/additional information pages. | Question sets are organised into pages, and pages can be flagged for First Premium, MTA, Renewal, post-quote, calculation, or underwriting use. |
| Question system IDs | `formName` values such as `StartDate`, `ProposerName`, `MP`, `RatesVersion`, `LegalExpensesCalc`, and `TotalPremium`. | In the JSON export, `formName` is the key system-ID-like field that downstream configuration can reference. |
| Question controls | `controlType` values include `Client.ContactName`, `Client.DOB`, `Client.Address`, `InceptionDate`, `MultiPage`, `Radio`, `DropDown`, `Money`, `Number`, and `Total`. | The question type/control affects both user input and downstream behaviour. |
| Required/show flags | Questions and pages include `required`, `showOnFirstPremiumQuote`, `showOnMtaQuote`, and `showOnRenewalQuote`. | The question set controls which data appears in which lifecycle journeys. |
| Triggers | Page and question triggers use `testQuestionName`, `testValue`, `testType`, and `targetQuestion`. | Conditional display logic is part of the question-set build and should be documented before rating/rules are built. |
| Validations | Example validators check values such as sums insured not equalling zero and can include warning text. | Validations can warn users before downstream rating or referral logic. |
| MultiPage row charges | The `MP` question includes charges such as `BuildingsSICalc` and `ContentsSICalc`, with risk groups `Buildings` and `Contents`. | MultiPage calculation targets can be configured as row charges and then referenced by rating files. |
| MultiPage modifiers | The `MP` question includes modifiers such as accidental damage cover, no claims discount, burglar alarm discount, claims load, and minimum premium per MP. | Loads, discounts, and per-risk adjustments may be configured as MultiPage modifiers tied to risk groups. |
| Risk groups | The JSON includes `Main`, `Buildings`, `Contents`, and `Landlords Legal Expenses`, with colours, positions, default insurer values, and add-on flags. | Risk groups are defined configuration entities and should not be invented in rating files. |
| Pro-rata setting in exported fields | Questions, row charges, modifiers, and risk-group modifiers show `cancellationCalculation` or `cancellationAction` values such as `ProRata`. | The export provides example evidence that pro-rata behaviour can be represented in configured question/rating components, while the product setting still controls whether automatic pro-rata applies. |

## EXAMPLES:landlord-question-set-json

### Landlord Question-Set JSON Evidence

The uploaded Landlord question-set JSON export, dated 2026-07-20, gives concrete evidence for how a configured landlord product can expose page structure, question IDs, MultiPage configuration, hidden calculation questions, Matrix totals, validation rules, triggers, and risk groups.

Treat this as product-specific evidence. Do not infer that every SchemeServe landlord product must use the same pages, IDs, rates, risk groups, or options.

#### Page Structure

| Page ID | Page Title | First Premium | MTA | Renewal | Calculation Page | Underwriting Page | Questions | Triggers | Validators |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Page1` | `Proposer details` | Yes | Yes | Yes | No | No | 7 | 0 | 0 |
| `Page2` | `Risk Details` | Yes | Yes | Yes | No | No | 1 MultiPage question | 13 | 13 |
| `Page3` | `Additional Cover` | Yes | Yes | Yes | No | No | 2 | 0 | 0 |
| `Page5` | `Assumptions` | Yes | Yes | Yes | No | No | 4 | 1 | 0 |
| `Page6` | `Hidden Questions/Calculations` | Yes | Yes | Yes | No | No | 6 | 4 | 0 |
| `PageCalculation` | `Cover Details` | No | No | No | Yes | No | 9 | 0 | 0 |
| `PageUnderwriting` | `Endorsements` | No | No | No | No | Yes | 0 | 0 | 0 |

Grounding lesson: page show flags and page type flags are part of this legacy JSON evidence. `PageCalculation` / `Cover Details` can appear on products created before the new question-set editor, but must not be copied into a new question set. New question sets use Risk Groups instead. An underwriting page remains a separate observed page type.

#### Proposer and Policy-Level Question Examples

| `formName` | `controlType` | Example Text or Configuration | Grounding Lesson |
| --- | --- | --- | --- |
| `ProposerName` | `Client.ContactName` | `What is your name?` | Client-linked controls can appear as ordinary questions in the export. |
| `ProposerDOB` | `Client.DOB` | `What is your date of birth?` | Client data capture may be represented by specialist control types. |
| `HomeAddress` | `Client.Address` | `What is your home address?` | Address capture may be a client-level question separate from risk address capture. |
| `EmailAddress` | `Client.Email` | `What is your contact email?` | Contact fields have their own control types. |
| `MainPhone` | `Client.Phone` | `What is your phone number?` | Phone fields have their own control types. |
| `ProposerOccupation` | `FileLookup` | Uses `fileLookup` value `11205` and occupation options. | Some question answers come from lookup files rather than inline-only options. |
| `StartDate` | `InceptionDate` | Default value `today`; max days `30`; max years `1`. | Rating files may use the exported start-date ID and date suffix, for example `[StartDate_DateValue]`. |

#### MultiPage Question and Runtime ID Pattern

The risk page contains a `MultiPage` question with `formName` `MP`, link text `Add another property`, and `maxPageLimit` `5`. The child column IDs are stored inside the MultiPage as local names such as `PropertyType`, `BuildingSI`, and `TotalBedrooms`.

In runtime rating files, those child fields are referenced with the MultiPage prefix, for example:

| JSON Location | JSON `formName` | Runtime Reference Pattern | Example Runtime Use |
| --- | --- | --- | --- |
| MultiPage question | `MP` | Prefix for child fields | `Answer:MP_PropertyType` |
| MultiPage child column | `PropertyType` | `MP_PropertyType` | Select buildings rate by property type. |
| MultiPage child column | `BuildingSI` | `MP_BuildingSI_Cover` | Copy building cover into `MP_BuildingsSICalc`. |
| MultiPage child column | `TotalBedrooms` | `MP_TotalBedrooms` | Select contents rate by bedroom band. |
| MultiPage child column | `AlarmType` | `MP_AlarmType` | Apply burglar alarm discount to buildings and contents. |
| MultiPage child column | `ClaimsYN` | `MP_ClaimsYN` | Apply claims load to buildings and contents. |

Grounding rule: use the configured MultiPage parent and child IDs when forming runtime references. Do not substitute similar labels such as `MP_Bedrooms` when the JSON and runtime evidence use `MP_TotalBedrooms`.

#### MultiPage Row Charges

| Row Charge Name | JSON `formName` | Risk Group | Rate or Fixed Amount | Cover Source | Cancellation Action | Runtime Target |
| --- | --- | --- | --- | --- | --- | --- |
| `Buildings SI` | `BuildingsSICalc` | `Buildings` | `Rate` | `setInRatingFile` | `ProRata` | `SetCover:MP_BuildingsSICalc` and `SetRate:MP_BuildingsSICalc` |
| `Contents SI` | `ContentsSICalc` | `Contents` | `Rate` | `setInRatingFile` | `ProRata` | `SetCover:MP_ContentsSICalc` and `SetRate:MP_ContentsSICalc` |

Grounding lesson: row-charge `formName` values are not optional naming suggestions. They are the concrete Matrix/rating targets that the runtime CSV must use.

#### MultiPage Modifiers

| Modifier Name | JSON `formName` | Risk Group | Load/Discount | Rate or Fixed Amount | Runtime Target |
| --- | --- | --- | --- | --- | --- |
| `Accidental Damage` | `BuildingADCoverYNCalc` | `Buildings` | Load | `FixedAmount` | `SetFee:MP_BuildingADCoverYNCalc` |
| `No Claims Discount` | `BuildingsNCDCalc` | `Buildings` | Discount | `Rate` | `SetRate:MP_BuildingsNCDCalc` |
| `Burglar Alarm` | `AlarmTypeBuildingCalc` | `Buildings` | Discount | `Rate` | `SetRate:MP_AlarmTypeBuildingCalc` |
| `Claims` | `ClaimsYNBuildingCalc` | `Buildings` | Load | `Rate` | `SetRate:MP_ClaimsYNBuildingCalc` |
| `Accidental Damage` | `ContentsADCoverYNCalc` | `Contents` | Load | `FixedAmount` | `SetFee:MP_ContentsADCoverYNCalc` |
| `No Claims Discount` | `ContentsNCDCalc` | `Contents` | Discount | `Rate` | `SetRate:MP_ContentsNCDCalc` |
| `Burglar Alarm` | `AlarmTypeContentsCalc` | `Contents` | Discount | `Rate` | `SetRate:MP_AlarmTypeContentsCalc` |
| `Claims` | `ClaimsYNContentsCalc` | `Contents` | Discount in JSON export | `Rate` | `SetRate:MP_ClaimsYNContentsCalc` |

Evidence caveat: the JSON marks the contents claims modifier as `Discount`, while the runtime CSV applies `Yes` as `25` and `No` as `0`. Treat this as a source conflict or configuration anomaly to review before turning it into a build rule.

#### Risk Details Trigger Examples

| Trigger | Condition | Target | Grounding Lesson |
| --- | --- | --- | --- |
| Show other property description | `MP_PropertyType` equals `Other` | `MP_PropertyTypeOther` | MultiPage child display triggers may use prefixed runtime-style names. |
| Show alarm type | `MP_BurglarAlarmYN` equals `Yes` | `MP_AlarmType` | Follow-on questions can depend on Yes/No answers. |
| Show flood details | `MP_FloodFreeYN` equals `No` | `MP_FloodDetails` | Details fields can be conditionally displayed when a standard assumption is not met. |
| Show subsidence details | `MP_SubsidenceYN` equals `No` | `MP_SubsidenceDetails` | Similar conditions should still be documented separately where the target differs. |
| Show contents sum insured | `MP_ContentsCoverYN` equals `Yes` | `MP_ContentsSI` | Optional cover questions can control whether related cover values are requested. |
| Show claim details | `MP_ClaimsYN` equals `Yes` | `MP_ClaimDetails` | Underwriting/rating inputs can trigger detail capture. |
| Hide internal index-linking fields | Several fields equal `_DO_NOT_SHOW_HAS_HIDDEN_TRIGGER_DO_NOT_SHOW_` | `MP_RiskPostcodeNoSpaces`, `MP_RiskPostcodeArea`, `MP_IndexLinkingHeader`, `MP_IndexLinkingDate`, `MP_BuildingsIndexLinking`, `MP_ContentsIndexLinking`, `MP_IndexLinkingLastApplied` | Hidden helper fields can be present in the question set and should not be exposed as ordinary customer questions. |

#### Validator Examples

| Field | Rule | Warning Text |
| --- | --- | --- |
| `PropertyType` | Must not equal `--- Select ---` | `Please select your answer` |
| `PropertyTypeOther` | Must not equal `--- Select ---` | `Please select your answer` |
| `YearBuilt` | Must be greater than `1000` | `Please select a valid year` |
| `TotalBedrooms` | Must not equal `--- Select ---` | `Please select your answer` |
| `BuildingSI` | Must be greater than `0` | `Please enter a valid amount` |
| `BuildingsNCD` | Must not equal `--- Select ---` | `Please select your answer` |
| `ContentsSI` | Must be greater than `0` | `Please enter a valid amount` |
| `ContentsNCD` | Must not equal `--- Select ---` | `Please select your answer` |

Grounding lesson: validators belong in the question-set evidence and can prevent incomplete or invalid inputs before rating logic runs. The `--- Select ---` value and `Please select your answer` warning above are historical Landlord-product evidence. They are superseded as a generation standard by the approved 4 August 2026 feedback: new manually configured dropdowns use `- Select -`, and required ones show `Please complete question` when that prompt remains selected.

#### Hidden Questions, Calculation Fields, and Totals

| Page | `formName` | `controlType` | Group | Risk Group | Notes |
| --- | --- | --- | --- | --- | --- |
| `Additional Cover` | `LegalExpensesYN` | `Radio` | `Standard` | n/a | Customer-facing add-on selection with default `No`. |
| `Hidden Questions/Calculations` | `LegalExpenses` | `Money` | `Calculation` | `Landlord's legal expenses` | Hidden calculation target used by `SetFee:LegalExpenses`. |
| `Hidden Questions/Calculations` | `RatesVersion` | `Text` | `Standard` | n/a | Hidden field populated by runtime CSV. |
| `Hidden Questions/Calculations` | `DocumentVersion` | `Text` | `Standard` | n/a | Hidden field populated by runtime CSV. |
| `Hidden Questions/Calculations` | `UMR` | `Text` | `Standard` | n/a | Default value `AvivaLandlordReference10011100011`. |
| `Cover Details` | `IPT` | `Total` | `Calculation` | `Main` | Total row targeted by `SetRate:IPT`. |
| `Cover Details` | `PolicyFee` | `Total` | `Calculation` | `Main` | Total row targeted by `SetFee:PolicyFee`. |
| `Cover Details` | `CommissionFromInsurer` | `Total` | `Calculation` | `Main` | Display-level commission total; runtime CSV uses generated commission target IDs. |

Grounding lesson: display-level total IDs such as `CommissionFromInsurer` are not necessarily the runtime target IDs. The CSV evidence uses generated IDs such as `CommissionFromInsurer_12278`, `CommissionFromInsurer_12279`, and `CommissionFromInsurer_12280`.

#### Risk Groups

| Risk Group | Position | Colour | Default Insurer | Add-On |
| --- | --- | --- | --- | --- |
| `Main` | 0 | `#131a6c` | 0 | No |
| `Buildings` | 1 | `#00d084` | 7105 | No |
| `Contents` | 2 | `#fcb900` | 0 | No |
| `Landlord's legal expenses` | 3 | `#9900ef` | 0 | No |

Grounding lesson: the legal expenses risk group includes an apostrophe and lower-case wording in this export: `Landlord's legal expenses`. Use exact configured names where a workflow or report depends on the risk-group name.

## EXAMPLES:matrix-screenshot

### Matrix Screenshot Evidence

The uploaded Matrix screenshot shows an example Matrix view with configured risk-group sections for `Buildings`, `Contents`, and `Landlords Legal Expenses`. The screenshot shows rows/labels such as Buildings SI, Contents SI, accidental damage cover, no claims discount, burglar alarm discount, claims load, minimum premium per MP, sub total, total, basic total, net total, commission from insurer, and commission to the training account. It also shows insurer selection/update controls and editable rate/full-premium style fields.

Grounding interpretation:

| Matrix Area | What the Screenshot Supports | Important Constraint |
| --- | --- | --- |
| Risk-group sections | Matrix output is organised by risk group/add-on section. | Rating files must target the configured risk groups and calculation rows; do not invent new sections from labels alone. |
| Row-charge and modifier labels | Buildings/contents sums insured, accidental damage, NCD, alarm discount, claims load, and minimum premium can appear as visible Matrix rows. | Display labels are not enough to identify runtime System IDs; use question-set JSON, Matrix configuration, or runtime CSV evidence. |
| Insurer-specific rating | The Matrix can show insurer selection such as `Aviva` and update-rates controls. | Rating output may be insurer-specific, so generated IDs or insurer-specific values must be copied exactly. |
| Commission rows | Commission from insurer and commission-to rows can appear within risk-group sections. | Commission IDs may be generated/configuration-specific and should not be guessed. |
| Zero/default values | A Matrix can display zero values before or around rating updates. | Empty or zero Matrix rows do not prove rating logic is absent; they may simply be un-rated/default state. |

## EXAMPLES:rules-screenshots

### Rule Examples from Uploaded Screenshots

The uploaded Rules screenshots provide concrete examples of how rules are displayed and edited:

| Example | IF Condition | THEN Action | Grounding Lesson |
| --- | --- | --- | --- |
| MultiPage endorsement rule | `Get Multipage Child (by name)` on `MP` child `MinSecurityYN` equals `No` | Include endorsements `Protections Conditions 123` and `Min Security 25 day` | Rules can inspect a named MultiPage child and apply multiple endorsement actions from one rule. |
| Disclosure referral | `Get Answer` `DECL1` equals `Yes` | Refer at authority level `10` with a disclosure-related reason | Referral actions include an explicit authority level and reason text. |
| Criminal conviction referral | `Get Answer` `DECL2` equals `Yes` | Refer at authority level `10` with a criminal-conviction reason | Similar declaration answers can each have their own referral rule and wording. |
| Bankruptcy/judgment referral | `Get Answer` `DECL3` equals `Yes` | Refer at authority level `10` with a bankruptcy/judgment reason | Rules should be documented individually when the reason text or trigger differs. |
| Claims referral with multiple conditions | `ClaimsLastTwelveMonths` greater than or equal to `2` AND `PropertyClaimsYN` equals `Yes` | Refer at authority level `10` with a claims reason | Rules can combine multiple IF conditions before a referral action. |

These screenshots are examples, not universal rules. They show the shape of configured conditions/actions and should be used to improve grounding around rule documentation, not to infer that every product contains these exact rules.

## EXAMPLES:endorsement-html-structure

### Example Endorsement HTML Structure

The following user-supplied endorsement example shows that endorsement wording may be stored or represented as HTML table content. Treat this as an example of endorsement body structure, not as universal wording or a required layout for all endorsements.

#### Rendered Meaning

| Endorsement Area | Example Content | Grounding Lesson |
| --- | --- | --- |
| Title | `Unoccupied Property`, formatted bold and underlined | Endorsements can have a clear titled condition heading. |
| Introductory condition | `It is a requirement of this insurance that during any period in which the Premises is unoccupied the following conditions must be met:` | Endorsement text may express policy conditions that apply only in specified circumstances. |
| Condition list | Windows and doors locked; letter boxes sealed; inspection at least once every seven days with records kept | Endorsement bodies can contain bullet lists of operational requirements. |

#### Source HTML Example

```html
<table>
  <tbody>
    <tr>
      <td><b><u>Unoccupied Property</u></b></td>
    </tr>
    <tr>
      <td>It is a requirement of this insurance that during any period in which the Premises is unoccupied the following conditions must be met:</td>
    </tr>
    <tr>
      <td>
        <ul>
          <li>All windows and doors must be securely locked</li>
          <li>All letter boxes must be sealed</li>
          <li>The property must be inspected by you, an employee or a representative at least once every seven days with records kept of these inspections</li>
        </ul>
      </td>
    </tr>
  </tbody>
</table>
```

Grounding interpretation:

| Rule | Meaning |
| --- | --- |
| Preserve endorsement wording exactly unless an approved source authorises edits. | Endorsement wording can carry policy/legal meaning. |
| Preserve HTML structure where it affects output layout. | Table rows, bold/underline formatting, and bullet lists may be intentional for document rendering. |
| Do not infer endorsement triggers from wording alone. | A separate Rules & Referrals source is needed to prove when an endorsement is included. |
| Do not treat this as a universal unoccupancy clause. | This is one example endorsement, not a product-wide rule. |

## EXAMPLES:landlord-runtime-csv

### Worked Runtime Rating-File Pattern: First Premium Landlord Example

The following example is based on a reviewed correct runtime file. It should be treated as a pattern for how to think about runtime CSV construction, not as a universal set of System IDs for every product.

| Rating Need | Runtime Pattern | Build Lesson |
| --- | --- | --- |
| Set document version | `SetCover:DocumentVersion` followed by `IF([StartDate_DateValue]<#2026-11-01#,'0','1')` | Document versioning may be separate from rating versioning and should be set explicitly if required. |
| Set rating version | `SetCover:RatesVersion` followed by the same start-date formula | Use the product's start-date question where that is the source of versioning. |
| Populate buildings sum insured calculation | `SetCover:MP_BuildingsSICalc` with `[MP_BuildingSI_Cover]` | The cover value is copied into the actual Matrix calculation row before rates are set. |
| Rate buildings by property type | `Answer:RatesVersion`, `Answer:MP_PropertyType`, `SetRate:MP_BuildingsSICalc` | Conditions select the correct rate for the actual calculation row. |
| Add buildings accidental damage | `Answer:MP_BuildingADCoverYN`, `SetFee:MP_BuildingADCoverYNCalc` | Fixed add-ons should target the actual add-on calculation row. |
| Apply buildings NCD | `Answer:MP_BuildingsNCD`, `SetRate:MP_BuildingsNCDCalc` | Discounts can be set as whole-number rates such as `-5`, `-10`, or `-25`. |
| Apply approved alarm discount | `Answer:MP_AlarmType`, `SetRate:MP_AlarmTypeBuildingCalc` and `SetRate:MP_AlarmTypeContentsCalc` | Confirm the exact runtime answer ID; do not guess from the question label. |
| Apply claims load | `Answer:MP_ClaimsYN`, `SetRate:MP_ClaimsYNBuildingCalc` and `SetRate:MP_ClaimsYNContentsCalc` | Loads can be set as whole-number rates such as `25`. |
| Populate contents sum insured calculation | `SetCover:MP_ContentsSICalc` with `[MP_ContentsSI]` | Runtime files may use a value without a suffix where configured that way; confirm from the correct file. |
| Rate contents by bedrooms | `Answer:RatesVersion`, `Answer:MP_TotalBedrooms`, `SetRate:MP_ContentsSICalc` | Similar-looking fields such as `MP_Bedrooms` and `MP_TotalBedrooms` are not interchangeable. |
| Set policy fee | `Answer:RatesVersion`, `SetFee:PolicyFee` | Policy fees can vary by rate version. |
| Set commission | `Answer:RatesVersion`, `SetRate:CommissionFromInsurer_12278` or equivalent configured IDs | Commission targets may be risk-group-specific generated IDs and must be copied exactly. |
| Set legal expenses add-on | `Answer:LegalExpensesYN`, `SetFee:LegalExpenses` | Add-ons may be single-page calculations rather than Multipage calculations. |
| Set IPT | `SetRate:IPT` | IPT may be a standalone rate section and should not be omitted where required. |

#### Runtime CSV Block Structure from `01-Landlord-Scheme-NP.csv`

The uploaded runtime CSV is arranged as vertical blocks separated by hash-marker rows. Each block has an action header row, followed by one or more value rows. This structure is important evidence because it shows how versioning, cover values, rates, fixed fees, commission, add-ons, and IPT are applied as separate rating operations.

| Block | Header | Example Value Rows | Grounding Lesson |
| --- | --- | --- | --- |
| 1 | `SetCover:DocumentVersion` | `IF([StartDate_DateValue]<#2026-11-01#,'0','1')` | Document version is set from start date and can be independent of visible customer questions. |
| 2 | `SetCover:RatesVersion` | `IF([StartDate_DateValue]<#2026-11-01#,'0','1')` | Rating version can use the same date formula as document version in this example. |
| 3 | `SetCover:MP_BuildingsSICalc` | `[MP_BuildingSI_Cover]` | The runtime file copies the input cover value into the configured buildings calculation row before applying rate tables. |
| 4 | `Answer:RatesVersion`, `Answer:MP_PropertyType`, `SetRate:MP_BuildingsSICalc` | `0`, `Detached House`, `0.15`; `0`, `Other`, `1` | Rates can vary by version and answer value. |
| 5 | `Answer:RatesVersion`, `Answer:MP_PropertyType`, `SetRate:MP_BuildingsSICalc` | `1`, `Detached House`, `0.175`; `1`, `Other`, `1.2` | A later rates version can repeat the same target with different values. |
| 6 | `Answer:MP_BuildingADCoverYN`, `SetFee:MP_BuildingADCoverYNCalc` | `Yes`, `50` | A fixed-fee add-on can target a MultiPage modifier calculation row. |
| 7 | `Answer:MP_BuildingsNCD`, `SetRate:MP_BuildingsNCDCalc` | `0`, `0`; `5 or more`, `-25` | Discounts appear as negative rates in this file. |
| 8 | `Answer:MP_AlarmType`, `SetRate:MP_AlarmTypeBuildingCalc` | `NACOSS approved`, `-10`; `Non-approved`, `0` | Answer text must match the configured option values closely. |
| 9 | `Answer:MP_ClaimsYN`, `SetRate:MP_ClaimsYNBuildingCalc` | `Yes`, `25`; `No`, `0` | Claims loading can be applied as a positive rate. |
| 10 | `Answer:RatesVersion`, `SetRate:CommissionFromInsurer_12278` | `0`, `30`; `1`, `32` | Commission can use generated target IDs and can vary by rates version. |
| 11 | `SetCover:MP_ContentsSICalc` | `[MP_ContentsSI]` | Contents cover is copied from the configured MultiPage contents SI field. |
| 12-13 | `Answer:RatesVersion`, `Answer:MP_TotalBedrooms`, `SetRate:MP_ContentsSICalc` | Version `0`: bedroom rates `0.15` to `0.25`; version `1`: bedroom rates `0.175` to `0.3` | Contents rates are driven by bedroom band, not by property type. |
| 14 | `Answer:MP_ContentsCoverYN`, `SetFee:MP_ContentsADCoverYNCalc` | `Yes`, `25`; `No`, `0` | This source uses `ContentsCoverYN` as the answer condition for the contents accidental-damage fee target; review against the question wording before making it a general build rule. |
| 15 | `Answer:MP_ContentsNCD`, `SetRate:MP_ContentsNCDCalc` | `0`, `0`; `5 or more`, `-25` | Contents NCD mirrors the buildings NCD pattern in this example. |
| 16 | `Answer:MP_AlarmType`, `SetRate:MP_AlarmTypeContentsCalc` | Approved alarm values `-10`; `Non-approved`, `0` | One answer can drive separate buildings and contents modifier targets. |
| 17 | `Answer:MP_ClaimsYN`, `SetRate:MP_ClaimsYNContentsCalc` | `Yes`, `25`; `No`, `0` | Claims loading can apply to contents as well as buildings. |
| 18 | `Answer:RatesVersion`, `SetFee:PolicyFee` | `0`, `25`; `1`, `30` | Policy fees can vary by rates version. |
| 19 | `Answer:RatesVersion`, `SetRate:CommissionFromInsurer_12279` | `0`, `30`; `1`, `32` | A second generated commission target is used for another section/risk group. |
| 20 | `Answer:LegalExpensesYN`, `SetFee:LegalExpenses` | `Yes`, `39.99`; `No`, `0` | The legal expenses add-on is a non-MultiPage calculation target. |
| 21 | `SetRate:IPT` | `12` | IPT is set explicitly as its own rate. |
| 22 | `Answer:RatesVersion`, `SetRate:CommissionFromInsurer_12280` | `0`, `20`; `1`, `25` | Legal expenses or another section can have its own generated commission target. |

#### Worked Rating Snippets

Version fields:

```csv
SetCover:DocumentVersion,,
"IF([StartDate_DateValue]<#2026-11-01#,'0','1')",,

SetCover:RatesVersion,,
"IF([StartDate_DateValue]<#2026-11-01#,'0','1')",,
```

Buildings cover and property-type rate:

```csv
SetCover:MP_BuildingsSICalc,,
[MP_BuildingSI_Cover],,

Answer:RatesVersion,Answer:MP_PropertyType,SetRate:MP_BuildingsSICalc
0,Detached House,0.15
0,Semi Detached House,0.175
0,Terraced House,0.2
0,Other,1
```

Buildings add-ons and modifiers:

```csv
Answer:MP_BuildingADCoverYN,SetFee:MP_BuildingADCoverYNCalc,
Yes,50,

Answer:MP_BuildingsNCD,SetRate:MP_BuildingsNCDCalc,
0,0,
1,-5,
5 or more,-25,

Answer:MP_ClaimsYN,SetRate:MP_ClaimsYNBuildingCalc,
Yes,25,
No,0,
```

Contents cover and bedroom-band rate:

```csv
SetCover:MP_ContentsSICalc,,
[MP_ContentsSI],,

Answer:RatesVersion,Answer:MP_TotalBedrooms,SetRate:MP_ContentsSICalc
0,1,0.15
0,2,0.175
0,3,0.2
0,4 or more,0.25
```

Legal expenses, IPT, and commission:

```csv
Answer:LegalExpensesYN,SetFee:LegalExpenses,
Yes,39.99,
No,0,

SetRate:IPT,,
12,,

Answer:RatesVersion,SetRate:CommissionFromInsurer_12280,
0,20,
1,25,
```

#### Correct vs Unsafe Target Construction

| Need | Supported by Evidence | Unsafe Inference |
| --- | --- | --- |
| Rate buildings SI | Use `SetCover:MP_BuildingsSICalc` and `SetRate:MP_BuildingsSICalc`. | Invent `MP_BuildingsPremium` from the display label. |
| Rate contents SI | Use `SetCover:MP_ContentsSICalc` and `SetRate:MP_ContentsSICalc`. | Invent `MP_ContentsPremium`. |
| Apply alarm discount | Use `SetRate:MP_AlarmTypeBuildingCalc` and `SetRate:MP_AlarmTypeContentsCalc`. | Invent one generic `MP_AlarmDiscount` target. |
| Apply commission | Use generated targets shown in the runtime CSV, such as `CommissionFromInsurer_12278`, `CommissionFromInsurer_12279`, and `CommissionFromInsurer_12280`. | Use display total `CommissionFromInsurer` as though it were always the rating-file target. |
| Select contents rating basis | Use `Answer:MP_TotalBedrooms`. | Substitute `MP_Bedrooms` because the label mentions bedrooms. |

The key lesson is that the correct runtime file uses actual configured target IDs such as `MP_BuildingsSICalc`, `MP_ContentsSICalc`, `MP_BuildingsNCDCalc`, `MP_AlarmTypeBuildingCalc`, and `CommissionFromInsurer_12278`. A generated file that creates new targets such as `MP_BuildingsPremium`, `MP_ContentsPremium`, or `MP_BuildingsAlarmDiscount` is not reliable unless those targets already exist in the question set or Matrix configuration.

## EXAMPLES:permissions-matrix

### User-Level Permissions Example

The uploaded permissions screenshot provides an example permission matrix for the user levels `Guests`, `Users`, `Power Users`, `Underwriters`, and `Administrators`. Treat this as approved example evidence for user-level capability boundaries. Individual products may still add workflow controls, referral authority levels, access settings, or sharing settings on top of these broad user levels.

| Permission | Guests | Users | Power Users | Underwriters | Administrators |
| --- | --- | --- | --- | --- | --- |
| View cases tab / search cases tab | Yes | Yes | Yes | Yes | Yes |
| Use diary tool | Yes | Yes | Yes | Yes | Yes |
| View agents and clients | No | Yes | Yes | Yes | Yes |
| Enter inside individual policies | No | Yes | Yes | Yes | Yes |
| View and change calculations on the Matrix screen | No | Yes | Yes | Yes | Yes |
| Create reports | No | No | No | No | Yes |
| Edit and copy reports | No | No | No | Yes | Yes |
| View reports and export data | No | No | Yes | Yes | Yes |
| Access Admin area where products and automation are configured | No | No | No | No | Yes |
| Remove referrals | No | Yes | Yes | Yes | Yes |
| Set cases on cover when premium is paid or payment is by invoice and status is Pending/Invited | No | Yes | Yes | Yes | Yes |
| Set cases on cover whenever status allows, regardless of payment, and status is Pending/Invited | No | Yes | Yes | Yes | Yes |
| Set cases on cover regardless of current status | No | No | No | Yes | Yes |
| Switch cases between agencies | No | No | No | Yes | Yes |
| Use case status drop-down to switch to any status | No | No | No | Yes | Yes |
| Delete cases, case records, agents, or clients | No | No | No | Yes | Yes |
| Delete case notes when creator or older than 1 hour | No | No | No | Yes | Yes |
| Delete case documents when creator or older than 24 hours | No | No | No | No | Yes |
| Add or delete Useful Documents | No | No | No | Yes | Yes |
| Access Digit | No | No | Yes | Yes | Yes |

Permission caveats:

| Caveat | Meaning |
| --- | --- |
| Referral removal also depends on referral authority. | The screenshot notes that removing referrals is also controlled by the referral authority set on each user. |
| Report visibility can be narrower than user level. | The screenshot notes that Administrators see all reports, while other users can see only reports they have been given access to. |
| On-cover permissions have multiple tiers. | Some users can set cases on cover only when status/payment conditions are met; Underwriters and Administrators can set cases on cover regardless of current status. |
| Admin area is Administrator-only in the screenshot. | Product and automation configuration should therefore be treated as Administrator-level in this example unless a product-specific source says otherwise. |

## Source Register

| Source | URL | Used For |
| --- | --- | --- |
| Approved question-set build feedback, 2026-08-04 | User clarification in conversation | Manual dropdowns must begin with `- Select -`; required manual dropdowns need an `answer = - Select -` validation with warning `Please complete question`; add-ons normally appear on their own page after main risk/MultiPage questions and before Claims, followed by Additional information. Promoted to `BUILD:Version 15 Question-Set Build Update`. |
| Approved reserved System ID registry, 2026-08-04 | User-supplied list in conversation | Authoritative internal list of System IDs that must not be used as question `formName` values. The supplied list includes `ClientName`, `CorrespondenceAddress`, and the previously recommended `ClientAddress`, superseding the earlier canonical/replacement guidance for new builds and creating open questions about approved client-name and client-address FormNames. The operational registry is maintained in `BUILD:Reserved System IDs`. |
| Approved user notes, 2026-06-29 gap pass | User clarification in conversation | Treat conversation notes as approved source material for this draft cycle; final product-spec template is not ready and may not be available before the grounding document is needed; SchemeServe can auto pro-rata MTAs when product settings enable it and this is common practice; workflow skeletons are acceptable for now; draft owner is Jess. |
| User feedback, 2026-06-25 | Prior conversation feedback retained from the fourth draft | Internal/expert guidance on platform overview, operational areas, terminology, entity relationships, product architecture, product-spec-first build practice, System ID conventions, Risk Group timing, MultiPage conventions, workflow coverage, statuses, permissions, referral authority levels, Rules & Referrals terminology, rating-file build conventions, lookup naming, and month-end close behaviour. |
| User feedback, 2026-06-26 | Sixth-draft conversation feedback | Platform overview should include policy administration as well as product management; rating files usually exist for First Premium, MTA/Adjustment, and Renewal; MTA policy fee may be cheaper; Renewal rating may include an increase; rules can generate email templates and documentation; rating action and suffix definitions should be explicit; build elements and policy administration sections should be grouped separately. |
| User feedback and runtime rating comparison, 2026-06-29 | Comparison between an AI-generated landlord rating CSV and a correct Aviva runtime CSV supplied by the user | Rating-file build accuracy: use actual runtime System IDs, preserve vertical block structure, set version fields from the correct date field, use whole-number rate conventions where shown, include commission/IPT/fees/add-ons, and do not invent Matrix calculation targets from specification labels. |
| Landlords product specification workbook | `01-Landlords-Insurance-MP-1-.xlsx` uploaded by user | Product-specific example of pages, questions, Multipage property questions, lookup values, risk groups, commissions, policy fees, building rates, contents rates, NCD, alarm discount, claims load, legal expenses, and BDX fields. |
| Demo Property Owners question-set JSON | `01-property-owners-questionset-2026-06-29-135539-0100.json` uploaded by user | Example question-set export showing pages, page/show flags, `formName` IDs, control types, triggers, validations, MultiPage charges/modifiers, risk groups, add-on flags, and pro-rata configuration fields. |
| Correct Landlord Aviva First Premium runtime CSV | `02-Landlord-Scheme-First-Premium-Main-Aviva-Runtime.csv` uploaded by user | Product-specific correct rating-file implementation showing block-based CSV structure, exact calculation-row targets, versioning formula, base rates, add-ons, NCD rates, alarm rates, claims loads, commission IDs, policy fee, legal expenses, and IPT. |
| Landlord Product New Business / First Premium rating CSV | `01-Landlord-Scheme-NP.csv` uploaded by user on 2026-07-20 | Concrete runtime rating-file blocks for document/rates versioning, buildings and contents rating, fixed fees, NCD, alarm discounts, claims loads, policy fee, legal expenses, IPT, and generated commission target IDs. |
| Landlord question-set JSON | `02-landlord-scheme-questionset-2026-07-20-145050-0100.json` uploaded by user on 2026-07-20 | Concrete question-set export evidence for page flags, MultiPage structure, child question IDs, row charges, modifiers, triggers, validators, hidden calculation fields, totals, and risk groups. |
| Matrix screenshot example | `02-image-39-.png` uploaded by user | Example Matrix view showing Buildings, Contents, and Landlords Legal Expenses sections, insurer selection, calculation rows, totals, commission rows, and default/zero rating fields. |
| Rules list screenshot example | `03-image-40-.png` uploaded by user | Example Rules & Referrals list showing MultiPage endorsement rule examples, referral rules with authority level 10, declarations, claims conditions, and multiple IF/THEN patterns. |
| Rule editor screenshot example | `04-image-41-.png` uploaded by user | Example rule editor view showing dropdown-based IF condition construction using `Get Multipage Child (by name)` and THEN actions using `Include Endorsement`. |
| User-supplied endorsement HTML example | User message on 2026-07-20 | Example endorsement body structure using an HTML table, formatted title, introductory condition text, and bullet-list requirements for an unoccupied-property endorsement. |
| Permissions screenshot example | `01-image-42-.png` uploaded by user | Example user-level permissions matrix for Guests, Users, Power Users, Underwriters, and Administrators, including case access, Matrix access, reports, referrals, on-cover permissions, status switching, deletion permissions, useful documents, and Digit access. |
| Rules standardisation URL | https://schemeserve.helpjuice.com/standardisation/rules-standardisations?from_search=232688754&swifty_search_highlight=rule+stand | User supplied this as the Rules standardisation source, but the article content was not readable in this environment. Needs accessible export, paste, or screenshot set before it can be used as detailed source evidence. |
| Rough product specification template | Previously referenced fourth-draft source, not present in the current uploaded files | Provisional template structure for product specification tabs and build inputs; known typo noted in prior draft and final template pending. |
| SchemeServe Grounding Document Specification | `agent_files/docs/schemeserve-grounding.md` | Structure, quality bar, and required sections only; not used as product evidence. |
| What's a scheme? | https://schemeserve.helpjuice.com/en_EN/faqs/whatisascheme | Current public Help Centre terminology for a configurable insurance product with underwriting rules, rating logic, documents, workflows, and distribution setup. |
| How to Build a Scheme | https://schemeserve.helpjuice.com/en_EN/building-guide/how-to-build-a-scheme | Seven-step product build order, testing, visibility/go-live behaviour; article title uses SchemeServe's Help Centre wording. |
| Scheme Settings | https://schemeserve.helpjuice.com/en_EN/building-guide/scheme-settings | Product/settings categories and purposes; article title uses SchemeServe's Help Centre wording. |
| Question Set | https://schemeserve.helpjuice.com/en_EN/question-set-editor | Question types, MultiPage, validations, triggers, calculation questions, row charges. |
| Rating File | https://schemeserve.helpjuice.com/en_EN/building-guide/rating-file-guide | Rating files, CSV upload, actions, suffixes, formulas, best practices, MTA/renewal/cancellation examples. |
| Lookup Files | https://schemeserve.helpjuice.com/building-guide/lookupfiles?from_search=225722913 | Lookup files used in question sets, question triggers, rules, and rating files. |
| MTAs & Renewals | https://schemeserve.helpjuice.com/building-guide/mtas-renewals | MTA/RNL build guidance for question sets, rating files, endorsements, Rules & Referrals, documents, record-specific rules, and BDX sequencing. |
| Underwriter Renewal | https://schemeserve.helpjuice.com/im-an-underwriter/underwriterrenewals | Manual renewal workflow guidance, renewals due report, broker renewal access caveat, review/document checks, batch renewal note. |
| Mid-Term Adjustments | https://schemeserve.helpjuice.com/en_EN/im-an-underwriter/mid-term-adjustments-uw | MTA workflow guidance, product settings for who/when adjustments are allowed, pro-rata setting, MTA/TERM/RNL matrix concepts. |
| Users & Permission Levels | https://schemeserve.helpjuice.com/users | User creation/access, user levels, referral authority levels, referral clearance example. |
| Cancellations | https://schemeserve.helpjuice.com/im-an-underwriter/cancellations | Cancellation preconditions, steps, permissions, cancellation outputs, refund/rule behaviour. |
| Rules & Referrals | https://schemeserve.helpjuice.com/en_EN/building-guide/rules-referrals | Rule Builder flow, rule run order, condition/action families, referral authority, record-type rule patterns, MTA full-term cover rule guidance, agent groups, MP/table row handling, status-sensitive rules. |
| Endorsements | https://schemeserve.helpjuice.com/Endorsements | Endorsement creation, identifiers, HTML formatting, document system IDs. |
| Reports | https://schemeserve.helpjuice.com/en_EN/building-guide/reports | Reports screen, standard/bespoke reports, report-building steps, report-type guidance. |
| Digit Reports | https://schemeserve.helpjuice.com/en_EN/digit/digt-reports | Digit reports, date basis, exports, month-end guidance, reconciliation/reporting controls. |
| Audit Log | https://schemeserve.helpjuice.com/en_EN/audit-log | Audit log columns, event types, policy activity logs, traceability. |
| Policy Statuses | https://schemeserve.helpjuice.com/im-an-underwriter/policy-statuses | Record/policy statuses, status meanings, status rules, common mistakes, and best-practice summary. |
| What are Custom claims? | https://schemeserve.helpjuice.com/en_EN/faqs/what-are-custom-claims | Custom claims module and reportable claim fields. |
| SchemeServe public site | https://www.schemeserve.com/ | Broad platform positioning only. |
| Developers | https://www.schemeserve.com/developers/ | Broad public developer/API positioning, including public API specification and user-account-based API access language; not used for endpoint-level API details. |
| Ratings & underwriting public page | https://www.schemeserve.com/features/ratings-and-underwriting/ | Broad platform positioning for ratings/underwriting only. |
| Custom design & API integrations public page | https://www.schemeserve.com/features/custom-integrations/ | Broad note that API Builder/integrations exist; detailed API grounding not included. |


---

# EXAMPLES:formula-language

## Formula Language

Formulas automate calculations, validations, lookups, versioning and calculated values throughout SchemeServe. The same formula language is used across Rating, Rules, Documents and Reports, although available functions vary by context.

### Referencing fields

```
[MP_BuildingSI_Cover]
[StartDate_DateValue]
[Premium_Total]
```

In a document body, wrap the complete printable expression in `##...##`, for example `##[MP_BuildingSI_Cover].ToString("C2")##`. See `EXAMPLES:Version 22 Document Template Evidence` for the current document-specific pattern.

### Text vs Numbers

Text values must be quoted.

```
"Yes"
"NACOSS approved"
```

Numbers must not.

```
25
0.15
1000
```

### Order of Operations

```
([BuildingsPremium]+[ContentsPremium])*[CommissionRate]
```

### IF Statements

```
IF([ClaimsYN_Value]="Yes",25,0)
```

### Division Guards

```
IF([SumInsured]=0,0,[Premium]/[SumInsured])
```

### Version Selection

```
IF([StartDate_DateValue]<#2026-11-01#,'0','1')
```

### Index Linking

```
FLOOR(
 [MP_BuildingSI_Cover] *
 (([MP_BuildingsIndexLinking]/100)+1)
)
```

### Current Date

```
##[Now].ToString("yyyy-MM-dd")##
```

### Table References

```
[Property_SumInsured_Row#0_Cover]
```

Always validate formulas using the Formula Tester before publishing.

---

# EXAMPLES:rating-engine-architecture

Typical execution order:

Question Set

↓

Validation

↓

Lookup Files

↓

Intermediate Formula Fields

↓

Base Rates

↓

Discounts

↓

Loadings

↓

Fees

↓

Taxes

↓

Commission

↓

Premium

---

# EXAMPLES:new-business-rating

Typical New Business rating:

- Set DocumentVersion
- Set RatesVersion
- Copy cover values into calculation rows
- Apply base rates
- Apply discounts
- Apply loadings
- Apply fees
- Apply IPT
- Apply commission

---

# EXAMPLES:mta-rating

Typical Mid-Term Adjustment rating:

- Preserve existing policy values
- Preserve original rating version
- Recalculate only affected covers
- Produce adjustment premiums
- Reuse lookup tables and formulas

---

# EXAMPLES:renewal-rating

Typical Renewal rating:

- Update renewal dates
- Apply index linking
- Refresh sums insured
- Select rating version
- Re-rate premium
- Recalculate fees, IPT and commission

---

# EXAMPLES:common-rating-patterns

Minimum Premium

```
MAX(CalculatedPremium,MinimumPremium)
```

Maximum Premium

```
MIN(CalculatedPremium,MaximumPremium)
```

Loading

```
Premium*1.25
```

Discount

```
Premium*0.90
```

Commission

```
Premium*CommissionRate
```

Policy Fee

```
Premium+PolicyFee
```

---

# EXAMPLES:ai-build-principles

Recommended build order:

1. Product Specification
2. Question Set
3. Lookup Files
4. Hidden Calculation Fields
5. Rating File
6. Rules & Referrals
7. Documents
8. Reports
9. Permissions
10. Validation
11. Runtime Testing

Principles:

- Never invent System IDs.
- Reuse configured runtime targets.
- Preserve generated commission IDs.
- Prefer uploaded evidence over inferred naming.
- Preserve endorsement wording unless an approved source changes it.

---

# EXAMPLES:end-to-end-flow

Product Specification

↓

Question Set

↓

Runtime System IDs

↓

Rating CSV

↓

Rules

↓

Documents

↓

Testing

↓

Production


# EXAMPLES:policy-schedule-html

## Policy Schedule Example

This section documents a real New Business Policy Schedule. It demonstrates built-in variables (e.g. `[PolicyReference]`, `[Agent.Name]`), runtime variables using `##[]##`, embedded CSS, `.ToString("C2")` currency formatting, MultiPage generation using `[GroupBy Field="MP"]`, `MP_RowNumber`, and `[Underwriting.Memorandum.MP]` for property-specific endorsements. It also records that this example mixes static wording (cover limits/excesses) with dynamic values and should not be interpreted as all values being rating-driven.

Version 22 supersedes the construction details of this short summary. Current document authoring must use type-appropriate suffixes, put GroupBy markers outside and around the complete repeatable HTML block, use one nested lifecycle-title expression where required, and avoid duplicating the title in the top-right header. See `EXAMPLES:Version 22 Document Template Evidence`.

# EXAMPLES:cancellation-behaviour

## Cancellation Behaviour

SchemeServe does not use a dedicated cancellation rating CSV. Cancellations are processed through the interface. Where automatic pro-rata is enabled in product settings, SchemeServe calculates the refund automatically. Any bespoke refund logic (for example full refund within 24 hours or refund less policy fee within 14 days) is implemented using Rules & Referrals rather than rating.

# EXAMPLES:rating-versioning

## Rating Versioning

RatesVersion is normally populated by a formula (often based on StartDate) and each rating table contains rows for the applicable version. Products with multiple insurers use separate rating CSVs for each insurer rather than a combined multi-insurer file.


---

# EDITORIAL GOVERNANCE (2026-07-20)

## Purpose of this document

This document is the **Examples & Evidence Pack** for the SchemeServe AI Grounding set.

It is intended to work alongside:

- SchemeServe Core Grounding
- SchemeServe Build & Configuration Standards

This document **does not own platform guidance or build guidance**. Its sole purpose is to provide **real evidence** that supports those documents.

## Evidence Rule

Every section should answer one question:

**"What evidence proves this?"**

Where possible each section should contain:

- Source
- Evidence
- Grounding lesson

## Inclusion Rule

Include:

- Real customer artefacts
- Runtime CSVs
- Question-set exports
- HTML document examples
- Screenshots
- Reports
- APIs
- User-confirmed platform behaviour

Do not include:

- Theory
- Assumptions
- Generic best practice
- Explanations already owned by the Core or Build documents

## Maintenance Process

This document is maintained iteratively.

1. Capture a new SchemeServe artefact.
2. Identify the new evidence it provides.
3. Integrate it into the appropriate section.
4. Remove duplication.
5. Repeat until every statement in the Core and Build documents is backed by evidence.



---

# Part X – Reference Implementations

## Reference Implementation 1 – Property Owners Question Set

### Status

- ✅ Imports successfully
- ✅ Saves successfully
- ✅ Runtime tested
- ✅ Approved as AI grounding reference

### Purpose

This Question Set is the baseline reference implementation for AI-generated SchemeServe Question Sets. Future Question Sets should follow this structure unless a specification requires a different approach.

### Design Principles Demonstrated

| Principle | Demonstrated |
|-----------|--------------|
| Canonical Form Names | ✅ |
| MultiPage Properties | ✅ |
| Property-level Cover | ✅ |
| Conditional Triggers | ✅ |
| Hidden Questions | ✅ |
| FP/MTA/Renewal Defaults | ✅ |
| Saveable JSON | ✅ |
| Reserved System ID Avoidance | ✅ |

### Reference Architecture

```text
Policy
├── Client Details
├── Property Details / Main Risks (MultiPage)
│   ├── Property Address
│   ├── Buildings Cover
│   │   └── BuildingsSI
│   ├── Contents Cover
│   │   └── ContentsSI
│   └── Loss Of Rent
│       └── LossOfRentSI
├── Add-ons
├── Claims
├── Additional Information
├── Risk Group Configuration
└── Hidden Questions
```

### Lessons Learned

- Use approved canonical business names such as `PropertyAddress`.
- Do not use any ID in `BUILD:Reserved System IDs`; the 4 August 2026 registry reserves `ClientName`, `CorrespondenceAddress`, and `ClientAddress`.
- Start each manually configured dropdown with `- Select -`; required manual dropdowns must show `Please complete question` when that prompt remains selected.
- Put Add-ons after the main risk/MultiPage pages and before Claims in the typical customer-facing journey.
- Property-level cover belongs inside the Property MultiPage.
- Policy-level repeatable Claims should normally use a top-level Table. The working Property Owners Claims Table sits outside the Property MultiPage; do not nest a Table inside MultiPage.
- Import validation is not equivalent to Save validation.
- Treat the Save API response as the authoritative validator.

### AI Grounding Rules Derived

1. Reuse canonical FormNames only after checking them against the current reserved-ID registry.
2. Avoid reserved System IDs.
3. Prefer validated exports over inferred structures.
4. Use MultiPage for repeated insured risks.
5. Use Tables for claims.
6. Enable FP, MTA and Renewal unless specified otherwise.
7. Apply the manual-dropdown prompt and validation standard.
8. Use the typical Client details → main risks/MultiPage → Add-ons → Claims → Additional information page order unless approved evidence requires otherwise.

## Complete Reference JSON

**Validation status:** Confirmed by the user as the latest validated Property Owners Question Set on 28 July 2026.

**Source artefact:** `ai-property-owners-test-questionset-2026-07-28-160826+0100.json`

The complete JSON is embedded below without comments as historical evidence. Its manually configured dropdowns and page order pre-date the Version 15 corrections: do not copy those aspects into a new question set. Any future replacement must apply `BUILD:Version 15 Question-Set Build Update`, import successfully, save successfully, and be runtime tested before it supersedes this reference.

```json
{"pageTriggers":[],"questionPages":[{"questions":[{"cancellationCalculation":"ProRata","controlType":"Text","formName":"ProposerName","group":"Standard","helpText":"Legal name of the insured","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Proposer name","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"DropDown","formName":"ProposerType","group":"Standard","options":[{"key":"Individual","value":"Individual"},{"key":"Partnership","value":"Partnership"},{"key":"Limited company","value":"Limited company"},{"key":"Charity","value":"Charity"},{"key":"Trust","value":"Trust"},{"key":"Other","value":"Other"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Proposer type","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Text","formName":"CompanyRegistrationNumber","group":"Standard","helpText":"Required for limited companies","options":[],"required":false,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Company registration number","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Client.Address","formName":"Address","group":"Standard","helpText":"May differ from the insured property address","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Correspondence address","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Text","formName":"ContactName","group":"Standard","helpText":"Main contact for policy documentation","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Contact name","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Client.Email","formName":"ContactEmail","group":"Standard","helpText":"Used for policy correspondence","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Contact email","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Client.Phone","formName":"ContactTelephone","group":"Standard","helpText":"Used for underwriting queries","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Contact telephone","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Proposer Details","questionPageId":"Page1","stubTitle":"Proposer Details","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[{"rules":[{"testQuestionName":"ProposerType","warningText":null,"testValue":"Limited company","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"CompanyRegistrationNumber"}],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"InceptionDate","formName":"StartDate","group":"Standard","helpText":"Used for the quote, policy period, documents and applicable rates","options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Required policy start date","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"DropDown","formName":"PolicyTerm","group":"Standard","helpText":"12 months is the standard term","options":[{"key":"12 months","value":"12 months"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Policy term","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"PreviousInsuranceIssuesYN","group":"Standard","helpText":"A Yes answer should be referred to an underwriter","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Has cover previously been declined, cancelled, voided, or had special terms imposed?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"FinancialOrCriminalHistoryYN","group":"Standard","helpText":"A Yes answer should be referred to an underwriter","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Has the proposer, director, partner, or trustee had any criminal convictions, insolvency, bankruptcy, CCJ, or IVA?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"FraudOrNonDisclosureCancellationYN","group":"Standard","helpText":"A Yes answer should be declined","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Has the proposer ever had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"InsurableInterestYN","group":"Standard","helpText":"A No answer should be declined","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Are all properties owned by the proposer or held under a legally recognised insurable interest?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Policy Details","questionPageId":"Page2","stubTitle":"Policy Details","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"PropertyOwnersLiabilityYN","group":"Standard","helpText":"Standard limit £5,000,000","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Property owners liability required?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"EmployersLiabilityYN","group":"Standard","helpText":"Only available where the insured has employees","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Employers liability required?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"TerrorismCoverYN","group":"Standard","helpText":"Refer if selected unless a pre-agreed facility exists","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Terrorism cover required?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"LegalExpensesYN","group":"Standard","helpText":"Flat add-on premium","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Legal expenses cover required?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Policy-wide Additional Covers","questionPageId":"Page3","stubTitle":"Additional Covers","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"MultiPage","formName":"MP","group":"Standard","helpText":"Add each property separately. Cover selections and sums insured apply to the individual property row.","linkText":"Add another property","maxPageLimit":25,"options":[],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Property details","uploadTypes":"","charges":[{"coverSourceColumnName":"setInRatingFile","rateOrFixedAmount":"Rate","defaultValue":0,"cancellationAction":"ProRata","riskGroup":"Buildings","name":"Buildings premium","formName":"BuildingsPremiumCalc","id":"3cb89612-736a-4ed5-b3e9-8c58a924107a"},{"coverSourceColumnName":"setInRatingFile","rateOrFixedAmount":"Rate","defaultValue":0,"cancellationAction":"ProRata","riskGroup":"Contents","name":"Contents premium","formName":"ContentsPremiumCalc","id":"68ce706c-eb41-487d-a2bb-97c6fbb814ce"},{"coverSourceColumnName":"setInRatingFile","rateOrFixedAmount":"Rate","defaultValue":0,"cancellationAction":"ProRata","riskGroup":"Loss of Rent","name":"Loss of rent premium","formName":"LossOfRentPremiumCalc","id":"e80d43a6-c31a-47af-b1fb-07911d50c16d"},{"coverSourceColumnName":"setInRatingFile","rateOrFixedAmount":"Rate","defaultValue":0,"cancellationAction":"ProRata","riskGroup":"Buildings","name":"Accidental damage premium","formName":"AccidentalDamageCalc","id":"195a2946-a180-4148-bf18-d610eb16b50e"}],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[{"key":true,"formName":"PropertyAddress","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Address","defaultTime":"00:00:00","options":[],"text":"Property address","helpText":"Full risk address","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"PropertyPostcode","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Text","defaultTime":"00:00:00","options":[],"text":"Property postcode","helpText":"Used for territory and flood or subsidence checks","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"PropertyType","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"House","value":"House"},{"key":"Flat","value":"Flat"},{"key":"Block of flats","value":"Block of flats"},{"key":"Mixed use","value":"Mixed use"},{"key":"Shop with flat","value":"Shop with flat"},{"key":"Office","value":"Office"},{"key":"Warehouse","value":"Warehouse"},{"key":"Other","value":"Other"}],"text":"Property type","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"OccupancyType","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"Owner occupied","value":"Owner occupied"},{"key":"Let residential","value":"Let residential"},{"key":"Let commercial","value":"Let commercial"},{"key":"Mixed occupancy","value":"Mixed occupancy"},{"key":"HMO","value":"HMO"},{"key":"Unoccupied","value":"Unoccupied"},{"key":"Other","value":"Other"}],"text":"Occupancy type","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"TenantType","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"Professional","value":"Professional"},{"key":"Student","value":"Student"},{"key":"DSS/housing benefit","value":"DSS/housing benefit"},{"key":"Asylum seeker/refugee","value":"Asylum seeker/refugee"},{"key":"Commercial tenant","value":"Commercial tenant"},{"key":"Family member","value":"Family member"},{"key":"Vacant","value":"Vacant"},{"key":"Other","value":"Other"}],"text":"Tenant type","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"YearBuilt","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Number","defaultTime":"00:00:00","options":[],"text":"Year built","helpText":"Used to identify older properties requiring review","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"ConstructionType","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"Standard brick/stone/concrete with slate/tile roof","value":"Standard brick/stone/concrete with slate/tile roof"},{"key":"Timber frame","value":"Timber frame"},{"key":"Flat roof","value":"Flat roof"},{"key":"Non-standard","value":"Non-standard"},{"key":"Other","value":"Other"}],"text":"Construction type","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"FlatRoofPercentage","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Number","defaultTime":"00:00:00","options":[],"text":"Percentage of flat roof","helpText":"Refer above 50%; decline above 75% unless agreed","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"ListedStatus","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"Not listed","value":"Not listed"},{"key":"Grade II","value":"Grade II"},{"key":"Grade II*","value":"Grade II*"},{"key":"Grade I","value":"Grade I"}],"text":"Listed building status","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"Storeys","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Number","defaultTime":"00:00:00","options":[],"text":"Number of storeys","helpText":"Refer above 5 storeys","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"NumberOfUnits","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Number","defaultTime":"00:00:00","options":[],"text":"Number of units","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"GoodStateOfRepairYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is the property in a good state of repair?","helpText":"A No answer should be referred","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"BuildingWorksYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is the property undergoing building works?","helpText":"A Yes answer displays further questions","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"BuildingWorksDescription","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"TextArea","defaultTime":"00:00:00","options":[],"text":"Description of building works","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"BuildingWorksContractValue","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Money","defaultTime":"00:00:00","options":[],"text":"Contract value of works","helpText":"Refer above £25,000; decline above £100,000 unless agreed","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"UnoccupiedYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is the property unoccupied?","helpText":"A Yes answer displays unoccupancy questions and applies an endorsement","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"UnoccupiedDays","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Number","defaultTime":"00:00:00","options":[],"text":"If unoccupied, how many consecutive days has it been or will it be unoccupied?","helpText":"Refer above 30 days; decline above 180 days unless agreed","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"UnoccupiedInspection7DaysYN","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is the property inspected at least every 7 days while unoccupied?","helpText":"A No answer should be referred","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"UnoccupiedServicesIsolatedYN","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Are all services isolated while unoccupied except those needed for alarms or heating?","helpText":"A No answer should be referred","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"BuildingsCoverYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Do you require buildings cover for this property?","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"BuildingsSI","required":false,"resetIfHidden":true,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Money","defaultTime":"00:00:00","options":[],"text":"Buildings sum insured","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"BuildingsAccidentalDamageYN","required":false,"resetIfHidden":true,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Do you require accidental damage cover for the buildings?","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"ContentsCoverYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Do you require contents cover for this property?","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"ContentsSI","required":false,"resetIfHidden":true,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Money","defaultTime":"00:00:00","options":[],"text":"Contents sum insured","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"ContentsAccidentalDamageYN","required":false,"resetIfHidden":true,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Do you require accidental damage cover for the contents?","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"LossOfRentCoverYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Do you require loss of rent cover for this property?","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"LossOfRentSI","required":false,"resetIfHidden":true,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Money","defaultTime":"00:00:00","options":[],"text":"Loss of rent sum insured","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"ProfessionalValuationYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is the declared rebuild value based on a professional valuation completed within the last 5 years?","helpText":"Refer if No and buildings sum insured exceeds £1,000,000","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"BurglarAlarmYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Is there a burglar alarm?","helpText":"Used to determine alarm details and any discount","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"AlarmType","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"DropDown","defaultTime":"00:00:00","options":[{"key":"Bells only","value":"Bells only"},{"key":"Monitored","value":"Monitored"},{"key":"Police response","value":"Police response"},{"key":"Not applicable","value":"Not applicable"}],"text":"Alarm type","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"helpText":"","infoText":"","group":"Standard"},{"formName":"MinimumSecurityYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Are minimum security protections in place?","helpText":"A No answer should be referred and may apply an endorsement","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"FloodHistoryYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Has there been any history of flood at the premises or within 250 metres?","helpText":"A Yes answer should be referred","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"SubsidenceHistoryYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Has there been any history of subsidence, landslip, or heave?","helpText":"A Yes answer should be referred","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"PropertyClaimsYN","required":true,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"Radio","defaultTime":"00:00:00","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"text":"Have there been any claims or losses at this property in the last 5 years?","helpText":"A Yes answer displays property claims details","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"},{"formName":"PropertyClaims","required":false,"resetIfHidden":false,"sum":false,"excludeValueFromMatrixPageRow":true,"controlType":"TextArea","defaultTime":"00:00:00","options":[],"text":"Property claims details","helpText":"Provide the date, type, amount paid or outstanding, status, description and remedial action for each claim at this property.","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"cancellationCalculation":"ProRata","uploadTypes":"","reOrdered":false,"hasHiddenTrigger":false,"infoText":"","group":"Standard"}]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Property Schedule","questionPageId":"Page4","stubTitle":"Property Schedule","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[{"rules":[{"testQuestionName":"MP_BuildingWorksYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_BuildingWorksDescription"},{"rules":[{"testQuestionName":"MP_BuildingWorksYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_BuildingWorksContractValue"},{"rules":[{"testQuestionName":"MP_UnoccupiedYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_UnoccupiedDays"},{"rules":[{"testQuestionName":"MP_UnoccupiedYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_UnoccupiedInspection7DaysYN"},{"rules":[{"testQuestionName":"MP_UnoccupiedYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_UnoccupiedServicesIsolatedYN"},{"rules":[{"testQuestionName":"MP_BuildingsCoverYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_BuildingsSI"},{"rules":[{"testQuestionName":"MP_BuildingsCoverYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_BuildingsAccidentalDamageYN"},{"rules":[{"testQuestionName":"MP_ContentsCoverYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_ContentsSI"},{"rules":[{"testQuestionName":"MP_ContentsCoverYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_ContentsAccidentalDamageYN"},{"rules":[{"testQuestionName":"MP_LossOfRentCoverYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_LossOfRentSI"},{"rules":[{"testQuestionName":"MP_BurglarAlarmYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_AlarmType"},{"rules":[{"testQuestionName":"MP_PropertyClaimsYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"MP_PropertyClaims"}],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"ClaimsHistoryYN","group":"Standard","helpText":"A Yes answer displays the claims table","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Has the proposer had any property, liability, or tenant-related claims in the last 5 years?","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"TextArea","formName":"ClaimsDetails","group":"Standard","helpText":"Enter one claim per paragraph, including incident date, claim type, amount paid or outstanding, status, description and remedial action.","options":[],"required":false,"resetIfHidden":true,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Claims details","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Money","defaultValue":"0","formName":"TotalIncurredClaims","group":"Standard","helpText":"Used for referral and claims loading","options":[],"required":false,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Total incurred claims in the last 5 years","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Number","defaultValue":"0","formName":"ClaimsCount","group":"Standard","helpText":"Used for referral and claims loading","options":[],"required":false,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Number of claims in the last 5 years","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Claims History","questionPageId":"Page5","stubTitle":"Claims History","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[{"rules":[{"testQuestionName":"ClaimsHistoryYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"ClaimsDetails"},{"rules":[{"testQuestionName":"ClaimsHistoryYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"TotalIncurredClaims"},{"rules":[{"testQuestionName":"ClaimsHistoryYN","warningText":null,"testValue":"Yes","testParameter":"","testParameterColumnIndex":1,"testType":"EQUAL","testValueType":"String","actionType":"DisplayTrigger"}],"action":"Show","targetQuestion":"ClaimsCount"}],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationHonestAnswersYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"The proposer has answered all questions honestly and to the best of their knowledge.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationGoodRepairYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"All properties are maintained in a good state of repair.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationStatutoryComplianceYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"All properties comply with statutory obligations, including gas, electrical, fire, and tenancy requirements where applicable.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationNoHazardousUseYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"No property is used for excluded or hazardous activities unless disclosed.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationAdequateSumsInsuredYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"The sums insured are adequate and represent the proposer’s responsibility.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Radio","formName":"DeclarationTermsAcceptedYN","group":"Standard","helpText":"A No answer should be referred","options":[{"key":"Yes","value":"Yes"},{"key":"No","value":"No"}],"required":true,"resetIfHidden":false,"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"The proposer accepts that cover may be subject to endorsements, exclusions, excesses, and referral terms.","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"infoText":"","columns":[]}],"showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"pageTitle":"Assumptions and Declarations","questionPageId":"Page6","stubTitle":"Assumptions and Declarations","isPostQuote":false,"isCalculationPage":false,"isUnwritingPage":false,"questionTriggers":[],"validators":[]},{"questions":[{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"BasicPremiumTotal","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Basic Premium Total","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultRate":"5","formName":"PackageDiscount","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"- Discount","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"TotalPremiumNet","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Total Premium (Net)","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultRate":"0.0000","formName":"IPT","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"+ IPT","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultResult":"0","defaultValue":"0","formName":"PolicyFee","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"+ Policy Fee","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"TotalPremium","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Total Premium","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"CommissionFromInsurer","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Commission From Insurer","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"Commission","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"Total Commission","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]},{"cancellationCalculation":"ProRata","controlType":"Total","defaultValue":"0","formName":"DueFromBroker","group":"Calculation","options":[],"required":false,"resetIfHidden":false,"riskGroup":"Main","showOnFirstPremiumQuote":true,"showOnMtaQuote":true,"showOnRenewalQuote":true,"text":"(Due From Broker)","uploadTypes":"","charges":[],"modifiers":[],"fileLookup":null,"hasHiddenTrigger":false,"helpText":"","infoText":"","columns":[]}],"showOnFirstPremiumQuote":false,"showOnMtaQuote":false,"showOnRenewalQuote":false,"pageTitle":"Cover Details","questionPageId":"PageCalculation","stubTitle":"Cover Details","isPostQuote":false,"isCalculationPage":true,"isUnwritingPage":false,"questionTriggers":[],"validators":[]}],"riskGroups":[{"name":"Main","position":0,"colour":"#AAAAAA","defaultInsurer":4511,"reportName":"Main","isAddOn":false,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]},{"name":"Buildings","position":1,"colour":"#4234AB","defaultInsurer":4533,"reportName":"Buildings","isAddOn":false,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[{"text":"Auto Load","formName":"AutoLoad_Buildings","isRate":false,"isFee":true,"insurerValues":null,"cancellationCalculation":"ProRata","type":"Load","questionName":"AutoLoad_Buildings"}]},{"name":"Contents","position":2,"colour":"#3936AB","defaultInsurer":4533,"reportName":"Contents","isAddOn":false,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]},{"name":"Loss of Rent","position":3,"colour":"#9A7BEA","defaultInsurer":4533,"reportName":"Loss of Rent","isAddOn":false,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]},{"name":"Liability","position":4,"colour":"#8AA6B8","defaultInsurer":4533,"reportName":"Liability","isAddOn":false,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]},{"name":"Terrorism","position":5,"colour":"#C7B8F5","defaultInsurer":4533,"reportName":"Terrorism","isAddOn":true,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]},{"name":"Legal Expenses","position":6,"colour":"#A9DDD7","defaultInsurer":4533,"reportName":"Legal Expenses","isAddOn":true,"reportName_Active":false,"reportName_AsTotal":false,"modifiers":[]}]}
```

### Reference JSON Inventory

The validated artefact is a JSON object with these top-level properties: `pageTriggers`, `questionPages`, `riskGroups`. This inventory is descriptive only; the embedded JSON remains the authoritative example.

## Annotated Walkthrough

Document the purpose of:

- Metadata
- Pages
- Sections
- Questions
- MultiPages
- Triggers
- Hidden Questions
- Risk Groups
- Validation behaviour

Each update to the reference implementation should also update this walkthrough where appropriate.

## Future Reference Implementations

Over time this document should include additional validated examples for:

1. Rating Files
2. Rules
3. Documents
4. Reports
5. APIs
6. Digit Configuration

Each should contain:
- Complete working artefact
- Validation status
- Architecture
- Lessons learned
- Grounding rules derived

# EXAMPLES:property-owners-2026-08-04-reconciliation

## Property Owners Test-Artefact Reconciliation

### Evidence Register

| Uploaded Artefact | Machine-Checkable Finding | Evidence Status |
| --- | --- | --- |
| `ai-property-owners-test-questionset-2026-08-04-114541-0100.json` | Valid JSON; 46,217 bytes; SHA-256 `c0b5231261d11ff4de75f1836fe0cac3507030f281a48c23a7eb3eed78bb704e`. | Earlier export evidence. |
| `ai-property-owners-test-questionset-2026-08-04-121510-0100.json` | Byte-identical to the 11:45 file. | Duplicate copy; not independent evidence. |
| `ai-property-owners-test-questionset-2026-08-04-121510-0100-1-.json` | Byte-identical to the other two JSON files. | Duplicate copy; not independent evidence. |
| `Pasted-text-3-.txt` | Valid JSON with a different canonical hash and revised question-set structure. | New structural evidence; import, Save, and runtime status not separately supplied. |
| `image-76-.png` | SchemeServe editor screenshot for ProposerType validation. | Direct UI evidence; runtime outcome not shown. |

The three named `.json` uploads must be cited as one export with three copies. Repeated copies do not strengthen a claim.

### Earlier Export Summary

The byte-identical earlier export contains:

- seven pages and eight risk groups;
- 41 top-level question objects;
- a Property MultiPage whose 33 fields are stored in `columns`;
- 18 page-level question triggers;
- five manual top-level dropdowns without `- Select -` prompt options;
- Add-ons before the Property Schedule;
- separate top-level claim-detail, claim-value, and claim-count fields.

This export retains several pre-Version-15 patterns. It remains useful for comparing structural changes, but it is not evidence that those older patterns are preferred.

### Revised JSON Summary

The revised pasted JSON contains:

- seven pages and eight risk groups;
- 39 top-level question objects;
- 33 Property MultiPage child questions plus two Claims Table child questions;
- 74 top-level and child question definitions in total;
- five top-level validators;
- six top-level question triggers and ten MultiPage child triggers;
- four MultiPage row charges;
- a `TableControl` for Claims.

Its customer-facing sequence is:

```text
Proposer Details
Policy Details
Property Schedule
Add-ons
Claims History
Assumptions and Declarations
```

`Cover Details` is also present as a legacy calculation page and is not shown in the normal FP, MTA, or renewal question journey. It is historical evidence only; new question sets use Risk Groups instead.

### Before-and-After Evidence

| Area | Byte-Identical Earlier Export | Revised Pasted JSON |
| --- | --- | --- |
| Main-risk order | Add-ons before Property Schedule | Property Schedule before Add-ons |
| MultiPage collection property | `columns` | `children` |
| Trigger storage | page-level `questionTriggers` | question-level and child-level `triggers` |
| Top-level manual dropdown prompts | no `- Select -` option | `- Select -` first on all five |
| MultiPage manual dropdown prompts | no `- Select -` option | `- Select -` first on seven required dropdowns |
| Top-level dropdown validators | none | five prompt validators |
| MultiPage child validators | none | none |
| Claims capture | separate top-level details/value/count fields | conditional Claims `TableControl` with two children |
| Persistent object IDs | sparse in the older representation | UUIDs on questions/rules and numeric IDs on risk groups |

### Manual Dropdown Example

The revised ProposerType options begin:

```json
[
  { "label": "- Select -", "value": "- Select -" },
  { "label": "Individual", "value": "Individual" },
  { "label": "Partnership", "value": "Partnership" }
]
```

Its exported validator is represented as:

```json
{
  "testQuestionName": "ProposerType",
  "warningText": "Please complete question",
  "testValue": "- Select -",
  "testType": "EQUAL",
  "testValueType": "String",
  "actionType": "Validation"
}
```

The uploaded editor screenshot shows:

```text
Edit question - ProposerType
IF Not equal to - Select -
MESSAGE Please complete question
```

Historical evidence boundary: this earlier candidate paired UI `Not equal to` with JSON `EQUAL`. A later user-confirmed working new-editor export records `NOT_EQUAL` and supersedes this pattern for new JSON generation. Retain the earlier pair only as representation/version evidence.

### Manual Dropdown Inventory

Top-level dropdowns with `- Select -` and exported validators:

| FormName | Prompt Validator |
| --- | --- |
| `ProposerType` | `EQUAL - Select -` -> `Please complete question` |
| `PolicyTerm` | `EQUAL - Select -` -> `Please complete question` |
| `PropertyOwnersLiabilityLimit` | `EQUAL - Select -` -> `Please complete question` |
| `EmployersLiabilityBasis` | `EQUAL - Select -` -> `Please complete question` |
| `LegalExpensesCoverBasis` | `EQUAL - Select -` -> `Please complete question` |

Required Property MultiPage dropdowns with `- Select -` but no exported child validator:

| Child FormName | Substantive Options Summary |
| --- | --- |
| `PropertyCoverSelection` | Buildings only; Buildings and contents |
| `PropertyType` | House, Flat, Block of flats, Mixed use, and other property types |
| `OccupancyType` | Owner occupied, let, mixed, HMO, unoccupied, other |
| `TenantType` | Professional, student, housing-benefit, commercial, vacant, other |
| `ConstructionType` | Standard, timber frame, flat roof, non-standard, other |
| `ListedStatus` | Not listed, Grade II, Grade II*, Grade I |
| `AlarmType` | Bells only, Monitored, Police response |

The absence of child validators is a gap against the Version 15 build rule. It is not evidence that validation is unnecessary.

### Claims Table Example

The revised Claims page contains:

```text
ClaimsHistoryYN (Radio, required)
  when Yes -> show Claims

Claims (TableControl, maxPageLimit 10)
  ClaimsDetails (Text)
  TotalIncurredClaims (Money)
```

The Table has generated IDs and additional editor-state properties. Copying the UUIDs is unsafe. The two-column design is evidence for this Property Owners candidate only; a signed-off product may require claim date, type, status, paid/outstanding split, cause, or other fields.

### Property MultiPage Example

The revised MultiPage wrapper has FormName `MP`, 33 children, and four row charges:

| Charge FormName | Risk Group | Rating Source |
| --- | --- | --- |
| `BuildingsSICalc` | Buildings | `setInRatingFile`, Rate |
| `ContentsSICalc` | Contents | `setInRatingFile`, Rate |
| `LossOfRentSICalc` | Loss of Rent | `setInRatingFile`, Rate |
| `AccidentalDamageCalc` | Add-ons | `setInRatingFile`, Rate |

Representative child trigger:

```text
child FormName: ContentsSI
testQuestionName: MP_PropertyCoverSelection
condition: EQUAL Buildings and contents
targetQuestion: MP_ContentsSI
action: Show
```

This supports the distinction between an unprefixed child definition (`ContentsSI`) and its prefixed runtime reference (`MP_ContentsSI`).

### Risk-Group Example

The revised object includes these risk groups:

| Risk Group | Add-on Flag | Observed Default Insurer |
| --- | --- | --- |
| Main | false | 4511 |
| Buildings | false | 4533 |
| Contents | false | 4533 |
| Loss of Rent | false | 4533 |
| Liability | false | 4533 |
| Add-ons | true | 4533 |
| Terrorism | true | 4533 |
| Legal Expenses | true | 4533 |

The numeric values are evidence from one environment. They are not portable insurer assignments.

### Evidence-Derived Rules

1. Count the three byte-identical `.json` files as one evidence instance.
2. Use the revised page order as support for the Version 15 sequence, not as a universal page-naming template.
3. Keep UI validator language distinct from JSON validator fields when the representations differ.
4. Treat Claims Table structure as concrete example evidence, not a universal schema.
5. Preserve the target environment's exported `columns`/`children` and trigger-placement conventions.
6. Use `MP_` on runtime references while retaining unprefixed MultiPage child FormNames where the export shows that pattern.
7. Do not reuse UUIDs, numeric risk-group IDs, or insurer IDs without target-environment confirmation.

### Validation Gaps

The following evidence is still required before the revised JSON can replace the approved historical reference implementation:

- successful import confirmation;
- successful Save response;
- fresh post-Save export;
- runtime proof that the top-level prompt validations behave as intended;
- runtime proof or configuration evidence for required MultiPage child dropdowns;
- runtime testing of Claims Table add/edit/delete and downstream mappings;
- FP, MTA, and renewal journey checks;
- rating, Rules & Referrals, documents, reports, and BDX regression checks.

# EXAMPLES:tooltip-feedback-2026-08-04

## Broker-Facing Tooltip Feedback Evidence

### Screenshot Evidence

The uploaded `01-image-77-.png` is a 587 by 126 pixel crop of the broker-facing question journey. It shows a help icon beside the previous-insurance-issues question and the tooltip:

```text
A Yes answer should refer.
```

Approved feedback: tooltips are still showing referral reasons and similar content. This feedback establishes that internal underwriting outcomes must be removed from broker-facing help text.

### Source JSON Evidence

The revised Property Owners JSON in `Pasted-text-3-.txt` contains 17 non-empty `helpText` values. A case-insensitive content review identifies 15 that expose referral, decline, endorsement, or similar internal outcomes.

| FormName | Observed Help Text | Evidence Treatment |
| --- | --- | --- |
| `PreviousInsuranceIssuesYN` | `A Yes answer should refer.` | Non-compliant; screenshot confirms broker exposure. |
| `FinancialOrCriminalHistoryYN` | `A Yes answer should refer.` | Non-compliant. |
| `FraudOrNonDisclosureCancellationYN` | `A Yes answer should decline.` | Non-compliant. |
| `InsurableInterestYN` | `A No answer should decline.` | Non-compliant. |
| `Storeys` | `Refer above 5 storeys.` | Non-compliant threshold disclosure. |
| `GoodStateOfRepairYN` | `A No answer should refer.` | Non-compliant. |
| `BuildingWorksContractValue` | `Refer above GBP 25,000; decline above GBP 100,000 unless agreed.` | Non-compliant referral and decline thresholds. |
| `UnoccupiedDays` | `Refer above 30 days; decline above 180 days unless agreed.` | Non-compliant referral and decline thresholds. |
| `ProfessionalValuation5YearsYN` | `May refer where buildings SI exceeds the configured threshold.` | Non-compliant internal outcome. |
| `MinimumSecurityYN` | `A No answer should refer and may apply an endorsement.` | Non-compliant referral and endorsement outcome. |
| `FloodHistoryYN` | `A Yes answer should refer.` | Non-compliant. |
| `SubsidenceHistoryYN` | `A Yes answer should refer.` | Non-compliant. |
| `PropertyOwnersLiabilityLimit` | `GBP 10,000,000 should refer unless agreed.` | Non-compliant referral threshold. |
| `EmployersLiabilityBasis` | `Manual employees, caretakers, or maintenance staff should refer.` | Non-compliant referral reason. |
| `TerrorismCoverYN` | `A Yes answer should refer unless a pre-agreed facility exists.` | Non-compliant referral reason. |

Two non-empty values do not expose an internal outcome on their face:

| FormName | Observed Help Text | Evidence Treatment |
| --- | --- | --- |
| `CompanyRegistrationNumber` | `Required for limited companies.` | Neutral completion guidance; retain only if it adds value beyond conditional visibility. |
| `FlatRoofPercentage` | `Percentage of the total roof area.` | Neutral measurement basis; appropriate example of useful help text. |

### Historical Evidence Boundary

The complete historical reference JSON embedded earlier in this evidence pack contains additional referral, decline, rating, loading, discount, endorsement, and underwriting-purpose help text. It is preserved unchanged as historical source evidence. Those help-text values are not approved examples and must not be copied into a generated question set.

### Corrected Example Pattern

```json
{
  "formName": "PreviousInsuranceIssuesYN",
  "text": "Has cover previously been declined, cancelled, voided, or had special terms imposed?",
  "helpText": ""
}
```

The referral action still belongs in Rules & Referrals or the approved internal underwriting configuration. Removing it from `helpText` changes presentation, not the business rule.

Neutral help text remains acceptable where necessary:

```json
{
  "formName": "FlatRoofPercentage",
  "text": "Percentage of flat roof",
  "helpText": "Percentage of the total roof area."
}
```

### Evidence-Derived Rules

1. Broker-facing help text must not disclose referral, decline, pricing, endorsement, authority, or internal processing logic.
2. Default `helpText` to an empty string.
3. Retain help text only when neutral clarification is required for an accurate answer.
4. Preserve internal outcomes in their authoritative configuration source after removing them from the UI.
5. Inspect the rendered journey as well as JSON; structural validation alone does not assess inappropriate tooltip content.

# EXAMPLES:help-tip-validation-separation-2026-08-04

## Help-Tip and Validation Screenshot Evidence

### General-Tab Evidence

The uploaded `01-image-79-.png` is a 1071 by 612 pixel screenshot of the General tab for `PreviousInsuranceIssuesYN`.

It shows:

- locked System ID `PreviousInsuranceIssuesYN`;
- title `Has cover previously been declined, cancelled, voided, or had special terms imposed?`;
- Help tip `A Yes answer should refer.`;
- First premium and MTA visibility checked within the visible crop.

The screenshot does not show the complete visibility list, so it is not evidence of the renewal setting.

### Validation-Tab Evidence

The screenshot supplied in the conversation shows the Validation tab for the same System ID. It records:

```text
IF Not equal to No
MESSAGE A Yes answer should refer.
```

This is direct UI evidence only. A post-Save JSON representation of this specific Validation was not supplied.

### Combined Finding

The same referral text exists in both locations:

```text
General > Help tip
Validation > Message
```

This supports the following treatment:

| Configuration | Evidence-Based Treatment |
| --- | --- |
| Help tip | Remove `A Yes answer should refer.` under the Version 17 tooltip rule. |
| Validation condition/message | Retain as observed implementation evidence and runtime test if the warning is approved for the product journey. |
| Rules & Referrals | Confirm separately; neither screenshot proves that an actual referral action exists. |

### Corrected Configuration Example

```text
System ID: PreviousInsuranceIssuesYN
Title: Has cover previously been declined, cancelled, voided, or had special terms imposed?
Help tip: [blank]

Validation:
  IF Not equal to No
  MESSAGE A Yes answer should refer.

Rules & Referrals:
  product-specific referral rule required and tested separately
```

### Evidence Boundary

The screenshot proves what is configured in the editor, not the runtime result. It does not establish:

- the exported JSON `testType` for this Validation;
- whether the message appears on FP, MTA, or renewal at runtime;
- whether the condition fires for `Yes` as intended;
- whether a referral rule exists;
- the referral authority level or routing;
- whether the edited question set was saved successfully.

### Evidence-Derived Rules

1. Remove internal outcome text from Help tips even when the same wording is used in an approved Validation.
2. Do not delete a Validation merely because its message was duplicated in Help tip.
3. Treat Validation warnings and Rules & Referrals actions as separate configuration.
4. Do not infer JSON operator semantics from the editor label alone.
5. Save, export, and runtime test both triggering and non-triggering answers.

# EXAMPLES:multiple-answer-patterns-2026-08-04

## Multiple-Answer and MultiPage Constraint Evidence

### Source Status

Approved internal feedback supplied on 4 August 2026 establishes that:

- the latest import-format top-level Claims Table is working;
- Tables cannot be built inside a MultiPage.
- Products may need several answers to one business requirement.
- A Table, checkbox-type question, or driver-and-trigger pattern may be appropriate depending on the data relationship.
- Dropdown questions cannot be multi-select.

This internal feedback takes precedence over any earlier wording that could imply Table and MultiPage structures can be nested freely.

### Pattern Comparison

| Pattern | Suitable Example | Evidence Boundary |
| --- | --- | --- |
| Top-level Table | Policy-level claims with repeatable rows. | The working Claims Table is outside the Property MultiPage. |
| Checkbox-type question | Select several applicable items from a fixed list. | Exact control name and JSON shape are not supplied in this evidence. |
| Dropdown | Select one value from a list. | Cannot capture multiple selections. |
| Driver plus triggered follow-ups | Capture a bounded number of per-risk items inside a MultiPage. | Maximum count and exact trigger syntax require product-specific evidence. |

### Worked Conceptual Example: Trees

Requirement:

```text
For each property, ask how many trees are near it and record the type of each tree.
```

Relationship:

```text
Policy
  Property MultiPage
    Property 1
      tree count
      tree type 1..N
    Property 2
      tree count
      tree type 1..N
```

A Table is not available for the tree records because the tree questions sit within each Property MultiPage item.

Conceptual trigger design:

| Driver Result | Visible Follow-Ups |
| --- | --- |
| 0 | None, if zero is permitted. |
| 1 | Tree type 1. |
| 2 | Tree types 1 and 2. |
| N | Tree types 1 through N, up to the approved product maximum. |

No numeric maximum is supplied by this feedback. `N` must be agreed in the product specification. The evidence also does not supply canonical System IDs, a trigger operator, or upload-ready JSON for this pattern.

### Table Constraint Example

Supported structure:

```text
Claims History page
  Claims Table
    Claims Details
    Total Incurred
```

Unsupported structure:

```text
Property MultiPage
  Property item
    Tree Table
```

The latest working Claims JSON remains consistent with the constraint because `Claims` is a top-level Table on the Claims History page.

### Dropdown Boundary

Use a Dropdown only when one answer may be selected. If the wording says “select all that apply” or the business requirement permits several simultaneous selections, use an approved checkbox-type control or another supported multi-answer design.

Do not simulate multi-select by storing several answers in one Dropdown value unless an approved product specification and validated SchemeServe configuration explicitly define that representation.

### Evidence-Derived Rules

1. Never place `TableControl` inside a MultiPage child collection.
2. Keep top-level Tables available for suitable repeatable records such as policy-level claims.
3. Use checkbox-type questions for fixed multiple selections without per-item detail.
4. Use a bounded driver-and-trigger pattern for repeated per-item detail inside MultiPage.
5. Treat Dropdowns as single-select.
6. Obtain the driver maximum, controls, System IDs, options, trigger semantics, and downstream mappings from approved product evidence.

# Version 19 Maintenance Evidence (2026-08-11)

## Property Owners Question-Set Review

### Supplied Evidence

| Artefact | Direct Finding | Evidence Status |
| --- | --- | --- |
| `04-ai-property-owners-test-questionset-2026-08-11-081321-0100.json` | Valid SchemeServe question-set JSON originally containing seven pages, including the legacy Cover Details calculation page. In the supplied export, Policy-wide Additional Covers appeared before the Property Schedule. | Direct export evidence. The user confirmed on 11 August 2026 that the revised client-linked controls and page order worked in SchemeServe. The later Risk Groups correction removes the legacy page. |
| `05-6107ed2b-0b90-4ca7-89d2-5bbdc0107d7f.png` | The editor for `ProposerName` had generic Text selected and displayed client-specific alternatives including Client Company Name and Client Contact Name. | Direct UI evidence. |
| `06-f55bc23f-6a3f-490a-afc4-d85cbbd891ac.png` | Duplicate screenshot of the same editor state and question-type list. | Duplicate evidence; does not independently strengthen the finding. |
| Approved internal guidance supplied 2026-08-11 | Client identity/contact questions should use the appropriate `Client.*` question type so answers populate the client profile. Add-ons should be asked after key risk questions. | Higher-ranked approved internal guidance; promoted into `BUILD:`. |

### Supplied JSON Findings

The supplied customer-facing order was:

```text
Proposer Details
Policy Details
Policy-wide Additional Covers
Property Schedule
Claims History
Assumptions and Declarations
```

This placed the add-on page before the Property MultiPage and conflicted with the approved default journey. The revised order is:

```text
Proposer Details
Policy Details
Property Schedule
Policy-wide Additional Covers
Claims History
Assumptions and Declarations
```

The initial revision retained `Cover Details` outside the visible customer-facing sequence. Later approved guidance on 11 August 2026 identifies it as legacy, so the current revised file removes that page and retains the `riskGroups` collection. The customer-facing page IDs remain unchanged; array position represents the revised journey order.

### Client-Field Corrections

| `formName` | Supplied `controlType` | Revised `controlType` | Reason |
| --- | --- | --- | --- |
| `ProposerName` | `Text` | `Client.CompanyName` | The question captures the proposer/company name and should populate the company-name field in the client profile. |
| `ContactName` | `Text` | `Client.ContactName` | The question captures the named contact and should populate the contact-name field in the client profile. |
| `Address` | `Client.Address` | Unchanged | Already client-linked. |
| `ContactEmail` | `Client.Email` | Unchanged | Already client-linked. |
| `ContactTelephone` | `Client.Phone` | Unchanged | Already client-linked. |

The `formName` values are not changed by these corrections. A `Client.*` value is a question `controlType`, not a replacement FormName.

### Validation Status and Remaining Check

The revised file is valid JSON and its static page order and client control types have been checked. The user confirmed on 11 August 2026 that these changes worked in SchemeServe, so the client-linked controls and risk-before-add-ons sequence can be treated as working evidence for this test artefact. The confirmation does not separately describe every proposer-type path; retain targeted testing for individual and organisation journeys where both are enabled.

# Version 19 Validation Evidence (2026-08-11)

## Evidence Register

| Artefact | Direct Finding | Evidence Status |
| --- | --- | --- |
| `01-b4dd6b0a-83a2-4133-8165-9f929253f68b.png` | The StartDate Value tab exposes a default date, Set as today, and Time before/Time after fields in days, months, and years. The screenshot shows zero in every visible allowance field. | Direct editor evidence; no post-Save export of this exact screen was supplied. |
| `02-18569e86-bd2a-496c-95f1-52f7963cd31b.png` | A validation row contains `IF`, a comparison value, and `MESSAGE`. The visible operator list includes Equal to, Not equal to, Greater than, Less than or equal to, In file, and Not in file. | Direct editor evidence; the list may contain additional off-screen operators. |
| `04-caccdf7a-bddc-403a-9561-d9a73ed37840.png` | The Validation tab shows Matches RegEx with pattern `^$|^-?[0-9]+(\.[0-9]{1,2})?$` and message `Max 2 decimal places`. | Direct editor evidence. |
| `03-Pasted-text-20260811-072921-.txt` | Valid question-set JSON with nine pages, 67 top-level questions, seven DatePicker questions, and one non-empty validator collection. | Direct export evidence; product-specific example. |
| Approved internal guidance supplied 2026-08-11 | When a start-date requirement is missing, use 0 days in the past and 30 days in the future. Other date-picker purposes may require different windows. Conditions/messages and regex are supported validation patterns. | Approved internal guidance; promoted into `CORE:` and `BUILD:`. |

## Date-Window Export Evidence

The supplied JSON contains these examples:

| Question | Purpose | Observed Fields | Grounding Lesson |
| --- | --- | --- | --- |
| `StartDate` | Trip commencement | `minDays: 1`, `maxDays: 365` | A DatePicker can export time-before and time-after allowances in days. These values are travel-product evidence, not the policy start-date fallback. |
| `ReturnDate` | Trip conclusion | `minDays: 1`, `maxDays: 730` | Different date questions can use different allowed windows. |
| `Traveller2DOB` to `Traveller6DOB` | Date of birth | `minYears: 100` | A historical date window can use years and should not inherit the start-date default. |

The Property Owners `StartDate` uses `controlType: InceptionDate` and originally had no exported date-window fields. The revised test JSON adds `minDays: 0` and `maxDays: 30` under the approved fallback. SchemeServe import, Save, re-export, and boundary testing are still required to confirm the fields for this control type.

## Regex Export Evidence

The supplied JSON serialises the screenshot example as:

| JSON Field | Observed Value |
| --- | --- |
| `testQuestionName` | `NewQuestion66` |
| `testType` | `REGEX` |
| `testValue` | `^$|^-?[0-9]+(\.[0-9]{1,2})?$` |
| `testValueType` | `String` |
| `warningText` | `Max 2 decimal places` |
| `actionType` | `Validation` |

The expression permits blank input, negative or positive integers, and values with one or two decimal places. This is useful format evidence, but the question name and wording are test artefacts rather than reusable naming standards.

## Remaining Validation Questions

1. Does the Inception Date control save `minDays` and `maxDays` identically to DatePicker in the target environment?
2. For Matches RegEx, does the message appear when the answer matches or when it fails to match the pattern?
3. What are the complete operator list and exported `testType` mappings in the current editor?
4. Can validation rows be configured and exported reliably on MultiPage child questions?

# Version 19 Risk Groups Evidence (2026-08-11)

## Screenshot Evidence

The supplied `01-513b24f0-b68c-4ec9-b780-0362ed5a2df4.png` shows the product question-page list containing both `Cover Details` and `Risk Groups`. Approved internal guidance supplied with the screenshot explains the version boundary:

- Cover Details is a legacy page found on products that existed before the new question-set editor.
- Risk Groups replaced Cover Details.
- New question sets should use Risk Groups only and should not contain Cover Details.

The screenshot therefore proves that both labels can be visible on an existing product; it is not evidence that both should be generated for a new product.

## Property Owners JSON Correction

Before this correction, the revised Property Owners test JSON contained:

- a top-level `riskGroups` collection with eight Risk Groups; and
- a `PageCalculation` question page titled `Cover Details` with ten Total questions.

The current revision removes the legacy `PageCalculation` object and preserves all eight Risk Groups. Its page inventory is now six customer-facing question pages with no calculation page:

```text
Proposer Details
Policy Details
Property Schedule
Policy-wide Additional Covers
Claims History
Assumptions and Declarations
```

This is a structural correction based on approved internal guidance. It still requires SchemeServe import, Save, re-export, and rating integration testing before the revised JSON becomes an approved working reference.

## Historical-Evidence Rule

Earlier Landlord and Property Owners examples in this evidence pack retain Cover Details because they describe exported legacy configurations. Read their Total questions and `PageCalculation` objects as historical schema evidence only. They must not be copied into new-question-set JSON.

# Version 19 Property Owners Prompt-Validator Test (2026-08-11)

## Failed Test Scope

Five required top-level manual dropdowns were used in three failed prompt-validation candidates:

| Question FormName | Prompt Added | Validator Condition | Message |
| --- | --- | --- | --- |
| `ProposerType` | `- Select -` | Page-level `EQUAL` to `- Select -` | `Please complete question` |
| `PolicyTerm` | `- Select -` | Page-level `EQUAL` to `- Select -` | `Please complete question` |
| `PropertyOwnersLiabilityLimit` | `- Select -` | Page-level `EQUAL` to `- Select -` | `Please complete question` |
| `EmployersLiabilityBasis` | `- Select -` | Page-level `EQUAL` to `- Select -` | `Please complete question` |
| `LegalExpensesCoverBasis` | `- Select -` | Page-level `EQUAL` to `- Select -` | `Please complete question` |

The first two candidates stored validators inside questions using `EQUAL` and then `NOT_EQUAL`. The third stored `EQUAL` validators in the containing pages. All three failed to import. None is a working Property Owners pattern.

## Intended Runtime Test

1. Open each applicable question with `- Select -` still selected.
2. Attempt to continue and confirm `Please complete question` appears.
3. Select a substantive option and confirm the message clears.
4. For the three triggered add-on follow-ups, test both the hidden state and the visible state.
5. Save and re-export the question set to confirm the editor preserves the validator representation.

No candidate reached runtime because all three failed during import. The prompts and validators have now been removed from the current Property Owners JSON.

# Version 19 Working Validator Export Evidence (2026-08-11)

## Failure and Correction

The Property Owners JSON generated with `testType: EQUAL` failed during SchemeServe import with `Failed to deserialise request content`. The user then supplied:

- an editor screenshot showing `IF Not equal to - Select -`; and
- JSON from another scheme where the validator works, containing `testType: NOT_EQUAL`.

The working JSON also places the validator inside the question's `validators` array and uses `actionType: Validation`, `testValueType: String`, and a UUID validator ID.

## Evidence Precedence

| Evidence | Treatment |
| --- | --- |
| Earlier candidate with exported `EQUAL` | Historical/conflicting schema evidence; do not use for current new-editor generation. |
| Working scheme export with `NOT_EQUAL` | Current approved implementation evidence for new-editor prompt validation. |
| Property Owners import failure with `EQUAL` | Direct negative test evidence for that generated candidate. The failure and comparison strongly identify the enum mismatch, but do not prove that no other schema difference contributed. |

The first Property Owners test candidate used question-level `EQUAL` validators and failed deserialization. The second used question-level `NOT_EQUAL` validators and also failed. This shows that changing the enum alone did not fix the mixed-dialect structure. The option representation remains unchanged because it imported successfully before validators were added.

# Version 19 Validator Dialect Placement Evidence (2026-08-11)

## Three Negative Tests

| Property Owners Candidate | Validator Placement | Enum | Result |
| --- | --- | --- | --- |
| First validator candidate | Inside each question | `EQUAL` | Failed to deserialise. |
| Second validator candidate | Inside each question | `NOT_EQUAL` | Failed to deserialise. |
| Third validator candidate | In containing page | `EQUAL` | Failed to import. |

The current Property Owners JSON otherwise uses MultiPage `columns`, page-level `questionTriggers`, and page-level `validators` arrays. The working comparison scheme uses `children`, question-level `triggers`, and question-level `validators` with `NOT_EQUAL`.

## Interim Rolled-Back File

The Property Owners JSON was restored to the last confirmed importable state after the three failed candidates. It contained no explicit validators, its page-level `validators` arrays were empty, and the five generated prompt options were removed.

At that stage the full working JSON mentioned by the user was not present in `user_files`; only a partial inline excerpt and screenshot were available. A later turn supplied the complete same-product post-Save export, which supersedes this interim evidence state.

# Version 19 Same-Product Post-Save Validator Evidence (2026-08-11)

## Supplied Artefact

`01-ai-property-owners-test-questionset-2026-08-11-090548-0100.json` is a valid full export of the Property Owners question set after the user manually added and saved a validation on `ProposerType`.

The export directly proves:

| Field | Saved Value |
| --- | --- |
| Validator location | `Proposer Details.validators` |
| Validator entry shape | Object containing a `rules` array |
| Rule target | `ProposerType` |
| Warning | `Please select an answer` |
| Comparison | `- Select - `, including a trailing space |
| Test type | `NOT_EQUAL` |
| Value type | `String` |
| Action type | `Validation` |
| Validator/rule ID | Not present |

The saved `ProposerType.options` array contains only the six substantive proposer types. It does not contain `- Select -`. The validation prompt is therefore not represented as a generated dropdown option in this export.

## Root Cause of the Third Failure

The third candidate put flat rule objects directly inside each page's `validators` array. The working export instead requires this extra grouping level:

```text
page.validators[]
  -> rules[]
    -> validation rule
```

The missing `rules` wrapper was the decisive structural difference. The working rule also uses `NOT_EQUAL`, not the third candidate's `EQUAL`.

## Confirmed Working Validator

The current revised Property Owners file uses the six-page/Risk Groups structure and adds only the exact manually proven `ProposerType` validator group. The user confirmed that this candidate worked in SchemeServe. It is therefore working evidence for this specific page-level wrapper and rule; it does not automatically approve extrapolation to every validation type.

# Version 19 Reset If Hidden Evidence (2026-08-11)

## Supplied Travel Evidence

| Artefact | Direct Finding | Evidence Status |
| --- | --- | --- |
| `01-24740206-fd8e-4c91-a49b-9ddc9d916606.png` | The General tab for `Traveller2Details` shows Reset if hidden ticked. | Direct editor evidence. |
| `02-travel-questionset-2026-08-11-091053-0100.json` | `Traveller2Details` exports with `resetIfHidden: true`. A page-level display trigger shows it when `TotalTravellers` is `GREATER_THAN` `1`. | Direct post-Save JSON evidence. |

The Travel export contains two questions with `resetIfHidden: true`: `Traveller2Details` and `SendQuotationEmail`. Only `Traveller2Details` is used here as the approved trigger-and-reset example because the user specifically identified it and its display trigger is present in the supplied export.

## Behavioural Meaning

Approved internal guidance states that Reset if hidden is ticked when an answer should be cleared after this sequence:

```text
trigger condition met
  -> dependent question shown
  -> dependent question answered
  -> user changes the controlling answer
  -> trigger condition no longer met
  -> dependent question hidden and answer reset to blank
```

This prevents stale hidden answers from remaining attached to the case and affecting downstream behaviour.

## Property Owners Test Evidence

The current Property Owners JSON already exports:

```json
{
  "formName": "CompanyRegistrationNumber",
  "resetIfHidden": true
}
```

The Proposer Details page also contains a display trigger from `ProposerType = Limited company` to `CompanyRegistrationNumber`. This provides a direct runtime test without changing the JSON. Expected result: after entering a registration number, changing away from Limited company, and then returning to Limited company, the registration number field is blank.

## Evidence Boundary

The supplied files prove the saved flag and trigger structure. Existing grounding also records that Reset if hidden may not behave the same way during batch renewal, so interactive and batch behaviour must not be conflated.

## Property Owners Runtime Result

The supplied `01-b4cd2f9b-ca7d-40b2-8d7b-bb2fd972c8d6.png` shows the quote journey after Proposer Type was changed to Individual. Company Registration Number remains visible with the entered value `5432`.

Machine-checkable configuration still shows:

- trigger: `ProposerType EQUAL Limited company` -> show `CompanyRegistrationNumber`; and
- target: `CompanyRegistrationNumber.resetIfHidden: true`.

| Observation | Supported Conclusion |
| --- | --- |
| Target remains visible after the driver changed | The expected hide transition did not occur during the captured interaction. |
| Entered value remains visible | The reset condition was not reached; this alone is not evidence that clearing failed after hiding. |
| JSON contains the trigger and reset flag | Static configuration is present, but trigger timing or runtime behaviour still needs resolution. |

The next test must first establish whether the field hides after blur, navigation, or Save. Only after it disappears should the user return to Limited company and check whether the value is blank.

## Runtime Recording Evidence

The supplied `01-AI-Property-Owners-Test-Quotation-Request-_-SchemeServe-Training-Site-Google-Chrome-2026-08-11-10-28-38.mp4` is an 18.5-second screen recording of the interactive sequence. It shows:

1. Proposer Type set to Limited company.
2. A value entered in Company Registration Number.
3. Proposer Type changed to Individual.
4. Company Registration Number remains visible with the value retained.
5. Proposer Type changed back to Limited company.
6. The same value remains present.

The recording confirms that the target did not hide during the same-page interaction. It therefore confirms a trigger-visibility/runtime-evaluation issue and does not yet exercise answer reset.

The supplied `02-91922c12-18a7-429d-8b59-5b675ae3b7a0.png` shows the General tab for `ProposerType`. Reset if hidden is unticked there. This is correct for the tested design because `ProposerType` is the driver. The reset flag belongs on the dependent target, `CompanyRegistrationNumber`, whose JSON already records `resetIfHidden: true`.

The next useful evidence is either:

- the result after navigating forward and back or saving the page after selecting Individual; or
- a manually recreated and saved trigger from the same editor, followed by a full export, if the field still never hides.

# Version 19 Dedicated Reset If Hidden Test Page (2026-08-11)

## Test Design

The revised Property Owners JSON adds one isolated page after the normal product journey:

| Element | Configuration |
| --- | --- |
| Page | `Reset If Hidden Test` / `PageResetTest` |
| Driver | `ResetTestDriverYN`, required Radio with Yes and No |
| Text target | `ResetTestText`, optional Text, `resetIfHidden: true` |
| Number target | `ResetTestNumber`, optional Number, `resetIfHidden: true` |
| Display rule | Show each target when `ResetTestDriverYN EQUAL Yes` |

The targets are optional to mirror the approved Travel `Traveller2Details` example and to avoid conditional-requiredness affecting the visibility test.

## Runtime Procedure

1. Open Reset If Hidden Test.
2. Select Yes and confirm both dependent questions appear.
3. Enter a distinctive text value and number.
4. Select No.
5. Confirm both dependent questions disappear. If they remain visible, the trigger evaluation issue is broader than the earlier Company Registration Number example.
6. Select Yes again.
7. Confirm both dependent answers are blank.
8. Repeat after navigating away/back or saving if the journey does not evaluate triggers immediately.

## Confirmed Runtime Result

The user confirmed on 11 August 2026 that the dedicated test works. This establishes working evidence for the complete sequence in the Property Owners environment:

```text
driver changes to Yes
  -> dependent questions show
  -> answers are entered
  -> driver changes to No
  -> dependent questions hide
  -> driver returns to Yes
  -> dependent answers are blank
```

The earlier Company Registration Number test remains evidence of a separate trigger-specific visibility issue, not a platform-wide failure of Reset if hidden.

## Approved Authoring Rule

The user confirmed that Reset if hidden must be applied intuitively. Product specifications commonly will not state it explicitly. Generated question sets should default answer-bearing conditional follow-ups to `resetIfHidden: true` whenever retaining the hidden answer would leave stale or misleading data.

Examples include additional-traveller details, company-only details, Yes-triggered explanations, add-on limits/bases, and conditional property details. Use `false` only for a deliberate retention requirement or a non-answer element, and document the exception.

Applying this rule to the current Property Owners JSON identified one unexplained false value: the triggered `Claims` Table. The revised file sets `Claims.resetIfHidden: true` so claim rows do not remain when Claims History changes to No. All other answer-bearing display-trigger targets were already true.

## Evidence Boundary

The dedicated page is an explicit test fixture, not a Property Owners business requirement, and must be removed before production promotion. The confirmed result applies to the tested interactive journey; batch-renewal caveats remain separate.

# Version 19 Permanently Hidden Storage Evidence (2026-08-11)

## Supplied Template Export

`01-template-scheme-property-owners-questionset-2026-08-11-113811-0100.json` is valid JSON containing nine pages and a top-level `riskGroups` collection. It includes three distinct structures:

| Page | Exported Type Evidence | Interpretation |
| --- | --- | --- |
| `Calculations` / `Page5` | Ordinary page; `isCalculationPage: false`; 12 ordinary questions | Internal storage page identified by approved user guidance as hidden from clients and brokers. |
| `Cover Details` / `PageCalculation` | `isCalculationPage: true`; nine Total questions | Legacy Cover Details evidence; do not copy into new question sets. |
| `Endorsements` / `PageUnderwriting` | `isUnwritingPage: true`; no questions in this export | Separate Underwriting page type. |

This proves that a modern/internal page named Calculations is not the same object as the legacy calculation page.

## Calculations Storage Inventory

The supplied Calculations page contains 12 questions. Storage examples include:

| FormName | Control | Purpose Evidenced by User Guidance |
| --- | --- | --- |
| `RatesVersion` | Text | Stores rate-version data. |
| `DocumentVersion` | Text | Stores document-version data. |
| `CancellationReason` | FileLookup using lookup ID `8300` | Stores an internally selected cancellation reason for reporting/documents where SchemeServe has no standard field. |
| `BSRECORDTYPE` | Text | Supporting report/BDX-style storage value. |

The lookup ID is environment-specific evidence and must not be copied. The approved conceptual workaround is a controlled-choice question called `CancellationReason`, which may be a Dropdown or an approved lookup-backed control.

All storage questions on the example page have `resetIfHidden: false` and no page-level question triggers. Their ordinary show flags are true. The page is kept hidden by this top-level page trigger:

```json
{
  "action": "Show",
  "rules": [{
    "testQuestionName": "EffectiveDate",
    "testValue": "NEVERSHOW",
    "testType": "EQUAL",
    "testValueType": "String",
    "actionType": "DisplayTrigger"
  }],
  "pageName": "Page5"
}
```

This is evidence of the impossible-Show-trigger pattern. The approved standard for current builds is the normalised equivalent `StartDate EQUAL NEVER SHOW`.

## Property Owners Hidden-Storage Test Page

The revised Property Owners test JSON adds `Calculations` / `PageHiddenCalculations` with:

- `RatesVersion` as Text;
- `DocumentVersion` as Text;
- `CancellationReason` as a manual Dropdown using the supplied approved option wording but no copied lookup ID; and
- `BSRECORDTYPE` as Text.

The page is distinct from Cover Details: `isCalculationPage` is false, it contains no Total controls, and the JSON retains Risk Groups. Its four storage questions use `resetIfHidden: false` and have no question-level triggers or validators.

## Visible-Page Failure and Correction

`01-d2a070a4-45f7-49a1-9c2a-7d0d8a0d4dd3.png` is direct runtime evidence that the first generated candidate did not hide the page. Calculations appeared in the quote journey because the JSON had an empty top-level `pageTriggers` array. The page name and storage-field configuration did not provide visibility control.

The corrected Property Owners JSON adds one top-level page trigger:

- action: `Show`;
- driver: `StartDate`;
- comparison: `EQUAL`;
- impossible value: `NEVER SHOW`; and
- page target: `PageHiddenCalculations`.

Because the date-based `StartDate` question cannot equal the string `NEVER SHOW`, the Show condition cannot succeed and the page remains hidden.

The user confirmed that this corrected candidate worked in SchemeServe. This upgrades `StartDate EQUAL NEVER SHOW`, targeting the storage page through the top-level `pageTriggers` collection, from a proposed standard to confirmed runtime evidence for this editor/export dialect.

## Derived Hidden-Question Learning

The user confirmed that question-set specifications commonly contain no explicit hidden-question section. Builders are expected to inspect the rest of the specification and work backwards from its required outputs and workflows to identify the storage questions that must be built.

Examples:

| Downstream Requirement | Derived Storage Need |
| --- | --- |
| Rating or audit must identify the applied rate set | `RatesVersion` or an equivalent approved System ID. |
| A document rule/output must identify its template/version | `DocumentVersion` or an equivalent approved System ID. |
| Cancellation reporting requires a reason but SchemeServe has no suitable standard field | Controlled `CancellationReason` storage question for authorised internal entry. |
| BDX or report requires a value that exists nowhere else | Appropriately typed storage question mapped to that specific column/consumer. |

This inference is bounded by traceability. A derived question is justified only when a real rating, document, BDX, report, API, or operational requirement needs the value and no suitable existing source exists.

## Runtime Test

1. Import and Save the question set.
2. Inspect the saved export and confirm `pageTriggers` contains `StartDate EQUAL NEVER SHOW` targeting `PageHiddenCalculations`.
3. Confirm Calculations is absent from client and broker FP, MTA, and renewal journeys.
4. Confirm an authorised underwriter/admin can populate Cancellation Reason during cancellation handling.
5. Populate each storage field and confirm it can be retrieved by a test report, document, or equivalent downstream inspection.
6. Confirm no attainable quote-journey answer can reveal the page or its questions.

If Calculations appears to a client or broker, first confirm the top-level page trigger was imported and still targets the correct page ID. Do not attempt to hide each storage question separately.

# Version 20 Matrix and Rating Evidence (2026-08-12)

## Supplied Artefacts

| Artefact | Direct finding | Evidence status |
| --- | --- | --- |
| `01-ai-property-owners-test-questionset-2026-08-12-101714-0100.json` | Initial generated Property Owners question set used `PropertyAddress` as its MultiPage key but incorrectly included `Add-ons` as a risk group and placed accidental damage there. | Direct pre-correction evidence. |
| `05-template-scheme-shop-package-questionset-2026-08-12-101350-0100.json` | Shows separate cover-specific groups including Employers Liability, Public Liability, Legal Expenses, Goods in Transit, Stock, Business Interruption, Money, and Deterioration of Stock. | Structural comparison evidence. |
| `06-template-scheme-property-owners-questionset-2026-08-12-101347-0100.json` | Uses premises address as the MultiPage key; contains separate Buildings, Contents, Business Interruption, Property Owners Liability, Employers Liability, and Legal Expenses groups; contains postcode support questions and autoload modifiers. | Strong Property Owners reference evidence. |
| `07`-`09-template-scheme-household-questionset-2026-08-12-*.json` | Three byte-identical exports use `RiskAddress` as key and place `AccidentalDamageContents` under Contents. They also retain a legacy/generic `Additional Covers` risk group. | Evidence for key and accidental-damage structure; generic group is not an approved naming precedent. |
| `01`-`04` template/runtime rating CSVs | Show vertical rating blocks, postcode formulas, autoloads, risk-group Basic totals, commission targets, and flat-fee add-on patterns. | Runtime/rating implementation evidence. |
| `01-ai-property-owners-test-questionset-2026-08-12-155414-0100.json` | Post-save downloadable export retains question, charge, modifier, insurer, and risk-group names but omits numeric IDs from its top-level `riskGroups`. | Reduced-export evidence. |
| `01-Pasted-text-20260812-150116-.txt` | Rich editor/internal JSON for the same product retains numeric risk-group IDs. | Authoritative evidence for the target product's numeric IDs. |
| `01-AI-Property-Owners-Test-NP-1-.csv` and improved FP output | The improved file added postcode normalisation, autoload minimums, and risk-group commission using confirmed IDs. The user confirmed the earlier improved rating file worked. | Working product/rating evidence; commission and new autoload extensions should still be tested after upload. |
| User feedback on broker commission | `SetRate:Commission_16193_IndexLevel0` sets broker commission for Contents at index level 0. | Approved internal guidance. |

## Confirmed Risk-Group IDs

The rich JSON contains:

| Risk group | Numeric ID | Default insurer ID | Add-on |
| --- | ---: | ---: | --- |
| Main | 16191 | 4511 | No |
| Buildings | 16192 | 4297 | No |
| Contents | 16193 | 4297 | No |
| Loss of Rent | 16194 | 4533 | No |
| Property Owners Liability | 16380 | 4533 | Yes |
| Employers Liability | 16381 | 4533 | Yes |
| Terrorism | 16196 | 4533 | Yes |
| Legal Expenses | 16197 | 4533 | Yes |

This proves that `id`, `defaultInsurer`, and charge/modifier UUIDs are different identifiers.

## Matrix-Key Correction

The target Property Owners JSON already used:

```json
{
  "key": true,
  "formName": "PropertyAddress",
  "controlType": "Address",
  "text": "Property address"
}
```

The user confirmed the general rule: the key must be property address, vehicle registration, or the main identifier for the insured product/risk.

## Risk-Group Corrections

The initial target contained `Liability` and `Add-ons`. The corrected structure uses:

- `Property Owners Liability`;
- `Employers Liability`;
- `Terrorism`; and
- `Legal Expenses`.

Each add-on has its own group because it may have a separate insurer. `Add-ons` remains acceptable as a page/category label but not as a risk-group name.

The user also confirmed that the primary insurer must be set on `Main`. Screenshot evidence shows `Main` with SCOR Managing Agency Ltd selected. User guidance identifies SCOR as the primary insurer and Second as the add-on insurer.

## Accidental-Damage Correction

The initial target used one `AccidentalDamageCalc` row under `Add-ons`. The correction created:

| Modifier | Group | Treatment |
| --- | --- | --- |
| `AccidentalDamageBuildings` | Buildings | Rate load/discount |
| `AccidentalDamageContents` | Contents | Rate load/discount |

The Household runtime CSV separately supports a Contents accidental-damage action through `Answer:MP_ContentsAD` and `SetFee:AccidentalDamageContents`. This shows why the configured row/action must be preserved even though the business concept is normally a cover-specific load or discount.

## Postcode Evidence

The Property Owners reference file contains:

```csv
SetCover:MP_PostcodeNoSpace
"[MP_PremisesAddress_Postcode_Value].Replace(' ','')"

################################################################################

SetCover:MP_PostcodeMinus2
"[MP_PostcodeNoSpace_Value].ToUpper().Substring(0,[MP_PostcodeNoSpace_Value].Length-2)"
```

The target product uses `PropertyAddress`, so the working target-specific adaptation is:

```csv
SetCover:MP_PostcodeNoSpace
"[MP_PropertyAddress_Postcode_Value].Replace(' ','')"
```

Both derived values are stored in hidden MultiPage Text children and are available to later postcode-area rating.

## Minimum-Premium Evidence

The template Property Owners file demonstrates:

```csv
SetFee:AutoLoad_Contents
"IF([Basic_8693_Result]<150,(150-[Basic_8693_Result]),0)"
```

For the target product, Contents has ID `16193`, so the reviewed test adaptation is:

```csv
Answer:MP_PropertyCoverSelection,SetFee:AutoLoad_Contents
Buildings and contents,"IF([Basic_16193_Result]<75,(75-[Basic_16193_Result]),0)"
Buildings only,0
```

Buildings uses the equivalent `Basic_16192_Result`. The target test file retained £75 Buildings and Contents minimums and a £250 overall minimum. These amounts belong to this test product and are not universal standards.

## Commission Evidence

The target product's reviewed insurer-commission block is:

```csv
SetRate:CommissionFromInsurer_16192,SetRate:CommissionFromInsurer_16193,SetRate:CommissionFromInsurer_16194
25,25,25
```

The user additionally supplied the broker-commission syntax:

```csv
SetRate:Commission_16193_IndexLevel0
25
```

The shared `16193` suffix links the Basic result, insurer commission, and broker commission to Contents. `IndexLevel0` is part of the broker-commission target, not the risk-group ID.

## Evidence Boundaries and Required Tests

1. The user confirmed the improved FP rating file worked before the later commission/autoload additions.
2. Re-test the final FP file after adding insurer commission, broker commission, and risk-group autoload blocks.
3. Treat 25%, £75, and £250 as target-product test values, not universal defaults.
4. Test each insurer file independently; an add-on insurer must have its own rating file.
5. Confirm `Main` sets the primary insurer and add-on groups select the intended add-on insurer.
6. Verify zero/reset behavior during requote, MTA, and renewal so prior autoload or commission values do not persist incorrectly.

# Version 21 API, Insurer Split, Lookup, Commission, and Minimum-Premium Evidence (2026-08-18)

## Source Register

| Source | Finding | Status |
| --- | --- | --- |
| `01-Template-Scheme-Property-Owners-NP.csv` | Contains `ApiRequest:MP_AddressCloudData`, MultiPage grouping, a provider request, and an empty response-location collection. The request was at the bottom. | Direct structural evidence; response mapping incomplete; placement corrected by user. |
| `02-template-scheme-property-owners-questionset-2026-08-18-153348-0100.json` | Contains `AddressCloudData` as an `ApiCallback` child inside `MP`, hidden by an impossible question trigger. | Direct question-set evidence. |
| Property Owners test question set and rating iterations dated 2026-08-18 | Added a fake callback, hidden score/load questions, fake response mapping, insurer-specific files, add-on flat fees, and risk-group commission. | Build/test evidence; fake values are illustrative. |
| Risk-group ID screenshot `01-d7efee8a-6e20-4998-a7be-472f5680bc8a.png` | Shows Main and seven cover-specific numeric risk-group IDs. | Direct target-environment evidence; IDs are non-portable. |
| `02-AI-Property-Owners-Test-NP-3-.csv` plus hard-coded-table screenshot | Shows Buildings rates by construction/property type and Contents rates by occupancy before conversion to lookup rating. | Direct pre-lookup evidence. |
| Generated `AI Property Owners Rates.csv` and lookup-based rating test | Demonstrates one key column with separate Buildings and Contents output columns and exact lookup-name references. | Generated test example; requires SchemeServe upload/runtime confirmation. |
| `02-Quintus-Test-Property-NP.csv` and Main-modifier screenshot | Shows `SetMinNet:AutoLoad_Total_Main` followed by `400`, paired with a fixed-amount Main Load modifier. | Strong direct evidence for whole-policy minimum structure. |
| `01-AI-Property-Owners-Test-NP-4-.csv` and matching question-set JSON | Contained bare `SetMinNet` / `250` and no Main modifier; revised test replaced it with the confirmed named modifier pattern at 400. | Pre-correction and generated correction evidence; runtime retest required. |

Supporting approved public guidance reviewed on 2026-08-18:

- SchemeServe, Rating File: https://schemeserve.helpjuice.com/building-guide/rating-file-guide
- SchemeServe, Lookup Files: https://schemeserve.helpjuice.com/building-guide/lookupfiles
- SchemeServe, Rules & Referrals: https://schemeserve.helpjuice.com/en_EN/building-guide/rules-referrals
- SchemeServe, Digit FAQs: https://schemeserve.helpjuice.com/en_EN/digit/digit-faqs

## API Question and Rating Example

Question-set evidence:

| Property | Observed value |
| --- | --- |
| MultiPage parent | `MP` |
| Child System ID | `AddressCloudData` |
| Control type | `ApiCallback` |
| Full rating reference | `MP_AddressCloudData` |
| Required | false |
| Hidden by | Impossible Show trigger using `EffectiveDate EQUAL NEVERSHOW` in the supplied dialect |

The paired rating instruction is `ApiRequest:MP_AddressCloudData`. The request uses MultiPage grouping and the property address, but its response-location array is empty. Therefore the source proves the callback/request linkage but does not prove any response field, path, or type.

The user explicitly corrected the ordering: the API request belongs at the top of the rating file, not at the bottom. This is promoted to the v21 build standard.

### Fake API Test Example

The generated Property Owners test used:

- callback: `MP_FakePropertyRiskScore`;
- deliberately non-live endpoint: `https://api.example.test/property-risk`;
- deliberately fake credential: `FAKE-KEY-NOT-FOR-PRODUCTION`;
- illustrative response path: `data.riskScore`; and
- illustrative score bands: 0-39 -> 0, 40-69 -> 5, 70-100 -> 10.

These values demonstrate wiring only. They are not evidence of a real provider, response contract, rating factor, or underwriting threshold.

## Multi-Insurer Risk-Group Evidence

The supplied risk-group screenshot shows:

| Risk group | ID in reviewed target | Insurer allocation used in the test |
| --- | ---: | --- |
| Main | 16191 | Primary/shared product insurer |
| Buildings | 16192 | First |
| Contents | 16193 | First |
| Loss of Rent | 16194 | Second |
| Property Owners Liability | 16380 | Second |
| Employers Liability | 16381 | Second |
| Terrorism | 16196 | Second |
| Legal Expenses | 16197 | Second |

These IDs belong only to the reviewed target environment.

The user clarified that each insurer requires its own BDX/reporting and must be paid for its own part in Digit. The resulting build rule is one rating file per insurer and one cover-specific risk group per separately owned financial part.

The user then corrected the additional-insurer file scope: it should contain only what the additional covers need. The API request and shared primary-file housekeeping were removed from the Second file. This correction supersedes the earlier generated file that repeated shared blocks.

## Flat-Fee Add-on Test

Illustrative Second-insurer fees were created solely to test separate add-on rating:

| Add-on | Yes fee | No fee |
| --- | ---: | ---: |
| Property Owners Liability | 75 | 0 |
| Employers Liability | 100 | 0 |
| Terrorism | 125 | 0 |
| Legal Expenses | 50 | 0 |

Example:

```csv
Answer:LegalExpensesYN,SetFee:LegalExpensesCoverCalc
Yes,50
No,0
```

The amounts are fake test values, not approved product rates.

## Commission Test Evidence

The generated test files used 25% insurer commission and 15% broker commission on every insurer-owned risk group.

First-insurer example:

```csv
SetRate:CommissionFromInsurer_16192,SetRate:CommissionFromInsurer_16193
25,25

################################################################################

SetRate:Commission_16192_IndexLevel0,SetRate:Commission_16193_IndexLevel0
15,15
```

Second-insurer example:

```csv
SetRate:CommissionFromInsurer_16194,SetRate:CommissionFromInsurer_16380,SetRate:CommissionFromInsurer_16381,SetRate:CommissionFromInsurer_16196,SetRate:CommissionFromInsurer_16197
25,25,25,25,25

################################################################################

SetRate:Commission_16194_IndexLevel0,SetRate:Commission_16380_IndexLevel0,SetRate:Commission_16381_IndexLevel0,SetRate:Commission_16196_IndexLevel0,SetRate:Commission_16197_IndexLevel0
15,15,15,15,15
```

This broker-commission syntax supersedes the earlier v20 example that used an obsolete `id=` prefix. Percentages and IDs remain target-specific.

## Lookup-File Test Evidence

The hard-coded Buildings and Contents tables were converted to one lookup:

File name: `AI Property Owners Rates.csv`

| Rating Key | Buildings Rate | Contents Rate |
| --- | ---: | ---: |
| House | 0.085 |  |
| Flat | 0.075 |  |
| Block of flats | 0.095 |  |
| Mixed use | 0.125 |  |
| Shop with flat | 0.14 |  |
| Office | 0.11 |  |
| Warehouse | 0.175 |  |
| Let residential |  | 0.2 |
| Let commercial |  | 0.25 |
| Mixed occupancy |  | 0.3 |
| HMO |  | 0.35 |

The rating file references the exact same base name:

```csv
SetRateFromLookup:MP_PropertyType|AI Property Owners Rates
MP_BuildingsSICalc|Buildings Rate

SetRateFromLookup:MP_OccupancyType|AI Property Owners Rates
MP_ContentsSICalc|Contents Rate
```

The user corrected an earlier output named `AI Property Owners Rates Lookup.csv`. Exact name equality is now an explicit standard.

## Whole-Policy Minimum Evidence

The Quintus Main risk-group screenshot shows a modifier with:

| Setting | Value |
| --- | --- |
| System ID | `AutoLoad_Total_Main` |
| Display name | `AutoLoad_Total` |
| Type | Load |
| Rate or fee | Fixed amount |
| Cancellation | Pro rata |

The rating file ends with:

```csv
SetMinNet:AutoLoad_Total_Main
400
```

This is evidence of a 400 whole-policy minimum net premium. It is not a flat 400 charge. The Main modifier holds the balancing top-up only when the calculated net falls below 400.

The Property Owners NP-4 source instead contained bare `SetMinNet` / `250` and no Main modifier. The generated correction added the Main modifier and changed the rating block to the confirmed named-target pattern at 400. This generated correction must still be imported and runtime-tested before being treated as a known-good product export.

## Version 21 Evidence Boundaries and Open Tests

1. The Addresscloud source does not contain completed response mappings; obtain real response paths and types before implementation.
2. Fake API endpoints, credentials, scores, flat fees, loads, and commission rates are illustrative only.
3. Numeric insurer and risk-group IDs are environment-specific and must be re-read after import.
4. The lookup conversion is structurally validated but still requires upload under the exact name and a runtime quote test.
5. The corrected 400 Property Owners whole-policy minimum requires runtime testing below, at, and above the threshold.
6. Test primary and additional insurer files independently and together; confirm Matrix, BDX, and Digit allocate each risk-group amount to the intended insurer.
7. Test FP, MTA, renewal, and requote reset behavior for API values, add-on fees, autoloads, and commissions.

# Version 22 Document Template Evidence (2026-08-19)

## Source Register

| Source | Observed finding | Evidence status |
| --- | --- | --- |
| `01-Pasted-text-20260819-142952-.txt` | Three-page Property Owners policy-schedule HTML with mixed wrapped/unwrapped fields, unsuffixed question references, empty GroupBy pairs, static titles, and a visible internal placeholder note. | Direct supplied source; required correction. |
| User instruction, 2026-08-19 | Monetary document reference example: `##[MP_BuildingsSI_Cover].ToString("C2")##`. | Approved authoring correction. |
| `01-2d2367fc-5b9d-49ec-90d1-7b81bb4b60c8.png` | GroupBy markers inserted between table elements were moved into visible table text by the editor. | Direct screenshot evidence of the failed placement. |
| User instruction, 2026-08-19 | Opening and closing GroupBy elements belong on either side of the content repeated per property. | Approved authoring correction. |
| User-supplied HOMELET lifecycle-title formula, 2026-08-19 | One nested inline `IF` maps record type/status to the visible document title and uses `Adjustment` for MTA records. | Approved worked formula. |
| `01-1d0a3fae-aa13-4b9e-b227-714003ac60c0.png` | The schedule title was shown both in the top-right header and again as the main title below the header. | Direct screenshot evidence of undesired duplication. |
| User instruction, 2026-08-19 | The title below the header is the common layout; duplicating it at top right is not common. | Approved layout correction. |
| SchemeServe, Document Formula | Confirms inline `##...##`, field suffixes, `.ToString(...)`, and MultiPage document concepts. | Approved public guidance: https://schemeserve.helpjuice.com/en_EN/formula/document-formula |
| SchemeServe, MultiPage FAQ | Confirms GroupBy surrounds everything that must repeat for each MultiPage item. | Approved public guidance: https://schemeserve.helpjuice.com/building-guide/multipage-faq |

## Merge-Field Correction Examples

| Purpose | Incorrect or incomplete | Corrected example |
| --- | --- | --- |
| Printable platform field | `[PolicyReference]` | `##[PolicyReference]##` |
| Text/Yes-No question | `##[BuildingsCoverYN]##` | `##[BuildingsCoverYN_Value]##` |
| Money question | `##[MP_BuildingsSI]##` | `##[MP_BuildingsSI_Cover].ToString("C2")##` |
| Date question | `##[StartDate]##` | `##[StartDate_DateValue].ToString("dd MMMM yyyy")##` |
| Calculated premium | `##[TotalPremium]##` | `##[TotalPremium_Result].ToString("C2")##` |
| Fee | `##[PolicyFee]##` | `##[PolicyFee_Fee].ToString("C2")##` |
| Platform/object property | `[Agent.Name]` | `##[Agent.Name]##` |

Evidence lesson: the `##...##` wrapper, suffix, and `.ToString(...)` each solve a different problem. The wrapper evaluates/prints the expression; the suffix selects the stored value form; `.ToString(...)` controls presentation.

## GroupBy Failure and Correction

Failed placement:

```html
<table>
  <tbody>
    [GroupBy Field="MP"]
    <tr>
      <td>##[MP_RowNumber]##</td>
      <td>##[MP_PropertyAddress_Value]##</td>
    </tr>
    [/GroupBy]
  </tbody>
</table>
```

Observed result: the editor relocated GroupBy text into visible table headings/cells because raw markers are not valid children of `<tbody>`.

Approved correction:

```html
[GroupBy Field="MP"]
<table>
  <tbody>
    <tr>
      <th>No.</th>
      <th>Property</th>
    </tr>
    <tr>
      <td>##[MP_RowNumber]##</td>
      <td>##[MP_PropertyAddress_Value]##</td>
    </tr>
  </tbody>
</table>
[/GroupBy]
```

The complete table is now between the opening and closing markers and repeats once per property. This correction supersedes the intermediate attempt that placed the markers around only the data row inside `<tbody>`.

## Approved Lifecycle-Title Example

The user-supplied worked example is:

```html
<h1>HOMELET INSURANCE ##IF([Record.Type] = 'First Premium' AND [Record.Status] = 'On Cover', 'POLICY SCHEDULE', IF([Record.Type] = 'First Premium' AND [Record.Status] = 'Quotation', 'QUOTATION', IF([Record.Type] = 'Renewal' AND [Record.Status] = 'Quotation', 'RENEWAL QUOTATION', IF([Record.Type] = 'Renewal' AND [Record.Status] = 'On Cover', 'RENEWAL POLICY SCHEDULE', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'Quotation', 'MTA QUOTATION', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'On Cover', 'MTA POLICY SCHEDULE', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'Cancelled', 'CANCELLATION', 'QUOTATION')))))))##</h1>
```

Expected outputs:

| Record type | Status | Example rendered title |
| --- | --- | --- |
| First Premium | On Cover | `HOMELET INSURANCE POLICY SCHEDULE` |
| First Premium | Quotation | `HOMELET INSURANCE QUOTATION` |
| Renewal | Quotation | `HOMELET INSURANCE RENEWAL QUOTATION` |
| Renewal | On Cover | `HOMELET INSURANCE RENEWAL POLICY SCHEDULE` |
| Adjustment | Quotation | `HOMELET INSURANCE MTA QUOTATION` |
| Adjustment | On Cover | `HOMELET INSURANCE MTA POLICY SCHEDULE` |
| Adjustment | Cancelled | `HOMELET INSURANCE CANCELLATION` |
| Unmatched combination | Any | `HOMELET INSURANCE QUOTATION` |

Evidence lesson: do not test `[Record.Type] = 'MTA'`; use `Adjustment` and return MTA wording for presentation.

## Title Placement Correction

The reviewed schedule temporarily placed the same lifecycle formula in a top-right header title and in the main `<h1>` below the header. The supplied screenshot confirmed that this duplication is not the normal layout.

Approved layout:

```html
<div class="schedule-header">
  <div class="schedule-brand">...</div>
  <div class="schedule-meta">
    <div class="schedule-meta-subtitle">Policy ##[PolicyReference]##</div>
  </div>
</div>

<h1>BRAND NAME ##IF(...)##</h1>
```

The top-right area holds concise metadata. The single main title below the branded header carries the lifecycle wording.

## Version 22 Evidence Boundaries and Required Tests

1. The suffix rules are stable, but each example System ID must still exist in the target product with the stated type.
2. The title mapping and fallback are approved from the supplied example; brand text is product/client-specific.
3. Generate at least one record for every mapped lifecycle combination and confirm the returned title.
4. Test a MultiPage record with at least two properties and confirm the whole intended block repeats twice without visible GroupBy markers.
5. Confirm combined totals sit outside GroupBy and per-property values remain in row context.
6. Confirm the title appears only once and that long brand/title combinations wrap cleanly.
7. Formula Tester success does not replace final document generation; test the saved template against real target records before release.

# Version 23 Rules API Evidence (2026-09-22)

## EXAMPLES:rules-api-evidence

## Source Register

| Source | Observed finding | Evidence status |
| --- | --- | --- |
| `01-bca3d0bd-e7f7-46c7-ace1-a042c1213b4e.png` supplied 2026-09-22 | API client configured for `POST https://api.schemeserve.com/rules`; API Key auth uses key name `x-api-key` added to the header; visible response is `403 Forbidden`. | Direct screenshot evidence of an attempted request. It does not prove successful authentication, endpoint acceptance, or rule creation. |
| User-supplied rule condition/action ID lists, 2026-09-22 | Numeric mappings for 33 condition types and 34 action types. Pasted entries for condition IDs 33 and 48 contain stray HTML. | Approved internal mapping source for v23. Normalized mappings are owned by `BUILD:rules-api-generation`. Runtime acceptance has not been demonstrated in the supplied evidence. |
| User-supplied Rules API JSON example, 2026-09-22 | Top-level product/context, state, priority, lifecycle scope, condition-array, and action-array structure. | Approved structural example. Example identifier and configuration values are not defaults or reusable constants. |
| User clarification, 2026-09-22 | `schemeId` and `insurerId` are examples; the goal is for AI to transform a product specification into JSON that can create rules in a product through the API. | Approved intent and interpretation. |

## API-Client Screenshot Evidence

The supplied screenshot directly shows:

| Visible item | Value |
| --- | --- |
| Method | `POST` |
| URL | `https://api.schemeserve.com/rules` |
| Authorization type | API Key |
| Key name | `x-api-key` |
| Placement | Header |
| Visible result | `403 Forbidden` |

The API key value is masked and must remain secret. The `403 Forbidden` result is negative evidence: it shows that this particular visible attempt was not authorized or accepted. The screenshot contains no successful response body and does not establish create-response fields.

## Normalized Supplied Payload

The user's example contained Markdown emphasis around `false`. Removing that presentation markup produces valid JSON:

```json
{
  "schemeId": 14992,
  "insurerId": 4297,
  "enabled": false,
  "priority": 0,
  "caseRecordType": "All",
  "caseRecordStatus": "Quotation",
  "conditions": [
    {
      "conditionTypeId": 33,
      "operator": "Equal_To",
      "testValue": "",
      "parameters": []
    }
  ],
  "actions": [
    {
      "actionTypeId": 32,
      "parameters": []
    }
  ]
}
```

## Evidence-Based Interpretation

| Payload element | Evidence-based meaning | Boundary |
| --- | --- | --- |
| `schemeId: 14992` | Example target product/scheme identifier. | Not a fixed value; replace with the target product's actual ID. |
| `insurerId: 4297` | Example insurer/context identifier. | Not a fixed value; the evidence does not show how Any Insurer is encoded. |
| `enabled: false` | The example rule is disabled. | Does not prove the API's default or a universal build standard. |
| `priority: 0` | The example explicitly submits priority zero. | Does not prove universal priority semantics or default ordering. |
| `caseRecordType: "All"` | The example supplies the literal record-type token `All`. | Other accepted record-type tokens are not evidenced here. |
| `caseRecordStatus: "Quotation"` | The example supplies the literal status token `Quotation`. | Other accepted status tokens are not evidenced here. |
| `conditionTypeId: 33` | Maps to `Always Run`. | The mapping is user supplied; runtime creation was not demonstrated. |
| `operator: "Equal_To"` | One observed API operator token. | Do not derive the spelling of other comparison operators from UI labels. |
| condition `testValue: ""` | No test value is supplied for this Always Run example. | Other conditions may require values. |
| condition `parameters: []` | No parameters are supplied for this Always Run example. | Does not prove empty parameters are valid for another condition type. |
| `actionTypeId: 32` | Maps to `Decline`. | The mapping is user supplied; runtime creation was not demonstrated. |
| action `parameters: []` | No parameters are supplied for this Decline example. | Does not prove empty parameters are valid for another action type. |

Read together, the example represents a disabled Quotation-stage rule with an Always Run condition and a Decline action in the supplied target context. This describes the intended payload, not a confirmed saved or executed rule.

## Mapping Normalization Evidence

Two pasted condition-list entries contained visible HTML residue:

```text
33" selected="selected = Always Run
48"`>Client Status
```

They are normalized in the build standard as:

```text
33 = Always Run
48 = Client Status
```

No numeric IDs were inferred or renumbered. The full normalized condition and action tables are maintained once in `BUILD:rules-api-generation` to avoid mapping drift across documents.

## Example-to-Production Boundary

The example proves the supplied structure, field types, and one condition/action pairing at the level of approved internal notes. It does not prove:

- successful authentication or submission;
- the response schema or created rule ID;
- operator tokens other than `Equal_To`;
- parameter schemas for other condition/action IDs;
- how multiple conditions are combined;
- how multiple actions are ordered;
- whether the endpoint accepts one object or a batch array;
- the full allowed values for record type and status;
- how insurer-independent rules are represented;
- update, delete, enable, or reorder operations.

## Required Next Evidence

1. Capture a successful authenticated request and redact the API key.
2. Preserve the exact submitted body, HTTP status, and response body.
3. Retrieve or inspect the created rule in Rule Builder and compare every field.
4. Runtime-test the condition and action at the stated lifecycle scope.
5. Capture one successful parameterized example for each condition/action family needed by the product specifications.
6. Record validation failures as well as successes so the AI can distinguish missing, malformed, and unsupported values.
