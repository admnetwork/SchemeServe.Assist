# SchemeServe Build & Configuration Standards

Document version: v23
Original split date: 2026-06-30
Latest update: 2026-09-22 (Rules API payload generation, condition/action type IDs, and AI release guardrails)
Owner: Jess
Source history: originally split from an earlier combined grounding draft; that source name is historical and does not change this document's v22 status.

Version note: headings for Versions 12-23 later in this document record the source history of individual rules. They do not represent the current document version; this file is v23 throughout.

## Document Map

| Document | Owns | Cross-Reference Prefix |
| --- | --- | --- |
| SchemeServe Core Grounding | Stable platform concepts, terminology, entity relationships, workflow skeletons, guardrails, governance, and open gaps. | `CORE:` |
| SchemeServe Build & Configuration Standards | Practical product-build order, question-set/system-ID standards, rating-file standards, Rules & Referrals standards, permissions, reports, and build rules. | `BUILD:` |
| SchemeServe Examples & Evidence Pack | Uploaded examples, screenshots, rating-file evidence, worked mappings, and source register. | `EXAMPLES:` |

Maintenance rule: one fact should have one owner. Other documents should reference that owner instead of copying the full explanation.

## Scope

This document owns practical SchemeServe build guidance: product build order, question-set setup, System-ID conventions, Risk Groups/Matrix principles, rating-file construction, Rules & Referrals standards, endorsements, documents, reports, permissions, and business rules.

For stable definitions and workflow context, see `CORE:`. For uploaded examples and evidence, see `EXAMPLES:`.

## BUILD:product-build-order

The build standards below assume the definitions and high-level workflow context in `CORE:`.

## Product Architecture and Build Order

SchemeServe product architecture is built from configurable components. Product building should start from a product specification that has been agreed and signed off by the right people before build work begins. Product building is low-code/no-code from the builder's point of view, but the components use technical configuration languages and formats behind the scenes: question sets use JSON, rating uses CSV files with C#-style formula logic, reports are SQL-backed but built through the front end, and documents use HTML and CSS.

The Help Centre "How to Build a Product" article defines a seven-step build order:

1. Start from a signed-off product specification.
2. Create the product and add settings.
3. Build the question set.
4. Create Risk Groups after the Question Set and before rating, based on the rating sections.
5. Build the rating file.
6. Configure Rules & Referrals.
7. Create endorsements.
8. Create documents.
9. Create reports.

This order matters because later components depend on earlier components:

| Build Dependency | Why It Matters |
| --- | --- |
| Product specification before build | The specification defines the questions, rating sections, rules, endorsements, documents, reports, and dependencies. Without it, builders risk rework and inconsistent decisions. |
| Question set before rating | Rating files use question system IDs, so key questions and IDs need to exist before rating can be configured reliably. |
| Risk Groups before rating | Risk Groups are created after the Question Set but before the rating file, based on the rating sections that need to appear in the matrix. |
| Question set before Rules & Referrals | Rules & Referrals commonly depend on question answers and system IDs. |
| Rating before documents | Documents often need answers and outputs from the rating file, such as premiums, fees, calculated values, endorsements, or risk-group results. |
| Rating and rules before reports | Reports should be built after the data, calculations, statuses, and workflow outcomes they need are understood. |
| Endorsements before document finalisation | Documents may pull endorsement text using endorsement-related system IDs. |

After those steps, the source guidance says to test thoroughly. When satisfied, the product can be made visible, which makes it live immediately.

### Component Model

| Component | Purpose | Important Configuration Notes |
| --- | --- | --- |
| Product settings | Define product-level behaviour and access. | Settings include general, payments, localisation, advanced, accounting, and sharing areas. |
| Question set | Defines the data capture journey. | Low-code/no-code configuration using JSON behind the scenes; includes standard inputs, client fields, hidden fields, file uploads, tables, MultiPage questions, triggers, validations, and calculation questions. |
| Risk Groups | Define rating/matrix sections used by the rating file. | Created after the Question Set and before the rating file; built based on the rating sections in the product specification. |
| Rating file | Calculates premiums, fees, rates, commissions, IPT, covers, values, and other outputs. | CSV-based with C#-style formula logic; imported into SchemeServe; tied to product/insurer and possibly record type. |
| Rules and referrals | Define conditional workflow and control behaviour. | Public source confirms referral and decline rules exist, but detailed rule configuration requires additional source material. |
| Endorsements | Define additional policy wording. | Endorsements use identifiers and HTML formatting; can be attached using rules or rating file actions. |
| Documents | Generate PDFs and dynamic documents. | HTML/CSS-based document configuration; documents can pull endorsement text and other system-ID values. |
| Reports | Produce operational, bordereau, claims, payment, and accounting outputs. | SQL-backed reporting built through the front end; reports can be standard, bespoke, or custom and can be amended. |

### Configure a Question Set

Question set configuration is where SchemeServe builders define the questions, hidden/support fields, calculation fields, MultiPage structures, and system IDs that downstream components will depend on. Because the question set is built before rating files in the product-build sequence, system IDs should be designed and checked here before rating, rules, documents, reports, or bordereaux are configured.

A System ID is the stable configuration name used to reference a question, hidden field, calculation row, or other configured value from rating files, rules, documents, and reports.

| Task | Practical Rule |
| --- | --- |
| Choose question types deliberately. | The type controls input behaviour and downstream usability. |
| Use client-linked types for client-profile data. | When capturing client identity or contact data, use the matching `Client.*` control type so SchemeServe writes the answer into the client profile. Keep the question `formName` as a separate, valid, non-reserved System ID. |
| Build system IDs as part of question-set design. | Every question, hidden/support field, calculation field, and MultiPage child that downstream configuration will reference needs a stable system ID. |
| Add triggers where follow-up data is conditional. | Use triggers to show relevant extra questions. |
| Add validations for warning conditions. | Use validations to warn before referral/review scenarios. |
| Use hidden fields for calculation support. | Hidden questions can hold values used in rating or renewal logic. |
| Use MultiPage for repeated risks. | Use MultiPage when the same question set repeats for multiple insured items. |
| Use row charges for MultiPage calculations. | A per-risk calculation should be built as a row charge inside the MultiPage. |

#### Demo Question-Set JSON Evidence

For the demo Property Owners question-set JSON example, see `EXAMPLES:demo-question-set-json`.

#### Client-Linked Question Types

Client identity and contact answers must use the corresponding client-linked question type when the answer should populate the SchemeServe client profile automatically.

| Data Being Captured | Required Question Type / Exported `controlType` | Build Rule |
| --- | --- | --- |
| Company or organisation name | Client Company Name / `Client.CompanyName` | Use for the client's legal or trading company name. Do not use generic `Text` when this answer should populate the client profile. |
| Person or customer name | Client Contact Name / `Client.ContactName` | Use for the named individual or principal contact. Do not use generic `Text` when this answer should populate the client profile. |
| Client address | Client Address / `Client.Address` | Use for a full client address including postcode. |
| Client date of birth | Client Date of Birth / `Client.DOB` | Use for an individual's date of birth where required by the approved product specification. |
| Client email | Client Email / `Client.Email` | Use for the client-profile email address. |
| Client phone | Client Phone / `Client.Phone` | Use for the client-profile landline or general phone number. |

The UI question-type label and exported `controlType` are not the question's System ID. For example, a question may use `formName: ProposerName` with `controlType: Client.CompanyName`. Check the `formName` independently against the reserved-ID registry.

Where the business requirement says only "client name", first determine whether it means a company/organisation or a person. Use Client Company Name for the former and Client Contact Name for the latter. If the product supports both individuals and organisations, use approved conditional questions or obtain product-owner confirmation; do not guess which client-profile field should receive the answer.

#### Approved Question-Type Catalogue

The following question types and meanings were supplied as approved internal guidance on 11 August 2026. Labels are SchemeServe UI labels. Do not infer a JSON `controlType` string from a label unless an approved export or specification confirms it.

| Question Type | Purpose |
| --- | --- |
| Address | Full address entry including postcode. |
| Address No Postcode | Address entry excluding postcode. |
| API Callback | Pulls in data via an API call. |
| Checkbox | Allows multiple selections, with one question per answer. |
| Client Address | Predefined client address field. |
| Client Address No Postcode | Client address without postcode. |
| Client Business Description | Short text for business activity or description. |
| Client Company Name | Captures company name in the client profile. |
| Client Contact Name | Captures the customer's or contact's name in the client profile. |
| Client Date of Birth | Date-of-birth entry using a date picker and linked to the client profile. |
| Client Email | Email-address entry linked to the client profile. |
| Client Email and Password | Combined login-style field. |
| Client Mobile Phone | Mobile-number field linked to the client profile. |
| Client Phone | Landline or general phone-number field linked to the client profile. |
| Data Lookup Cascade | Cascading lookup lists, for example country to county to city. |
| Date Picker | Date selector. |
| Download Document | Provides a file for the user to download. |
| Dropdown | Single-choice dropdown list. |
| DVLA Lookup | Looks up UK driving-licence or vehicle details. |
| Employers Reference Number | Captures an employer PAYE reference with slash formatting. |
| Expiry Date | Date entry for expiry fields. |
| File Lookup | References a file lookup list uploaded into SchemeServe. |
| File Upload | Allows a user to upload a file. |
| Free Trial Months | Captures the number of free-trial months. |
| Hidden | Field not shown on the Get Quote journey. |
| Inception Date | Start date of the policy. |
| Initial Payment Amount | Captures the first payment amount. |
| Kilometre | Distance entry in kilometres. |
| Metre | Distance entry in metres. |
| Mile | Distance entry in miles. |
| Money | Currency-value entry. |
| MultiPage | Creates multiple entity pages, for example multiple properties. |
| Number | Numeric input field. |
| Payment Option | Choice of payment methods. |
| Percentage | Input field for percentage values. |
| Percentage of Cover | Percentage field specific to cover. |
| Postcode | Postcode entry field. |
| Postcode Perils Data | Returns peril data based on postcode. |
| Privacy Terms Conditions | Accepts or confirms terms and conditions. |
| Radio | Single-choice radio buttons. |
| Small Title | Small heading text. |
| Spacer | Adds space between elements. |
| Standard Contact Name | Preformatted name field that is not identified by this source as client-profile linked. |
| Table | Displays repeatable data in a table layout, for example claims. |
| Term Choice | Selects a cover term, for example 6 or 12 months. |
| Text | Single-line text field. |
| Text Area | Multi-line text box. |
| Text Capitalized | Text field with automatic capitalisation. |
| Text Validation From Lookup | Text validated against a lookup list. |
| Title | Large heading text. |
| Yes No | Yes/No choice using radio buttons. |
| Yes No Dropdown | Yes/No choice using a dropdown. |

#### System-ID and Naming Conventions

System IDs are the stable configuration names used by SchemeServe components to connect question answers, hidden fields, calculation rows, rating actions, documents, rules, and reports. They are not the same thing as the user-facing question text.

The landlord product workbook shows this distinction clearly. In the `QS` tab, `Question Text` contains user-facing wording such as "When would you like your cover to start?", while `SystemID` contains the configuration name `StartDate`. In the `MP` tab, the child question "Property type" has the local child `SystemID` `PropertyType`; the rating file refers to that same kind of MultiPage answer as `MP_PropertyType`.

#### SinglePage vs MultiPage

| Pattern | Use When | Calculation Pattern |
| --- | --- | --- |
| SinglePage | The question is asked once for the policy or product journey. | Use calculation questions; they appear as matrix rows and can be assigned to risk groups. |
| MultiPage | The same questions must be repeated for multiple risks. | Use MultiPage questions and row charges; calculations occur per repeated item. |

Example: A property owners product may use MultiPage questions for sums insured per property, while legal expenses may be a single-page calculation because it is not calculated per property.

#### MultiPage System-ID Convention

MultiPage may be shortened to `MP` in SchemeServe configuration. `MP` is often used as the system ID prefix for a MultiPage question, which means child questions inside that MultiPage commonly inherit an `MP_` style prefix.

Example:

| Item | Example |
| --- | --- |
| MultiPage question system ID | `MP` |
| Child question | Property type |
| Child system ID | `MP_PropertyType` |

Using `MP` is not mandatory, but it is recommended practice because it makes MultiPage child questions easier to recognise in rating files, documents, rules, and reports.

#### Naming Rules

| Naming Area | Grounding Rule | Source-Backed Examples |
| --- | --- | --- |
| User-facing labels | Treat question text, report column names, and specification labels as display language, not configuration identifiers. | `Question Text`: "Building sum insured"; BDX column: `Building SI`. |
| Question `SystemID` values | Use short, readable names with no spaces. Prefer names that remain understandable out of context. | `StartDate`, `RatesVersion`, `LegalExpensesYN`, `AssumptionsMoreInfo`. |
| Capitalisation | Existing examples use PascalCase or compact mixed-case names. Keep naming consistent within the product. | `PolicyCancelledDetails`, `RiskPostcodeNoSpaces`, `MainEntranceDoorLock`. |
| Type prefixes | Do not add unnecessary Hungarian-style type prefixes such as `txt`, `num`, or `dt` unless a product has an approved local convention requiring them. | Prefer `StartDate` over a guessed `dtStartDate`. |
| Yes/No questions | Use `YN` for Yes/No question system IDs where the product follows that convention. | `LegalExpensesYN`, `ContentsCoverYN`, `ClaimsYN`. |
| Underscores in ordinary IDs | Avoid underscores in ordinary question IDs unless there is a specific SchemeServe convention or generated configuration reason. | `LegalExpensesYN` rather than `Legal_Expenses_YN`. |
| MultiPage parent ID | A MultiPage question can have its own parent `SystemID`; the landlord workbook uses `MP`. | `QS` tab: `Type` = `Multi Page`, `SystemID` = `MP`. |
| MultiPage child IDs in the specification | Child IDs may be recorded locally without the `MP_` prefix in the product specification. | `MP` tab child IDs: `PropertyType`, `BuildingSI`, `Bedrooms`, `ClaimsYN`. |
| MultiPage IDs in rating-file references | Rating-file references may include the MultiPage prefix. Confirm the exact configured ID rather than assuming the local child name is the full reference. | `Answer:MP_PropertyType`, `[MP_BuildingSI_Cover]`, `Answer:MP_ClaimsYN`. |
| Hidden/support questions | Hidden and support fields must exist before rating files, rules, documents, or reports reference them. No single naming convention is proven by the source material. | `RatesVersion`, `DocumentVersion`, hidden postcode support fields. |
| Hidden/support placement | Create supporting hidden questions inside the MultiPage when the value belongs to each MultiPage item, and inside the relevant risk group when the value belongs to that risk group. | Per-property postcode support fields belong inside the MultiPage; risk-group support values belong with that risk group. |
| Risk groups | Use the product's actual risk groups and calculation questions; do not invent risk groups in the rating file. | Buildings, contents, legal expenses, commission, and IPT sections must map to configured targets. |
| Calculation fields and Matrix rows | Calculation targets must use the actual configured Matrix or row-charge System ID. Do not derive the target from a natural-language rating label. | Use `MP_BuildingsSICalc`, not a guessed `MP_BuildingsPremium`. |
| Generated or insurer-specific IDs | Some configured target IDs may include generated numeric suffixes or insurer/risk-group-specific identifiers. Copy these exactly. | `CommissionFromInsurer_12278`. |
| Multipage answer names | Confirm the exact Multipage answer System ID. Similar names are not interchangeable. | The rating file may use `MP_TotalBedrooms` rather than `MP_Bedrooms` or `Bedrooms`. |
| Alarm/security answers | Confirm the exact field used by the rating file. A source label such as burglar alarm type may map to a configured condition that is not the same as the workbook label. | `Answer:MP_AlarmType`, not a guessed `Answer:MP_BurglarAlarmType`. |
| Lookup files and lookup columns | Lookup names must be unique and unambiguous. The source material does not prove one universal column naming standard. | Workbook lookup tabs include `Property`, `Occupation`, `Tennant`, and `Security`; columns include `PropertyType` and `TenantType`. |
| Lookup prefixes | Where two products need similar lookup files, use product-specific prefixes if that is the agreed local convention. | `PO` for Property Owners and `CP` for Commercial Property are examples from user feedback. |
| Reports and BDX columns | Report/BDX labels may be human-readable and spaced. Map them to source System IDs before using them in configuration. | BDX labels include `Record Id`, `Policy Number`, `Gross Premium`, `Record Type`. |

##### System-ID Reference Forms

The same business concept may appear in different forms depending on where it is being used.

| Form | Meaning | Example | Important Handling |
| --- | --- | --- | --- |
| Display text | The wording a user sees on the screen or in a specification. | "What type of burglar alarm do you have?" | Do not use as a configured ID. |
| Specification `SystemID` | The ID recorded against a question or support field in the product specification. | `BurglarAlarmType` | Confirm whether it is single-page or MultiPage before using it in rating. |
| Rating-file condition column | A rating-file column that tests an answer or value. | `Answer:MP_PropertyType` | Must match the live configured ID exactly. |
| Rating-file action target | A rating-file column that sets a fee, rate, cover, value, endorsement, agent, excess, expiry date, or policy term. | `SetRate:MP_BuildingsSICalc` | Must target an existing field, calculation row, row charge, fee, tax, or generated target. |
| Bracketed formula reference | A value pulled into a formula. | `[MP_BuildingSI_Cover]` | Use the correct suffix for the required value type. |
| Suffix form | A System ID plus a suffix that selects a value form. | `StartDate_DateValue`, `TotalPremium_Result` | Wrong suffixes can produce wrong values even when the base ID is correct. |

##### Naming Guardrails

| Guardrail | Why It Matters |
| --- | --- |
| Do not infer configured IDs from natural-language labels. | Labels such as "buildings premium" do not prove that `MP_BuildingsPremium` exists. |
| Do not assume similar IDs are interchangeable. | `MP_TotalBedrooms`, `MP_Bedrooms`, and `Bedrooms` may be different fields or only one may exist in the configuration. |
| Do not assume the workbook's local MultiPage child ID is the full configured ID. | The workbook may show `PropertyType`, while the rating CSV uses `MP_PropertyType`. |
| Do not invent calculation-row IDs. | Calculation rows such as `MP_BuildingsSICalc`, `MP_ContentsSICalc`, and `MP_AlarmTypeBuildingCalc` must come from the Matrix or rating-file evidence. |
| Do not remove generated numeric suffixes. | IDs such as `CommissionFromInsurer_12278` may identify a specific configured target. |
| Do not use a suffix just because it looks plausible. | Use `_Cover`, `_Value`, `_Result`, `_DateValue`, `_Rate`, and related suffixes only where the target value type requires them. |
| Do not treat report column labels as source IDs. | Report labels are often formatted for readers and need mapping back to configured fields. |

##### Worked Mapping Example: Landlord Product

| Business Concept | Specification Evidence | Rating File Evidence | Grounding Interpretation |
| --- | --- | --- | --- |
| Cover start date | `QS` tab: `StartDate` | `IF([StartDate_DateValue]<#2026-11-01#,'0','1')` | Date versioning uses the `StartDate` system ID with the `_DateValue` suffix. |
| Property type | `MP` tab: `PropertyType` | `Answer:MP_PropertyType` | Rating uses the MultiPage-prefixed answer name. |
| Building sum insured | `MP` tab: `BuildingSI` | `[MP_BuildingSI_Cover]`; `SetCover:MP_BuildingsSICalc` | The answer value and the Matrix calculation row are different IDs. |
| Buildings rate target | Not proven by the display label alone | `SetRate:MP_BuildingsSICalc` | The rate is set on the actual Matrix calculation row. |
| Bedrooms | `MP` tab: `Bedrooms` | `Answer:MP_TotalBedrooms` | The configured ID must be confirmed; the local child label is not enough. |
| Burglar alarm | `MP` tab: `BurglarAlarmType` | `Answer:MP_AlarmType` | Source labels may map to different configured condition IDs. |
| Commission | Rating/business requirement | `SetRate:CommissionFromInsurer_12278` | Generated or insurer-specific target IDs must be preserved exactly. |

## Rating and Underwriting Build Standards

### Rating Files

Rating files are CSV files imported into SchemeServe. They use answers from the question set to drive calculations and populate the matrix tab. They can be uploaded, downloaded, overwritten, and amended in Admin > Rates and Fees.

In a typical product build, rating is organised around three record-specific rating files: First Premium, MTA/Adjustment, and Renewal. These files are often very similar because they use the same core product questions, rating sections, and calculated outputs. The differences are usually record-specific commercial or lifecycle adjustments. For example, an MTA rating file may use a cheaper policy fee than the First Premium file, while a Renewal rating file may include an uplift, index-linking, or other renewal increase.

#### Rating File Types by Record

| Rating File Type | Used For | Typical Difference From the Core Rating Logic |
| --- | --- | --- |
| First Premium / New Business | Initial quote-to-cover transaction and first premium calculation. | Usually contains the base new-business premium, fees, commission, IPT, risk-group outputs, and first-policy document/report support values. |
| MTA / Adjustment | Mid-term changes to an existing policy or record. | Often similar to First Premium but adjusted for the remaining term, MTA difference values, pro-rata behaviour, and sometimes a lower policy fee. |
| Renewal / RNL | Renewal quote or renewal processing. | Often similar to First Premium but may include renewal increases, index-linking, renewal counters, endorsement reset/removal logic, or changed renewal policy fees. |

The Help Centre describes four high-level rating-file build steps:

1. Start with an empty CSV.
2. Calculate the base premium, fee, or rate.
3. Add loads and discounts.
4. Add commission, policy fee, and IPT, then upload.

### Rating File Build Guidance

Rating files should be built from the product's question set and product specification. The rating file should not invent system IDs, question answers, lookup file names, risk groups, or output fields.

The 2026-06-29 rating-file comparison adds an important practical rule: when a correct rating file is provided, it should be treated as high-value source material for the actual implementation shape of rating. A product specification may describe the intended rating logic, but the rating file shows how that logic is represented in SchemeServe for the selected product, insurer, and record type.

Rating-file evidence can confirm:
- the exact calculation-row System IDs used on the Matrix
- whether the file is built as vertical rating blocks or as wider combined tables
- which fields are populated with `SetCover`, `SetRate`, `SetFee`, or `SetValue`
- which question answers are used as `Answer:` conditions
- whether percentages are represented as whole-number rates or decimal multipliers
- which date field controls rate versioning
- which commission, IPT, policy fee, add-on, load, and discount rows must be present
- which Multipage child System IDs are actually used
- which record type and insurer the file applies to

Do not treat a natural-language rating label as enough to create a rating file target. For example, "buildings premium" or "contents premium" in a source specification does not prove that a target such as `MP_BuildingsPremium` or `MP_ContentsPremium` exists. The target must be the actual configured calculation or row-charge System ID, such as `MP_BuildingsSICalc` or `MP_ContentsSICalc`, where those are the live Matrix row IDs.

#### Rating Dependency Chain

| Stage | What Happens | Output |
| --- | --- | --- |
| Question set | Questions, hidden support fields, calculation questions, MultiPage child questions, and risk-group fields are created with system IDs. | Source data and target fields for rating. |
| Rating file CSV | The CSV references question-set system IDs, lookup files, formulas, and rating actions. | Calculated values, fees, rates, cover values, endorsements, excesses, and support values. |
| Matrix outputs | Rating outputs populate the matrix and calculation rows. | Premiums, fees, risk-group values, row charges, and calculated outputs. |
| Rules & Referrals | Rules run after the rating file and can use question-set answers and calculated outputs. | Referral, decline, document, email, endorsement, or other configured workflow actions. |
| Documents and reports | Documents and reports use question answers, record/policy values, and calculated outputs. | Schedules, invoices, bordereaux, management reports, and other outputs. |

Rules can technically override or change a calculation after the rating file runs, because rating files run before rules. However, rating logic should normally be kept in rating files, with answers stored in the question set and referenced by system ID. This keeps Rules & Referrals simpler and easier to maintain.

#### Matrix Evidence

For screenshot-backed Matrix examples, see `EXAMPLES:matrix-screenshot`.

#### Recommended Rating File Structure

| Section | Purpose | Typical Content |
| --- | --- | --- |
| Setup/defaults | Prepare fields used later in the file. | Reset values, set default covers/fees/rates, populate support fields. |
| Conditions | Test question-set answers or system values. | `Answer:` columns, date comparisons, row-count checks, lookup checks. |
| Lookups | Pull external rating data. | Territory, occupation, construction, sanctions, product-specific rates, broker/agent values. |
| Base calculations | Calculate base premium, fees, rates, or cover. | `SetFee:`, `SetRate:`, `SetCover:`, formulas. |
| Loadings/discounts | Apply increases or decreases. | Percentage loadings, discounts, minimum premiums, caps/floors. |
| Taxes/fees/commission | Add IPT, policy fees, commission, or risk-group commission. | Fee/rate/commission output rows. |
| MTA/RNL handling | Adjust calculations for mid-term adjustment and renewal behaviour. | MTA days, annual days, renewal counters, endorsement reset/removal. |
| Outputs | Write final values to target fields. | Matrix outputs, hidden support values, excesses, endorsements, document/report support fields. |

#### Rating File Block Structure

Reviewed rating files may be built as focused vertical blocks rather than as one large wide table. In this structure, each rating section has:

1. A header row containing one action or a small group of related condition/action columns.
2. One or more rows containing formulas, answer conditions, rates, fees, or output values.
3. A separator row before the next rating block.

This pattern makes each piece of rating logic easier to read, test, and compare. It also reduces the risk that a future builder will mix unrelated actions into a single wide row and obscure which conditions apply to which outputs.

Example block pattern:

```csv
"SetCover:RatesVersion"
"IF([StartDate_DateValue]<#2026-11-01#,'0','1')"

################################################################################

"SetCover:MP_BuildingsSICalc"
"[MP_BuildingSI_Cover]"

################################################################################

"Answer:RatesVersion","Answer:MP_PropertyType","SetRate:MP_BuildingsSICalc"
"0","Detached House","0.15"
"1","Detached House","0.175"
```

Interpretation:
- `SetCover:RatesVersion` sets a version field before it is used in conditional rows.
- `SetCover:MP_BuildingsSICalc` copies the building sum insured into the Matrix calculation row.
- `Answer:RatesVersion` and `Answer:MP_PropertyType` condition the rate selection.
- `SetRate:MP_BuildingsSICalc` sets the rate on the actual buildings sum insured calculation row.

Do not assume that a single wide CSV with all possible action columns is the expected style. Use the structure shown by the correct rating file for the product/insurer/record type being built.

#### Rating File Table Separators

In rating files, `#` is used to move onto the next rating table, with an empty row above and below.

Recommended layout pattern:

```csv
...rating table rows...

#

...next rating table rows...
```

Do not treat `#` simply as a free-form comment convention. Its documented use here is to separate/move onto the next rating table.

#### Lookup File Guidance

Lookup files are preferred for reusable rate tables and reference data. Where possible, avoid hard-coding rate values directly into the rating file. If a rate changes, the lookup file can be updated without rebuilding the surrounding rating-file logic, which makes maintenance easier and reduces the risk of accidental changes to unrelated rating sections.

| Principle | Explanation |
| --- | --- |
| Use lookups for reusable external data. | Lookup files are appropriate for rating data such as territory, occupation, construction, sanctions, broker/agent-specific values, or other table-driven values. |
| Prefer lookup files over hard-coded rates. | Store reusable rates in lookup files rather than embedding every rate value directly in the rating file. This keeps rate changes easier to maintain. |
| Use unique lookup names. | Names must be unique enough that the rating file clearly references the intended file. |
| Prefix where similar files exist. | Use prefixes such as `PO` and `CP` where multiple products need similar lookup files. |
| Do not invent lookup structure. | Lookup columns should be taken from the product specification or source data. |
| Validate no-match behaviour. | The rating file should define what happens when a lookup does not find a match, such as referral, decline, default value, or error handling. |

#### Rating File Build Rules

| Rule | Reason |
| --- | --- |
| Build the question set before the rating file. | The rating file needs question-set system IDs and target fields. |
| Create support fields before referencing them. | `SetCover`, `SetFee`, `SetRate`, `SetValue`, rules, documents, and reports need existing targets. |
| Use actual configured calculation IDs. | Rating actions must target existing calculation questions or row charges such as `MP_BuildingsSICalc`, not invented descriptive IDs. |
| Preserve the rating file's block style. | If the correct file uses focused vertical blocks, follow that pattern rather than collapsing all actions into one wide table. |
| Keep calculations in rating files where possible. | Rating files run before rules and are easier to manage for calculation logic. |
| Use Rules & Referrals for workflow/control logic. | Rules should handle referrals, declines, documents, emails, endorsements, exceptions, and operational controls. |
| Use exact system IDs and suffixes. | Typos, spaces, and wrong suffixes can break calculations or produce wrong values. |
| Confirm the versioning date source. | Rate-version logic should use the product's intended date question, such as `StartDate_DateValue`, where the rating file confirms it. |
| Use the rating-file percentage convention. | In reviewed rating files, NCD, alarm discounts, claims loads, commission, and IPT can be represented as whole-number rates such as `-10`, `25`, or `30`, not decimal multipliers. |
| Standardise risk-group loads and discounts as loads. | Create risk-group load/discount fields as loads, then use the sign in the rating file to control the effect: `5` means a 5% load and `-5` means a 5% discount. |
| Include required commission, IPT, policy fee, and add-on sections. | A base premium table alone is not a complete rating file when the product also requires financial controls. |
| Use row-count checks for tables/MultiPage data. | Avoid formula errors when rows are blank or absent. |
| Test each rating table before adding the next. | Errors compound quickly in rating files. |

### Rating File Configuration Primitives

The Help Centre describes rating-file actions as column-header instructions. These actions tell SchemeServe what to test, set, calculate, include, remove, or overwrite while the rating file is being processed.

The grounding document should treat these as core rating-file vocabulary. They are not incidental examples; they are the basic verbs used to configure rating behaviour.

#### Core Action Types

| Action | What It Does | Typical Input / Target | Example Pattern | Notes |
| --- | --- | --- | --- | --- |
| `Answer:` | Conditional column. If the answer to the question is true, SchemeServe moves to the next column/action in that row. | A question system ID or supported value reference. | `Answer:Destination` | Used to branch rating logic based on captured data. |
| `SetFee:` | Sets the amount to a calculation question or fee field. | Numeric/money output. | `SetFee:BasePremium` | Commonly used for premiums, fees, policy fees, and other monetary amounts. |
| `SetRate:` | Sets the rate to an amount. | Numeric rate output. | `SetRate:MP_BuildingSICalc` | Often used where the matrix calculation applies a rate to a cover value. |
| `SetCover:` | Populates a question with a number. | Numeric question, money question, hidden number, calculation value. | `SetCover:MP_BuildingSICalc` | Commonly used for hidden calculated values, rounded excesses, dates converted to day counts, renewal counters, and sums insured. |
| `SetValue:` | Populates a question with a value. | Text, dropdown value, Yes/No value, or other value field. | `SetValue:CompanyName` | Use where the target is a value rather than a fee/rate/cover amount. |

Rating-file comparison note: do not choose `SetFee` or `SetRate` based only on whether the business concept sounds like money. Use the action expected by the configured calculation row. For example, a reviewed rating file used `SetCover:MP_BuildingsSICalc` to populate the sum insured and `SetRate:MP_BuildingsSICalc` to apply the property-type rate. It did not create a separate invented `SetFee:MP_BuildingsPremium` target.

#### Operational Actions

| Action | What It Does | Example Use |
| --- | --- | --- |
| `SetAgentId` | Changes or sets the agent using a numeric account ID or a hidden question containing the numeric account ID. | Route a case to a different agent based on conditions. |
| `SetExpiryDate` | Sets the policy or record expiry date from a formula. | Add months or days to an inception/start date. |
| `SetPolicyTermMonths` | Forces the policy term length in months. | Force annual policy length with `12`. |
| `SetMinNet` | Sets a minimum premium for the record as a whole. | Enforce a minimum net premium across cover groups. |
| `SetRiskGroupMinNet:xxxx` | Sets a minimum premium for a specific risk group. | Enforce a risk-group-specific minimum premium. |
| `SetExcess:` | Sets a standard excess amount where the excess has been created under Claim Types. | Override a standard excess amount for a named excess. |

#### Endorsement Actions

| Action | What It Does | Important Constraint |
| --- | --- | --- |
| `IncludeEndorsement` | Includes endorsements from the rating file by listing endorsement IDs in rows below. | The source notes this applies endorsements at policy level, even for MultiPage. |
| `RemoveEndorsement` | Removes a specific endorsement. | Can be conditioned, for example by record inception date. |
| `RemoveAllEndorsements` | Removes all endorsements. | The source gives renewal-rating examples where endorsements are removed during renewal logic. |

#### Modifiers and Special Behaviour

| Modifier / Pattern | Meaning | Where It Applies |
| --- | --- | --- |
| `|OVERWRITE` | Overwrites an existing value rather than preserving the prior value. | Used in examples such as `SetCover:HiddenMTADays|OVERWRITE`. |
| `|OVERRIDE` | Overrides locked rates/fees where lock rates are enabled and a rate or fee must still change. | The source says this is used with `SetRate` and `SetFee`, not needed for `SetCover`. |
| `_RowCount` condition | Checks whether a table or MultiPage question has rows before formulas use row data. | Use before formulas that depend on table or MultiPage rows. |
| `PreviousAnswer_...` | Refers to a previous answer/value in some adjustment or cancellation contexts. | The source says this is needed in some cancelled adjustment rules where `ResultBefore` or `CoverBefore` is not read. |

#### Worked Rating Patterns

| Pattern | Configuration Shape | Purpose |
| --- | --- | --- |
| Set a base fee | `SetFee:PolicyFee` with a fixed amount or formula. | Set policy fees or premium-related fees. |
| Set a hidden calculation value | `SetCover:HiddenAge` with a date formula. | Calculate and store derived values for later rating conditions. |
| Rate differently by broker/agent | Use `AccountRef` or `[Agent.AccountRef]` with `SetFee:` / `SetRate:`. | Apply broker- or agent-specific fees, commission, or routing logic. |
| Avoid table errors | `Answer:TableName_RowCount` before table-dependent formulas. | Prevent formulas from running when a table is blank. |
| Pro-rate an MTA | Use hidden day-count fields such as MTA days and annual days. | Calculate remaining term or annual term values for MTA rating. |
| Apply a renewal rule | Increment hidden renewal counter with `SetCover:Policy_Renewal_Count`. | Condition rules differently for first year versus later renewals. |
| Remove renewal endorsements | Use `RemoveAllEndorsements` or `RemoveEndorsement` in renewal rating. | Reset or change endorsement wording at renewal. |
| Handle locked rates | Use `SetFee:PolicyFee|OVERRIDE` or `SetRate:...|OVERRIDE`. | Change rates/fees even when lock rates are enabled. |
| Set date-sensitive rates | Use formulas that compare `Policy.InceptionDate` or other dates. | Support insurer/binder rate changes from a specified date. |
| Calculate MTA days | Use `SetCover:HiddenMTADays|OVERWRITE` with policy renewal and record inception dates. | Establish remaining policy term for MTA pro-rata logic. |
| Calculate annual days | Use `SetCover:HiddenAnnualDays|OVERWRITE` with policy renewal and inception dates. | Establish annual term days, including leap-year-sensitive pro-rata logic. |
| Use cancellation previous values | Use `PreviousAnswer_...` values where Cancelled status does not read `ResultBefore` or `CoverBefore`. | Support cancellation adjustment rules, rating, and documents. |
| Batch renewal checks | Use `Policy.DoNotAutoRenew` where needed to identify batch-renewed records. | Trigger batch-renewal-specific logic. |
| Set excesses | Use `SetExcess:Excess Name` after the standard excess has been created under Claim Types. | Configure standard excess values. |

#### Worked Rating-File Example

For the landlord First Premium rating-file CSV example, see `EXAMPLES:landlord-rating-file-csv`.

#### Configuration Rule

When documenting a rating file, always identify:

1. The condition columns, usually `Answer:` columns.
2. The action columns, such as `SetFee:`, `SetRate:`, `SetCover:`, or `SetValue:`.
3. The target system IDs.
4. The suffixes used to retrieve values.
5. Whether the row is setting a fee, rate, cover, value, endorsement, agent, excess, expiry date, or policy term.
6. Any modifiers such as `|OVERWRITE` or `|OVERRIDE`.
7. Any defensive checks, especially table row counts, null checks, and divide-by-zero handling.
8. Whether the target is a question, hidden support field, Matrix calculation row, Multipage row charge, risk-group commission field, policy-level fee, or tax field.
9. Whether the rate or discount is expressed as a whole-number rate or a decimal multiplier in the reviewed rating file.
10. Whether a date/version formula uses a question date such as `StartDate_DateValue`, a policy date such as `Policy.InceptionDate`, or another record date.
11. Whether each financial control section is present: base rating, loads, discounts, add-ons, policy fee, commission, IPT, and record-type-specific adjustments.

#### Rating File Comparison Checklist

When comparing an AI-generated rating file with a correct rating file, check the following before accepting the generated file:

| Check | What to Compare | Failure Signal |
| --- | --- | --- |
| File shape | Vertical block sections versus one wide combined table. | Generated file collapses unrelated sections into one wide header row when the rating file uses block sections. |
| Target IDs | Every `SetCover`, `SetRate`, `SetFee`, and `SetValue` target. | Generated file contains descriptive target names that do not exist in the rating file. |
| Condition IDs | Every `Answer:` column. | Generated file uses a plausible but wrong field such as `MP_Bedrooms` instead of `MP_TotalBedrooms`. |
| Version logic | Version date field, threshold date, and output values. | Generated file uses a different date field or effective date. |
| Percentage convention | NCD, alarm, claims, commission, IPT. | Generated file uses decimal multipliers where the rating file uses whole-number rates. |
| Financial completeness | Policy fee, add-ons, commission, IPT. | Generated file calculates base rates but omits required finance sections. |
| Multipage handling | `MP_` fields and row-charge targets. | Generated file assumes all rating targets belong inside the Multipage or uses the wrong child ID. |
| Record type | First Premium, MTA/Adjustment, Renewal. | Generated file uses generic logic without record-specific fee, pro-rata, or renewal differences. |
| Insurer specificity | Insurer-specific commission/rate IDs. | Generated file ignores insurer-specific generated IDs such as `CommissionFromInsurer_...`. |
| Separator structure | Divider rows and table boundaries. | Generated file removes boundaries that make rating tables testable and maintainable. |

### System-ID Suffixes

Add suffixes to the end of system IDs to retrieve the required value type. Suffixes are needed when a rating formula pulls data from one configured field into another, usually inside square brackets such as `[MP_ContentsSI_Cover]`.

Do not add value suffixes to command targets such as `SetCover:`, `SetFee:`, `SetRate:`, or `SetValue:` unless the configured target itself genuinely includes that suffix. A command target identifies the field being set; a bracketed reference identifies the value being pulled.

| Pattern | Correct? | Reason |
| --- | --- | --- |
| `SetCover:MP_BuildingSI_Cover` | No | The command target should be the configured field to set, not a suffixed value reference. |
| `SetCover:MP_BuildingSI` | Yes | `SetCover:` targets the configured field. |
| `[MP_ContentsSI_Cover]` | Yes | The square-bracket reference pulls the cover value from `MP_ContentsSI`. |
| `[MP_ContentsSI]` | Usually no | A bracketed reference normally needs a suffix so SchemeServe knows which value form to retrieve. Omitting the suffix can cause an error or pull the wrong value. |

| Suffix | Value Type | Example / Notes |
| --- | --- | --- |
| `_Cover` | Numeric/Money | The amount entered in a calculation question. |
| `_Value` | Text | The answer value, such as Yes/No. |
| `_Fee` | Numeric/Money | The fee set some rows above in the rating file. |
| `_Result` | Numeric/Money | The result of a calculation, such as `TotalPremium_Result`; for example, the result of a percentage applied to a sum insured. |
| `_DateValue` | Date | Date answer/value. |
| `_CoverBefore` | Numeric/Money | Pulls through the previous record's answer on a calculation question. |
| `_Rate` | Numeric/Money | The rate set some rows above in the rating file. |

### Underwriting and Referral Concepts

The public Help Centre confirms referrals and declines can be built as rules, validations can warn users, and policy activity logs can record who cleared a referral. Public SchemeServe product material also states the platform supports rating and underwriting automation and control over underwriting authority levels.

User feedback confirms that referral authority levels are set when referral rules are built, usually on a 1-10 numeric scale, and that users have referral authority levels. If the user's authority level is not high enough, they cannot clear the referral. Exact product thresholds, referral queues, underwriter permissions, sign-off rules, and product-specific underwriting guidelines still require product-specific confirmation.

### Rating File Guardrails

| Guardrail | Reason |
| --- | --- |
| Use suffixes carefully in square-bracket references. | Suffixes determine which value form is pulled, such as `_Cover`, `_Value`, or `_Result`. Missing suffixes in bracketed references can cause errors, while adding suffixes to command targets such as `SetCover:` can target the wrong field. |
| Set fields to zero before rating on them. | The source says this avoids picking up previous data when requoting. |
| Test each rating section after building it. | Rating files are complex and errors can cascade. |
| Check row counts before using table data. | A formula using a blank table can error. |
| Handle division by zero. | A formula dividing by zero can error unless an IF condition handles it. |
| Do not invent Matrix calculation targets. | Rating files must set the actual configured calculation rows or row charges. |
| Use rating-file CSV examples as authoritative implementation evidence. | Correct rating files show real System IDs, generated commission IDs, action choices, and format conventions. |
| Preserve whole-number rate conventions where shown. | In reviewed rating files, NCD, alarm discounts, claims loads, commission, and IPT are whole-number rates. |
| Confirm rate-version date fields. | Use `StartDate_DateValue`, `Policy.InceptionDate`, or another field only when the source confirms the correct control date. |
| Include financial control sections. | A rating file is incomplete if it omits required policy fee, add-on, commission, or IPT sections. |
| Preserve exact Multipage condition names. | `MP_` prefix alone is not enough; the full configured condition ID must match. |
| Use the exact policy-length values expected by rules/rating files. | The source says values such as `3-Month`, `6-Month`, and `1-Year` may be required even if displayed differently in the quote journey. |
| Preserve casing for `PreviousAnswer`. | The source says `PreviousAnswer` must use the correct upper/lower case spelling. |
| Use `|OVERRIDE` only with `SetRate` and `SetFee`. | The source says it is not needed for `SetCover`. |
| Use exact policy-length values in rules and rating. | Policy Length Period values must use forms such as `3-Month`, `6-Month`, `9-Month`, and `1-Year`, even if displayed differently in the quote journey. |
| Use `PreviousAnswer` with exact casing. | `PreviousAnswer` can be used in rules, rating, and documents, but not reports; casing must be exact. |
| Use `|OVERRIDE` only where needed for locked rates/fees. | When lock rates are enabled, rules may fail to update locked rates/fees; `|OVERRIDE` is used with `SetRate` and `SetFee`, not `SetCover`. |

### Rules & Referrals Configuration

Rules & Referrals are configurable logic built in SchemeServe's Rule Builder. They can be simple or complex and are built from dropdown-selected IF conditions and THEN actions. Because rules are configured per product, there is no fixed universal list of every possible rule that may exist on a product.

Rules can trigger referrals, decline policies, generate documents, generate or send email templates, apply endorsements, send emails, set answers, set rates/fees/cover, set excesses, set commissions, and perform other configured actions. Common practice is to keep rating in rating files, store answers in the question set, and use question-set system IDs in rules. This keeps rules more basic and easier to maintain.

Rules can be scoped by product, insurer, record type, and status. They are not scoped by individual user as a primary rule scope.

#### Rule Builder Flow

| Step | Action |
| --- | --- |
| 1 | Log in as an Administrator. |
| 2 | Go to Admin. |
| 3 | Open Rule Builder. |
| 4 | Search/filter for the relevant product, insurer, type/status scope, or combination. |
| 5 | Select New Rule. |
| 6 | Add IF conditions using the plus button in the IF box. |
| 7 | Add THEN actions using the plus button in the THEN box. |
| 8 | Save the rule. |
| 9 | Enable the rule. |

The Help Centre recommends building referral rules first. Document generation and endorsement rules can be built after referral rules.

Referral authority levels are set each time a referral rule is built. Levels are numeric from 1-10; in practice, levels 8-10 are most commonly used to avoid unnecessary management overhead. A user must have a referral authority level equal to or higher than the referral rule level to clear the referral.

#### Rule Examples

For uploaded Rules & Referrals screenshots and worked examples, see `EXAMPLES:rules-screenshots`.

#### Rule Run Order

Rules run in this order:

| Order | Scope |
| --- | --- |
| 1 | Any Insurer, Any Type |
| 2 | Any Insurer, Specified Type |
| 3 | Specified Insurer, Any Type |
| 4 | Specified Insurer, Specified Type |

#### Record-Type Rule Patterns

Rules can be configured by record type or across record types. When building MTA and Renewal rules, the Help Centre describes two main patterns:

| Pattern | How It Works | When Useful |
| --- | --- | --- |
| Record-type dropdown | Use the dropdown at the top of the rule builder to specify the record type. | Useful when the rule clearly belongs to one record type. |
| Any Type plus condition | Build rules under "Any Type" and add a formula condition to run only for a specific record. | Keeps all rules in one area, which can make management easier. |

#### Condition Families

The Rule Builder includes many dropdown condition types. Important condition families include:

| Condition Family | Purpose |
| --- | --- |
| Answer/result/cover conditions | Use question answers, calculation results, cover values, percentages, or full-term cover values as conditions. |
| Formula conditions | Use formulas for custom logic, including record type checks such as First Premium, Adjustment, or Renewal. |
| Agent/client/group conditions | Use agent, client status, agent groups, client groups, or policy groups. |
| Date conditions | Use days/months/years between dates, policy/record created dates, inception dates, on-cover dates, or formula date comparisons. |
| Lookup conditions | Use answer lookups, postcode lookups, table row lookups, or "not in file" checks. |
| MultiPage/table conditions | Use MultiPage child answers, table columns, row counts, and table column totals. |
| Claims conditions | Use claims loss ratio or other claim-related conditions where configured. |
| Risk group conditions | Use risk group cover, risk group net, or insurer-specific risk group checks. |

#### Action Families

The Rule Builder includes many dropdown action types. Important action families include:

| Action Family | Purpose |
| --- | --- |
| Referral/decline actions | Refer a policy at a selected authority level or decline a policy based on configured conditions. |
| Document actions | Generate documents or generate and send documents to agents/clients. |
| Communication actions | Send emails, email templates, welcome emails, HTTP posts, or other configured communications. |
| Endorsement actions | Include or remove endorsements by identifier. |
| Group actions | Add agent, client, or policy groups. |
| Rating-like actions | Set answer, cover, fee, rate, excess, minimum net premium, non-standard cover, commissions, and risk group values. |
| Lookup actions | Set answers or case references from lookup files, including next-and-delete patterns used for custom policy numbers. |
| API actions | API requests can be built in rules, although the Help Centre notes it is common practice to build them into rating files. |

Rule-building considerations:

| Area | Guidance |
| --- | --- |
| Referral reasons in email | Use the referral-reasons system ID in Send Email rule actions when a referred case email should include the reasons. |
| MTA cover checks | Use `Get Cover (full term)` for MTA rules that need the full-term cover value rather than only the MTA change amount. |
| Agent groups | Use `Has Group` as a condition when rules depend on agent groups. |
| Backdated on-cover cases | `[Record.OnCoverDate] > [Record.InceptionDate]` can be used to trigger actions where a case has been placed on cover after the inception date. |
| Policy vs record created date | `[Policy.CreatedDate]` refers to when the policy was first created; `[Record.CreatedDate]` refers to when the individual record was created. |
| MP/table row numbering | The first row in an MP/table question is `Row#0`, not `Row#1`. |
| MP formula conditions | Formula conditions with MP answers may need to be formatted like table-row references and may require separate rules for expected row counts. |
| Insurer-specific excess rules | Excess rules must be set per insurer level; avoid "Any Insurer" where the rule needs a specific insurer excess. |
| Renewal insurer switching | A product setting under the Advanced tab can rerun set-lowest-rates at renewal if current insurers decline, where enabled. |
| Sanctions check | A rule/referral pattern may check whether a name appears in a sanctions list and refer or stop the workflow if there is a match. |
| Cancellation status caveat | If a cancellation uses `Pending`, rules configured only at `Cancelled` will not trigger until/unless the record reaches `Cancelled`; cancellation fee handling must be configured carefully. |

#### Rules & Referrals Product-Spec Guidance

Each product should have its own product specification and should be built independently. This makes maintenance easier because rules & referrals can be understood in the context of that product's insurers, record types, statuses, documents, rating files, and authority model.

Recommended product-spec fields:

| Field | Purpose |
| --- | --- |
| Rule name | Human-readable name for the configured rule. |
| Scope | Product, insurer, record type, and status where the rule applies. |
| Condition | IF logic or dropdown condition used. |
| Action | THEN action, such as Refer, Decline, Generate Document, Send Email, Include Endorsement, Set Fee/Rate/Cover/Answer, Set Excess, Set Risk Group Commission, or Add Group. |
| Referral authority level | Required where the rule creates a referral. |
| System IDs used | Question-set or system IDs referenced by the rule. |
| Owner/approver | Person/team responsible for approving the rule. |
| Notes | Any implementation caveats, testing notes, or dependencies. |

## Core Build Tasks

### Build a Product

| Step | Task | Output |
| --- | --- | --- |
| 1 | Start with a signed-off product specification. | Agreed build blueprint. |
| 2 | Create the product and configure settings. | Draft product shell. |
| 3 | Build the question set. | Data capture journey and system IDs. |
| 4 | Create Risk Groups based on the rating sections. | Matrix/rating structure. |
| 5 | Build and upload rating files. | Matrix calculations and pricing outputs. |
| 6 | Configure Rules & Referrals. | Workflow controls and referral/decline behaviour. |
| 7 | Create endorsements. | Endorsement wording and identifiers. |
| 8 | Build documents. | Dynamic documents and PDFs. |
| 9 | Build reports. | Operational, bordereau, claims, finance, or bespoke outputs. |
| 10 | Test thoroughly. | Validated product. |
| 11 | Make product visible when approved, if the product is intended to be externally live. | Live product or internal back-office product. |

### Use a Product Specification

Experienced SchemeServe builders start from a product specification and get it signed off by the correct people before build work begins.

The current rough template includes tabs for:

| Template Tab | Purpose |
| --- | --- |
| `Question_Set` | Pages, question text, system IDs, field types, UI controls, allowed values, required flags, triggers, and calculation flags. |
| `Rules_Conditions` | Rules/referrals, conditions, outcomes, and authority levels. |
| `Endorsements_HTML` | Endorsement references, rule triggers, and HTML wording. |
| `Rating_Matrix` | Rating sections, rating items, system IDs, rates/values, conditions, output calculation IDs, and rating notes. |
| `Documents_HTML` | Document names, insurer/document triggers, CSS, HTML, and PDF upload notes. |
| `BDX_Reports` | Report columns, system IDs, and descriptions. |
| Lookup file tabs | Lookup file names/values used by rating or rules. |

Known template caveat: the uploaded rough template includes a typo in `Client.CompnayName`. The finished standard spec should correct this before it is used as a model.

### Upload or Change a Rating File

| Task | Practical Rule |
| --- | --- |
| Upload path | Admin > Rates and Fees. |
| Required selections | Select product and insurer, then browse and upload the CSV. |
| Download current version | Use the most recently uploaded rating file for the insurer/product combination. |
| Amend calculations | Download the CSV, update it, save, then upload the new version. |
| Record type handling | The source says separate rating files can be used for every record type, or the same file can be uploaded to all three sections. |

### Build a Rating File from a Product Specification

| Step | Practical Rule | Evidence Needed |
| --- | --- | --- |
| 1. Confirm record type and insurer | Identify whether the file is First Premium/New Business, MTA/Adjustment, Renewal, or another record-specific file, and which insurer/product combination it belongs to. | Product spec, Rates & Fees setup, existing rating file. |
| 2. Confirm target Matrix rows | List the actual calculation questions, Multipage row charges, risk-group commission fields, fees, add-ons, and tax targets. | Question set, Matrix configuration, correct rating file. |
| 3. Map source labels to configured IDs | Translate business labels such as buildings premium, contents NCD, alarm discount, or legal expenses into actual target IDs. | Rating file, question set, product spec. |
| 4. Set support/version fields first | Add blocks for fields such as `DocumentVersion` and `RatesVersion` before conditional rating tables rely on them. | Rating file or approved versioning rule. |
| 5. Populate calculation covers before rates | Use `SetCover` to set the cover/base amount on the relevant calculation row where required. | Existing rating file or Matrix row configuration. |
| 6. Add conditional rate blocks | Use `Answer:` columns for conditions such as version, property type, bedrooms, NCD, alarm type, or claims. | Product spec and actual question System IDs. |
| 7. Add fees, add-ons, commission, and IPT | Include policy fee, add-on fees, commission-from-insurer rows, and IPT where required. | Correct rating file, insurer/risk-group configuration. |
| 8. Preserve percentage conventions | Use whole-number rates where the rating file uses whole-number rates. Do not convert to decimals unless the source requires it. | Correct rating file or approved rating standard. |
| 9. Preserve block separators | Keep rating blocks separated so each section can be tested independently. | Correct rating file style. |
| 10. Test and compare | Compare generated output to a known-good rating file before upload where available. | Correct rating file and test quote results. |

Do not generate an upload-ready rating file from a product specification alone if the required calculation-row System IDs are missing. In that case, produce a draft mapping and ask for the existing question set, Matrix rows, or a sample rating file.

### Create an Endorsement

| Step | Action |
| --- | --- |
| 1 | Navigate to Admin > Endorsements. |
| 2 | Go to conditions and select Add New. |
| 3 | Add identifier, title, and body. |
| 4 | Add HTML formatting where needed. |
| 5 | Save changes. |

Endorsements are normally given a four-digit identifier, such as `0001`, and that identifier is used by rules to trigger the endorsement being attached to the policy.

### Build a Report

| Step | Action |
| --- | --- |
| 1 | Go to the Reports admin area. |
| 2 | Select New Report. |
| 3 | Select report type. |
| 4 | Create the report. |
| 5 | Name it clearly on the General tab. |
| 6 | Set the date range. |
| 7 | Create conditions. |
| 8 | Create columns. |
| 9 | Save and run. |

Common report-type guidance from the Reports article:

| Reporting Need | Typical Report Type |
| --- | --- |
| Premium and bordereaux | Cases by Inception |
| Renewals | Cases by Expiry |
| Claims | All or Settled |
| Premium/payment audit | Premium/Payment Audits Transactions |

## Configuration Principles

### SchemeServe Is Configuration-Driven

The public Help Centre repeatedly frames SchemeServe behaviour as configured through admin areas rather than hardcoded product behaviour.

| Principle | Meaning |
| --- | --- |
| Build order matters. | Settings, questions, rating, rules, endorsements, documents, and reports should be built in a controlled order. |
| Question sets are foundational. | Rating files, documents, reports, triggers, validations, and rules depend on captured answers and system IDs. |
| Rating files calculate. | Premium and related values are calculated in CSV rating files imported into SchemeServe. |
| Rules decide workflow behaviour. | Rules and referrals should be treated as formal control logic. |
| Documents and endorsements are data-driven. | Documents can use system IDs to pull dynamic values and endorsement wording. |
| Reports should be designed for the purpose. | Date basis, report type, conditions, and columns must match the business question. |
| Visibility is release control. | Making a product visible makes it live immediately. |

### Settings Areas

| Settings Area | Grounded Description |
| --- | --- |
| General | Organisation details and branding. |
| Payments | Payment options and methods, including recurring payments and external payment gateways according to the source article. |
| Localisation | Currency preferences, postcode/country wording, and localisation parameters. |
| Advanced | Advanced features including permissions and automated workflows. |
| Accounting | Digit access and fields such as tolerance amounts. |
| Sharing | Access permissions and collaboration capabilities when product sharing is enabled. |

## Business Rules

This section records explicit rules grounded in the current source material.

### Build and Release Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Follow the seven-step build order unless there is a known reason not to. | The Help Centre lists the build sequence from product settings through reports. |
| Start from a signed-off specification. | User feedback confirms the biggest build mistake is not working from a spec; experienced builders get the spec signed off before build begins. |
| Create Risk Groups after the Question Set but before rating. | Risk Groups are built based on rating sections. |
| Test before release. | The build guide explicitly tells users to test after completing the seven steps. |
| Treat visibility as immediate release. | Setting a product to visible makes it live immediately. |
| Recognise internal-only products. | Some clients use products as internal back-office products and never expose them externally. |

### User Levels, Permissions, and Authority Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Workflows differ by user type. | SchemeServe clients can be MGAs, brokers, or insurers, and each may use different workflows. |
| Permissions control portal behaviour. | Broker and client portal capabilities depend on product/user settings. |
| Claims can be reported externally only when allowed. | Clients or brokers can report claims if settings allow; otherwise claims are recorded by permitted SchemeServe users. |
| Cancellations are restricted. | Cancellations can only be performed by SchemeServe users such as admins or underwriters; brokers/customers can request cancellation through notes or other communication. |
| Referral clearance depends on authority. | Referrals have authority levels and users have referral authority levels; a user cannot clear a referral above their authority level. Example: a level 9 user cannot clear a level 10 referral. |
| Referral authority levels are set on referral rules. | Levels are numeric from 1-10; levels 8-10 are most commonly used in practice to avoid extra management overhead. |
| Rules & Referrals scope should be documented by product. | Rules can be scoped by product, insurer, record type, and status; they are not primarily scoped by individual user. |
| User levels should be documented per product. | The grounding document should record which user levels can quote, bind/FP, MTA, renew, cancel, report claims, clear referrals, manage reports, and close accounting periods. |

#### User-Level Permissions Example

For the uploaded permissions matrix example, see `EXAMPLES:permissions-matrix`.

### Question Set Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Use triggers for conditional follow-up questions. | Triggers can show questions based on answers. |
| Use validations for warnings. | Validations add warnings when certain answers are selected. |
| Start manually configured dropdowns with `- Select -`. | This prevents the first substantive option from appearing pre-selected. Required manual dropdowns must validate this prompt value and show `Please complete question`. |
| Use MultiPage when the same questions repeat for multiple risks. | MultiPage is described as a larger version of a table. |
| Use row charges for MultiPage calculations. | MultiPage calculations such as sums insured are added as row charges. |
| SinglePage calculation questions appear on the matrix tab. | They can be assigned to a risk group using the Rates tab. |
| Put add-ons after the main risk pages and before Claims. | The normal customer-facing sequence is Client details; main risk/MultiPage page(s); Add-ons on their own page; Claims; Additional information. |

### Rating Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Rating files must be CSV files. | The Rating File article says rating files are standard CSV files imported into SchemeServe. |
| Rating files are uploaded by product/insurer combination. | Upload uses Admin > Rates and Fees, selecting product and insurer. |
| Three record-specific rating files are normally expected. | User feedback confirms First Premium, MTA/Adjustment, and Renewal rating files are usually very similar but can differ for record-specific fees, pro-rata adjustment logic, or renewal increases. |
| Use separate or shared rating files by record type as needed. | The source says either pattern is possible. |
| Set fields to zero before rating on them. | Avoids picking up previous data when requoting. |
| Test after each rating section. | Stated as a best practice. |
| Use row-count guards before table-dependent formulas. | Avoids errors when table data is blank. |
| Handle possible zero values in division formulas. | Prevents formula errors. |
| Use actual configured calculation-row IDs. | Rating-file comparison shows that invented descriptive IDs are unsafe; target IDs must exist in the Matrix/question set. |
| Treat correct rating files as high-value evidence. | A correct rating file confirms exact section structure, target IDs, formulas, and whole-number versus decimal rate conventions. |
| Prefer lookup files for reusable rate values. | Reusable rating data should be held in lookup files where possible so rate changes can be made by updating the lookup file rather than hard-coding values throughout the rating file. |
| Preserve vertical block structure where shown. | Reviewed rating files can use separate action blocks divided by `################################################################################`; this should not be collapsed without evidence. |
| Use the correct versioning date field. | Rating-file comparison showed `StartDate_DateValue` controlling versioning; do not substitute `Policy.InceptionDate` unless that is the approved source. |
| Use whole-number rates where the rating file does. | NCD, alarm discount, claims load, commission, and IPT may be set as `-10`, `25`, `30`, or `12`, not decimal multipliers. |
| Standardise risk-group loads and discounts as loads. | Add risk-group load/discount fields as loads, then use positive or negative values in the rating file: `5` means a 5% load and `-5` means a 5% discount. |
| Include commission, IPT, policy fees, and add-ons where required. | A rating file that only sets base rates is incomplete for upload or use if these controls are required. |
| Confirm Multipage condition IDs exactly. | Similar-looking IDs such as `MP_Bedrooms` and `MP_TotalBedrooms` are not interchangeable. |
| Confirm generated commission IDs exactly. | Targets such as `CommissionFromInsurer_12278` are configuration-specific and must not be guessed. |
| Use exact expected policy term values in rules and rating. | Values such as `1-Year` and `3-Month` may be required. |
| Use `PreviousAnswer_XXXX` for some cancelled adjustment references. | The source says cancelled status may not read certain `Before` values. |
| Use `|OVERRIDE` only for `SetRate` and `SetFee`. | Source says it is not necessary for `SetCover`. |

### Endorsement Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Endorsements use identifiers. | The identifier is used in rules to trigger attachment to a policy. |
| Endorsements should be HTML-formatted when needed. | Formatting is preserved when pulled through to documents. |
| Documents can pull endorsements through system IDs. | System IDs include policy-level, MultiPage/property-level, summary, and full endorsement versions. |
| `IncludeEndorsement` from rating applies at policy level. | The Rating File article notes this applies even for MultiPage. |

### Reporting Rules

| Rule | Source-Supported Detail |
| --- | --- |
| Use Inception Date for bordereaux-style and policy-based reporting. | Digit Reports date basis guidance. |
| Use Transaction Date for finance, reconciliation, and month-end reporting. | Digit Reports date basis guidance. |
| Summary reports can export to PDF and CSV. | Digit Reports article. |
| Detailed reports export to CSV only because of data volume. | Digit Reports article. |
| Reconcile before insurer settlement runs. | Digit Reports best practice. |
| Do not close periods too early. | Digit Reports warns to ensure reconciliation, report review, and adjustment investigation are complete. |


---

# Version 12 Addendum (2026-07-28)

## Canonical Naming Standard

Question FormNames should describe reusable business concepts rather than scheme-specific implementations.

Preferred examples:

| Business Concept | Form Name |
|---|---|
| Client Address | No approved canonical FormName currently documented; confirm a non-reserved ID before build. |
| Property Address | `PropertyAddress` |
| Buildings Sum Insured | `BuildingsSI` |
| Contents Sum Insured | `ContentsSI` |
| Loss of Rent | `LossOfRentSI` |

Avoid:

- `ClientName` (reserved in the registry supplied on 4 August 2026)
- `ClientAddress` (reserved in the registry supplied on 4 August 2026)
- `CorrespondenceAddress` (reserved)
- `PO_ClientAddress`
- `CommercialClientAddress`
- `HouseholdClientAddress`

# Version 14 Reserved System ID Update (2026-08-04)

## Reserved System IDs

The following registry was supplied as approved internal guidance on 4 August 2026. These System IDs are reserved and must not be used as question `formName` values when building a question set.

Match candidate IDs against the exact registry values before generating or importing question-set JSON. Preserve the registry strings exactly, including spaces, punctuation, capitalisation, and apparent legacy or test wording. Do not infer a replacement from a reserved name. Use an approved canonical FormName or obtain confirmation where no replacement is documented.

```text
ADGlass_IfPresent
Agent.AccountRef
Agent.Address
Agent.Id
Agent.Name
Agent.RegulatedBy
AgentLogo
BPAYCustomerRefNo
BPAYHorizontal
BPAYLogoBlackHorizontal
BPAYLogoBlack
BPAYLogoHorizontal
BPAYLogo
BPAYMerchantBillerCode
BPAY
BrokerAddress
BrokerEmail
BrokerId
BrokerName
BrokerTelephone
BuildingsTotal
BusinessDescription
ClericalWorkersTotal
Client.Firstname
Client.LoginName
Client.Surname
Client.TemporaryPassword
Client.Title
ClientAddress
ClientEmail
ClientId
ClientMobile
ClientName
ClientTelephone
ConsequentialLoss_Select
ContentsTotal
CorrespondenceAddress
CoverSummary
CreationDate
CreditsRaised
CurrencySymbol
CurrentDate
CurrentYear
DD_Amount
DD_BankAccountName
DD_BankAccountNo
DD_BankSortCode
DD_CollectionDay
DD_DateFirstCollection
DD_FirstPaymentAmount
DD_Guarantee
DD_InitialPaymentAmount
DD_Logo
DebitsRaised
DirectorsAndOfficers_IfPresent
DirectorsAndOfficers_Text_IfPresent
DocumentId
EmployerLiability_IfPresent
Excess_1_Accidental Damage
Excess_1_Aircraft
Excess_1_Amusement Arcade
Excess_1_Armed Robbery
Excess_1_Attempted Break-in
Excess_1_Break-in
Excess_1_Broken Dog
Excess_1_Broken
Excess_1_Burst Pipes/Tanks
Excess_1_Business Interruption
Excess_1_Claim broked
Excess_1_Directors and Officers
Excess_1_Employers Liability
Excess_1_Executive Liability
Excess_1_Explosion
Excess_1_Fidelity Guarantee
Excess_1_Fire/Lightning/Explosion/Aircraft
Excess_1_Fire
Excess_1_Flood Location 1
Excess_1_Flood Location 2
Excess_1_Flood Location 3
Excess_1_Flood Location 4
Excess_1_Flood Location 5
Excess_1_Flood Location 6
Excess_1_Flood Location 7
Excess_1_Flood
Excess_1_Frozen Foods
Excess_1_Glass
Excess_1_Goods In Transit
Excess_1_Impact
Excess_1_Its Broked.
Excess_1_Legal Expenses
Excess_1_Lightning
Excess_1_Loss of Licence
Excess_1_Malicious Damage
Excess_1_Money
Excess_1_Partl;y broken dog
Excess_1_Personal Accident
Excess_1_Public Liability
Excess_1_Something
Excess_1_Storm
Excess_1_Subsidence
Excess_1_Test
Excess_1_Theft
Excess_1_Vandalism
Excess_1_Water Damage
Excess_1_new claim type
Excess_1_test type
Excess_1_test
Excess_1_type 1
Excess_2_Accidental Damage
Excess_2_Aircraft
Excess_2_Amusement Arcade
Excess_2_Armed Robbery
Excess_2_Attempted Break-in
Excess_2_Break-in
Excess_2_Broken Dog
Excess_2_Broken
Excess_2_Burst Pipes/Tanks
Excess_2_Business Interruption
Excess_2_Claim broked
Excess_2_Directors and Officers
Excess_2_Employers Liability
Excess_2_Executive Liability
Excess_2_Explosion
Excess_2_Fidelity Guarantee
Excess_2_Fire/Lightning/Explosion/Aircraft
Excess_2_Fire
Excess_2_Flood Location 1
Excess_2_Flood Location 2
Excess_2_Flood Location 3
Excess_2_Flood Location 4
Excess_2_Flood Location 5
Excess_2_Flood Location 6
Excess_2_Flood Location 7
Excess_2_Flood
Excess_2_Frozen Foods
Excess_2_Glass
Excess_2_Goods In Transit
Excess_2_Impact
Excess_2_Its Broked.
Excess_2_Legal Expenses
Excess_2_Lightning
Excess_2_Loss of Licence
Excess_2_Malicious Damage
Excess_2_Money
Excess_2_Partl;y broken dog
Excess_2_Personal Accident
Excess_2_Public Liability
Excess_2_Something
Excess_2_Storm
```

Source boundary: the supplied registry ends with `Excess_2_Storm`. Do not infer additional `Excess_2_*` IDs from the `Excess_1_*` pattern; add further IDs only from approved evidence.

The following replacement was separately validated in earlier evidence and is retained only to document the conflict:

| Reserved | Use Instead |
|---|---|
| `CorrespondenceAddress` | `ClientAddress` |

`ClientAddress` is itself present in the reserved registry supplied on 4 August 2026. Therefore, do not use the earlier replacement in a new question set unless current environment validation or newer approved guidance confirms that it is allowed. This is a source conflict that requires resolution.

Import may succeed but Save will fail with:

```json
{
  "CorrespondenceAddress":[
    "SystemId/FormName is invalid"
  ]
}
```

Always validate using the Save API. Import success alone does not show that a FormName is valid.

## Build Standards

### MultiPage

Use MultiPage for repeated insured risks only:

- Properties
- Vehicles
- Locations
- Items

Do not create a Claims MultiPage merely to reproduce a policy-level Table pattern.

### Claims

Policy-level repeatable Claims should normally be implemented using a top-level Table control. A Claims Table cannot be nested inside a risk MultiPage.

The user confirmed on 4 August 2026 that the import-format top-level Claims Table with `ClaimsDetails` and `TotalIncurredClaims` columns is working. Treat that as Property Owners evidence, not a universal Claims schema.

### Property Cover

Where cover differs by property:

Property MultiPage should contain:

- Buildings Cover
- BuildingsSI
- Contents Cover
- ContentsSI
- Loss of Rent
- LossOfRentSI

# Version 15 Question-Set Build Update (2026-08-04)

## Question-Set JSON Generation Corrections

The following corrections come from review feedback on generated Property Owners question-set JSON. Treat them as approved build feedback for the next JSON generation cycle and as superseding earlier demo JSON where the two conflict.

| Area | Correct Build Rule | Avoid |
|---|---|---|
| Help text / tooltips | Default `helpText` to blank. Use it only for neutral question clarification, answer basis, evidence requirements, or completion guidance. | Referral/decline reasons, thresholds, rating or pricing effects, endorsements, authority logic, or other internal outcomes in broker-facing tooltips. |
| Insurers | Set insurers/default insurers where the JSON structure supports it, especially on risk groups and Matrix/rating outputs. Confirm the actual insurer IDs from the product or environment before upload-ready output. | Leaving insurer fields unset, using `Any Insurer` where a specific insurer is required, or inventing insurer IDs. |
| Percentage inputs | Use a Percentage control/type for percentage answers such as flat roof percentage, commission percentage, load/discount percentage, or other user-entered percent values. | Using Number for a value that is explicitly a percentage. |
| Required questions | Preserve `required: true` for mandatory questions and conditional requiredness for triggered follow-up questions. Document conditional requiredness even where SchemeServe JSON needs trigger/rule support to enforce it. | Making required business questions optional because they are not always visible. |
| Add-ons | Add-on selections must include follow-up questions where the cover requires a limit, sum insured, basis, coverage amount, or confirmation. | Only asking `LegalExpensesYN`, `PropertyOwnersLiabilityYN`, or similar Yes/No questions when the cover needs more detail. |
| Manual dropdowns | For a dropdown whose options are entered manually rather than supplied by a lookup file, make the first option exactly `- Select -`. For every required manual dropdown, add a validation: if the answer equals `- Select -`, show `Please complete question`. | Allowing the first real answer option to be pre-populated in the quote journey, or relying on the required flag without the `- Select -` validation. |
| Question-page flow | Use this typical order unless an approved product specification requires a different sequence: Client details; main risk question page(s), including MultiPage risks; Add-ons on a separate page; Claims; Additional information. | Placing add-on questions before the main risk questions or after the Claims page without a supported product-specific reason. |
| Calculation naming | Where a money/cover question feeds a calculation row, use the money question name plus `Calc` for the calculation target. | Using unrelated premium labels or invented calculation IDs. |
| Buildings cover | For standard Property Owners schemes, buildings cover is not optional unless an approved specification explicitly says otherwise. Use a cover-selection dropdown to decide whether the customer wants buildings only or buildings and contents. | Asking `Buildings cover required?` as an optional Yes/No question. |

### Manual Dropdown Standard

Use this rule only for dropdowns whose answer options are configured manually. A dropdown populated from a lookup file is outside this specific rule unless separate approved guidance says otherwise.

| Element | Required Build Treatment |
|---|---|
| First option | Add `- Select -` as the first option. |
| Quote-journey behaviour | The initial displayed value remains a prompt, so the first substantive answer is not treated as the user's selection. |
| Required manual dropdown | Set the question as required and add a validation that tests whether the answer equals `- Select -`. |
| Validation warning | Use the exact warning text `Please complete question`. |
| Optional manual dropdown | Keep `- Select -` first so no substantive option is pre-selected; the required-question validation is not needed unless the question is required under a trigger or other approved condition. |

Logical validation pattern:

```text
IF answer = "- Select -"
THEN show "Please complete question"
```

For a conditionally required dropdown, apply the validation when the question is visible and required. Confirm the actual validator representation from a validated question-set export before producing upload-ready JSON.

### Typical Question-Page Flow

Use the following default sequence for generated question sets unless approved product evidence requires another order:

| Order | Page / Content | Build Guidance |
|---|---|---|
| 1 | Client details | Capture proposer/client details needed for the journey. |
| 2 | Key risk questions | Capture policy-level underwriting questions and the principal insured risks. Use MultiPage here when the same risk questions repeat for multiple properties, vehicles, locations, or items. |
| 3 | Add-ons | Put add-on questions such as Legal Expenses or Public Liability cover on their own page after all key risk questions. Include required follow-ups for limits, sums insured, basis, or coverage detail. |
| 4 | Claims | Capture claims history after the add-on page. Claims should normally use Table controls rather than MultiPage. |
| 5 | Additional information | Capture remaining underwriting or supporting information after Claims. |

This sequence describes the customer-facing question journey. An add-on page must not interrupt either the policy-level or repeated-risk question flow. Hidden, post-quote, Risk Groups, and underwriting configuration may also exist where the product requires them. A Cover Details calculation page is legacy and must not be generated for a new question set.

### Property Owners Cover Selection Pattern

For the Property Owners JSON test scheme, use this cover-selection pattern unless the MGA signs off a different journey:

| Business Need | Preferred Question Pattern | Triggered / Dependent Questions |
|---|---|---|
| Select property cover | Dropdown such as `PropertyCoverSelection` with values `Buildings only` and `Buildings and contents`. | `BuildingsSI` is required for both options. `ContentsSI` is shown and required only for `Buildings and contents`. |
| Capture buildings SI | Money question `BuildingsSI`. | Calculation row/row charge `BuildingsSICalc`; in MultiPage rating references this may appear as `MP_BuildingsSICalc`. |
| Capture contents SI | Money question `ContentsSI`. | Calculation row/row charge `ContentsSICalc`; in MultiPage rating references this may appear as `MP_ContentsSICalc`. |
| Loss of rent | Ask whether loss of rent is required and, if required, capture the sum insured or basis required by the specification. | `LossOfRentSI` and `LossOfRentSICalc` where a money amount feeds rating. |
| Liability add-on | Ask whether liability is required and capture the limit/coverage required, such as property owners liability limit. | A liability limit dropdown or money/limit field, with rating target confirmed from Matrix/rating evidence. |
| Employers liability | Ask whether employers liability is required and capture employee/basis details when selected. | Follow-up questions should support the rating/referral basis in the specification. |
| Legal expenses | Ask whether legal expenses is required and capture any required coverage level or confirmation if the product offers selectable limits. | Flat-fee rating may still use a calculation target such as `LegalExpensesCalc`; do not omit required follow-up detail where the product needs it. |
| Terrorism | Ask whether terrorism is required and capture any required referral, territory, facility, or underwriting detail where specified. | Terrorism selection should trigger referral where the product specification requires it. |

### Calculation Naming Pattern

Use paired naming when a broker-entered amount feeds a calculated Matrix or row-charge value:

| Money / Input Question | Calculation Target | Notes |
|---|---|---|
| `BuildingsSI` | `BuildingsSICalc` | In a MultiPage property schedule, rating-file references may be `MP_BuildingsSI` for the answer and `MP_BuildingsSICalc` for the calculation row. |
| `ContentsSI` | `ContentsSICalc` | Do not use `ContentsPremiumCalc` unless the existing Matrix row is actually named that way. |
| `LossOfRentSI` | `LossOfRentSICalc` | Use where loss of rent is captured as a money amount or cover value. |
| `LiabilityLimit` | `LiabilityLimitCalc` or the existing liability Matrix target | Confirm whether the liability target is a fee, rate, cover, or generated risk-group target. |

The exact configured System ID always wins over the naming pattern. If an existing Matrix export or uploaded rating file uses a different valid target, copy the existing target exactly and record the mapping.

### Requiredness and Conditional Follow-Ups

Question-set JSON should include required flags as part of the generated output, not as an afterthought. Use this rule set:

| Question Category | Requiredness Rule |
|---|---|
| Core proposer, policy, property, and declaration questions | Required unless the product specification explicitly marks them optional. |
| Triggered follow-up questions | Required when their trigger condition is met. Set/reset behaviour must prevent hidden stale answers from rating incorrectly. |
| Money/SI fields for selected cover | Required when the related cover is selected or mandatory. For Property Owners, `BuildingsSI` is required because buildings cover is mandatory. |
| Add-on limits or coverage detail | Required when the add-on is selected and the product needs the detail for rating, referral, documents, or BDX. |
| Required manual dropdowns | First option is `- Select -`; validate `answer = - Select -` with warning text `Please complete question`. |
| Calculation questions and hidden support fields | Usually not broker-required; confirm visibility and required flags from SchemeServe validation. |

### Tooltip / Help Text Standard

Default to no tooltip/help text. Add help text only when neutral wording is needed to:

1. define an unfamiliar term;
2. explain the basis on which the broker should answer;
3. specify evidence or details to provide;
4. clarify a time period, scope, measurement, person, or completion format.

Never use broker-facing `helpText` to expose:

- referral or decline reasons;
- referral or decline thresholds;
- loadings, discounts, rates, premiums, or other pricing consequences;
- endorsements, exclusions, authority levels, or internal review steps;
- the fact that an answer is used for rating, underwriting, referral, fraud, or another internal decision process.

Store those outcomes in the product specification, rating file, Rules & Referrals, endorsements, underwriting notes, and internal tests as appropriate.

Examples:

| Question | Help Text Treatment |
|---|---|
| `Property address` | Usually blank; the label is self-explanatory. |
| `Percentage of flat roof` | May state the basis if needed, such as percentage of total roof area. |
| `Declared rebuild value based on professional valuation within last 5 years?` | Blank unless neutral wording is needed to define an acceptable professional valuation. Do not mention referral thresholds. |
| `Property owners liability limit` | May neutrally explain the limit basis if the answer options are insufficient. Do not state which limit refers. |
| `Number of storeys` | Blank unless approved wording is needed to explain how storeys are counted. Do not state the referral threshold. |
| `Contract value of works` | Blank unless the amount basis needs clarification. Do not state referral or decline thresholds. |

### Trigger Design

Triggers should be based on canonical question names.

Example:

```
BuildingsCover
    ↓
BuildingsSI
```

```
ContentsCover
    ↓
ContentsSI
```

Hidden questions should normally reset when hidden.

## Journey Defaults

Unless specified otherwise:

- First Premium ✔
- MTA ✔
- Renewal ✔

## Broker Information

Do not request broker identity questions.

Use the authenticated SchemeServe Agent wherever possible.

## Save Validation Checklist

If JSON imports but fails to save:

1. Reserved System IDs.
2. Duplicate FormNames.
3. Invalid control configuration.
4. Unsupported JSON.
5. API validation response.

Treat the Save API as the authoritative validator.

## Canonical Question Library

Maintain a shared library of approved FormNames across all schemes to maximise reuse in:

- Rating
- Rules
- Documents
- Reports
- APIs

# Version 16 Property Owners Build Evidence Update (2026-08-04)

## Source Status

Three uploaded Property Owners JSON exports are byte-identical and therefore count as one evidence instance. A separate valid JSON object in `Pasted-text-3-.txt` contains the newer dropdown, page-flow, and claims-table changes. The upload does not explicitly confirm successful import, successful Save, or runtime testing of that revised object.

Use the revised object as implementation evidence and a test candidate. Do not label it upload-ready or approved until the full validation lifecycle is confirmed.

## Revised Page Build Pattern

The revised Property Owners candidate uses this sequence:

| Order | Page | Build Meaning |
| --- | --- | --- |
| 1 | Proposer Details | Client/proposer information. |
| 2 | Policy Details | Policy-wide eligibility and declarations. |
| 3 | Property Schedule | Main repeated insured risks in a MultiPage. |
| 4 | Add-ons | Policy-wide optional covers and their follow-ups. |
| 5 | Claims History | Claims question and conditional claims Table. |
| 6 | Assumptions and Declarations | Final customer-facing confirmations. |
| 7 | Cover Details | Legacy calculation page retained in this historical export; do not copy it into a new question set. |

This is direct historical structural evidence, but the exact page names and declaration placement remain product-specific. The Cover Details row predates the new-editor standard: newly generated question sets use Risk Groups and omit the legacy calculation page. Full lifecycle validation of the remaining historical candidate is still unconfirmed.

## Manual Dropdown Implementation Evidence

### Top-Level Questions

The historical revised JSON candidate had five top-level manual dropdowns. Each began with `- Select -` and contained this earlier JSON validator pattern:

```json
{
  "testQuestionName": "ProposerType",
  "testValue": "- Select -",
  "testType": "EQUAL",
  "testValueType": "String",
  "actionType": "Validation",
  "warningText": "Please complete question"
}
```

The same pattern appears for `PolicyTerm`, `PropertyOwnersLiabilityLimit`, `EmployersLiabilityBasis`, and `LegalExpensesCoverBasis`.

### Editor UI Representation

The uploaded ProposerType screenshot displays:

```text
IF Not equal to - Select -
MESSAGE Please complete question
```

This `EQUAL` representation is superseded for current new-editor generation by the user-confirmed working `NOT_EQUAL` export recorded in `BUILD:Version 19 Validator Serialization Correction`. Retain it only as historical schema evidence.

Do not assume operators are interchangeable between editor or schema versions. For current new-editor prompt validators:

1. When editing in the UI, follow the known working UI pattern from the screenshot.
2. When generating JSON, use `NOT_EQUAL` as shown by the current working export, then follow a fresh export from the same target environment and route.
3. Save and runtime test the prompt state and a substantive selection.
4. Record both representations in review evidence.

### MultiPage Child Questions

The revised Property MultiPage includes seven required manual dropdowns with `- Select -` first:

- `PropertyCoverSelection`
- `PropertyType`
- `OccupancyType`
- `TenantType`
- `ConstructionType`
- `ListedStatus`
- `AlarmType`

None of these child definitions contains a validator in the revised JSON. This candidate therefore does not yet prove compliance with the rule that every required manual dropdown rejects the prompt value.

Release check:

```text
FOR EACH required manual dropdown, including MultiPage children and children of top-level Tables:
  confirm - Select - is the first option
  confirm the prompt cannot pass completion
  confirm the warning is Please complete question where the standard applies
  save the question set
  runtime test both the prompt and a substantive answer
```

Do not invent child-validator syntax if the target export does not demonstrate it. Resolve the gap through the current editor/API and capture a fresh validated export.

## Claims Table Pattern

The revised Claims page provides concrete Table-control evidence:

| Element | Observed Value |
| --- | --- |
| Control | `TableControl` |
| FormName | `Claims` |
| Display trigger | Show when `ClaimsHistoryYN EQUAL Yes` |
| Row limit | 10 |
| Child 1 | `ClaimsDetails`, Text |
| Child 2 | `TotalIncurredClaims`, Money |

Build rules:

1. Treat this as a Property Owners example, not a universal claims schema.
2. Choose claim columns from the signed-off product specification, reporting, BDX, and underwriting requirements.
3. Do not reuse the uploaded UUIDs.
4. Confirm whether dates, claim status, cause, amount outstanding, or other columns are required before release.
5. Test add, edit, delete, maximum-row, MTA, renewal, document, rule, and reporting behaviour where in scope.

The revised candidate removes the earlier separate `ClaimsDetails`, `TotalIncurredClaims`, and `ClaimsCount` top-level fields. Any rating, rules, documents, or reports that referenced those top-level values must be remapped and tested against the Table structure.

## MultiPage and Trigger Schema

The revised JSON uses:

- `children` for MultiPage field definitions;
- question-level `triggers` for top-level questions;
- triggers within MultiPage child objects for row-level conditional fields.

The three byte-identical earlier exports use `columns` and page-level `questionTriggers`. These are evidence of different representations. Do not mechanically rename properties or move triggers without a target-environment export showing the required schema.

Observed revised MultiPage trigger examples include:

| Source | Condition | Target |
| --- | --- | --- |
| `MP_PropertyCoverSelection` | equals `Buildings and contents` | `MP_ContentsSI` |
| `MP_PropertyType` | equals `Block of flats` | `MP_NumberOfUnits` |
| `MP_BuildingWorksYN` | equals `Yes` | description and contract value |
| `MP_UnoccupiedYN` | equals `Yes` | days, inspections, and services-isolated questions |
| `MP_LossOfRentCoverYN` | equals `Yes` | `MP_LossOfRentSI` |
| `MP_BurglarAlarmYN` | equals `Yes` | `MP_AlarmType` |
| `MP_PropertyClaimsYN` | equals `Yes` | `MP_PropertyClaims` |

The child definitions use unprefixed FormNames, while their trigger references and targets use the runtime `MP_` prefix. Preserve this distinction when building rating, rules, and trigger references.

## Rating and Risk-Group Evidence

The earlier and revised artefacts agree on the four MultiPage row charges:

| Input / Cover | Calculation Target | Risk Group |
| --- | --- | --- |
| Buildings SI | `BuildingsSICalc` | Buildings |
| Contents SI | `ContentsSICalc` | Contents |
| Loss of Rent SI | `LossOfRentSICalc` | Loss of Rent |
| Accidental Damage | `AccidentalDamageCalc` | Add-ons |

The revised JSON contains eight risk groups: Main, Buildings, Contents, Loss of Rent, Liability, Add-ons, Terrorism, and Legal Expenses. Numeric insurer and risk-group IDs are environment-specific evidence. Confirm them rather than copying them into a new scheme.

## Version 16 Release Checklist

Before the revised Property Owners candidate becomes the reference implementation:

1. Confirm the source route and schema version used to create the JSON.
2. Import it successfully.
3. Save it successfully and retain the API response.
4. Runtime test page order, conditional visibility, all required dropdown prompts, MultiPage rows, claims rows, and calculations.
5. Test FP, MTA, and renewal visibility.
6. Confirm insurer IDs and risk-group mappings in the target environment.
7. Re-test rating, Rules & Referrals, documents, BDX, and reports affected by the Claims Table change.
8. Capture a fresh export after Save and compare it with the input.

## Unresolved Build Questions

| Question | Required Resolution |
| --- | --- |
| How should required manual dropdown validation be represented inside MultiPage children? | Current editor/API evidence or an approved exception. |
| Why did the earlier candidate JSON record `EQUAL` while the later working new-editor JSON records `NOT_EQUAL`? | Schema/editor-version explanation; current new-editor generation uses the later working `NOT_EQUAL` evidence. |
| Are `children` and `columns` accepted by the same route? | Route/version-specific evidence; do not assume. |
| Has the Claims Table been approved for all downstream mappings? | Signed-off field mapping and end-to-end tests. |

# Version 17 Tooltip and Help-Text Build Standard (2026-08-04)

## Feedback Evidence

The uploaded broker-journey screenshot shows a question tooltip containing `A Yes answer should refer.` The latest approved feedback is that referral reasons and similar internal underwriting content must not appear in tooltips.

This standard supersedes all earlier guidance that allowed underwriting warnings, thresholds, or referral consequences in broker-facing `helpText`.

## Content Decision Rule

```text
IF the question is clear without help text:
  set helpText to an empty string
ELSE IF neutral clarification is required to answer correctly:
  add the minimum approved broker-facing wording
ELSE:
  keep helpText blank

NEVER place internal decision logic in helpText
```

## Allowed and Prohibited Content

| Content Type | Treatment | Example |
| --- | --- | --- |
| Definition | Allowed when needed | `Percentage of the total roof area.` |
| Evidence instruction | Allowed when approved | `Provide the valuation date and valuer.` |
| Answer scope | Allowed when needed | `Include all directors and partners.` |
| Completion format | Allowed when needed | `Enter the amount before VAT.` |
| Referral outcome | Prohibited | `A Yes answer should refer.` |
| Decline outcome | Prohibited | `Decline above GBP 100,000.` |
| Threshold disclosure | Prohibited when it reveals internal action | `Refer above 5 storeys.` |
| Pricing effect | Prohibited | `Used to calculate a claims loading.` |
| Endorsement consequence | Prohibited | `A No answer may apply an endorsement.` |
| Internal processing purpose | Prohibited | `Used for underwriting review.` |

## Property Owners Remediation Inventory

The revised Property Owners JSON contains 17 non-empty help-text values. Two are neutral completion/definition candidates:

- `CompanyRegistrationNumber`: `Required for limited companies.`
- `FlatRoofPercentage`: `Percentage of the total roof area.`

The other 15 expose referral, decline, endorsement, or similar internal outcomes and must be cleared or replaced with approved neutral clarification:

| FormName | Current Non-Compliant Help Text | Required Treatment |
| --- | --- | --- |
| `PreviousInsuranceIssuesYN` | `A Yes answer should refer.` | Clear. |
| `FinancialOrCriminalHistoryYN` | `A Yes answer should refer.` | Clear. |
| `FraudOrNonDisclosureCancellationYN` | `A Yes answer should decline.` | Clear. |
| `InsurableInterestYN` | `A No answer should decline.` | Clear. |
| `Storeys` | `Refer above 5 storeys.` | Clear; add only neutral counting guidance if approved. |
| `GoodStateOfRepairYN` | `A No answer should refer.` | Clear. |
| `BuildingWorksContractValue` | `Refer above GBP 25,000; decline above GBP 100,000 unless agreed.` | Clear; add only neutral amount-basis guidance if needed. |
| `UnoccupiedDays` | `Refer above 30 days; decline above 180 days unless agreed.` | Clear. |
| `ProfessionalValuation5YearsYN` | `May refer where buildings SI exceeds the configured threshold.` | Clear. |
| `MinimumSecurityYN` | `A No answer should refer and may apply an endorsement.` | Clear; define protections separately if needed. |
| `FloodHistoryYN` | `A Yes answer should refer.` | Clear. |
| `SubsidenceHistoryYN` | `A Yes answer should refer.` | Clear. |
| `PropertyOwnersLiabilityLimit` | `GBP 10,000,000 should refer unless agreed.` | Clear. |
| `EmployersLiabilityBasis` | `Manual employees, caretakers, or maintenance staff should refer.` | Clear. |
| `TerrorismCoverYN` | `A Yes answer should refer unless a pre-agreed facility exists.` | Clear. |

Clearing help text does not remove the underlying underwriting rule. Preserve the relevant rule in its authoritative internal configuration and test it independently.

## Review Checks

Review both source JSON and the rendered broker journey. Search help text case-insensitively for at least:

```text
refer
referral
decline
loading
discount
rate
premium
endorsement
underwriting
authority
used for
```

A keyword match requires review rather than automatic deletion: some ordinary question wording may use the same word in a non-internal sense. The reviewer must judge whether the tooltip reveals processing logic or provides neutral completion help.

## Release Gate

Before approving question-set JSON:

1. List every non-empty `helpText` value, including MultiPage and Table children.
2. Confirm each value is necessary for the broker to answer correctly.
3. Remove internal outcomes and thresholds.
4. Confirm the same internal logic remains in Rules & Referrals, rating, endorsements, or the approved product specification.
5. Import and Save the revised question set.
6. Inspect every rendered tooltip in FP, MTA, and renewal journeys where applicable.
7. Capture evidence that no referral, decline, pricing, endorsement, or internal processing text is exposed.

# Version 18 Help-Tip and Validation Separation (2026-08-04)

## Observed Question Configuration

The supplied screenshots show this single question across two editor tabs:

| Property | Observed Value |
| --- | --- |
| System ID | `PreviousInsuranceIssuesYN` |
| Title | `Has cover previously been declined, cancelled, voided, or had special terms imposed?` |
| General > Help tip | `A Yes answer should refer.` |
| Validation operator | `Not equal to` |
| Validation comparison value | `No` |
| Validation message | `A Yes answer should refer.` |

This is duplication. The referral text is not acceptable as a Help tip, but the screenshot provides direct evidence that the same text is configured as a Validation warning.

## Required Remediation

For the evidenced question:

```text
General > Help tip:
  clear the value

Validation:
  retain the approved condition and message
  Save and runtime test both answers

Rules & Referrals:
  confirm an actual referral action exists for the intended answer
```

Expected separation:

| Layer | Expected Treatment |
| --- | --- |
| Question title | Ask for the underwriting fact in neutral language. |
| Help tip | Blank unless neutral clarification is genuinely required. |
| Validation | Display the approved warning for the configured answer. |
| Rules & Referrals | Create and route the actual referral at the approved authority level. |

## Validation Does Not Create the Workflow Outcome

A question Validation and a referral rule are separate controls. A warning such as `A Yes answer should refer.` may inform the user, but the case is only referred if the required Rules & Referrals configuration performs that action.

Build review must therefore trace each intended outcome:

```text
question answer
  -> Validation warning, if approved for the journey
  -> Rules & Referrals condition
  -> Refer action and authority level
  -> runtime outcome and audit evidence
```

Do not infer the referral rule from the warning text.

## Operator and Export Boundary

The editor screenshot records `Not equal to No`. No post-Save JSON export for this specific Validation was supplied. Do not invent its JSON `testType`, reverse the operator, or copy the manual-dropdown validator structure.

Before generating equivalent JSON:

1. Save the configuration in the target environment.
2. Export the question set.
3. locate the validator for `PreviousInsuranceIssuesYN`;
4. record its exact JSON representation;
5. import, Save, and runtime test the generated equivalent.

## Duplicate Outcome-Message Check

During question-set review, compare non-empty Help tips against Validation messages. Flag exact or near-duplicate wording when it contains internal outcomes.

Examples requiring review:

| Help Tip | Validation Message | Treatment |
| --- | --- | --- |
| `A Yes answer should refer.` | `A Yes answer should refer.` | Clear Help tip; retain Validation only if approved. |
| `Refer above 5 storeys.` | `The answer requires referral.` | Clear Help tip; verify whether the Validation wording is approved and the referral rule exists. |
| Neutral measurement guidance | Referral warning | Keep the neutral Help tip if necessary; the Validation remains a separate control. |

## Version 18 Release Checks

1. Inspect the General and Validation tabs for every underwriting question.
2. Remove referral, decline, pricing, endorsement, and internal-processing text from Help tips.
3. Confirm approved Validation warnings remain attached to the correct question and condition.
4. Confirm each intended referral or decline has a separate Rules & Referrals action.
5. Check the rule's record type, status, insurer, authority level, and run order where applicable.
6. Save and runtime test triggering and non-triggering answers.
7. Inspect the rendered FP, MTA, and renewal journeys in scope.
8. Capture a post-Save export and audit evidence before promoting the pattern.

# Version 19 Multiple-Answer Build Standard (2026-08-04)

## Non-Nesting Rule

Do not build a Table inside a MultiPage. SchemeServe does not support a Table as a child of a MultiPage question.

Compliant example:

```text
Claims History page
  ClaimsHistoryYN
  Claims Table
```

Non-compliant example:

```text
Property MultiPage
  PropertyAddress
  Claims Table   <- not supported inside MultiPage
```

This rule explains why the working policy-level Claims Table is valid while repeated per-property records require another pattern.

## Control Selection Decision

| Requirement | Use | Do Not Use |
| --- | --- | --- |
| Select exactly one option | Dropdown or another approved single-answer control | A Dropdown for “select all that apply.” |
| Select several options from a known fixed list | Checkbox-type question | Multiple independent Dropdowns that obscure the multi-select intent. |
| Add an unknown or variable number of rows outside MultiPage | Table, where supported by the journey | A fixed set of numbered questions without a business reason. |
| Capture a bounded number of repeated answers within each MultiPage item | Numeric/count driver plus triggered questions | A nested Table. |
| Capture multiple attributes for every repeated item inside MultiPage | Bounded driver plus a repeated, numbered group of follow-ups | A checkbox list when each item needs its own attributes. |

Dropdown questions are single-select. Do not configure or describe them as multi-select.

## Driver-Question Pattern

Use a driver question when repeated detail must be captured inside a MultiPage and the product specification defines a workable maximum.

Conceptual build logic:

```text
Driver: How many items apply to this risk?

count >= 1 -> show Item 1 questions
count >= 2 -> show Item 2 questions
count >= 3 -> show Item 3 questions
...
count >= approved maximum -> show final item questions
```

Build rules:

1. Obtain the maximum count from the approved product specification; do not invent it.
2. Create stable, unique System IDs for the driver and every numbered follow-up.
3. Use the target environment's validated trigger operators and JSON representation.
4. Make follow-ups required only when their position is active under the driver count.
5. Clear or neutralise answers when a follow-up becomes hidden, so stale values do not rate, refer, print, or report.
6. Ensure rating, Rules & Referrals, documents, reports, and BDX can consume the numbered answers.
7. Test increasing and decreasing the driver count.
8. Treat values outside the approved range according to the signed-off specification.

## Worked Example: Trees Near Each Property

Business requirement: for each insured property, record how many trees are near the property and the type of each tree.

Why a Table is unsuitable: the information belongs to each property item inside the Property MultiPage, and a Table cannot be nested there.

Conceptual mapping:

| Element | Role | Notes |
| --- | --- | --- |
| Tree-count driver | Ask how many trees are near this property. | Numeric/count control; permitted range comes from the product specification. |
| Tree type 1 | Capture the first tree's type. | Show when count is at least 1. |
| Tree type 2 | Capture the second tree's type. | Show when count is at least 2. |
| Further tree-type questions | Capture each additional tree up to the approved maximum. | One question per supported position. |

Illustrative naming only:

```text
TreeCount
TreeType1
TreeType2
...
TreeTypeN
```

These are conceptual labels, not approved SchemeServe System IDs. Confirm names against the reserved-ID registry and live product configuration.

If only the types present matter and no details are needed per individual tree, a checkbox-type question may be a better design. If each tree needs its own type or other attributes, use the driver pattern.

## Checkbox-Type Pattern

Use a checkbox-type question when:

- the option list is fixed and approved;
- the user may select more than one option;
- the business does not need separate details for each selected instance; and
- downstream rating, rules, documents, reports, and BDX support the selected-value representation.

Do not substitute a Dropdown: a Dropdown cannot select multiple values.

Confirm the exact checkbox control type and exported JSON shape from the target environment before generating upload-ready JSON. The approved feedback establishes the design choice, but it does not supply a canonical checkbox JSON example.

## Driver/Trigger Test Matrix

| Test | Expected Result |
| --- | --- |
| Driver is zero, where allowed | No numbered follow-ups are visible; no stale values remain. |
| Driver is one | Only the first follow-up group is visible and required. |
| Driver is an intermediate value | Exactly that number of follow-up groups is active. |
| Driver is the approved maximum | All supported groups are active. |
| Driver is reduced | Higher-position groups hide and their answers no longer affect outputs. |
| Driver exceeds the approved maximum | The signed-off validation or rule handles the value. |
| FP, MTA, and renewal | Visibility and retained-answer behaviour match the product specification in every enabled journey. |

## Release Guardrails

1. Search every MultiPage child definition for `TableControl`; any match is a build defect.
2. Search every Dropdown requirement for phrases such as “select all that apply”; redesign those as checkbox-type questions where appropriate.
3. Trace each driver question to all follow-ups and downstream consumers.
4. Confirm the product-approved maximum and out-of-range behaviour.
5. Save, export, and runtime test the complete journey before promotion.

# Version 19 Question-Set Validation Build Standard (2026-08-11)

## Choose the Validation Mechanism

| Requirement | Build Mechanism | Do Not Substitute |
| --- | --- | --- |
| Restrict a selectable date relative to the reference date | Configure the date question's Value settings for time before and time after. | A generic text comparison or regex. |
| Show a message for an answer or threshold | Add a validation row with an `IF` operator, comparison value, and `MESSAGE`. | Help text, a display trigger, or an assumed referral rule. |
| Enforce an input format | Add a Matches RegEx validation with an approved pattern and message. | Ad hoc downstream parsing or an untested pattern. |
| Create a referral, decline, rating, endorsement, or routing outcome | Configure the appropriate Rules & Referrals, rating, or workflow component in addition to any user-facing validation. | A validation message alone. |

Requiredness is separate from these mechanisms. A required question may also need a date window, conditional validator, or regex validator, and an optional question may need a validator that permits blank input.

## Date-Question Windows

The date editor exposes a default value or Set as today option and allowances for Time before and Time after, each expressed in days, months, and years.

For policy start-date questions, apply this fallback only when the signed-off product specification is silent:

| Setting | Fallback Value | Observed JSON Field |
| --- | --- | --- |
| Time before | 0 days | `minDays: 0` |
| Time after | 30 days | `maxDays: 30` |

Build rules:

1. Treat the approved product specification as authoritative; its window overrides the fallback.
2. Confirm which date acts as the reference point in the live journey.
3. Apply the fallback only to a policy start-date question, including an Inception Date control used for that purpose.
4. Set date-of-birth, expiry, travel, renewal, and other date controls from their own business rules.
5. Do not assume days, months, and years are interchangeable; configure the intended units.
6. Save, export, and verify the actual JSON fields for the selected date control.

Observed evidence supports `minDays` as time before and `maxDays` as time after: the supplied travel export uses `minYears: 100` for historical DOB selection and `minDays`/`maxDays` on travel dates. This mapping should still be verified after Save for other date control types.

## Condition-and-Message Validations

A standard validation row contains:

```text
IF [operator] [comparison value]
MESSAGE [approved user-facing message]
```

The supplied editor screenshot directly shows these operator choices:

- Equal to
- Not equal to
- Greater than
- Less than or equal to
- In file
- Not in file

Other operators may exist outside the visible portion of the list. Do not claim or generate them without approved evidence.

Example business rule:

```text
IF answer is less than the approved minimum
MESSAGE [approved message]
```

The exact operator, threshold, and message must come from the product specification. Confirm the operator's runtime polarity and its exported `testType`; existing evidence shows that editor wording and JSON representation are not always literal equivalents.

## Regular-Expression Validations

Use regex only when the requirement is about input format. The supplied export records this example:

```json
{
  "testQuestionName": "NewQuestion66",
  "warningText": "Max 2 decimal places",
  "testValue": "^$|^-?[0-9]+(\\.[0-9]{1,2})?$",
  "testType": "REGEX",
  "testValueType": "String",
  "actionType": "Validation"
}
```

This pattern accepts blank input or a signed integer/decimal with one or two decimal places. The blank alternative may be appropriate for an optional question but must not be copied automatically to a required question.

Regex build rules:

1. Start from an approved format requirement and document examples that must pass and fail.
2. Anchor the expression where the entire answer must conform.
3. Decide explicitly whether blank input is allowed; requiredness remains a separate setting.
4. Escape the expression correctly for JSON without changing the underlying regex.
5. Use a clear, user-facing message that explains how to correct the answer.
6. Runtime test the editor condition because the supplied evidence does not by itself prove whether the message is shown on a regex match or mismatch in every environment.

## Validation Test Matrix

| Validation Type | Minimum Tests |
| --- | --- |
| Start-date window | Today; first permitted date; last permitted date; one day before the minimum; one day after the maximum; FP, MTA, and renewal where enabled. |
| Numeric threshold | Below, equal to, and above the threshold; blank where optional; non-numeric input where the control permits it. |
| Dropdown prompt | Prompt value, each substantive option, and hidden/shown states for conditional questions. |
| File membership | Known in-file value, known out-of-file value, blank, and lookup-file unavailable or changed where testable. |
| Regex | Representative valid values, invalid values, boundary length/precision, blank, whitespace, signs, and pasted input. |

After testing, Save and re-export the question set. Treat the saved export and observed journey behaviour together as the working evidence.

# Version 19 Risk Groups Build Standard (2026-08-11)

## New Question Sets

The new question-set editor replaced the legacy Cover Details page with Risk Groups. For every new question set:

| Required Treatment | Build Rule |
| --- | --- |
| Use Risk Groups | Create the Risk Groups required by the signed-off product specification and rating structure. |
| Omit Cover Details | Do not create a page titled or stubbed `Cover Details`. |
| Omit the legacy calculation page | Do not generate a `PageCalculation` object or a page whose purpose is the old Cover Details Total-question layout. |
| Map rating components | Ensure MultiPage row charges, calculation targets, modifiers, insurers, add-on flags, rating files, documents, and reports refer to the supported new-editor structures and approved System IDs. |

The presence of a `riskGroups` top-level collection does not make a JSON file compliant if it also contains the legacy Cover Details page. New-build output must use Risk Groups without that legacy page.

## Existing Legacy Products

Products created before the new question-set editor may still contain Cover Details. Treat that page as a legacy product dependency:

1. Do not describe its presence as a defect merely because the product is old.
2. Do not add it to a new product for consistency with a legacy example.
3. Do not delete or migrate it from a live product without approval and an impact assessment covering rating, totals, documents, reports, APIs, renewals, MTAs, and existing records.
4. When documenting legacy JSON, label Cover Details and its Total questions explicitly as historical evidence.

## New-Build Release Checks

1. Confirm the JSON contains the approved `riskGroups` collection.
2. Search page titles and stub titles for `Cover Details`; any match is a new-build defect.
3. Search page IDs for `PageCalculation` and inspect any `isCalculationPage: true` object; the legacy Cover Details structure must be absent.
4. Confirm every Risk Group has the approved name, position, insurer, add-on status, modifiers, and downstream mappings.
5. Save, re-export, and confirm that Risk Groups render correctly in the editor before rating-file promotion.

# Version 19 Validator Serialization Correction (2026-08-11)

## Question-Level Validator Rule

The user supplied a working dropdown export and matching editor screenshot in the question-level JSON dialect. The UI condition is `Not equal to`, and the saved JSON records `testType: NOT_EQUAL` inside the question's `validators` array.

Use this pattern only when the target export also uses question-level `validators`, question-level `triggers`, and the surrounding newer object shape:

```json
{
  "testQuestionName": "ProposerType",
  "warningText": "Please complete question",
  "testValue": "- Select -",
  "testParameter": "",
  "testParameterColumnIndex": 1,
  "testType": "NOT_EQUAL",
  "testValueType": "String",
  "actionType": "Validation"
}
```

Build rules:

1. Put `- Select -` first in the dropdown options.
2. Use the exact question FormName in `testQuestionName`.
3. Use `NOT_EQUAL` in this question-level dialect; the supplied working export confirms that complete representation.
4. Keep the comparison value aligned with the saved editor value. Do not introduce or remove trailing whitespace without checking the post-Save export.
5. Use a unique validator ID where the current schema supplies IDs.
6. Import, Save, re-export, and test both the prompt and a substantive answer.

The earlier `EQUAL` pattern belongs to the page-level representation. Neither enum is a standalone universal generation rule.

## Failed Page-Level Test - Do Not Use

If the target question-set JSON uses:

- MultiPage `columns` rather than `children`;
- page-level `questionTriggers` rather than question-level `triggers`; and
- an existing page-level `validators` array;

then do not infer validator placement from those empty arrays. The page-level test below failed to import and is retained only as negative evidence.

The failed third Property Owners candidate used this page-level pattern:

```json
{
  "testQuestionName": "ProposerType",
  "warningText": "Please complete question",
  "testValue": "- Select -",
  "testParameter": "",
  "testParameterColumnIndex": 1,
  "testType": "EQUAL",
  "testValueType": "String",
  "actionType": "Validation"
}
```

Grounding rules after the failed test:

1. Detect the surrounding trigger and MultiPage representation before adding validators.
2. Never mix question-level validators with page-level `questionTriggers` unless a validated target export demonstrates that combination.
3. Do not use the failed page-level `EQUAL` candidate as a template.
4. Require a complete working export with the same surrounding schema before generating validators.
5. Treat import, Save, and runtime confirmation as mandatory before promotion.

## Property Owners Import-Safe Rollback

The Property Owners test file was temporarily rolled back to the last confirmed importable state:

- all page-level `validators` arrays are empty;
- no individual question contains a `validators` property; and
- the five experimentally added `- Select -` options have been removed.

That rollback is superseded by the later complete same-product post-Save export. For other products or representations, still obtain one of the following before generating validators:

1. a full post-Save export of this Property Owners question set after one validator is created manually in its editor; or
2. a full working question-set JSON file whose pages, questions, MultiPage representation, triggers, options, and validators use the same schema.

Use the full file to identify all coupled schema fields. Do not splice a single question object from one representation into another.

## Authoritative Property Owners Page-Level Pattern

The manually saved same-product export proves the complete page-level structure:

```json
{
  "validators": [
    {
      "rules": [
        {
          "testQuestionName": "ProposerType",
          "warningText": "Please select an answer",
          "testValue": "- Select - ",
          "testParameter": "",
          "testParameterColumnIndex": 1,
          "testType": "NOT_EQUAL",
          "testValueType": "String",
          "actionType": "Validation"
        }
      ]
    }
  ]
}
```

Implementation rules for this JSON dialect:

1. Put the validator group in the containing page's `validators` array.
2. Wrap one or more rule objects inside the group's `rules` array.
3. Use `NOT_EQUAL` for the saved manual-dropdown rule.
4. Preserve the exact saved comparison string. The evidenced value has a trailing space after the final hyphen.
5. Do not add `- Select -` to the exported options array; the working export does not contain it there.
6. Do not add an ID to the page-level validator group or rule unless a same-schema export supplies one.
7. The user confirmed the exact `ProposerType` structure imports and works. Treat it as working evidence, but still extend to other questions one rule at a time.

The earlier flat page-level object failed because the importer expects a validator group with `rules`, not a rule object directly.

# Version 19 Reset If Hidden Build Standard (2026-08-11)

## When to Enable It

Set `resetIfHidden: true` on a triggered follow-up when all of the following apply:

1. The question can become visible because of a display trigger.
2. A user can answer it while visible.
3. The controlling answer can later change so the question becomes hidden.
4. The old answer would be invalid, misleading, or unsafe to retain while hidden.

Typical reasons to clear the answer include preventing stale values from affecting rating, rules and referrals, documents, reports, bordereaux, APIs, or later lifecycle journeys.

## Default When the Specification Is Silent

Product specifications often describe the trigger relationship without explicitly stating Reset if hidden. Treat reset behaviour as part of sound question-set design.

For every answer-bearing trigger target, ask:

```text
If the target becomes hidden, would its existing answer still be true,
relevant, and safe for every downstream consumer?
```

- If no, set `resetIfHidden: true`.
- If yes and deliberate retention is required, keep `false` and document why.
- If uncertain, flag the retention decision for product-owner confirmation.

Common intuitive applications include:

| Driver Change | Follow-Up That Should Normally Reset |
| --- | --- |
| Additional person/risk count decreases | Details for the removed person or risk. |
| Yes changes to No | The explanation, amount, date, limit, or evidence previously requested by Yes. |
| Entity type changes | Registration or organisation-only details that no longer apply. |
| Cover selection is removed | Sum insured, limit, basis, or notes for that cover. |
| Property/risk characteristic changes | Conditional construction, occupancy, security, works, or unoccupancy details. |
| Claims History changes to No | The triggered claims Table and its previously entered rows. |

Do not require an explicit Reset if hidden line in the specification before applying these safeguards.

## Where to Configure It

The setting belongs on the dependent target question:

```text
Driver question
  -> display trigger
    -> dependent question with resetIfHidden: true
```

Do not set it on the driver as a substitute for configuring the target. Do not assume that being hidden automatically clears a value when `resetIfHidden` is false.

## Approved Travel Evidence

| Element | Saved Configuration |
| --- | --- |
| Driver | `TotalTravellers` |
| Trigger condition | `GREATER_THAN` `1` |
| Target | `Traveller2Details` |
| Target type | `Client.ContactName` |
| Target required | `false` |
| Target reset setting | `resetIfHidden: true` |

## Property Owners Test Path

The current Property Owners JSON already contains a suitable test without further JSON changes:

| Element | Saved Configuration |
| --- | --- |
| Driver | `ProposerType` |
| Trigger condition | `EQUAL` `Limited company` |
| Target | `CompanyRegistrationNumber` |
| Target type | `Text` |
| Target reset setting | `resetIfHidden: true` |

Runtime test, stage 1 - visibility:

1. Select Limited company.
2. Enter a distinctive company registration number.
3. Change Proposer Type to Individual or another non-company option.
4. Confirm Company Registration Number actually disappears. If it remains visible, stop: the display trigger has not hidden the target and Reset if hidden has not been exercised.

Runtime test, stage 2 - reset:

1. After confirming the target disappeared, navigate or Save as required by the journey.
2. Change Proposer Type back to Limited company.
3. Confirm Company Registration Number is blank.
4. Repeat in FP, MTA, and renewal where the question is enabled.

Do not diagnose a retained answer as a Reset if hidden defect unless the visibility stage succeeded.

## Guardrails

- Do not enable Reset if hidden where the business explicitly requires the hidden value to be retained.
- Check downstream consumers before changing the flag on an existing live product.
- Test decreasing/reversing every trigger driver, not only the initial show path.
- Test defaulted questions separately; after reset, the control may need confirmation of whether it is blank or re-defaulted.
- Do not assume batch renewal matches interactive journey behaviour; the grounding set contains prior evidence of a batch-renewal exception.

## Trigger Troubleshooting Before Reset Testing

If the target remains visible after the driver changes:

1. Confirm the changed value has been committed by blurring the control or navigating forward/back as the journey requires.
2. Confirm the saved trigger still targets the exact question FormName.
3. Confirm the comparison operator and value match the saved driver answer.
4. Confirm the trigger applies to the journey being tested.
5. Re-export after Save and compare the trigger with a manually working example from the same product/editor representation.
6. Do not change `resetIfHidden`, requiredness, or unrelated fields merely to force the target to hide.

## Release Review

Before release, inventory every display-trigger target and record one of:

- `resetIfHidden: true`; or
- `resetIfHidden: false` with an intentional retention reason.

An unexplained `false` on an answer-bearing conditional follow-up is a review finding, even when the specification is silent.

# Version 19 Permanently Hidden Storage Build Standard (2026-08-11)

## Build Intuitively From Downstream Requirements

Specifications do not always list every storage field explicitly. Create a permanently hidden storage question when rating, rules, cancellation processing, documents, reports, BDX, or APIs require a value that has no suitable standard SchemeServe field or customer-facing question.

Treat this as a mandatory reconciliation exercise. Do not limit the build review to the visible question list. Read the complete specification, including rating sheets, calculation rules, underwriting rules, document templates and mappings, BDX layouts, reports, API contracts, cancellation requirements, and versioning notes. Work backwards from every required output or process value to its source.

Before build, trace each downstream field to one of:

- an existing system/record value;
- an existing question System ID;
- a rating or rule output; or
- a new internal storage question.

Do not invent a customer-facing question solely to satisfy a document or BDX column.

## Output-to-Source Reconciliation

Create a dependency record for every non-literal output value:

| Required Record | Meaning |
| --- | --- |
| Consumer | Rating rule, document, BDX column, report, API, or internal workflow that needs the value. |
| Required value | The business value and its expected type/format. |
| Existing source check | Suitable SchemeServe system field, client-profile field, existing question, or calculation already available. |
| Resolution | Reuse the existing source, calculate the value, or create a new hidden storage question. |
| Population method | User/admin entry, lookup, rule, rating output, API, default, or other approved source. |
| System ID | Stable identifier used by every consumer. |
| Lifecycle | When the value is created, updated, retained, or cleared across FP, MTA, renewal, cancellation, and reporting. |
| Evidence/test | How the value will be populated and verified in each relevant output. |

Apply these decisions in order:

1. Reuse a suitable standard SchemeServe or client-profile value where one exists.
2. Reuse an existing question when its business meaning, type, and lifecycle match.
3. Use a calculated or rule-produced value when that is the supported source.
4. Create a hidden storage question only when no suitable source exists.
5. Place derived storage questions on the approved Calculations or Underwriting page and apply the standard impossible page trigger.
6. Reject or clarify any output value whose source, population method, or lifecycle remains unresolved.

Specification silence is not a reason to omit a required storage field. Equally, an imagined future use is not enough to justify one. Each derived field must trace to an evidenced consumer or operational requirement.

## Page Rules

| Rule | Required Treatment |
| --- | --- |
| Storage page | Place storage questions on an approved Calculations or Underwriting page. |
| Mandatory page trigger | Add a top-level Show page trigger targeting the storage page: `StartDate EQUAL NEVER SHOW`. This impossible condition is the mechanism that keeps the page hidden. |
| No quote exposure | Confirm the page and every field are inaccessible to client and broker roles in FP, MTA, and renewal journeys. |
| No question exposure | Do not target the storage questions with quote-journey Show triggers. The impossible page trigger governs the whole page. |
| Persistent values | Normally use `resetIfHidden: false`; these values exist to persist, not to clear when a quote answer changes. |
| Optional by default | Do not mark a storage field required unless the internal workflow can always populate it before the required checkpoint. |
| Downstream mapping | Record every rating, rule, document, report, BDX, and API consumer of the System ID. |

The supplied template's `Calculations` page exports with ordinary journey flags set to true. It is hidden by a top-level page trigger whose impossible rule is `EffectiveDate EQUAL NEVERSHOW`. That is older equivalent evidence. For new and revised builds, standardise the rule to `StartDate EQUAL NEVER SHOW`. Do not infer access from the ordinary journey booleans alone.

## Impossible Page Trigger Serialization

Use a top-level `pageTriggers` entry, not a page-level `questionTriggers` entry:

```json
{
  "action": "Show",
  "rules": [
    {
      "testQuestionName": "StartDate",
      "testValue": "NEVER SHOW",
      "testParameter": "",
      "testParameterColumnIndex": 1,
      "testType": "EQUAL",
      "testValueType": "String",
      "actionType": "DisplayTrigger"
    }
  ],
  "pageName": "PageHiddenCalculations"
}
```

Rules:

1. `pageName` must be the exact `questionPageId` of the storage page.
2. `StartDate` must exist in the question set and be a date-based question.
3. Do not create `NEVER SHOW` as an option or permitted answer.
4. The action must be `Show`: the page is hidden by default and can only show if the impossible rule succeeds.
5. If `StartDate` is unavailable, use another approved impossible condition and document why the standard could not be used.

## Common Storage Fields

| Field | Typical Control | Purpose |
| --- | --- | --- |
| `RatesVersion` | Text | Stores the rate version selected by rating/version logic. |
| `DocumentVersion` | Text | Stores the document version used by document selection/output. |
| `CancellationReason` | Dropdown or approved File Lookup | Lets an authorised underwriter/admin record a cancellation reason when no standard SchemeServe field exists. |
| BDX/report-only value | Type required by the output contract | Stores data solely because a downstream output requires it. |

Use approved options for Cancellation Reason. The supplied template uses a File Lookup with environment-specific ID `8300`; do not copy that ID into another product. A manual Dropdown is acceptable where approved and should follow the manual-dropdown prompt standard.

## Structural Guardrails

1. Do not confuse a `Calculations` storage page with legacy `Cover Details` / `PageCalculation`.
2. New question sets use Risk Groups and may also have a separate internal Calculations storage page.
3. Do not use `isCalculationPage: true` merely because the page is named Calculations; the supplied storage-page export records `isCalculationPage: false`.
4. Do not omit the impossible page trigger. A page title such as Calculations, `isCalculationPage: false`, and journey flags do not hide the page.
5. Do not add any attainable condition that could show the storage page or its questions to clients or brokers.
6. Test authorised internal entry for manually maintained values such as Cancellation Reason.
7. Test each stored value in every downstream document, report, BDX, rating, rule, or API consumer.
8. Inspect the exported JSON and rendered journeys; confirm the top-level page trigger targets the correct page ID and the page is absent for client and broker users.
9. Reconcile every rating input, document field, BDX column, report value, API value, and internal workflow field to a defined source; no required output may remain unmapped.

# Version 20 Matrix and Rating Build Standards (2026-08-12)

## Matrix Key-Question Standard

| Rule | Required implementation |
| --- | --- |
| Select the primary identifier | Use property/premises address for property, vehicle registration for motor, or the equivalent main risk identifier for another product. |
| Set exactly one MultiPage key | In JSON, the selected child column uses `"key": true`. |
| Keep the key recognisable | The Matrix must let a user identify the insured item without opening the repeated-risk page. |
| Do not use rating data as the key | Construction, occupancy, sum insured, premium, or another secondary field must not replace the primary identifier. |

Example:

```json
{
  "key": true,
  "formName": "PropertyAddress",
  "controlType": "Address",
  "text": "Property address"
}
```

## Risk-Group Design Standard

1. Create one risk group for each distinct cover that may have its own insurer or financial treatment.
2. Name the group after the cover: `Buildings`, `Contents`, `Loss of Rent`, `Property Owners Liability`, `Employers Liability`, `Terrorism`, or `Legal Expenses`.
3. Never create a risk group named `Add-ons` or `Additional Covers`. Those labels may be used for a customer-facing page only.
4. Mark separately insured optional covers as add-ons where the configuration requires it.
5. Assign calculation questions, row charges, modifiers, commission, and insurer values to the exact cover-specific group.
6. Treat accidental damage as a Buildings and/or Contents load or discount unless approved product evidence explicitly defines a separately insured cover.

## Insurer and Rating-File Split

| Configuration | Standard |
| --- | --- |
| `Main` risk group | Must have the primary insurer as `defaultInsurer`; otherwise SchemeServe will not set the policy insurer. |
| Core risk groups | Assign to the primary insurer where that insurer underwrites those covers. |
| Add-on risk groups | May use a separate add-on insurer. |
| Rating files | Create a separate file for each insurer and include only that insurer's risk groups. |
| Add-on rating files | Keep focused; flat-fee add-on files may contain only resets, conditional fee/cover blocks, tax, commission, and required support fields. |

The confirmed example uses SCOR as the primary insurer and Second as the add-on insurer. Always take numeric insurer IDs from the target environment.

## Extracting Numeric Risk-Group IDs from JSON

Question-set JSON representations are not all equally rich. The editor/internal representation can include numeric IDs directly on risk-group objects:

```json
{
  "id": 16193,
  "name": "Contents",
  "defaultInsurer": 4297
}
```

Interpret the fields as follows:

| Field | Meaning | Rating use |
| --- | --- | --- |
| `id: 16193` | Generated risk-group ID | `Basic_16193_Result`, `CommissionFromInsurer_16193`, `Commission_16193_IndexLevel0` |
| `defaultInsurer: 4297` | Environment-specific insurer ID | Insurer assignment, not a Basic/commission suffix |
| UUID on a charge/modifier | Calculation-row or modifier identity | Do not use as the numeric risk-group suffix |

If a downloadable export omits numeric risk-group IDs, inspect the richer editor/internal JSON, the Matrix, or a correct runtime rating file before declaring the IDs unavailable.

## Postcode-Normalisation Blocks

Create two hidden MultiPage Text children:

| Child System ID | Purpose |
| --- | --- |
| `PostcodeNoSpace` | Stores the risk postcode with spaces removed. |
| `PostcodeMinus2` | Stores the upper-case no-space postcode with the final two characters removed. |

Set `required: false`, `resetIfHidden: false`, and `excludeValueFromMatrixPageRow: true`. Hide both with the approved impossible question trigger, for example `StartDate EQUAL NEVER SHOW` targeting `MP_PostcodeNoSpace` and `MP_PostcodeMinus2`.

Place the rating blocks near the top of the file, after support/version setup and before postcode-dependent rating:

```csv
SetCover:MP_PostcodeNoSpace
"[MP_PropertyAddress_Postcode_Value].Replace(' ','')"

################################################################################

SetCover:MP_PostcodeMinus2
"[MP_PostcodeNoSpace_Value].ToUpper().Substring(0,[MP_PostcodeNoSpace_Value].Length-2)"
```

Replace `PropertyAddress` with the actual configured address System ID where different.

## Accidental-Damage Loads

Create separate modifiers where accidental damage affects Buildings and Contents independently:

| Modifier | Risk group | Normal type |
| --- | --- | --- |
| `AccidentalDamageBuildings` | Buildings | Rate load/discount |
| `AccidentalDamageContents` | Contents | Rate load/discount |

Reset both rates to zero near the top of the file. Then condition the Buildings value on accidental-damage selection and condition the Contents value on both accidental-damage selection and Contents cover being present. Use the sign of the approved rate to control whether the result is a load or discount.

## Autoload Minimum-Premium Pattern

Create fee modifiers in the relevant risk groups:

```json
{
  "text": "Minimum Premium",
  "formName": "AutoLoad_Contents",
  "isRate": false,
  "isFee": true,
  "type": "Load",
  "questionName": "AutoLoad_Contents"
}
```

Reset autoloads before rating:

```csv
SetFee:AutoLoad_Buildings,SetFee:AutoLoad_Contents
0,0
```

Then add only the shortfall from the risk-group Basic result:

```csv
SetFee:AutoLoad_Buildings
"IF([Basic_16192_Result]<75,(75-[Basic_16192_Result]),0)"

################################################################################

Answer:MP_PropertyCoverSelection,SetFee:AutoLoad_Contents
Buildings and contents,"IF([Basic_16193_Result]<75,(75-[Basic_16193_Result]),0)"
Buildings only,0
```

The IDs and amounts above are confirmed for the reviewed Property Owners test product only. For another product, substitute its numeric risk-group IDs and approved minimums. An overall minimum may also be set with `SetMinNet` when the product specification requires it.

## Commission by Risk Group

### Insurer Commission

Set insurer commission separately for every risk group rated by the file:

```csv
SetRate:CommissionFromInsurer_16192,SetRate:CommissionFromInsurer_16193,SetRate:CommissionFromInsurer_16194
25,25,25
```

### Broker Commission

Broker commission can be set for a risk group and commission index level with:

```csv
SetRate:Commission_16193_IndexLevel0
25
```

Interpretation:

- `16193` is the numeric risk-group ID;
- `IndexLevel0` identifies the broker commission index level; and
- `25` is a whole-number percentage in the reviewed convention.

Commission rates are product-specific. Do not assume 25% universally. Set both insurer and broker commission only for the risk groups handled by the current insurer's rating file.

## First-Premium Rating Checklist

1. Confirm the file's insurer and include only its risk groups.
2. Set policy term and version fields.
3. Populate hidden postcode derivatives before postcode rating.
4. Reset covers, rates, fees, autoloads, and other persistent outputs.
5. Populate calculation covers from actual question values.
6. Apply base rates, loads, and discounts using actual target IDs.
7. Calculate risk-group autoload shortfalls using `Basic_<RiskGroupID>_Result`.
8. Apply any approved overall minimum.
9. Set policy fee and IPT.
10. Set insurer commission per risk group.
11. Set broker commission per risk group/index level where required.
12. Test every risk group independently and in combined-cover scenarios.

# Version 21 API, Multi-Insurer, Lookup, Commission, and Minimum-Premium Build Standards (2026-08-18)

## API Callback Question Standard

For a MultiPage API lookup:

1. Add an `ApiCallback` child inside the relevant MultiPage question.
2. Use a unique child System ID; rating references use the full `MP_<ChildSystemID>` form.
3. Set it as non-required and persistent unless provider-specific behavior requires otherwise.
4. Hide the callback and any response-support questions with the approved impossible Show trigger.
5. Add a typed hidden destination for every additional response value that downstream logic must consume.
6. Do not create response fields without a confirmed response path, type, and consumer.

Structural example:

```json
{
  "formName": "AddressCloudData",
  "controlType": "ApiCallback",
  "required": false,
  "resetIfHidden": false
}
```

The callback question and `ApiRequest` target must match. For a callback child called `AddressCloudData` inside `MP`, use `ApiRequest:MP_AddressCloudData`.

## API Rating-File Standard

The API block belongs at the top of the rating file. It must run before versioning, derived fields, pricing, or referral logic that reads the returned value.

Sanitised single-response pattern:

```csv
ApiRequest:MP_AddressCloudData
"{""request"":{""body"":"""",""method"":""GET"",""headers"":[{""Key"":""x-api-key"",""Value"":""<redacted>""}],""url"":""[GroupBy Field=\""MP\""]https://provider.example/path?query=##[MP_PropertyAddress_Value]##[/GroupBy]""},""responseDataLocation"":[""data"",""riskScore""]}"
```

Implementation rules:

- use the provider's confirmed URL, method, headers, body, and response path;
- URL-encode values where required by the provider;
- keep the `GroupBy` scope aligned with the MultiPage parent;
- use the response-location property spelling supported by the target runtime/export dialect;
- treat the supplied Addresscloud example's empty `responseDataLocations` array as incomplete;
- never place live credentials in a reusable grounding or example file; and
- test the request independently before adding pricing or referral logic.

## Insurer-Specific Rating Files

Build one CSV for each insurer represented by the product's risk groups.

| File type | Include | Exclude by default |
| --- | --- | --- |
| Primary insurer | Shared housekeeping, API call where required, version fields, postcode preparation, core-cover calculations, shared policy-level fields, the primary insurer's risk groups and commission. | Risk groups owned only by another insurer. |
| Additional insurer | Resets, rates or flat fees, and commission for only that insurer's covers; any dependency genuinely required by those covers. | Repeated API calls, shared postcode/version blocks, primary-cover rates, policy fee, IPT, and whole-policy minimum unless specifically required. |

An additional-insurer file should not repeat the API call merely because the primary file contains it. Repeat a dependency only when the additional insurer's own calculation consumes it and the runtime requires that file to obtain it independently.

Flat-fee add-on pattern:

```csv
SetFee:LegalExpensesCoverCalc
0

################################################################################

Answer:LegalExpensesYN,SetFee:LegalExpensesCoverCalc
Yes,50
No,0
```

The value 50 is an illustrative test amount. Replace it with approved product pricing.

## Commission Standard

Use the exact numeric risk-group IDs from the target environment.

```csv
SetRate:CommissionFromInsurer_16192,SetRate:CommissionFromInsurer_16193
25,25

################################################################################

SetRate:Commission_16192_IndexLevel0,SetRate:Commission_16193_IndexLevel0
15,15
```

Rules:

1. Use `CommissionFromInsurer_<RiskGroupID>` for insurer commission.
2. Use `Commission_<RiskGroupID>_IndexLevel0` for broker commission at index level 0.
3. Do not include an obsolete `id=` prefix in the rating action.
4. Add both commission types for every risk group handled by the file.
5. Do not include commission targets for another insurer's groups.
6. Treat 25 and 15 above as test percentages, not defaults.

## Lookup-File Rating Standard

Create a lookup whose first column contains the answer keys used by rating. Additional columns contain the values to retrieve.

Example lookup file name: `AI Property Owners Rates.csv`

| Rating Key | Buildings Rate | Contents Rate |
| --- | ---: | ---: |
| House | 0.085 |  |
| Flat | 0.075 |  |
| Let residential |  | 0.2 |
| HMO |  | 0.35 |

The same lookup can support different question keys when all key values are unique in the first column:

```csv
Answer:MP_PropertyCoverSelection,Answer:MP_ConstructionType,SetRateFromLookup:MP_PropertyType|AI Property Owners Rates
Buildings only,Standard brick/stone/concrete with slate/tile roof,MP_BuildingsSICalc|Buildings Rate
Buildings and contents,Standard brick/stone/concrete with slate/tile roof,MP_BuildingsSICalc|Buildings Rate

################################################################################

Answer:MP_PropertyCoverSelection,SetRateFromLookup:MP_OccupancyType|AI Property Owners Rates
Buildings and contents,MP_ContentsSICalc|Contents Rate
```

Lookup rules:

1. The base file name and the rating reference after `|` must match exactly.
2. Upload the lookup before testing the rating file.
3. Keep key values identical to question answers, including case, spaces, and punctuation.
4. Keep numeric rates as numeric values in the lookup.
5. Preserve conditional `Answer:` columns where the original hard-coded table limited when a rate could apply.
6. Test a representative match and a no-match case for every retrieval column.

## Whole-Policy Minimum Net Premium Standard

Add this modifier to the `Main` risk group:

```json
{
  "text": "AutoLoad_Total",
  "formName": "AutoLoad_Total_Main",
  "isRate": false,
  "isFee": true,
  "insurerValues": null,
  "cancellationCalculation": "ProRata",
  "type": "Load",
  "questionName": "AutoLoad_Total_Main"
}
```

Then target the exact modifier System ID:

```csv
SetMinNet:AutoLoad_Total_Main
400
```

Rules:

1. The modifier must be on `Main` and configured as a fixed-amount Load/Fee.
2. The `SetMinNet` suffix must exactly match the modifier System ID.
3. The value is the required policy net minimum, not an unconditional fee.
4. Keep only one record-wide minimum unless the specification explicitly defines versioned alternatives.
5. Do not use bare `SetMinNet` when the product requires a named balancing modifier.
6. Do not confuse record-wide `SetMinNet` with a risk-group autoload based on `Basic_<RiskGroupID>_Result`.

## Version 21 Integrated Test Checklist

1. Import and save the question set; confirm hidden API and support questions remain hidden.
2. Confirm the API request is the first rating block and uses no live secret in shared test artefacts.
3. Upload each insurer's rating file separately and confirm it affects only that insurer's groups.
4. Confirm each risk group shows the intended insurer, premium, insurer commission, and broker commission in Matrix.
5. Verify Digit/BDX outputs separate insurer-owned risk-group values correctly.
6. Upload each lookup under the exact referenced name and test every lookup path.
7. Test the whole-policy minimum below, at, and above the threshold.
8. Requote and test FP, MTA, and renewal reset behavior so prior API values, fees, loads, and commissions do not persist incorrectly.

# Version 22 Document Template Build Standards (2026-08-19)

## Source Basis

These standards promote the user-confirmed 2026-08-19 policy-schedule corrections and the approved SchemeServe document guidance into the build standard.

Authoritative public references:

- SchemeServe, Document Formula: https://schemeserve.helpjuice.com/en_EN/formula/document-formula
- SchemeServe, Documents: https://schemeserve.helpjuice.com/en_EN/building-guide/documents
- SchemeServe, MultiPage FAQ: https://schemeserve.helpjuice.com/building-guide/multipage-faq

The corrected schedule and screenshots are recorded in `EXAMPLES:Version 22 Document Template Evidence`.

## Inline Merge-Field Standard

Use this construction order for a printed dynamic value:

1. Identify the exact configured field or platform property.
2. Add the value suffix required by the configured question/output type.
3. Put the field reference in square brackets.
4. Apply `.ToString(...)` when presentation formatting is required.
5. Wrap the complete printable expression in `##...##`.

Examples:

```text
##[BuildingsCoverYN_Value]##
##[MP_BuildingsSI_Cover].ToString("C2")##
##[StartDate_DateValue].ToString("dd MMMM yyyy")##
##[TotalPremium_Result].ToString("C2")##
##[PolicyFee_Fee].ToString("C2")##
##[Agent.Name]##
```

| Field/output type | Required reference pattern | Formatting guidance |
| --- | --- | --- |
| Text, dropdown, radio, Yes/No | `[QuestionID_Value]` | Print directly unless a formula transforms the string. |
| Calculation/money or numeric cover value | `[QuestionID_Cover]` | Use `C0` or `C2` only when the document requires currency presentation. |
| Date question | `[QuestionID_DateValue]` | Use an approved date format such as `dd MMMM yyyy`. |
| Calculated total/result | `[QuestionID_Result]` | Use the required numeric or currency format. |
| Fee | `[QuestionID_Fee]` | Usually format as currency. |
| Rate | `[QuestionID_Rate]` | Format as a number or percentage according to the specification. |
| Platform/object field | Confirmed property reference | Do not append a question suffix; examples include `[Agent.Name]` and `[Record.Type]`. |

Do not infer a suffix from the label alone. Confirm the underlying question or output type. Formatting does not repair an incorrect System ID.

## MultiPage GroupBy Standard

GroupBy markers must be on either side of the complete content that repeats per MultiPage item.

Correct when a complete property table repeats:

```html
[GroupBy Field="MP"]
<table>
  <tbody>
    <tr>
      <th>No.</th>
      <th>Property</th>
      <th>Buildings SI</th>
    </tr>
    <tr>
      <td>##[MP_RowNumber]##</td>
      <td>##[MP_PropertyAddress_Value]##</td>
      <td>##[MP_BuildingsSI_Cover].ToString("C2")##</td>
    </tr>
  </tbody>
</table>
[/GroupBy]
```

Do not use:

```html
<table>
  <tbody>
    [GroupBy Field="MP"]
    <tr>...</tr>
    [/GroupBy]
  </tbody>
</table>
```

The second pattern places non-table text inside table structure. The document editor can move the markers into visible headings or cells. It is not an acceptable build even if the source initially looks aligned.

Additional rules:

1. The opening and closing markers must be paired and non-empty.
2. Use the actual MultiPage parent System ID in `Field="..."`; `MP` is the confirmed example, not a universal name.
3. Keep all per-item `MP_` values required by the block between the markers.
4. Keep whole-record combined totals outside the GroupBy.
5. Generate a record with more than one property and confirm the complete intended block repeats once per property.

## Lifecycle-Aware Title Standard

Use one inline nested title formula, rather than multiple duplicated title elements controlled by CSS. The approved example is:

```html
<h1>HOMELET INSURANCE ##IF([Record.Type] = 'First Premium' AND [Record.Status] = 'On Cover', 'POLICY SCHEDULE', IF([Record.Type] = 'First Premium' AND [Record.Status] = 'Quotation', 'QUOTATION', IF([Record.Type] = 'Renewal' AND [Record.Status] = 'Quotation', 'RENEWAL QUOTATION', IF([Record.Type] = 'Renewal' AND [Record.Status] = 'On Cover', 'RENEWAL POLICY SCHEDULE', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'Quotation', 'MTA QUOTATION', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'On Cover', 'MTA POLICY SCHEDULE', IF([Record.Type] = 'Adjustment' AND [Record.Status] = 'Cancelled', 'CANCELLATION', 'QUOTATION')))))))##</h1>
```

Replace the brand text only when building for another approved brand. Preserve the confirmed record values and title mapping unless the product specification explicitly requires different wording.

Rules:

1. Use `Adjustment` in `[Record.Type]` tests; return MTA wording for the visible title.
2. Evaluate the most specific supported combinations before the fallback.
3. Keep the entire nested expression inside one `##...##` pair.
4. Use one main lifecycle title below the branded header.
5. Do not repeat the same title in the top-right header. Use that area only for concise metadata such as `Policy ##[PolicyReference]##` where required.

## Document Template Release Checklist

1. Confirm every inline expression is enclosed by a balanced `##...##` pair.
2. Confirm every question reference has the suffix required by its actual configured type.
3. Confirm currency, date, number, and percentage formatting against the document specification.
4. Confirm platform/object references have not been given question suffixes.
5. Confirm each GroupBy pair sits outside and around the complete repeatable HTML block.
6. Confirm no GroupBy marker appears inside `<table>`, `<tbody>`, `<thead>`, `<tfoot>`, or `<tr>` markup.
7. Generate a multi-property record and confirm repetition, row context, headings, and page flow.
8. Test the title for First Premium/Quotation, First Premium/On Cover, Renewal/Quotation, Renewal/On Cover, Adjustment/Quotation, Adjustment/On Cover, and Adjustment/Cancelled.
9. Confirm the title appears once and the top-right header contains metadata only.
10. Test long references, addresses, endorsements, and currency values for wrapping or overlap.
11. Use the Formula Tester and a generated SchemeServe document before approval; a generic HTML preview does not prove runtime formula behaviour.

## Version 22 Evidence Boundaries

- The formula structure and placement rules are approved standards.
- Brand names and product wording remain client/product-specific.
- System IDs in examples must be checked against the target product; do not copy a plausible ID into production without evidence.
- The approved title example deliberately falls back to `QUOTATION`. Change that fallback only with an approved wording requirement.

# Version 23 Rules API Generation Standard (2026-09-22)

## BUILD:rules-api-generation

### Purpose and Source Boundary

Use this section when an AI must translate signed-off product-specification rules into JSON for the SchemeServe Rules API. The approved internal source consists of a supplied payload example, condition/action ID mappings, and an API-client screenshot. It is sufficient to define the top-level payload shape and the listed type IDs. It is not sufficient to infer every condition/action parameter schema, every operator token, batch behaviour, response schema, or successful authentication flow.

The screenshot shows an attempted `POST` to `https://api.schemeserve.com/rules` with an `x-api-key` header and a visible `403 Forbidden` response. Record the URL and header as observed configuration only. Do not claim that the screenshot proves successful rule creation.

### Product-Specification to JSON Workflow

| Step | Required AI action | Stop condition |
| --- | --- | --- |
| 1. Establish target context | Obtain the actual numeric `schemeId` and `insurerId` for the target product/context. | Either identifier is missing, ambiguous, or copied only from an example. |
| 2. Decompose the specification | Create one explicit rule definition for each distinct scope, condition set, and action set required by the signed-off specification. | The source does not state the rule logic or separates it ambiguously. |
| 3. Set lifecycle scope | Populate `caseRecordType` and `caseRecordStatus` using exact confirmed API values. | A UI label has not been confirmed as an API token. |
| 4. Set state and priority | Populate `enabled` and `priority` from the approved build/release instruction. | The specification and release convention are both silent. |
| 5. Map conditions | Select the exact `conditionTypeId` from the approved mapping, then populate only evidenced operator, test-value, and parameter fields. | The required condition is absent from the mapping or its parameter schema is unknown. |
| 6. Map actions | Select the exact `actionTypeId` from the approved mapping, then populate only evidenced parameters. | The required action is absent from the mapping or its parameter schema is unknown. |
| 7. Validate JSON | Remove Markdown formatting, preserve JSON types, and parse the result as JSON. | The payload is syntactically invalid or contains placeholders intended for live submission. |
| 8. Validate in SchemeServe | Submit through an approved authenticated route, inspect the saved rule, and runtime-test every relevant lifecycle path. | Authentication, save, retrieved configuration, or runtime behaviour is not confirmed. |

### Confirmed Top-Level Payload Shape

| Field | JSON type evidenced | Construction rule |
| --- | --- | --- |
| `schemeId` | number | Target-specific identifier. `14992` is an example only. |
| `insurerId` | number | Target-specific identifier. `4297` is an example only. Do not infer how "Any Insurer" is represented. |
| `enabled` | boolean | Use unquoted `true` or `false`. The example uses `false`; this does not prove a platform default. |
| `priority` | number | Use the approved rule priority. The example's `0` is not a universal default. |
| `caseRecordType` | string | Use an exact confirmed API token. The example supplies `All`. |
| `caseRecordStatus` | string | Use an exact confirmed API token. The example supplies `Quotation`. |
| `conditions` | array | Contains condition objects. Combination semantics for multiple conditions are not yet evidenced. |
| `actions` | array | Contains action objects. Execution-order semantics for multiple actions are not yet evidenced. |

The supplied condition object uses:

```json
{
  "conditionTypeId": 33,
  "operator": "Equal_To",
  "testValue": "",
  "parameters": []
}
```

The supplied action object uses:

```json
{
  "actionTypeId": 32,
  "parameters": []
}
```

This confirms `Equal_To` only as an observed operator token and confirms empty parameters only for the shown Always Run and Decline objects. It does not prove that other condition or action types accept empty arrays.

### Rule Condition Type IDs

Use these exact user-supplied mappings. The malformed pasted fragments for IDs 33 and 48 contained stray HTML and are normalized here as `Always Run` and `Client Status`.

| ID | Condition type | ID | Condition type |
| ---: | --- | ---: | --- |
| 1 | Get Cover | 2 | Get Postcode |
| 4 | Get Answer | 5 | Get Claims Loss Ratio |
| 12 | Get Result | 13 | Get Result Percent |
| 14 | Get Cover Percent | 15 | Add Results |
| 16 | Get Table Column | 17 | Get Answer Lookup |
| 21 | Risk Group Net | 22 | Years Since |
| 24 | Add Answers | 26 | Table Column Total |
| 27 | Table Row Count | 29 | Risk Group Cover |
| 30 | Get Answer Postcode Lookup | 31 | Table Row Lookup |
| 33 | Always Run | 34 | Months Between |
| 35 | Days Between | 37 | Postcode Area Lookup |
| 38 | Postcode Full Lookup | 39 | Agent |
| 41 | Site Url | 43 | Get Cover (full term) |
| 48 | Client Status | 52 | Formula |
| 53 | Get Multipage | 54 | Get Multipage Child (by name) |
| 55 | Get Table Column (by name) | 64 | Has Group |
| 73 | Count Existing |  |  |

### Rule Action Type IDs

| ID | Action type | ID | Action type |
| ---: | --- | ---: | --- |
| 3 | Include Endorsement | 6 | Refer |
| 7 | Set Rate | 8 | Set Fee |
| 9 | Set Risk Group Commission | 10 | Send Email |
| 11 | Set Excess | 18 | Set Minimum Net Premium |
| 19 | Set Risk Group Minimum Net Premium | 20 | Add To Excess |
| 23 | Generate Document | 28 | Set Non Std Cover |
| 32 | Decline | 36 | Set Cover |
| 42 | Set Answer | 44 | Generate document and send to client |
| 45 | Generate document and send to client and agent | 46 | Send SMS |
| 47 | Send Welcome Email (username and password) | 56 | Set Answer from Lookup Next and Delete |
| 58 | Set Case Reference from Lookup Next and Delete | 59 | Set Free Trial |
| 60 | Send Email (Even if Referred) | 61 | Send Http Post |
| 62 | Send Email Template (Even if Referred) | 63 | Send Email Template |
| 65 | Generate document and send to agent | 66 | Set Import Ref |
| 67 | Add Client Group | 68 | Add Policy Group |
| 69 | Add Agent Group | 70 | Remove Endorsement |
| 71 | API Request | 72 | Set Risk Group Insurer Commission |

### AI Output Rules

1. Treat the product specification as the source of business intent and these mappings as the translation layer. A type ID does not supply missing underwriting logic.
2. Use numeric IDs as JSON numbers, not quoted strings.
3. Use actual target identifiers at submission time. Never reuse `14992` or `4297` because they appeared in the evidence example.
4. Preserve the specification's exact thresholds, values, reasons, System IDs, document/endorsement references, insurer scope, record scope, and status scope.
5. Do not translate a natural-language comparison into an API operator token until that token is evidenced. At present, only `Equal_To` is supplied.
6. Do not infer parameter order or shape from the condition/action label. `Get Answer`, `Refer`, `Set Answer`, `Set Rate`, `Generate Document`, and `API Request` require their own confirmed schemas or successful examples.
7. Do not assume that multiple conditions are joined by AND, that action order is guaranteed, or that the endpoint accepts a batch array; those behaviours are not present in the supplied evidence.
8. If all required fields and schemas are confirmed, return valid submission JSON. If any are missing, return a structured unresolved-field list alongside a clearly labelled non-submittable draft.
9. Keep secrets out of generated documents and examples. Supply `x-api-key` through the approved secret-management/request mechanism, never inline in a grounding artifact.
10. A `200`-class response alone would not replace configuration review. Confirm the saved Rule Builder representation and test expected and negative runtime paths before enabling the rule.

### Release Checklist

1. Product and insurer identifiers match the target environment.
2. Every rule traces to a signed-off specification row or requirement.
3. Record type, status, enabled state, and priority are explicit.
4. Every condition/action label matches its mapped numeric ID.
5. Every operator token and parameter structure has direct evidence for that type.
6. JSON parses successfully and contains no Markdown formatting or unresolved placeholders.
7. Credentials are not embedded in the payload, documentation, logs, or screenshots.
8. The authenticated API call succeeds; the supplied evidence screenshot does not satisfy this check because it shows `403 Forbidden`.
9. The saved Rule Builder configuration matches the intended specification.
10. Positive, negative, boundary, multi-condition/action, and lifecycle-specific tests pass before the rule is enabled.

### Open Schema Requirements

The following evidence is still required before broad autonomous rule generation is dependable:

- a successful authenticated create request and its response body/status;
- the response/retrieval schema and stable rule identifier behaviour;
- whether a rule name/title field is supported or required, because the supplied payload contains none;
- the complete operator-token vocabulary;
- parameter schemas and worked requests for each condition and action type;
- semantics for multiple conditions and multiple actions;
- valid values for `caseRecordType` and `caseRecordStatus`;
- representation of Any Insurer or insurer-independent rules;
- update, enable/disable, ordering, delete, and idempotency behaviour;
- API validation-error bodies and duplicate-rule handling.

See `EXAMPLES:rules-api-evidence` for the supplied example and evidence classification.
