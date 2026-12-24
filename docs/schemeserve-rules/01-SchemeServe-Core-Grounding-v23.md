# SchemeServe Core Grounding

Document version: v23
Original split date: 2026-06-30
Latest update: 2026-09-22 (Rules API payload model, type-ID mappings, generation boundaries, and validation guardrails)
Owner: Jess

Version note: headings for Versions 12-23 later in this document record the source history of individual rules. They do not represent the current document version; this file is v23 throughout.

## Document Map

| Document | Owns | Cross-Reference Prefix |
| --- | --- | --- |
| SchemeServe Core Grounding | Stable platform concepts, terminology, entity relationships, workflow skeletons, guardrails, governance, and open gaps. | `CORE:` |
| SchemeServe Build & Configuration Standards | Practical product-build order, question-set/system-ID standards, rating-file standards, Rules & Referrals standards, permissions, reports, and build rules. | `BUILD:` |
| SchemeServe Examples & Evidence Pack | Uploaded examples, screenshots, uploaded rating CSV evidence, worked mappings, and source register. | `EXAMPLES:` |
Evidence as to where information exists can be found at the end of explanations e.g. |Product Settings article| making maintenance more manageable across different resources.

## Scope

This document owns stable SchemeServe grounding: what SchemeServe is, the core language used to describe it, the main entity relationships, high-level architecture, workflow skeletons, constraints, guardrails and governance.

For build standards, see `BUILD:`. For concrete examples and source evidence, see `EXAMPLES:`.

## Introduction

This document provides foundational grounding for people and AI systems working with SchemeServe. It explains SchemeServe terminology, configuration concepts, product-building components, common workflows, reporting areas, and operational guardrails.

Use this document as a practical orientation layer. It is not a replacement for approved internal specifications, live product configuration, insurer binders, underwriting authority documents, or SchemeServe support guidance.

## Platform Overview

SchemeServe is a cloud-hosted insurance software platform used by MGAs, brokers, insurers and anyone building or selling insurance products. Public positioning describes it as a fully serviced insurance software solution for building, managing, rating, underwriting, documenting, reporting on, and administering insurance products. The platform should be understood as supporting both product build/configuration and ongoing policy administration; it is not only a product-management tool.

SchemeServe is configuration-driven. A product can be built by configuring settings, question sets, rating files, rules and referrals, endorsements, documents, and reports. After build and release, the same configured product supports policy administration activity such as quote handling, first premium/on-cover processing, MTAs, renewals, cancellations, claims, document issue, reporting, and accounting/month-end processes. Products can be built by internal or external users, giving organisations flexibility and control over product design, maintenance, and release. Once the product has been built and tested, setting it to visible makes it live immediately to users who can access the site.

### Primary Operational Areas

| Area Group | Area | What It Supports | Source Support |
| --- | --- | --- | --- |
| Build and configuration | Product settings | Organisation details, branding, payments, localisation, advanced settings, accounting, sharing | Product Settings article |
| Build and configuration | Product build | Internal or external product-build work, low-code/no-code configuration, testing, and controlled release | User feedback; How to Build a Product |
| Build and configuration | Product sharing | Sharing products and enabling access/collaboration between configured parties where enabled | User feedback; Product Settings |
| Build and configuration | Question sets | Quote journey questions, data capture, validations, triggers, calculation questions, MultiPage questions | Question Set article |
| Build and configuration | Rating files | Premium, fee, rate, commission, IPT, endorsement, and calculation logic using record-specific CSV files | Rating File article; user feedback |
| Build and configuration | Rules and referrals | Referral and decline logic; email-template generation; document generation; rule/action/condition activity appears in audit logs | How to Build a Product; Audit Log; user feedback |
| Build and configuration | Endorsements | Policy or property wording applied using identifiers in the rule builder and surfaced in documents | Endorsements article |
| Build and configuration | Documents | PDFs and dynamic documents using document templates and system IDs | Audit Log; Endorsements; How to Build a Product |
| Policy administration | Quote handling | Capture quote data, rate the risk, validate answers, and identify referral or decline outcomes | Question Set; Rating File; Rules & Referrals |
| Policy administration | First premiums | Put a quote or case on cover and collect or record the first premium | User feedback; requires fuller source validation |
| Policy administration | MTAs | Mid-term adjustments to an existing policy/case, including adjustment rating and documents | User feedback; Rating File |
| Policy administration | Renewals | Manual renewals and batch renewals, including renewal rating logic | User feedback; Rating File |
| Policy administration | Batch Renewals | Processing multiple renewals together where configured; requires careful testing of renewal rating, reset logic, statuses, documents, and outputs | User feedback; Rating File |
| Policy administration | Cancellations | Cancellation workflow and cancellation-related adjustment logic | User feedback; Rating File |
| Policy administration | Claims | Claim activity, claim recording, and custom claims fields for more accurate data capture and reporting | User feedback; Audit Log; Custom Claims FAQ |
| Policy administration | Reports | Standard, bespoke, custom, bordereau-style, accounting, operational, and management reporting | Reports; Digit Reports; user feedback |
| Policy administration | Digit/accounting | Ledger, payment, bank-statement reconciliation, agent statement, accounting, and management reporting activity for insurance products in SchemeServe | Digit Reports; user feedback |
| Access and relationships | Agent management | Managing agents and agent-related data used in cases, rating, reporting, accounts, and access | User feedback; Rating File; Reports |
| Access and relationships | Client management | Managing client records and client data used in cases, policies, documents, and reporting | User feedback; Question Set; Reports |
| Access and relationships | Broker login portal | Broker access where configured, commonly described as supporting broker work with the MGA to obtain insurance for clients | User feedback only; needs source confirmation if treated as a stable feature claim |
| Access and relationships | Client portal | Client-facing access where enabled/configured | User feedback only; needs source confirmation if treated as a stable feature claim |
| Integrations and distribution | Aggregator | Possible aggregator-related connectivity or distribution where configured | User feedback only; keep as an open gap until source material is available |
| Integrations and distribution | API Builder | Configurable API/integration tooling used where enabled to support integrations and automation | User feedback only; keep detailed behaviour caveated until API Builder source material is available |
| Integrations and distribution | Pre-built integrations | Integration options that may be available without a bespoke build, including ePostcode and SagePay where configured | User feedback only; integration behaviour requires source confirmation |
| Integrations and distribution | External data integrations | Integrations with external services such as Address Cloud where configured | User feedback only; integration behaviour requires source confirmation |

## Core Terminology

| Term | Definition in SchemeServe Context | Why It Matters | Example |
| --- | --- | --- | --- |
| Product | A configured insurance product or product structure containing settings, questions, rating, rules, documents, reports, and related configuration. | The product is the main build and configuration unit. | A property owners product may use MultiPage questions to capture multiple properties. |
| Product terminology | "Product" is the preferred term. "Scheme" may still appear in older source material, UI labels, help-centre titles, audit labels, or client language, but Core should use "product" unless quoting or explaining legacy wording. | Keeps current wording consistent while still helping readers recognise older SchemeServe terminology. | If a Help Centre page refers to a scheme, treat it as referring to the configured insurance product unless the source says otherwise. |
| Product settings | Configuration for a product's general, payment, localisation, advanced, accounting, and sharing behaviour. | Settings affect how the product is presented, paid for, localised, governed, and accessed. | Accounting settings can give Digit access to the product and set fields such as tolerance amounts. |
| MGA | A managing general agent that operates insurance products and works with insurers and brokers. | MGAs are a central operating party in many SchemeServe relationships. | An MGA manages a delegated product insured by an insurer and distributed through brokers. |
| Insurer | The insurance carrier or capacity provider that insures the product. User language may also refer to a market, carrier, capacity provider, binder, or binder market depending on context. | Insurer relationships determine capacity, underwriting authority, reporting, and settlement obligations. Because "binder" can also mean the delegated authority agreement rather than the insurer entity, confirm the intended meaning where precision matters. | An insurer provides capacity for an MGA's commercial combined product. |
| Broker | A distribution partner that works with an MGA to obtain insurance for clients. | Brokers are often the users submitting quotes, MTAs, renewals, and client requests. | A broker logs in to the broker portal to quote for a client's risk. |
| Agent | A SchemeServe entity/account that may represent a broker, intermediary, or other distribution/account relationship. | Agent data can drive access, rating, reporting, account references, fees, and debt/statement reporting. | A rating file can use `[Agent.AccountRef]` to apply broker-specific logic. |
| Client | The customer or insured party for whom insurance is being arranged. User language may also refer to the policyholder, insured, customer, proposer, or applicant depending on workflow and document context. | Client data appears in cases, policies, documents, reporting, and client-facing workflows. Confirm the intended meaning where the role could differ from the legal policyholder. | A broker creates a case for a client's property insurance. |
| Case | The working container for an insurance transaction or policy lifecycle activity in SchemeServe. | Users often work on cases when quoting, putting on cover, adjusting, renewing, cancelling, or recording claims. | A quote case can later become a live policy after first premium/on-cover steps. |
| Policy | The live insurance contract or policy record created from a successful quote/case. | Policy data is used for documents, renewals, MTAs, cancellations, claims, audit logs, and reporting. | A policy has an inception date, renewal date, client, broker/agent, insurer, and product. |
| New Business / NB | A new quote or policy transaction for a risk that is not an MTA or renewal. | NB is a common lifecycle abbreviation and may affect statuses, rating files, documents, reports, and NTU handling. | A submitted NB quote may become Pending before being placed on cover. |
| Record | A transaction or lifecycle record linked to a case/policy, such as new business, MTA/adjustment, renewal, or cancellation. | Rating files and documents may behave differently by record type. | A renewal record may use renewal-specific rating logic. |
| First Premium / FP | The workflow step or record context where a quoted case is progressed to cover and the first premium/payment position is created or recorded. | FP is a core lifecycle point for policy status, accounting, documents, reporting, and rating. | A quote with cleared referrals can be put on cover as a First Premium record. |
| MTA / Mid-Term Adjustment | A mid-term change to an existing live policy/case. | MTAs may change answers, cover, premium, documents, accounting, and referral status. | Increasing a sum insured mid-term may create an MTA adjustment premium. |
| RNL / Renewal | A renewal workflow or record context used when an existing policy reaches renewal. | Renewals may use different rating, rules, documents, statuses, and review steps from new business. | A renewal can be processed manually or through batch renewal where configured. |
| Question set | The set of questions used to capture quote, policy, client, risk, cover, payment, and other data. | Rating files, rules, documents, and reports often depend on question answers and system IDs. | A "Business Interruption Cover" Yes/No question can trigger extra questions. |
| Question type | A predefined type of question or input control. | Choosing the right type affects data quality, validation, rating, and documents. | Address, date picker, dropdown, file upload, hidden, money, MultiPage, table, text area, Yes/No. |
| Client-linked question type | A `Client.*` question control that writes the captured answer into the linked client profile as well as making it available to the case journey. | Use the appropriate client-linked type for client identity and contact data so the client record is populated automatically. The question `formName` remains a separate, non-reserved System ID. | `Client.CompanyName`, `Client.ContactName`, `Client.Address`, `Client.Email`, `Client.Phone`. |
| Validation | A question-set control that limits permitted values or displays a message when a configured condition applies. Date questions can use allowed time-before/time-after windows; other questions can use condition/message rows, including regular-expression matching. | Validations improve data quality and can warn users about unacceptable, incomplete, or review-worthy answers. They do not by themselves create a referral or other workflow outcome. | A start date can allow 0 days in the past and 30 days in the future; a numeric answer below an approved threshold can display a message; a regex can restrict the permitted format. |
| Trigger | Logic that shows additional questions based on answers. | Triggers make quote journeys conditional and reduce irrelevant questions. | If "Do you require Business Interruption Cover?" is "Yes", BI questions can appear. |
| MultiPage question | A repeatable group of questions used when the same questions must be asked for multiple risks. | MultiPage structures support products with multiple properties or other repeated insured items. | A property product may capture each property as a MultiPage item. |
| Table question | A tabular data capture structure. | Rating formulas may need to test that table rows exist before using row data. | Claims history can be captured in a table. |
| Calculation question | A question used for calculated values that can appear as a row on the matrix tab. | Rating files populate calculation questions and use them to calculate premium or cover. | A base premium calculation row. |
| Row charge | A MultiPage equivalent of a calculation question, calculated per MultiPage item. | Used when a calculation must be applied to each repeated risk. | A sum insured row charge per property. |
| Rating file | A CSV file imported into SchemeServe to drive calculations. | It is where calculations live and uses question answers to populate the matrix tab. | A rating file may set base premium, loadings, discounts, commission, policy fee, and IPT. |
| Risk Group | A rating/matrix grouping used to organise rating sections and calculated outputs. | Risk Groups are created after the Question Set and before the rating file, and rating outputs may be assigned to them. | A property product may have separate risk groups for buildings, contents, or liability sections. |
| Matrix tab | The area populated by rating file calculations. | It displays calculated rows and values used in rating and premium output. | A calculation question appears as a matrix row. |
| Matrix calculation row | A specific calculation target used by rating, often with its own System ID. | Rating files must target the configured row's actual System ID rather than inventing a descriptive name. | `MP_BuildingsSICalc`, `MP_ContentsSICalc`, `MP_ClaimsYNBuildingCalc`. |
| System ID | The identifier used to refer to a question, policy value, record value, agent value, or calculated value in formulas, documents, rules, and reports. | Correct system IDs and suffixes are essential for reliable configuration. | `[Policy.InceptionDate]`, `[Agent.AccountRef]`, `TotalPremium_Result`. |
| Suffix | A suffix added to a system ID to retrieve a specific form of a value. | Suffixes determine whether the formula uses cover, value, fee, result, date, prior cover, or rate data. | `_Cover`, `_Value`, `_Fee`, `_Result`, `_DateValue`, `_CoverBefore`, `_Rate`. |
| Rules & Referrals | Configured workflow logic built in Rule Builder. Audit logs distinguish rules, rule actions, and rule conditions. | Rules & Referrals can affect referrals, declines, document behaviour, workflow outcomes, and other configured actions. | A referral rule can trigger manual review when an answer exceeds a threshold. |
| Referral | A workflow state or condition requiring review. | Referrals control when cases require underwriter intervention. | A policy activity log can show who cleared a referral. |
| Endorsement | Additional policy wording created in Admin > Endorsements, identified by an identifier and attachable to a policy. | Endorsements alter or add policy wording and can be included in documents. | Endorsement identifier `0001` may be triggered by a rule. |
| Document template | A template used to generate PDFs or dynamic documents. | Documents are key outputs for quotes, policies, schedules, endorsements, and other communications. | Audit logs record changes to document templates. |
| Report | A standard or bespoke output showing product, policy, premium, payment, claims, bordereau, or accounting data. | Reports support operational monitoring, bordereaux, finance, reconciliation, and audit. | A monthly bordereau may be built as "Cases by Inception". |
| Bordereau / BDX | A reporting output used to provide product, policy, premium, claims, accounting, or insurer reporting data. Exact BDX content is product/report-specific. | BDX outputs support insurer reporting, delegated authority oversight, reconciliation, and operational reporting. | A monthly bordereau may report cases by inception date, transaction date, insurer, product, premium, commission, or claims values depending on configuration. |
| Digit | SchemeServe's accounting, ledger, reconciliation, and reporting area for insurance product finance. Once a policy is on cover, Digit can receive the policy transaction in the ledger. If it has not yet been paid, it is treated as outstanding until payment is recorded and reconciled. | Digit helps keep cash flow, liabilities, client money, agent statements, insurer balances, and month-end reporting current. | A policy placed on cover appears as outstanding, is later marked as paid, and is reconciled against imported site bank statement lines. |
| Audit Log | Admin-level record of activity across the site. | It supports traceability of configuration, policy, user, client, rule, and rate-file changes. | Event types include Account, Case, Claim, Client, Policy, RateFile, Rule, product-related labels, and User. |
| Policy activity log | A timeline of actions on an individual policy/case. | It helps trace lifecycle actions such as referral clearance and putting a policy on cover. | A case activity log can show who cleared a referral. |
| Broker portal | A configured broker-facing access area where enabled. Current Core wording should stay caveated until source material confirms exact portal behaviour. | Broker access affects who can create, view, submit, or manage cases and client activity. | A broker may use configured access to work with an MGA on client insurance activity. |
| Client portal | A configured client-facing access area where enabled. Current Core wording should stay caveated until source material confirms exact portal behaviour. | Client access affects what clients can view, submit, or report directly. | A client may have access to a portal if the relevant site/product settings allow it. |
| Introducer | A potential relationship or role term that needs source confirmation before detailed use. | Introducer relationships may affect distribution, access, reporting, or attribution, but the current source pack does not define the term in detail. | Treat introducer references as source-dependent until an internal model or Help Centre source defines them. |
| Aggregator | A possible configured integration or distribution area. Current Core wording should stay caveated until aggregator source material is available. | Aggregator behaviour should not be inferred because integration and distribution details are configuration/source-dependent. | If a product uses aggregator connectivity, document the actual integration guide or approved source. |
| API | SchemeServe's application programming interface area, where documented and enabled. Approved notes now evidence a Rules API request shape and numeric condition/action type mappings, but not a successful creation response or every parameter schema. | API use affects integrations, data exchange, and automation, and therefore requires precise source control. | Use `BUILD:rules-api-generation` for rule-payload construction and keep unproved fields unresolved. |
| API Builder | A configurable integration/API-building area used where enabled. Current Core should not infer API Builder behaviour without approved API Builder notes or documentation. | API Builder can affect integrations, automation, data exchange, and external-service connectivity. | API Builder may be used to support integrations such as Address Cloud where configured. |
| Pre-built integration | An integration option available without building a bespoke integration from scratch, where enabled and supported. | Pre-built integrations still require configuration, source confirmation, testing, and governance. | ePostcode and SagePay are user-supplied examples of pre-built integrations. |

## Entity Relationships

SchemeServe should be understood in the context of delegated insurance distribution and administration. The central commercial relationship is often:

MGA -> insurer/capacity provider -> product -> brokers/agents -> clients/policyholders -> cases/policies/records.

SchemeServe's own client base can include MGAs, brokers, and insurers. This matters because the workflow model is not always the same:

| SchemeServe Client Type | Typical Operating Model | Workflow Implication |
| --- | --- | --- |
| MGA client | MGA builds/administers products and works with insurers for capacity and brokers for distribution. | Workflows often emphasise broker portal access, referrals, underwriting authority, bordereaux, renewals, MTAs, cancellations, claims, and insurer reporting. |
| Broker client | Broker uses SchemeServe to place or administer insurance for its clients, potentially across products or markets. | Workflows may focus more on client capture, quotes, client communication, renewals, and broker-facing administration. |
| Insurer client | Insurer uses SchemeServe to support products, distribution, underwriting, or administration. | Workflows may emphasise capacity control, underwriting governance, reporting, claims oversight, and delegated authority monitoring. |
| Internal back-office client use | Some clients use a product internally and do not make it live to external users. | "Go live" may mean operational use by internal teams rather than making the product visible to brokers/customers. |

### Market Relationship Model

| Entity | Relationship | Practical Example |
| --- | --- | --- |
| MGA | Builds, operates, and administers insurance products, often under delegated authority from an insurer. | An MGA builds a commercial property product in SchemeServe and controls its rating, documents, rules, reports, and broker access. |
| Insurer | Insures the product and provides capacity for the MGA's product. | The insurer provides capacity for a product and receives bordereaux, accounting, and performance reporting. |
| Broker | Works with the MGA to arrange insurance for clients. | A broker logs into the broker portal, creates a quote for a client's risk, responds to referrals, and may request MTAs or renewals. |
| Agent | SchemeServe account/entity used for distribution, access, accounting, reporting, or rating relationships. | A broker may be represented as an agent account with an account reference used by reports or rating files. |
| Client | The insured party/customer for whom insurance is arranged. | The client is linked to the case/policy and appears on documents and reports. |
| Product | Configured insurance product or programme. | The MGA's product is configured with questions, rating, documents, reports, and workflow rules. |
| Case | Working container for a transaction or policy lifecycle activity. | A broker starts a quote case; the MGA clears a referral; the case is put on cover. |
| Policy | Live insurance policy created from the case/quote lifecycle. | Once bound, the policy can have renewals, MTAs, cancellations, claims, and documents. |
| Record | Lifecycle transaction against a case/policy. | New business, first premium, MTA, renewal, cancellation, or other policy records can have different rating/document behaviour. |

### Configuration Relationship Model

| Entity | Related Entities | Relationship |
| --- | --- | --- |
| Product | Question sets, rating files, rules, endorsements, documents, reports, settings, insurers, agents, clients, policies/cases | A product is configured from multiple components and used to administer insurance activity. |
| Question set | Questions, triggers, validations, calculation questions, MultiPage questions, table questions | Captures data used by rating, rules, documents, and reports. |
| Rating file | Product, insurer, record type, question answers, system IDs, matrix tab | Rating files are uploaded for a product/insurer combination and can differ by record type. |
| Policy/case | Client, agent, product, insurer, records, documents, claims, activity log | Audit logs describe cases as policies, and policy activity logs track case lifecycle activity. |
| Agent/broker | Policies/cases, reports, aged debt, statements, account references | Rating files can use agent account ID or account reference to set fees or route logic. |
| Client | Policies/cases, debt reports, client fields, client records | Client data can be captured via client-specific question types and appears in reporting. |
| Insurer | Product, rating file, reports, insurer credits, risk groups | Rating files are tied to insurer/product combinations; reports can be built by insurer/product. |
| Endorsement | Rules, policy, MultiPage/property, documents | Endorsements can be attached at policy level and surfaced in documents through system IDs. |
| Report | Product, insurer, client, agent, claims, payments, accounting transactions | Reports can be filtered or structured around these entities. |

### Relationship Rules

| Rule | Explanation |
| --- | --- |
| A question answer can drive rating, rules, triggers, documents, and reports. | Question sets are a foundation for multiple downstream components. |
| Rating files depend on system IDs and suffixes. | Incorrect IDs or suffixes can lead to wrong values or errors. |
| Rating files are imported CSVs. | The file is uploaded through Admin > Rates and Fees for a selected product and insurer. |
| Uploaded rating CSVs are implementation evidence. | A correct uploaded CSV shows exact target calculation IDs, action style, percentage convention, and section order for that product/insurer/record type. |
| Product labels are not System IDs. | A specification label such as "building premium" must be mapped to the actual Matrix calculation row, not converted into a guessed System ID. |
| Product visibility is a live-action control. | Setting a tested product to visible makes it live immediately to users who can access the site. |
| Activity logging exists at multiple levels. | Admin Audit Log records site activity; policy activity logs record lifecycle events for a policy/case. |

## Product Architecture

For practical build standards and detailed configuration rules, see `BUILD:product-build-order` and related `BUILD:` sections.


SchemeServe product architecture is built from configurable components. Product building should start from a product specification that has been agreed and signed off by the right people before build work begins. Product building is low-code/no-code from the builder's point of view. Some implementation details are technical and should be evidenced in `BUILD:` or `EXAMPLES:` before being treated as general rules: for example question-set exports, rating CSVs, report construction, and document-template formats.

The Help Centre "How to Build a Product" article supports the following build order as represented in this draft. The exact step count should be checked against the source article before final approval:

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

### SinglePage vs MultiPage

| Pattern | Use When | Calculation Pattern |
| --- | --- | --- |
| SinglePage | The question is asked once for the policy or product journey. | Use calculation questions; they appear as matrix rows and can be assigned to risk groups. |
| MultiPage | The same questions must be repeated for multiple risks. | Use MultiPage questions and row charges; calculations occur per repeated item. |

Example: A property owners product may use MultiPage questions for sums insured per property, while legal expenses may be a single-page calculation because it is not calculated per property.

### MultiPage System-ID Convention

MultiPage may be shortened to `MP` in SchemeServe configuration. `MP` is often used as the system ID prefix for a MultiPage question, which means child questions inside that MultiPage commonly inherit an `MP_` style prefix.

Example:

| Item | Example |
| --- | --- |
| MultiPage question system ID | `MP` |
| Child question | Property type |
| Child system ID | `MP_PropertyType` |

Using `MP` is not mandatory, but it is recommended practice because it makes MultiPage child questions easier to recognise in rating files, documents, rules, and reports.

## Workflow Definitions

The workflow definitions below combine public Help Centre material with user-provided internal feedback. They should be validated against current SchemeServe screens and product-specific configuration before being treated as final click-by-click procedure.

### Product Build Workflow

| Stage | Trigger | Key Stages | Outputs | Review Points |
| --- | --- | --- | --- | --- |
| Build product | Need for a new insurance product | Create settings, question set, rating file, Rules & Referrals, endorsements, documents, reports | Configured draft product | Confirm settings, test quote journey, test rating, test documents and reports |
| Test product | Build components are in place | Run test journeys, rating calculations, referral scenarios, document generation, report outputs | Validated product ready for release | The Help Centre explicitly says to "test, test, test" before making visible. |
| Make live | Product is tested and approved | Change product setting to visible | Product visible to accessible users | Visibility makes the product live immediately. |

Some SchemeServe clients do not make a product live to external users because they use it as an internal back-office product. In those cases, the release workflow should distinguish between "available for internal operational use" and "visible/live to brokers or customers".

### Quote and Rating Workflow

| Stage | Trigger | Key Stages | Outputs | Exception Points |
| --- | --- | --- | --- | --- |
| Data capture | User enters quote journey | User answers question set; triggers may show more questions; validations may warn | Completed answers and system-ID values | Trigger logic or validation warnings may require review. |
| Rating | Rating file runs | Conditions evaluate answers; actions set fees, rates, cover, values, endorsements, policy term, expiry dates, or other outputs | Matrix values and premium-related outputs | Formulas can error if table data is missing or division by zero is not handled. |
| Review/referral | Rule or validation requires review | Referral is created, reviewed, cleared, or declined depending on configuration | Referral outcome and policy activity log entries | Exact authority levels and clearance permissions need product-specific confirmation. |

### Statuses and Rule Trigger Points

Accurate use of record/policy statuses is essential for reporting integrity, bordereaux accuracy, audit trails, and operational clarity across Admin, Broker, and Agent users.

| Status | Purpose / Meaning | When It Is Set | Critical Rule |
| --- | --- | --- | --- |
| User Saved | A quote has been saved but not formally submitted. | A direct client or agent selects "Save for later"; support staff retain a test case. | Not a live quotation; it is saved work in progress. |
| Draft | A quote submission failed but some data was retained. | Quote errors during submission; support staff retain a test case. | Incomplete and should not be treated as a valid quotation. |
| Quotation | A quote has been successfully submitted. | Automatically applied on submission of any quote, including New Business, Renewal, and MTA where applicable. | Standard status after successful submission. |
| Pending | New Business quote approved after underwriter review and ready to be placed on cover. | Some underwriters manually update New Business quotations to Pending after review/sign-off. | Used for New Business quotes. |
| Invited | Renewal quote approved and ready to be placed on cover. | Underwriter manually changes a Renewal quote to Invited after review/sign-off; automatically set if processed by Batch Renewals. | Used for Renewal quotes. |
| More Info | Additional information is required. | Some underwriters use it to signal to an Agent user that further details are needed. | Operational workflow indicator, not a policy outcome. |
| On Cover | The policy is live. | Any record type is successfully placed on cover. | Definitive status for active policies. |
| Cancelled | Cancellation has been recorded. | Automatically when the "Cancel Policy" function is used; can be changed manually where appropriate. | Used for MTA cancellation records only, not the original policy record. |
| Declined | A rule-based decline has occurred. | A quote is declined automatically by a product rule on submission. | Indicates rule-based decline. |
| Lapsed | A renewal offer was not taken up. | Automatically if "Automatically mark quotations as NTU/Lapsed" is enabled for renewals; can be changed manually. | Used for Renewal records only; never mark the expiring live policy as Lapsed. |
| NTU | New Business quotation was not taken up in the appropriate timeframe. | Automatically if "Automatically mark quotations as NTU/Lapsed" is enabled for New Business; can be changed manually. | Used for New Business records only. |

Rule triggering is status-aware: the same answer or rating output may behave differently at quote, FP, MTA, RNL, cancellation, or claim-related stages. When documenting a product, record which rules trigger at each status or lifecycle stage.

Common abbreviations are used across lifecycle stages, rating, reporting, integrations, and insurance operations. Treat these as grounding shorthand rather than proof that every client or product uses the same labels.

| Abbreviation | Meaning | Where It Appears / Notes |
| --- | --- | --- |
| NB | New Business | New quote or policy transaction. NTU handling applies to New Business quotations, not renewals. |
| FP | First Premium | Quote-to-cover lifecycle point. Clients may use similar alternative terminology. |
| MTA | Mid-Term Adjustment | Mid-term change to an existing live policy/case. Cancellation is a status; the cancellation record becomes an adjustment/MTA. |
| RNL | Renewal | Renewal workflow or record context. Clients may use similar alternative terminology. |
| NTU | Not Taken Up | Status for New Business quotations not taken up in the appropriate timeframe. |
| BDX | Bordereau | Reporting output for product, policy, premium, claims, accounting, or insurer reporting data. |
| IPT | Insurance Premium Tax | Tax component used in rating, premium output, accounting, and reporting. |
| MGA | Managing General Agent | Organisation type that may build, operate, and administer insurance products under delegated authority. |
| DA | Delegated Authority | Authority granted by an insurer/capacity provider for an MGA or other party to underwrite, administer, or bind business within agreed limits. Confirm the exact authority from the binder or approved authority document. |
| NDA | Non-Disclosure Agreement | Confidentiality agreement. Use only where the context is contractual/confidentiality rather than insurance workflow. |
| UW | Underwriter / Underwriting | Common shorthand for underwriting review, underwriting rules, or an underwriter role. Confirm the intended meaning where the same abbreviation could refer to a person, team, or function. |
| SI | Sum Insured | Cover amount used in questions, rating, documents, and reports. Exact meaning can vary by cover section or product. |
| API | Application Programming Interface | Integration/data-exchange area; detailed API behaviour needs approved API documentation. |
| MP | MultiPage | Often used as a system ID prefix for repeatable MultiPage question structures. |
| BI | Business Interruption | Example cover abbreviation used in question-set examples; confirm meaning where cover wording is product-specific. |
| CSV | Comma-Separated Values | File format used for rating files, exports, and analysis outputs. |
| PDF | Portable Document Format | Common document output format. |
| SQL | Structured Query Language | Reporting is described as SQL-backed through the front end. |
| P&L | Profit and Loss | Digit/accounting report area used for finance and management reporting. |

One distinctive SchemeServe lifecycle point is that when a First Premium record is renewed, adjusted, or otherwise superseded, the old record does not become "off cover". The original FP record can remain `On Cover` even after it has expired. Expiry and later lifecycle records should be understood through record dates, record type, and linked records rather than by changing the old FP status away from `On Cover`.

#### Status Integrity Rules

| Rule | Why It Matters |
| --- | --- |
| On Cover means the policy was live. Do not overwrite live history. | The original live record must remain reportable for its actual period of cover. |
| Cancelled applies to the MTA cancellation record only. | The original policy record should remain On Cover if it was live until the cancellation effective date. |
| NTU applies to New Business only. | A policy already declared to an insurer should generally be cancelled rather than retrospectively marked NTU. |
| Lapsed applies to Renewal records only. | The expiring live policy should remain On Cover even if the renewal is not taken up. |
| Quotation is applied automatically on submission. | It indicates successful quote submission, not live cover. |

#### Common Status Mistakes

| Mistake | Correct Treatment |
| --- | --- |
| Using Cancel Policy to create a cancellation MTA, then changing the original On Cover record to Cancelled. | Leave the original record as On Cover; only the cancellation MTA record should be Cancelled. |
| Changing a policy to NTU weeks or months after inception. | NTU should only be used within the appropriate period and before declaration to the insurer; if already declared, use Cancel Policy and cancel back to original inception date. |
| Changing an expiring live policy to Lapsed because it is not renewing. | Keep the expiring record as On Cover; if a renewal record exists and is not taken up, mark only the renewal record as Lapsed. |

### First Premium / FP Workflow

FP means First Premium. In workflow terms, it is the step where a quoted case is progressed to cover and the initial premium/payment position is created or recorded.

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Quote ready | The quote/case has enough required answers, rating output, and documents to proceed. | Quote premium, fees, taxes, insurer/risk-group values, referral status. |
| Referral check | Any open referral must be reviewed and cleared before the case proceeds, if configured that way. | Referral clearance appears in the policy activity log. |
| Put on cover / bind | The case is accepted and moved to live cover according to the product workflow. | Live policy/case status and first premium record. |
| First premium accounting | The initial premium, fees, commission, taxes, and payment/debt position are recorded. | Reports, statements, aged debt, Digit/accounting outputs where enabled. |
| Document issue | Relevant documents are generated from the configured document templates. | Schedule, certificate, policy wording, invoice/debit note, or product-specific documents. |

### MTA / Mid-Term Adjustment Workflow

An MTA is a mid-term change to an existing live policy. MTAs may change answers, cover, premium, documents, accounting, and referral status. Product settings can decide who can make adjustments and when. SchemeServe can automatically pro-rate MTAs when product settings enable this behaviour; user-approved notes confirm this is common practice. It can be disabled in product settings, so the actual product setting should still be checked before documenting or building MTA rating logic.

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Start MTA | User starts an adjustment against an existing policy/case. | New MTA/adjustment record. |
| Review prefilled data | The MTA quote is already filled with the most recent record data. | Current policy/record values available for amendment. |
| Update answers | User only changes the answers that need amendment. | Updated record values and system-ID values. |
| Rate adjustment | MTA rating logic calculates the adjustment premium using MTA days, annual days, previous values, or difference values as configured. | Adjustment premium, fees, taxes, risk-group results. |
| Referral check | Rules may trigger referral if the MTA changes risk, premium, cover, or authority-sensitive answers. | Referral outcome and activity log entries. |
| Confirm adjustment | The MTA is accepted/confirmed according to the product workflow. | Updated policy record and adjustment transaction. |
| Issue documents | MTA-specific documents are generated where configured. | MTA endorsement, revised schedule, invoice/credit note, or other configured outputs. |

MTA rating and matrix concepts:

| Concept | Meaning |
| --- | --- |
| `MTA` column | Mid-Term Adjustment value. It reflects the financial impact of changes made during the policy term, such as increasing sums insured or changing cover. |
| `TERM` column | Term premium/charge for the policy period based on insured amount, rate, underwriting rules, tables, discounts, and loadings. |
| `RNL` column | Renewal premium/charge shown at renewal if no changes are made. |
| Automatic pro-rata | When enabled in product settings, SchemeServe runs the Adjustment rating file and then auto pro-rates the adjustment. This is common practice, but it is still a product setting and should be checked. |

Rating-file support includes MTA day calculations using `Policy.RenewalDate` and `Record.InceptionDate`, annual day calculations using policy dates, and MTA difference values such as `MtaDiff_Net_XXXX_Result`. When configuring MTA rules, `Get Cover` may only return the change in cover for that MTA; use `Get Cover (full term)` if the rule needs to assess the full-term cover value.

### Renewal / RNL Workflow

RNL means renewal. SchemeServe supports both manual renewals and batch renewals, depending on configuration.

| Renewal Type | How It Is Used | Controls |
| --- | --- | --- |
| Manual renewal | A user renews an individual policy/case and reviews the renewal terms directly. | Useful where each renewal needs review, referral, manual changes, or broker/client interaction. |
| Batch renewal | Multiple renewals are processed together. | Useful for volume processing, but hidden reset/rating logic needs careful testing. |

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Identify renewal | Policy reaches renewal window or is selected for renewal processing. | Renewal case/record. |
| Check renewal window | A product setting controls when a renewal can be initiated, for example 60 days before record expiry. | Renewal cannot be started before the configured window. |
| Review prefilled data | The renewal quote is already filled with the most recent record data. | Current policy/record values available for renewal review. |
| Amend answers | User only changes values that need amendment for renewal. | Renewal question values and system IDs. |
| Run renewal rating | Renewal rating file logic calculates renewal premium and may use renewal counters, original inception date, previous values, or endorsement removal logic. | Renewal premium, fees, taxes, terms, endorsements. |
| Referral/review | Renewal may refer based on risk, premium change, claims, authority, or product rules. | Referral outcome and activity log. |
| Pending | Renewal has an additional pending status before completion. | Pending renewal state awaiting the configured next action. |
| Offer/confirm renewal | Renewal documents and terms are issued or confirmed. | Renewal quote/offer or renewed policy. |
| Complete renewal | Renewal is accepted and recorded. | Renewed policy term and accounting/reporting outputs. |

Manual renewal guidance:

| Guidance | Reason |
| --- | --- |
| Use the "renewals due" report to identify policies ready for renewal. | It helps underwriters/admin users find upcoming renewals. |
| Not all products allow brokers to do renewals. | Broker renewal access depends on the individual site owner/configuration. |
| Double-check changes before inviting a renewal. | Renewal data may be prefilled from the most recent record, so only intentional amendments should be made. |
| Review premium adjustments and documents. | Renewal terms and documents should be correct before issue. |
| Batch renewals can save time for multiple policy renewals. | Batch processing is useful for volume renewal work but needs careful configuration/testing. |

Build guidance for MTA and RNL:

| Component | MTA/RNL Configuration Guidance |
| --- | --- |
| Question set | Work through the question set and decide which questions should be asked at First Premium, MTA, and RNL. For example, "Reason for Adjustment" may only need to show at MTA. |
| Rating file | Rates & Fees can hold separate First Premium, MTA, and Renewal rating files. These may be similar, but MTA and Renewal often need tweaks such as different policy fees, rate increases, or index linking. |
| Endorsements | Endorsements often apply to all records, but rules can specify which record type should trigger them. |
| Rules/referrals | Rules often apply to each record type, but record-specific rules can be built either under a selected record type or under "Any Type" with a condition for record type. |
| Documents | Documents can be cloned from First Premium documents for MTA/RNL, or one document can use formulas based on `[Record.Type]` and `[Record.Status]` to show record-specific wording. |
| BDX | Complete MTA and RNL build work before finalising bordereaux/reporting outputs. |

The rating file source supports renewal counters, original inception date via `[Policy.OriginalInceptionDate]`, and endorsement removal or reset patterns during renewal. Batch renewal should be tested carefully because at least one source example notes that "reset if hidden" did not work as expected in a batch renewal scenario.

### Cancellation Workflow

A cancellation ends or reverses cover according to the product's cancellation rules. Cancellation may affect premium, documents, accounting, reports, and previous-value references in rating.

Cancellations can only be performed by SchemeServe users, such as admins or underwriters. Brokers and customers cannot perform a cancellation directly, but they can request one through notes or another configured communication route.

Preconditions:

| Requirement | Rule |
| --- | --- |
| Policy status | A policy must be On Cover before it can be cancelled. |
| User permission | Cancellation is not available to brokers; only Underwriters or Admin users can perform cancellations. |

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Open policy | Navigate to the relevant policy record. | Correct On Cover policy selected. |
| Select Cancellation | Use the Cancellation action on the right-hand side of the policy screen. | Cancellation process starts. |
| Choose cancellation date | Select the appropriate cancellation date; it can be backdated if required. | Cancellation date used by cancellation workflow/rating. |
| Confirm cancellation | Proceed with the cancellation action. | Cancellation MTA/cancelled record created and policy status updated as configured. |
| Calculate/display refund | Any refund amount, if applicable, is calculated and displayed. | Refund/return premium information. |
| Apply cancellation rules | SchemeServe applies configured cancellation rules, such as cancellation emails, fees, or terms. | Cancellation communications, fees, terms, and documents. |
| Report/account | Cancellation appears in operational, bordereau, payment, and accounting reports based on configured dates and report types. | Reports and Digit outputs where enabled. |

Rating-file caveat: the source says cancelled adjustment rules may need `PreviousAnswer_XXXX` values because some `ResultBefore` or `CoverBefore` values are not read in cancelled status.

### Recording a Claim

Claim recording captures claim information against the relevant case/policy. Custom claims fields can be configured to capture more accurate claim data and can be added to reports.

Claims can be reported by clients or brokers if the product settings allow it. Otherwise, claims are recorded by permitted SchemeServe users.

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Locate policy/case | User finds the relevant policy or case. | Correct policy context for the claim. |
| Create claim | User records the claim using standard and/or custom claim fields. | Claim record; audit log may record claim create/update events. |
| Add claim details | User records required details such as incident information, status, settlement/reserve/payment details where configured. | Claim data for reporting and operational review. |
| Update claim | User updates status and values as the claim progresses. | Updated claim record and claim reports. |
| Report claim | Claim appears in claim reports, such as All or Settled claim report types. | Claims bordereaux or operational claim reports where configured. |

### Clearing a Referral

A referral is a control point where a quote, MTA, renewal, cancellation, or other workflow requires review before proceeding.

All referrals have an authority level. Users also have a referral authority level set when their user account is created or maintained. If the user's authority level is not high enough for the referral, they cannot clear it. For example, a level 9 user cannot clear a referral built as level 10.

| Stage | What Happens | Outputs / Controls |
| --- | --- | --- |
| Referral triggered | A rule, answer, validation, or configured control causes the case/record to refer. | Referral status or task. |
| Review referral | An authorised user reviews the answers, rating output, documents, and reason for referral. | Decision evidence and any required changes. |
| Request changes or decline | If not acceptable, the reviewer may request changes or decline, depending on product workflow. | Updated case status and activity. |
| Clear referral | If acceptable, the reviewer clears the referral. | Policy activity log records who cleared the referral. |
| Continue workflow | The user proceeds with quote, FP, MTA, renewal, cancellation, or other workflow step. | Next lifecycle output. |

### Month-End and Accounting Workflow

Digit supports finance and month-end processes by connecting policy transactions, outstanding balances, payment status, reconciliation, statements, and reporting.

At a high level, when a policy is put on cover, the policy transaction can be received into Digit's ledger. If payment has not yet been received or allocated, the item remains outstanding. Once payment is received, the item can be marked as paid and then reconciled against the site's bank statement lines that have been pulled or imported into Digit. Keeping this flow current means agent statements, aged debt, insurer credit positions, and other month-end reports are more likely to be up to date and usable.

| Digit Concept | Meaning | Operational Effect |
| --- | --- | --- |
| Ledger entry | The accounting record created from policy activity, such as a policy put on cover, where Digit is enabled/configured. | Creates the finance position that can appear in debt, statement, reconciliation, and reporting outputs. |
| Outstanding item | A ledger item that has not yet been paid, allocated, or reconciled. | Appears in aged debt or outstanding-balance reporting until the payment position is updated. |
| Marked as paid | The payment has been recorded or allocated against the relevant item. | Updates the payment/debt position and supports current statements and reports. |
| Bank statement lines | Site bank statement data pulled or imported into Digit for reconciliation. | Provides the bank-side evidence used to match received payments or other transactions. |
| Reconciliation | Matching recorded payments/ledger items against bank statement lines. | Keeps cash, debt, agent statements, insurer balances, and month-end reporting aligned. |

| Stage | Recommended Basis / Action | Rationale |
| --- | --- | --- |
| Policy on cover | Confirm that the policy transaction has reached Digit where Digit is enabled/configured. | On-cover activity creates or updates the ledger position used for finance reporting. |
| Outstanding balance | Review items that have not yet been paid or allocated. | Outstanding items drive aged debt, agent statement, and month-end positions. |
| Record payment | Mark or allocate payments against the relevant policy, client, agent, or accounting item. | Updates the ledger and reduces outstanding balances where payment has been received. |
| Pull/import bank statements | Bring the site's bank statement lines into Digit where configured. | Bank statement data is needed for reconciliation. |
| Select date basis | Use Transaction Date for finance, reconciliation, and month-end reporting. | Digit Reports best practice. |
| Run core reports | Trial Balance, P&L, Balance Sheet, Client Money, Aged Debt, Insurer Credits. | These are listed as core month-end review reports. |
| Reconcile | Keep reconciliations current before settlement and reporting. | Unreconciled items distort client money, aged debt, and insurer liabilities. |
| Produce statements | Generate or review agent statements and other statement outputs once ledger and reconciliation positions are current. | Statements are more reliable when payments and reconciliations are up to date. |
| Investigate exceptions | Review negative balances, old debt, large adjustments, unreconciled items. | Helps validate reporting before close. |
| Close accounting period | Close the accounting period in Digit once reconciliation and review are complete. | Anything reconciled in the closed period cannot be edited, and the close cannot be undone. |
| Archive outputs | Export and save reports. | The source recommends PDFs for records and CSVs for analysis. |

## Constraints

### Operational Constraints

| Constraint | Impact |
| --- | --- |
| A visible product is live immediately. | Release changes require approval and testing before visibility is changed. |
| Rating logic can error on missing rows or divide-by-zero formulas. | Rating files need defensive checks. |
| Locked rates may prevent rules from setting some rates or fees. | Use `|OVERRIDE` with `SetRate` or `SetFee` where supported and appropriate. |
| Some cancellation references need `PreviousAnswer` rather than `ResultBefore` or `CoverBefore`. | Cancellation/adjustment rules need careful testing. |
| Batch renewal may not reset hidden questions using "reset if hidden" in at least one cited scenario. | Batch renewal logic may need explicit reset formulas. |
| Batch renewals can run with missing answers. | Missing answers can cause a rating error or, more seriously, an incorrect premium. Before running batch renewals, especially for imported policies due for renewal, confirm all required fields and rating inputs are populated so the correct premium can be produced. |
| Report results depend on date basis. | Inception Date vs Transaction Date can materially change results. |
| Reconciled/closed-period data may be locked. | Month-end close should happen only after review and reconciliation. |

### Underwriting Constraints

The current source material supports the existence of underwriting rules, referrals, referral clearance logs, and underwriting authority control. The Users & Permission Levels article confirms that users have referral authority levels and that those levels determine which referrals they can clear. Exact authority thresholds, approval matrices, discretionary underwriting powers, and product-specific underwriting guidelines must be sourced from approved internal notes or product documentation.

## Guardrails

### Grounding Guardrails

| Do Not Assume | Safer Behaviour |
| --- | --- |
| Do not assume every SchemeServe customer uses the same workflows. | Ask for the product, insurer/capacity provider, client, and relevant configuration. |
| Do not infer underwriting authority thresholds. | Request the binder, product spec, or approved underwriting guide. |
| Do not invent product-specific rules or referral states beyond sourced examples. | Rules & Referrals are configurable; confirm the actual configured rules for the relevant product. |
| Do not treat public marketing claims as operational configuration facts. | Prefer Help Centre or internal source material. |
| Do not assume report date basis. | Ask whether the report should use Inception Date or Transaction Date. |
| Do not assume MultiPage applies to every product. | Use MultiPage when repeated risks are required. |
| Do not assume a displayed dropdown label is the formula value. | Confirm exact rating/rule value, such as `1-Year` or `3-Month`. |
| Do not assume brokers or customers can cancel policies. | Cancellation is restricted to SchemeServe users such as admins or underwriters; brokers/customers can request cancellation. |
| Do not assume brokers or clients can report claims. | Confirm whether product settings allow broker/client claim reporting. |
| Do not assume a user can clear a referral. | Check the referral authority level against the user's authority level. |
| Do not assume a rule exists because Rule Builder can support it. | Rule Builder is configurable; confirm the actual rules configured on the relevant product. |
| Do not treat period close as reversible. | Closing an accounting period in Digit cannot be undone and locks reconciled items from editing. |
| Do not silently resolve conflicting sources. | Prefer approved internal notes, then approved Help Centre content, then drafts, and flag conflict. |

### Change Guardrails

| Change Type | Minimum Safe Check |
| --- | --- |
| Product visibility | Confirm testing and approval because visibility makes the product live immediately. |
| Rating file update | Download current file, change, upload, test each affected rating section. |
| Any product configuration change | Treat even small changes as potentially product-wide. A spelling correction, label change, answer-option change, or System ID change can affect rating, rules, documents, reports, referrals, exports, integrations, and evidence packs. |
| Question set change | Check downstream rating, documents, rules, reports, and system IDs. For example, correcting the spelling of a dropdown answer option may require rating formulas, rule conditions, document wording/logic, report filters, and exported evidence to be updated and retested. |
| Endorsement change | Check identifier, HTML formatting, rule trigger, and document output. |
| Report change | Check type, date basis, filters, conditions, columns, and export format. |
| Digit/month-end change | Check reconciliations, aged balances, insurer credits, trial balance, and period status; confirm period close approval because it cannot be undone. |

## Governance and Versioning


### Governance Decisions

| Decision | Current Rule | Why It Matters |
| --- | --- | --- |
| Approver | Jess or Will can approve the Core reference. | The document has a clear approval route. |
| Review cadence | Review monthly. | Prevents the reference from becoming stale. |
| Evidence acceptance | Any evidence can be used if attached, cited, or explicitly approved. | Allows gaps to be closed pragmatically while keeping traceability. |
| Versioning | The version stated inside each document must match the version in its filename and title set. Record revision dates separately from the version number. | Makes changes traceable and prevents a v19 file from presenting itself as an earlier draft. |
| Source evidence location | Source evidence lives in `EXAMPLES:` / the evidence pack. | Keeps the Core document clean while preserving auditability. |

### Maintenance Rules

1. Record the source used for every material product claim.
2. Prefer approved internal notes and specifications over public Help Centre content.
3. Keep product-specific rules separate from general SchemeServe platform rules.
4. Add effective dates to rules that change by binder period, renewal date, insurer, or product version.
5. Re-review sections after major SchemeServe releases, Help Centre updates, or internal process changes.
6. When changing terminology, update it consistently across the whole document.

## Gaps, Open Questions, and Weakly Supported Areas

Use this section as the action list for stabilising the Core reference. A gap should only be closed when the missing decision or evidence is attached, cited, or explicitly approved. This section is temporary until the grounding document is fully built.


### Priority 2: Core Evidence Gaps

These areas materially affect SchemeServe concepts, terminology, relationships, workflows, guardrails, or governance.

| Gap | Why It Matters | Minimum Evidence Needed |
| --- | --- | --- |
| Rules & Referrals standardisation | Rules drive referrals, declines, documents, emails, and workflow control. The draft has examples, but not the full standardisation source. | Accessible export, pasted text, or screenshots of the Rules & Referrals standardisation article, plus representative product examples. |
| Status transition and rule trigger matrix | Status misuse affects reporting, bordereaux, audit trails, and lifecycle interpretation. | Status transition map and rule trigger matrix by workflow/stage. |
| Underwriting authority | Referral/user authority-level matching is supported, but thresholds and escalation rules are product-specific. | Underwriting authority matrix or product-spec authority rules. |
| Rating-file standardisation | Rating logic is high risk and technically precise. The draft has a strong uploaded rating CSV example but not a general standard. | Accessible rating-file standardisation article, approved rating standard, or several correct uploaded rating CSV examples across products, insurers, and record types. |
| Matrix/risk-group evidence | Uploaded rating CSV, JSON export, and Matrix screenshot support examples, but upload-ready generation needs exact target IDs. | Matrix/risk-group export or screenshots listing exact calculation-row IDs for the target product. |
| Percentage conventions | The uploaded rating CSV uses whole-number rates in several places, but exceptions are not documented. | Approved rating examples for fees, rates, commissions, IPT, loadings, discounts, and minimum premiums. |
| Document editor guidance | Documents are a major output area, but the document guide was not retrieved. | Document editor guide or internal template guidance. |

### Priority 3: Scope and Feature Gaps

These should be kept caveated in Core until source material is available.

| Gap | Current Treatment | Minimum Evidence Needed |
| --- | --- | --- |
| API and API Builder documentation | Defined in Core only as caveated API/API Builder areas; detailed behaviour is not grounded. | Official API docs export, API Builder notes, or approved API reference material. |
| Integration documentation | Address Cloud, ePostcode, and SagePay are included from user feedback, but exact setup, availability, and behaviour are not grounded. | Integration guides, screenshots, Help Centre articles, or approved internal notes for each integration. |
| Aggregator | Defined in Core only as a possible configured integration/distribution area. | Aggregator notes, integration guide, Help Centre article, or approved internal explanation. |
| Introducer and detailed role definitions | Introducer is defined in Core only as a source-dependent relationship/role term. Detailed role behaviour is not grounded. | Internal operating model or role/permissions Help Centre source. |
| Broker portal and client portal detail | Defined in Core only as configured access areas, currently based on user feedback. | Help Centre article, screenshot set, or approved internal note. |

### Priority 4: Later Workflow Enhancements

These do not block the current Core reference because the draft intentionally uses workflow skeletons. Add them later if the document needs screen-by-screen operating guidance.

| Workflow Area | Current Position | Optional Evidence |
| --- | --- | --- |
| Quote-to-bind / First Premium | Skeleton added; fuller source validation still useful. | Help Centre article, screenshots, or internal workflow note. |
| MTA | Skeleton and build guidance added; product-specific examples can strengthen it. | Screenshots, transcript, settings examples, or internal process map. |
| Renewal | Manual and batch renewal skeleton added; batch renewal detail can be expanded later. | Batch renewal guide, screenshots, or internal process map. |
| Cancellation | Preconditions and skeleton added; product-specific cancellation rules can strengthen it. | Cancellation settings examples, screenshots, or internal process map. |
| Claims | Claim recording skeleton added; broker/client claim reporting is settings-dependent. | Custom Claims FAQ export, claim screen screenshots, or internal process note. |

### Reduced Gaps to Keep Caveated

These areas have improved evidence but should still be handled carefully.

| Area | What Changed | Caveat to Keep |
| --- | --- | --- |
| User notes | Notes provided in the conversation are approved for this draft cycle. | Future use needs the evidence acceptance rule above. |
| Question-set evidence | Demo Property Owners JSON supports page structure, `formName` IDs, control types, triggers, validations, MultiPage charges/modifiers, risk groups, and pro-rata fields. | It is an example export, not a universal template. |
| Matrix evidence | Matrix screenshot supports example risk groups, calculation rows, insurer selection, totals, commission rows, and default/zero rating fields. | A formal Matrix/risk-group export is stronger for upload-ready work. |
| Rules examples | Screenshots show MultiPage endorsement rules and level-10 referral examples. | They are examples, not a full rules standard. |
| MTA pro-rata | Approved notes confirm auto pro-rata can be enabled and is common practice. | The setting must still be checked per product. |
| User-level permissions | Permissions screenshot supports example capability boundaries. | Product-specific access settings and referral authority still need checking. |
| Workflow skeletons | User confirmed skeletons are acceptable for now. | Do not treat them as click-by-click procedures. |

### Non-Blocking Known Gap

| Gap | Treatment |
| --- | --- |
| Final product specification template | Do not block the Core grounding document on this. Use the current structure and update later when the final template exists. |

### Conflicts Found

| Conflict | Conservative Treatment |
| --- | --- |
| The uploaded Property Owners specification and earlier demo JSON evidence present buildings and contents as separate Yes/No cover selections, with buildings treated as selectable. Later review feedback says standard Property Owners JSON should not make buildings optional and should instead ask whether the user wants buildings only or buildings and contents. | Treat the later review feedback as the approved correction for the next generated JSON test. Keep the older specification/demo wording as source evidence only, not as the preferred JSON pattern, unless an MGA signs off a different non-standard journey. |
| Earlier grounding recommended `ClientName` and `ClientAddress` as canonical question FormNames, and specifically recommended `ClientAddress` instead of `CorrespondenceAddress`. The approved reserved-ID registry supplied on 4 August 2026 includes all three names. | Do not use `ClientName`, `ClientAddress`, or `CorrespondenceAddress` as question FormNames in new builds. Confirm approved non-reserved FormNames for the client-name and client-address concepts. Keep the earlier Save-error example as historical evidence only. |
| The Landlord question-set evidence uses `--- Select ---` with `Please select your answer`, while later approved feedback requires `- Select -` with `Please complete question` for required manual dropdowns. | Preserve the older values only as product-specific historical evidence. Use the 4 August 2026 standard for newly generated manual dropdowns. |
| The embedded Property Owners reference JSON places policy-wide Add-ons before its Property MultiPage risk page, while later approved feedback says Add-ons normally follow the main risk/MultiPage pages and precede Claims. | Use the later approved page flow for newly generated question sets unless an approved product specification supports another sequence. Do not rewrite the embedded historical JSON. |

Other issues remain incompleteness rather than direct conflict: several sections now include sourced Help Centre guidance, but final operating procedures still need product-specific screenshots, permissions matrices, rule trigger matrices, and approved internal examples.


---

# Version 12 Addendum (2026-07-28)

> This section supersedes earlier guidance where conflicts exist and captures validated behaviour discovered through practical testing.

## Canonical Form Names

Question FormNames/SystemIds should represent reusable business concepts rather than scheme-specific concepts.

Preferred examples:

| Business Concept | Preferred Form Name |
|---|---|
| Client Name | No approved canonical FormName currently documented; confirm a non-reserved ID before build. |
| Client Address | No approved canonical FormName currently documented; confirm a non-reserved ID before build. |
| Property Address | `PropertyAddress` |
| Buildings Sum Insured | `BuildingsSI` |
| Contents Sum Insured | `ContentsSI` |
| Loss of Rent | `LossOfRentSI` |

Avoid:

- `ClientName` (reserved in the approved registry supplied on 4 August 2026)
- `ClientAddress` (reserved in the approved registry supplied on 4 August 2026)
- `CorrespondenceAddress` (reserved)
- `PO_ClientAddress`
- `HouseholdClientAddress`
- `CommercialClientAddress`

The same business concept should use the same FormName across all schemes.

## Version 13 Feedback Addendum (2026-07-30)

This addendum records approved review feedback on generated Property Owners question-set JSON. Treat it as higher-ranked internal feedback for the next JSON generation test. Detailed implementation rules belong in `BUILD:Question-Set JSON Generation Corrections`.

### Source Conflict to Preserve

Earlier source material describes `Buildings cover required?` and `Contents cover required?` as Yes/No questions and says at least one of buildings or contents must be selected. Later review feedback corrects the intended standard Property Owners journey: because this is a property scheme, buildings cover should not be treated as optional. The preferred journey is a dropdown asking what cover is wanted, with values such as `Buildings only` and `Buildings and contents`; that selection then drives contents follow-up questions.

Use the later review feedback for generated JSON unless an approved MGA specification explicitly confirms a different non-standard cover structure.

### AI Guardrails for Question-Set JSON

| Area | Guardrail |
|---|---|
| Tooltips/help text | Default to no tooltip. Add broker-facing help text only when it clarifies the meaning of a question, the basis on which to answer, evidence needed, or how to complete the field. Never expose referral, decline, loading, discount, endorsement, authority, pricing, or other internal underwriting outcomes in a tooltip. |
| Insurers | Do not leave insurer/default-insurer values unset in upload-intended JSON where the structure requires them. Confirm actual IDs rather than inventing them. |
| Field types | Use `Percentage` for percentage values, not `Number`, where the business concept is explicitly a percentage. |
| Required questions | Preserve required flags and conditional requiredness from the product specification and review feedback. |
| Add-ons | Add-on Yes/No questions often need follow-ups, such as liability limit, coverage amount, employee basis, terrorism referral detail, or legal-expenses coverage detail. |
| Manual dropdowns | When dropdown options are entered manually rather than supplied by a lookup file, put `- Select -` first. If the question is required, validate `answer = - Select -` and show `Please complete question`. |
| Page flow | Normally use Client details; key risk questions, including policy-level and main risk/MultiPage questions; Add-ons on their own page; Claims; Additional information. Add-ons must not interrupt the key-risk flow. Product-specific approved evidence may require a different order. |
| Calculation naming | Prefer the money/cover question plus `Calc` pattern for calculation targets, for example `MP_BuildingsSI` feeding `MP_BuildingsSICalc`. The existing configured Matrix target still wins if evidence shows a different valid ID. |
| Property Owners cover logic | Do not model buildings cover as optional for the standard Property Owners test scheme. Use a cover-selection dropdown and make buildings SI required. |

# Version 14 Reserved System ID Update (2026-08-04)

## Reserved System IDs

Some FormNames are reserved internally by SchemeServe and cannot be used when building a question set. Before generating or importing question-set JSON, check every proposed `formName` against the approved registry in `BUILD:Reserved System IDs`.

The registry supplied on 4 August 2026 includes `ClientName`, `CorrespondenceAddress`, and `ClientAddress`. This supersedes the earlier recommendation to use `ClientName` as a canonical question FormName or to replace `CorrespondenceAddress` with `ClientAddress` in new builds. No approved replacements for the client-name or client-address concepts are currently documented; obtain confirmation rather than inventing them.

Observed behaviour:

- JSON import succeeds.
- Save fails.
- API returns:

```json
{
  "CorrespondenceAddress": [
    "SystemId/FormName is invalid"
  ]
}
```

Grounding rule:

Use canonical business names only after checking the current Reserved System ID registry. Never infer additional reserved IDs or replacement IDs from naming patterns.

# Version 15 Question-Set Build Update (2026-08-04)

## Manual Dropdowns

For manually configured dropdowns, the first option must be `- Select -`. This prevents the first substantive option from appearing as though the user selected it during the quote journey.

For each required manual dropdown, add this validation rule:

```text
IF answer = "- Select -"
THEN show "Please complete question"
```

This specific rule does not apply to dropdowns populated from lookup files unless separate approved guidance says otherwise. For conditionally required dropdowns, apply the validation when the question is visible and required.

## Typical Question-Page Flow

| Order | Page / Content |
|---|---|
| 1 | Client details |
| 2 | Key risk questions, including policy-level underwriting questions and main risk/MultiPage risks where applicable |
| 3 | Add-ons on a separate page, such as Legal Expenses or Public Liability cover |
| 4 | Claims |
| 5 | Additional information |

Use this as the default customer-facing sequence. All key risk questions must be completed before add-on selections are asked; an add-on page must not interrupt the policy-level or repeated-risk question flow. Change the sequence only where an approved product specification or validated product evidence supports a different journey. Hidden, post-quote, Risk Groups, and underwriting configuration may sit outside this customer-facing sequence. A legacy calculation/Cover Details page may appear on an older product but must not be generated for a new question set.

## Import vs Save Validation

Import validation and Save validation are separate processes.

Import success does **not** confirm a valid question set.

The Save API is the authoritative validator.

## MultiPage Guidance

Use MultiPage for repeated insured risks:

- Properties
- Vehicles
- Locations
- Items

Policy-level repeatable Claims should normally be implemented using a top-level Table rather than a dedicated Claims MultiPage.

If claim detail must be captured within each item of an existing risk MultiPage, a nested Table is not available. Use an approved checkbox-type or bounded driver/trigger pattern according to the data requirement.

## Property-Level Cover

Where cover differs between insured properties, cover selection belongs inside the Property MultiPage.

Typical triggers:

- Buildings Cover → BuildingsSI
- Contents Cover → ContentsSI
- Loss of Rent → LossOfRentSI

## Default Journey Visibility

Unless specified otherwise, questions should normally be enabled for:

- First Premium
- Mid-Term Adjustment
- Renewal

## Broker Information

Do not collect broker identity questions unless specifically required.

The authenticated SchemeServe Agent already identifies the broker.

## Canonical Question Library

The grounding should evolve a reusable library of canonical question names.

Initial library:

- PropertyAddress
- PropertyPostcode
- BuildingsSI
- ContentsSI
- LossOfRentSI
- ConstructionType
- RoofType
- Storeys
- YearBuilt
- ClaimsCount
- ClaimsValue

This library should expand as new validated patterns are discovered.

## Evidence Confidence

Only promote behaviour into grounding after it has been validated through:

1. Working export.
2. Successful import.
3. Successful save.
4. Runtime testing.

Where evidence is incomplete, clearly distinguish observations from confirmed platform behaviour.

# Version 16 Recent Property Owners Evidence Update (2026-08-04)

## Evidence Reviewed

This update reconciles the following uploaded artefacts:

| Artefact | Evidence Treatment |
| --- | --- |
| Three Property Owners JSON files timestamped 11:45 and 12:15 on 4 August 2026 | The files are byte-identical. Treat them as three copies of one export, not three independent validations. |
| `Pasted-text-3-.txt` | Valid JSON representing a distinct, revised Property Owners question set. It is direct structural evidence, but the upload does not separately document successful import, successful Save, or runtime testing. |
| `image-76-.png` | Direct UI evidence for the ProposerType validation editor. It shows `Not equal to`, `- Select -`, and `Please complete question`. |

The artefacts do not state that the revised JSON completed the full validation lifecycle. It must therefore remain observed implementation evidence rather than replacing the approved reference implementation.

## Confirmed Structural Changes

The revised JSON implements this customer-facing page order:

1. Proposer Details
2. Policy Details
3. Property Schedule (MultiPage)
4. Add-ons
5. Claims History
6. Assumptions and Declarations
7. Cover Details (legacy calculation page, hidden from the normal quote journey)

This historical export predates the approved new-editor rule recorded below. Its Cover Details page is legacy evidence and must not be copied into a new question set. The customer-facing pages still support the Version 15 rule that the main risk/MultiPage page normally precedes Add-ons and Claims. The page labels are product-specific; do not turn them into universal mandatory names.

The revised Claims page uses a `TableControl` named `Claims`, with child fields for claim details and total incurred value. This closes the earlier evidence gap about the shape of an exported claims Table. It does not establish that every claims implementation must use the same two columns, maximum row count, labels, IDs, or schema fields.

The Property MultiPage contains the cover-selection pattern already described in Version 15:

- `PropertyCoverSelection` offers Buildings only or Buildings and contents.
- `BuildingsSI` is present without a Buildings Yes/No selector.
- `ContentsSI` is displayed for Buildings and contents.
- Row charges use `BuildingsSICalc`, `ContentsSICalc`, `LossOfRentSICalc`, and `AccidentalDamageCalc`.

## Manual Dropdown Evidence

The revised JSON adds `- Select -` as the first option to all five top-level manual dropdowns and to seven required dropdowns within the Property MultiPage.

For the five top-level dropdowns, the JSON contains a validator with:

```text
testType = EQUAL
testValue = - Select -
warningText = Please complete question
```

The screenshot of the ProposerType editor displays the corresponding UI condition as:

```text
IF Not equal to - Select -
MESSAGE Please complete question
```

These are observed UI and JSON representations. The evidence does not explain the platform's internal translation between them. Do not assume that the UI operator maps literally to the JSON `testType`; preserve the representation appropriate to the editing surface and verify the saved result at runtime.

The seven required manual dropdowns inside the Property MultiPage contain the `- Select -` prompt but do not contain exported validators. This is an unresolved implementation gap against the Version 15 requirement that every required manual dropdown validate the prompt. Before promoting this revised JSON to an approved reference, confirm one of the following:

- child dropdown validation is enforced elsewhere by SchemeServe;
- validators must be added to MultiPage child questions; or
- the build standard needs a documented MultiPage exception.

## Schema Representation Boundary

The byte-identical earlier export and the revised JSON represent some structures differently:

| Area | Earlier Export | Revised JSON |
| --- | --- | --- |
| MultiPage fields | `columns` | `children` |
| Conditional display logic | page-level `questionTriggers` | question-level `triggers`, including MultiPage child triggers |
| Claims detail | separate top-level fields | `TableControl` with children |
| Risk groups | position-style values without persistent IDs | numeric IDs present |

Do not infer that these representations are interchangeable across environments or API routes. Start from a current export from the target environment, retain its structural conventions, import, save, and runtime test.

## Updated Grounding Guardrails

1. Duplicate files do not increase evidence confidence.
2. A valid JSON document is not proof of successful SchemeServe import, Save, or runtime behaviour.
3. UI validation operators and exported JSON test types must be documented separately when their wording differs.
4. Never copy generated UUIDs, insurer IDs, or risk-group IDs into another environment without confirmation.
5. Do not promote the revised Property Owners JSON to the approved reference implementation until its validation status is supplied.
6. Keep the MultiPage child-dropdown validation gap open until runtime or authoritative internal evidence resolves it.

## Open Questions Added by Version 16

| Question | Why It Matters |
| --- | --- |
| Was the revised JSON imported, saved, and runtime tested after the dropdown, page-flow, and claims-table changes? | Determines whether it can supersede the historical reference JSON. |
| Why did the earlier candidate export record `EQUAL` while the later working new-editor export records `NOT_EQUAL` for the same UI concept? | The later working export governs new-editor generation; the older representation remains a legacy/schema-version question. |
| How are required MultiPage child dropdowns prevented from retaining `- Select -` when no child validator is exported? | Determines whether the current standard is fully implemented. |
| Are `children`/question-level `triggers` and `columns`/page-level `questionTriggers` tied to different API versions, export routes, or editor states? | Prevents unsupported schema conversion. |

# Version 17 Broker-Facing Tooltip Correction (2026-08-04)

## Approved Feedback

The uploaded screenshot shows the broker-facing tooltip `A Yes answer should refer.` beside the question about previous insurance issues. The approved feedback is that tooltips are still exposing referral reasons and similar internal outcomes. This is not acceptable for future generated question sets.

This feedback supersedes earlier wording in this grounding set that allowed help text to explain underwriting warnings, thresholds, or referral consequences.

## Broker-Facing Content Boundary

Question labels and tooltips form part of the broker-facing journey. They may help the broker understand what information to provide, but they must not reveal how SchemeServe or an underwriter will process the answer.

| Broker-Facing Help Text May | Broker-Facing Help Text Must Not |
| --- | --- |
| Define an unfamiliar term. | State that an answer will refer or decline. |
| Explain the basis of measurement, such as percentage of total roof area. | Reveal referral or decline thresholds. |
| State what evidence or detail to provide. | Describe loadings, discounts, rates, premiums, or pricing effects. |
| Clarify the period, scope, or person the question concerns. | Reveal endorsements, exclusions, authority levels, or internal review routes. |
| Explain a completion format where the control does not make it obvious. | Say that an answer is used for rating, underwriting, fraud rules, or another internal decision process. |

Internal outcomes belong in the product specification, rating file, Rules & Referrals, endorsements, internal test cases, and underwriting documentation. They do not belong in `helpText` shown to the broker.

## Default Rule

Use an empty `helpText` when the question label is self-explanatory. Do not replace a prohibited referral tooltip with softer internal wording. For example:

| Question | Prohibited Tooltip | Preferred Treatment |
| --- | --- | --- |
| Previous insurance issues | `A Yes answer should refer.` | Blank. The question already states the information required. |
| Number of storeys | `Refer above 5 storeys.` | Blank, unless a neutral definition of how to count storeys is genuinely needed. |
| Contract value of works | `Refer above GBP 25,000; decline above GBP 100,000 unless agreed.` | Blank, or neutral completion guidance such as the amount basis where approved. |
| Minimum security protections | `A No answer should refer and may apply an endorsement.` | Blank, or a neutral definition of the required protections if the product specification supplies approved broker wording. |

## Updated AI Guardrail

When generating or reviewing a question set:

1. Assume `helpText` should be blank.
2. Add it only for neutral question clarification or completion support.
3. Reject any tooltip containing internal outcome logic, even if the outcome is correct.
4. Keep referral and rating logic in its authoritative internal configuration source.
5. Review the rendered broker journey, because structurally valid JSON can still expose inappropriate content.

# Version 18 Help Tip, Validation, and Referral Separation (2026-08-04)

## Evidence Summary

The new screenshots show the same question, `PreviousInsuranceIssuesYN`, in two editor areas:

| Editor Area | Observed Configuration |
| --- | --- |
| General | The Help tip contains `A Yes answer should refer.` |
| Validation | `IF Not equal to No` with message `A Yes answer should refer.` |

The same text is therefore duplicated as a Help tip and a Validation message. The Version 17 rule requires the Help tip copy to be removed. The Validation is a separate configuration and may carry an approved user-facing warning.

## Three Distinct Responsibilities

| Configuration | Purpose | Must Not Be Treated As |
| --- | --- | --- |
| Help tip / `helpText` | Neutral help needed to understand or complete the question. | A place for referral, decline, pricing, endorsement, or internal decision logic. |
| Validation | A warning shown when an answer meets the configured condition. It may describe a referral outcome when that message is explicitly approved for the user journey. | Proof that a referral workflow action has been created. |
| Rules & Referrals | The authoritative workflow logic that refers, declines, routes, or controls the case. | A replacement for clear user-facing validation where an approved warning is required. |

Removing the Help tip must not remove the Validation or the underlying Rules & Referrals action. Conversely, retaining a Validation does not prove that SchemeServe will actually refer the case.

## Grounding Rule

For `PreviousInsuranceIssuesYN` in the evidenced Property Owners configuration:

1. Clear the Help tip.
2. Retain and runtime test the approved Validation warning.
3. Confirm the corresponding referral rule exists in Rules & Referrals.
4. Test the `No` and `Yes` paths independently.
5. Capture a fresh post-Save export before using the JSON representation as a template.

This example does not make referral wording mandatory for every Validation. Validation messages and conditions remain product-specific and must be supported by the approved product specification.

# Version 19 Multiple Answers and MultiPage Constraints (2026-08-04)

## Hard Structural Constraint

A Table cannot be built inside a MultiPage.

This is a one-direction constraint supported by approved internal feedback: do not place a Table as a child question within a MultiPage item. Do not infer an unsupported rule about every other possible relationship between question types.

The working Claims Table remains compliant because it is a top-level question on the Claims History page, outside the Property MultiPage.

## Multiple-Answer Design Choices

SchemeServe products sometimes need more than one answer to a business question. Choose the data-capture pattern according to the relationship being modelled.

| Business Need | Preferred Pattern | Key Boundary |
| --- | --- | --- |
| Repeatable records outside a MultiPage | Table | A Table is suitable for rows such as policy-level claims where it is not nested inside a MultiPage. |
| Several selections from a fixed list | Checkbox-type question | Use when more than one listed option may be selected and separate per-item details are not required. |
| One selection from a fixed list | Dropdown | Dropdowns are single-select and cannot be used for multi-select answers. |
| Repeated details inside each MultiPage risk | Driver question plus triggered follow-up questions | Use a product-approved maximum because a nested Table is unavailable. |

## Per-Property Tree Example

If each property needs to record nearby trees, the questions belong inside the Property MultiPage. A Table cannot be used there.

Use this conceptual pattern:

```text
How many trees are near this property?

If count is at least 1 -> show Tree 1 type
If count is at least 2 -> show Tree 2 type
...
If count is at least the approved maximum -> show the final tree-type question
```

The question count limit, exact System IDs, question controls, trigger operators, and tree-type options must come from the approved product specification or validated target-environment configuration. They are not defined by this example.

If the business needs an unbounded number of trees or additional details for every tree, obtain product-owner sign-off on a maximum or redesign the journey outside the MultiPage. Do not invent nested-Table JSON.

## Grounding Guardrails

1. Never generate a Table inside a MultiPage.
2. Never describe a Dropdown as multi-select.
3. Use checkbox-type questions only for fixed multiple selections, not as a substitute for repeated per-item records when each item needs its own attributes.
4. Make driver-based repetition bounded and specification-led.
5. Reset or otherwise control hidden follow-up answers so reducing the driver count does not leave stale data.
6. Test each driver value, including zero, the maximum, and decreases from a higher value.

# Version 19 Question-Set Validation Maintenance (2026-08-11)

## Validation Patterns

SchemeServe question-set validation is not one single mechanism. Choose the pattern that matches the question type and business rule.

| Pattern | Configuration Shape | Typical Use | Important Boundary |
| --- | --- | --- | --- |
| Date value window | Configure how far before and after the reference date the user may select. The editor exposes days, months, and years. | Policy start dates, travel dates, dates of birth, expiry dates, and other date controls. | The permitted window depends on the purpose and date-picker type. Do not apply the start-date fallback to every date question. |
| Condition and message | Configure an `IF` operator and comparison value, then the `MESSAGE` shown when the validation applies. | Thresholds, unacceptable answers, prompt values, and file-lookup membership checks. | A validation message does not itself refer, decline, rate, endorse, or route a case. |
| Regular expression | Use the Matches RegEx validation type with a pattern and message. | Enforcing an approved text or numeric format, such as a maximum number of decimal places. | Regex should validate format only. Test valid, invalid, blank, and boundary inputs and confirm the editor/export polarity in the target environment. |

## Start-Date Fallback

For a policy start-date question, where the approved product specification does not supply a date window, use this default:

| Direction | Default Allowance |
| --- | --- |
| Time before / past | 0 days |
| Time after / future | 30 days |

This is a fallback, not a universal SchemeServe limit. An approved product specification, insurer requirement, binder rule, or validated product configuration overrides it. Date-of-birth, expiry-date, travel-date, and other date questions require purpose-specific windows.

## Observed JSON Mapping

The supplied 11 August 2026 JSON provides evidence that date-picker allowances can export as `minDays` for time before and `maxDays` for time after. It also shows a regular-expression validator with `testType: REGEX`, the regex in `testValue`, the user message in `warningText`, and `actionType: Validation`.

Treat these as observed schema evidence, not proof that every date control or editor version serialises identically. Save and re-export the target question set before treating generated JSON as approved.

# Version 19 Risk Groups and Legacy Cover Details (2026-08-11)

## Current and Legacy Structures

| Structure | Status | Grounding Rule |
| --- | --- | --- |
| Cover Details | Legacy page found on products that existed before the new question-set editor was released. It may appear as `PageCalculation`, use `isCalculationPage: true`, and contain Total/calculation questions. | Recognise and preserve it as historical product evidence when explaining an existing legacy product. Do not use it as the template for a new build. |
| Risk Groups | Current replacement for Cover Details in the new question-set editor. Risk Groups represent the cover/rating groups used by the product. | Every newly generated question set must use Risk Groups and must not include a Cover Details page. |

Historical exports in this grounding set may contain both a Cover Details page and a `riskGroups` collection. That combination documents an older or transitional product; it does not override the current new-build rule.

## AI Guardrail

When generating or reviewing a new question set:

1. Require an appropriate Risk Groups configuration supported by the product specification.
2. Reject a `Cover Details` page or legacy `PageCalculation` object as a new-build defect.
3. Do not copy legacy Total questions merely because they appear in an older example.
4. Do not remove Cover Details automatically from an existing live legacy product without an approved migration and downstream-impact review.

# Version 19 Validator Serialization Correction (2026-08-11)

The user-confirmed working question-level example supersedes the earlier `EQUAL` prompt-validator pattern when the target export uses the same question-level JSON dialect.

For a required manual dropdown whose first option is `- Select -`, the current working editor/export pair uses:

```json
{
  "testQuestionName": "QuestionSystemID",
  "warningText": "Please complete question",
  "testValue": "- Select -",
  "testParameter": "",
  "testParameterColumnIndex": 1,
  "testType": "NOT_EQUAL",
  "testValueType": "String",
  "actionType": "Validation"
}
```

The editor describes the condition as `Not equal to`. When the target export stores `validators` inside each question, preserve the exported enum `NOT_EQUAL`; do not translate it to `EQUAL`. Earlier evidence showing `EQUAL` belongs to a different representation and must not be mixed with the question-level schema.

## Validator Dialect Boundary

The two failed Property Owners imports establish that validator placement and enum cannot be copied independently between JSON dialects:

| Surrounding JSON Shape | Validator Treatment |
| --- | --- |
| Questions use `children` and question-level `triggers` | The working supplied example stores `validators` inside the question and uses `NOT_EQUAL`. |
| MultiPage uses `columns` and pages use `questionTriggers` | The same-product post-Save export stores page-level validator groups as `{ "rules": [ ... ] }`. The rule uses `NOT_EQUAL`. Flat rule objects are invalid at page level. |

Do not add question-level `validators` to a `columns` / `questionTriggers` file. Do not mechanically move validators or swap `EQUAL` and `NOT_EQUAL` without matching the complete target-export shape.

## Property Owners Rollback

All three generated validator candidates failed to import:

1. question-level `EQUAL`;
2. question-level `NOT_EQUAL`; and
3. page-level `EQUAL`.

The Property Owners test JSON was temporarily restored to the last confirmed importable structure. A later full post-Save export from the same question set supplied the missing authoritative validator wrapper. The user subsequently confirmed that the single-validator candidate worked, so this exact `ProposerType` structure is now working evidence.

Do not extrapolate additional validators from screenshots or partial excerpts. Use the complete same-product post-Save export and extend one rule at a time with import, Save, and runtime confirmation.

# Version 19 Authoritative Page-Level Validator Structure (2026-08-11)

The full same-product export `01-ai-property-owners-test-questionset-2026-08-11-090548-0100.json` records the manually created `ProposerType` validation as:

```json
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
```

Grounding rules:

1. In this Property Owners representation, `validators` belongs to the page.
2. Every page-level validator entry is a group containing a `rules` array; do not place the rule object directly in `validators`.
3. Preserve `NOT_EQUAL`, the exact warning text, and the exported comparison value including its trailing space.
4. The saved `ProposerType.options` array does not contain a generated `- Select -` option. Do not add one to JSON for this proven rule.
5. No validator ID is present in the saved page-level rule. Do not invent one.

# Version 19 Reset If Hidden Behaviour (2026-08-11)

`resetIfHidden` controls what happens to a dependent question's answer when a display trigger stops showing that question.

| Value | Behaviour |
| --- | --- |
| `true` | If the question was shown, answered, and then becomes hidden because the controlling answer changes, SchemeServe resets the hidden answer to blank. |
| `false` | Hiding the question does not request that SchemeServe clear its existing answer. The retained-value behaviour must be understood and tested before it is allowed to affect downstream outputs. |

Use `resetIfHidden: true` on the triggered follow-up question when a hidden answer must no longer rate, refer, print, report, or flow into BDX/API output. The setting belongs to the question that becomes hidden, not to the driver question or trigger object.

This is separate from:

- requiredness;
- the display trigger itself;
- explicit validation messages; and
- default values.

The approved Travel example uses `Traveller2Details` with `resetIfHidden: true`. It is shown when `TotalTravellers` is greater than `1`. If the user enters Traveller 2 details and later reduces Total Travellers so the field hides, the stored Traveller 2 answer should be blank.

Retain the existing caveat that batch-renewal processing may not honour Reset if hidden in every scenario. Runtime-test FP, MTA, renewal, and batch renewal separately where those journeys matter.

## Runtime Boundary: The Question Must Hide First

`resetIfHidden` does not make a question hidden. The display trigger controls visibility; Reset if hidden only controls what happens to the answer after the target transitions from visible to hidden.

The Property Owners runtime screenshot supplied on 11 August 2026 shows `ProposerType` changed to Individual while `CompanyRegistrationNumber` remains visible with its previous value. Because the target remained visible, the reset condition was not reached. Diagnose the trigger or its evaluation timing before assessing answer clearing.

## Default Inference Rule

Reset if hidden commonly will not be stated explicitly in a product specification. Builders and AI systems must apply it intuitively from the data relationship.

Default `resetIfHidden` to `true` for an answer-bearing triggered follow-up when the answer becomes irrelevant or misleading as soon as its trigger condition is no longer met. Do not wait for the specification to say "reset if hidden".

Use `false` only when:

- the value must intentionally survive temporary hiding;
- an approved workflow requires the answer to reappear unchanged;
- the element does not capture an answer, such as presentation-only content; or
- the product owner has approved another retention rule.

Where the correct treatment is genuinely ambiguous, flag the question for confirmation. Specification silence alone is not a reason to retain stale hidden data.

# Version 19 Permanently Hidden Storage Questions (2026-08-11)

Permanently hidden storage questions exist solely to hold data for internal operations or downstream outputs. They never appear in the client or broker quote journey.

Typical uses include:

- values required by rating, such as `RatesVersion`;
- values required by document selection or output, such as `DocumentVersion`;
- internal operational data for which SchemeServe has no standard field, such as `CancellationReason`;
- values required only by reports, BDX, documents, or APIs; and
- underwriting or administration data that an authorised internal user may enter manually.

Question-set specifications commonly omit these storage questions. Their absence from the question list does not mean they are unnecessary. Builders must work backwards from the rest of the specification and identify every value required by:

- rating and calculation logic;
- document selection, document conditions, and document merge fields;
- BDX and bordereau columns;
- reports and management information;
- API requests, callbacks, and integrations;
- underwriting, cancellation, renewal, MTA, and administration workflows; and
- version-control requirements such as rates or document versions.

For each required value, determine whether SchemeServe already stores it in a suitable system field or existing question. If not, create an appropriately typed hidden storage question. This is a derived requirement: it is justified by a named consumer or workflow even when the question-set specification never lists the question explicitly.

Do not create speculative storage questions. Every derived hidden question must have a traceable purpose, a defined population source, and at least one identified consumer.

These questions normally live on a page called Calculations or on an Underwriting page. SchemeServe has no direct Hide page setting in this editor. The page is made permanently hidden by adding a page-level Show trigger whose condition can never be true.

The standard impossible condition is:

`Show the page if StartDate EQUAL NEVER SHOW`

`StartDate` is a date field and therefore cannot equal the string `NEVER SHOW`. Because the Show condition never succeeds, the page remains hidden throughout the quote journey. The comparison is deliberately impossible; it is not a default value and must not be made selectable or otherwise attainable.

Other impossible conditions can achieve the same result, but use the `StartDate` / `NEVER SHOW` standard unless an approved product constraint requires a documented alternative. The storage questions may use ordinary controls such as Text, Dropdown, or File Lookup because visibility is controlled at page level, not by the individual control type.

An output requirement is incomplete until its source is resolved. A document field, BDX column, report value, or rating input must map to an existing system value, an existing question, a calculated value, or a new hidden storage question.

## Distinctions

| Concept | Behaviour |
| --- | --- |
| Permanently hidden storage question | Lives on a page governed by an impossible page-level Show trigger, stores data, never appears to clients or brokers, and may be available to authorised internal users or downstream systems. |
| Trigger-hidden follow-up | Can appear in the quote journey when its trigger condition is met; normally uses Reset if hidden to clear stale answers. |
| Hidden question type | An individual Hidden control. Do not assume it is interchangeable with an ordinary control on an internal storage page. |
| Legacy Cover Details | Old `PageCalculation` / Cover Details structure replaced by Risk Groups for new question sets. It is not the modern Calculations storage page. |

The impossible trigger belongs in the top-level `pageTriggers` collection and targets the page ID. It is different from a page's `questionTriggers`, which target individual questions. Because the whole storage page is hidden, its questions must never be targets of display triggers that expose them in the quote journey. Stored values normally use `resetIfHidden: false` because their purpose is persistence and they do not transition in and out of visibility through quote triggers.

The supplied template export shows an ordinary page titled `Calculations` containing `RatesVersion`, `DocumentVersion`, `CancellationReason`, and `BSRECORDTYPE`. Its top-level page trigger uses the older equivalent `EffectiveDate EQUAL NEVERSHOW`. It separately contains the legacy Cover Details page and an Underwriting page, proving these are different structures. The current standard normalises new builds to `StartDate EQUAL NEVER SHOW`.

# Version 20 Matrix, Risk-Group, and Rating Grounding (2026-08-12)

## Matrix Identification

For a MultiPage risk, the Matrix key question must be the main identifier for the insured item. This lets users recognise which repeated risk a Matrix row represents.

| Product type | Normal Matrix key |
| --- | --- |
| Property | Property or premises address |
| Motor | Vehicle registration |
| Other | The product's equivalent primary risk identifier |

Do not use a secondary description, rating answer, or calculated value as the key when a clear primary identifier exists.

## Risk Groups and Add-ons

A risk group represents a specific insured cover or rating section. Each genuine add-on cover must have its own risk group because it can have a separate insurer, commission, premium, tax treatment, reporting treatment, and rating file.

Use the cover name as the risk-group name, for example `Legal Expenses`, `Employers Liability`, `Property Owners Liability`, or `Terrorism`. `Add-ons` may be a quote-journey page or category label, but it must not be used as a risk-group name.

Accidental damage is normally different from a separately insured add-on. It is normally applied as a load or discount to the relevant `Buildings` and/or `Contents` risk group. Where Buildings and Contents are affected independently, create separate cover-specific Matrix modifiers.

## Insurer Assignment

The `Main` risk group must have the product's primary insurer set as its default insurer. If `Main` has no insurer, SchemeServe will not set the policy insurer even when other risk groups have insurers.

Cover-specific risk groups may use a different insurer. Confirmed working terminology from the 12 August 2026 review uses SCOR as the primary insurer and Second as the add-on insurer. Insurer names do not prove numeric insurer IDs; use the IDs from the target environment.

## Rating Files by Insurer

Build a separate rating file for each insurer represented by the product's risk groups. A rating file should rate only the risk groups allocated to that insurer. Primary-insurer files normally contain the main property or liability rating logic. Add-on-insurer files are often short because add-ons are commonly flat fees.

Commission is set for each risk group, not once as an undifferentiated product value. Insurer commission and broker commission both use the generated numeric risk-group ID.

## Numeric Risk-Group IDs

A rich question-set/editor JSON representation may expose a risk group as:

```json
{
  "id": 16192,
  "name": "Buildings"
}
```

The numeric `id` is the risk-group ID used in runtime rating references such as:

- `Basic_16192_Result`;
- `CommissionFromInsurer_16192`; and
- `Commission_16192_IndexLevel0`.

Do not confuse this ID with:

- `defaultInsurer`, which is an insurer ID; or
- a UUID on a calculation row or MultiPage modifier.

Some downloadable question-set exports omit the numeric risk-group ID even though a richer editor/internal JSON representation retains it. Search the full supplied representation before concluding that the ID is unavailable.

## Postcode Rating Support

Property rating files commonly normalise the risk postcode near the top of the file because later rating may depend on postcode area. The derived values are stored in hidden MultiPage support questions such as `PostcodeNoSpace` and `PostcodeMinus2` and then reused by later rating blocks.

The source address System ID is product-specific. A product using `PropertyAddress` must reference `MP_PropertyAddress`; it must not copy `MP_PremisesAddress` from another product.

## Risk-Group Minimum Premiums

Risk-group minimum premiums can be implemented as autoload fee modifiers. The autoload compares the risk group's current Basic result with the approved minimum and adds only the shortfall. The generated numeric risk-group ID links the formula to the correct risk-group total.

Minimum premiums and commission percentages are product-specific values. Examples prove the mechanism, not universal amounts.

## Rating Guardrails

1. Use the exact question, calculation-row, modifier, risk-group, and insurer IDs from the target product.
2. Preserve separate insurer files and cover-specific risk groups.
3. Set `Main.defaultInsurer` before relying on insurer assignment.
4. Reset rating targets and autoload fees before calculating them again.
5. Do not treat UUID calculation IDs as numeric risk-group IDs.
6. Do not copy commission IDs, insurer IDs, minimum premiums, or percentages from another product without approved evidence.

# Version 21 API, Multi-Insurer, Lookup, Commission, and Minimum-Premium Grounding (2026-08-18)

## API-to-Rating Model

SchemeServe can call an external API during rating and store selected response data for later pricing or underwriting logic. The configuration crosses the question set and rating file:

| Layer | Responsibility |
| --- | --- |
| Question set | Provide an API Callback question and any additional hidden storage questions needed by downstream logic. |
| Visibility | Keep internal API and response questions out of the client/broker journey using the approved impossible Show-trigger pattern. |
| Rating file | Execute the request through an `ApiRequest:<QuestionID>` block. |
| Response mapping | Select the confirmed response path and store the returned value in the configured callback/destination question. |
| Downstream logic | Use the stored value in later rating, referral, document, or reporting logic. |

The API request must appear at the top of the rating file, before any calculation that consumes its response. For a MultiPage risk, the request and question references use the full `MP_` form and run in the relevant repeated-risk context.

API response paths, types, authentication, licensed datasets, and underwriting thresholds are provider- and product-specific. An empty response-location array is evidence of an unfinished mapping, not a completed integration. Never copy live credentials into grounding documents or illustrative templates.

## Insurer-Specific Financial Ownership

Each distinct cover that can have its own insurer, premium, commission, BDX treatment, or Digit payable must have its own risk group. The insurer selected on that risk group identifies who owns that part of the policy premium and who must be reported and paid for that part.

Create one rating file per insurer. The primary-insurer file may contain shared product housekeeping and core-cover rating. An additional-insurer file should normally contain only the resets, rates or flat fees, and commission required for the risk groups owned by that insurer. Do not repeat an API call, postcode preparation, policy fee, IPT, whole-policy minimum, or other shared block in an additional-insurer file unless that insurer's calculation genuinely requires it.

Digit accounts payable is risk-group based. The insurer amount is derived from that risk group's net premium and commission, so assigning the correct insurer and commission to each risk group is essential for separate reporting and payment.

## Commission by Risk Group

Insurer and broker commission are separate values and must be set for every risk group handled by the insurer's rating file:

- insurer commission target: `CommissionFromInsurer_<RiskGroupID>`;
- broker commission target: `Commission_<RiskGroupID>_IndexLevel0`.

The numeric risk-group ID is environment-specific and must come from the target Matrix/editor preview or a correct target rating file. Commission percentages are product-specific. Examples such as 25% insurer commission and 15% broker commission prove the mechanism only.

## Lookup-Based Rating Identity

A lookup file externalises rates that would otherwise be hard-coded in the rating CSV. SchemeServe matches the answer from the named question against the lookup file's first column and writes the selected lookup column into a rating target.

The lookup file name and the name following `|` in `SetRateFromLookup`, `SetFeeFromLookup`, `SetCoverFromLookup`, or `SetValueFromLookup` must match exactly. Treat spaces, punctuation, and suffixes such as `Lookup` as significant. A file named `AI Property Owners Rates.csv` is referenced as `AI Property Owners Rates`, not `AI Property Owners Rates Lookup`.

## Whole-Policy Minimum Net Premium

A record-wide minimum differs from a risk-group minimum. Configure a fixed-amount `Load` modifier on the `Main` risk group, normally with System ID `AutoLoad_Total_Main`, then target it in rating:

```csv
SetMinNet:AutoLoad_Total_Main
400
```

This establishes a minimum total net premium of 400 in the confirmed example. It does not add 400 to every quote; the Main modifier holds only the balancing load needed when the calculated policy net is below the minimum. The amount is product-specific.

A risk-group minimum instead tops up only that risk group, normally through its own fee modifier and `Basic_<RiskGroupID>_Result`. Do not substitute one mechanism for the other.

## Version 21 Guardrails

1. Put API requests before all response-dependent rating logic.
2. Do not treat fake endpoints, fake credentials, response paths, scores, loads, flat fees, or commission percentages as production facts.
3. Keep additional-insurer rating files limited to that insurer's covers and genuine dependencies.
4. Set insurer and broker commission separately for every rated risk group.
5. Match lookup file names and rating references character for character.
6. Require a matching Main fixed-amount modifier before using `SetMinNet:<ModifierSystemID>`.
7. Treat all numeric risk-group and insurer IDs as environment-specific.
8. Import and runtime-test question sets, lookup files, and rating files together before approval.

# Version 22 Document Formula and MultiPage Grounding (2026-08-19)

## Document Evaluation Model

SchemeServe document templates combine HTML/CSS with formulas evaluated when a document is generated. Dynamic expressions that must print a value in the document body are wrapped in `##...##`; field references inside an expression use square brackets.

The field reference must identify the required value form. Question-based fields normally use a type-specific suffix, while platform or object properties keep their documented object reference.

| Value form | Typical suffix | Example |
| --- | --- | --- |
| Text or Yes/No answer | `_Value` | `##[BuildingsCoverYN_Value]##` |
| Numeric or money question value | `_Cover` | `##[MP_BuildingsSI_Cover].ToString("C2")##` |
| Question date | `_DateValue` | `##[StartDate_DateValue].ToString("dd MMMM yyyy")##` |
| Calculated result | `_Result` | `##[TotalPremium_Result].ToString("C2")##` |
| Fee | `_Fee` | `##[PolicyFee_Fee].ToString("C2")##` |
| Rate | `_Rate` | `[QuestionID_Rate]` where that is the confirmed configured reference |
| Platform/object property | No question suffix | `##[Agent.Name]##`, `##[PolicyReference]##` |

`.ToString(...)` changes presentation, not field identity. `C2` renders currency with two decimal places; date format strings control the printed date. The suffix must still match the configured value type before formatting is applied.

## MultiPage Document Repetition

A MultiPage document block uses `[GroupBy Field="<MultiPageSystemID>"] ... [/GroupBy]` to repeat content once per MultiPage item, such as once per property.

The opening marker must appear immediately before the complete repeatable HTML block and the closing marker immediately after it. Raw GroupBy markers must not be inserted between structural table elements such as `<table>`, `<tbody>`, or `<tr>`. An HTML editor can relocate invalid text placed inside table structure and make the markers appear visibly in table headings or cells.

When the complete table is the per-property unit, the stable pattern is:

```html
[GroupBy Field="MP"]
<table>
  <!-- headings and one property's values -->
</table>
[/GroupBy]
```

Combined MultiPage totals that should appear once for the whole record remain outside the GroupBy. Inside a GroupBy, `##[MP_RowNumber]##` and suffixed `MP_` child references operate in the current repeated-item context.

## Lifecycle-Aware Document Titles

One document can serve several lifecycle combinations by using `[Record.Type]` and `[Record.Status]` in a single nested inline `##IF(...)##` title formula.

The confirmed title mapping is:

| Record type | Record status | Returned title |
| --- | --- | --- |
| `First Premium` | `On Cover` | `POLICY SCHEDULE` |
| `First Premium` | `Quotation` | `QUOTATION` |
| `Renewal` | `Quotation` | `RENEWAL QUOTATION` |
| `Renewal` | `On Cover` | `RENEWAL POLICY SCHEDULE` |
| `Adjustment` | `Quotation` | `MTA QUOTATION` |
| `Adjustment` | `On Cover` | `MTA POLICY SCHEDULE` |
| `Adjustment` | `Cancelled` | `CANCELLATION` |
| Any unmatched combination | Any | `QUOTATION` fallback in the approved example |

`Adjustment` is the formula value for the record type; MTA is the customer-facing wording returned by the formula.

Use one main title below the branded header. Do not duplicate the same lifecycle title in a top-right header block. The top-right area can hold concise metadata such as a policy reference.

## Version 22 Guardrails

1. Confirm every System ID and suffix against the target question set, Matrix, Formula Tester, or a known-good live document.
2. Do not add a question suffix to documented platform/object fields such as `[Agent.Name]`.
3. Keep `##...##` around every inline expression that must be evaluated and printed.
4. Place GroupBy markers outside and around valid repeatable HTML; never leave an empty GroupBy pair.
5. Treat the title formula as lifecycle logic and test every supported type/status combination.
6. Keep only one primary lifecycle title in the visible layout.
7. See `BUILD:Version 22 Document Template Build Standards` for construction checks and `EXAMPLES:Version 22 Document Template Evidence` for worked examples and failure evidence.

# Version 23 Rules API Grounding (2026-09-22)

## Rules API Purpose

Approved internal notes provide a JSON structure intended to create Rules & Referrals configuration through an API. The intended AI workflow is to read a signed-off product specification, translate each specified rule into the matching condition and action type IDs, insert the target product context, and return JSON suitable for API submission.

The Rules API is an implementation route for configured product logic. It does not replace the business decisions in the product specification, and it does not give an AI permission to invent underwriting thresholds, rule scopes, actions, priorities, authority levels, identifiers, or parameter values.

## Stable Conceptual Model

| Concept | Grounding meaning |
| --- | --- |
| Product context | `schemeId` and `insurerId` identify the target context. Values shown in examples are not reusable constants. |
| Rule state and order | `enabled` and `priority` describe whether the rule is active and its stated ordering value. The supplied example does not establish universal defaults. |
| Lifecycle scope | `caseRecordType` and `caseRecordStatus` carry the API's scope values for the rule. Use exact confirmed tokens. |
| Conditions | Each object in `conditions` uses a numeric `conditionTypeId` plus the fields required by that condition type. |
| Actions | Each object in `actions` uses a numeric `actionTypeId` plus the fields required by that action type. |
| Type mappings | Approved condition/action labels map to supplied numeric IDs. The operational mapping is owned by `BUILD:rules-api-generation`. |

## AI Boundary

An AI may generate a ready-to-submit rule payload only when the source provides the complete rule logic and the parameter schema for every selected condition and action is confirmed. If required context, operator vocabulary, test values, parameter ordering, or parameter objects are not evidenced, return a structured gap instead of guessing.

The supplied API-client screenshot shows an attempted `POST` to `https://api.schemeserve.com/rules` using an `x-api-key` header, but the visible response is `403 Forbidden`. Treat the route and header as observed configuration, not as proof of successful authentication or rule creation. See `EXAMPLES:rules-api-evidence` for the exact evidence and `BUILD:rules-api-generation` for construction standards.

## Version 23 Guardrails

1. Resolve `schemeId` and `insurerId` from the target product/build context; never copy the example numbers into another product.
2. Map rule labels to the approved numeric IDs; do not infer IDs from list position or similar wording.
3. Do not invent condition or action parameters. An empty `parameters` array is confirmed only for the supplied Always Run/Decline example.
4. Do not invent API operator tokens. `Equal_To` is observed; other operators require confirmed API evidence.
5. Generate valid JSON: booleans are unquoted `true` or `false` and must not contain Markdown formatting.
6. Create rules disabled where the approved build/release process requires review before activation; the supplied `false` value is an example, not proof of a platform default.
7. Validate authentication, submission, saved configuration, runtime behaviour, audit output, and lifecycle scope before release.
