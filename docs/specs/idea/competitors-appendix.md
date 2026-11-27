---
type: Reference
title: Competitors Appendix
description: Submission-ingestion, broker pre-fill, and product-build vendors other than Heron Data, moved out of the PRD review on 2026-11-27. Background only.
tags: [reference, idea, ingestion, competitors]
timestamp: 2026-11-27T00:00:00Z
---

# Competitors Appendix

Status: draft. Background for [PRD Review and Competitors](prd-review-and-competitors.md). Nic moved the vendors other than Heron here on 2026-11-27, so the review can focus on Heron and on mapping.

Web research on 2026-11-27. A small model summarised each page. Check a quotation against its page before you publish it.

This file holds private price quotes from the PRD. Remove them before this document leaves SchemeServe.

## Comparison table

VM means the only source is the vendor's own page or press release. TP means trade press or a customer states it.
No vendor in this review publishes a price list.

### Comparison table

The sections after this table give the source of each cell. "Not found" means that no public page states it.

| Vendor | Buyer | Mapping for each scheme or product | Who tunes the mapping | Human review | Integration | Pricing signal |
|---|---|---|---|---|---|---|
| Heron Data | MGAs, carriers | A parser with its own result schema for each customer and line | Heron's engineers | Source page for each value. Held values. Checks with a reason. Corrections kept as patches. | Email forward, REST API, webhooks, write to the policy admin system | For each document. No amount is public. |
| Cytora (Applied Systems) | Carriers, brokers, reinsurers | A schema for each line, with fields in natural language | The customer | Confidence threshold for each field. Review task. Click to source. | REST API. Email to quote through Applied. | Not public |
| Sixfold | Carriers | Appetite from uploaded guidelines, not a question set | The customer uploads | Each fact cited to its source. Autonomy set for each line. | REST API beside a workbench | Not public |
| Kalepa Copilot | US carriers, MGAs | Not found | The vendor adds lines | Not found | Core systems | Not public |
| Federato | Carriers, MGAs | Rules for each program | The customer and the vendor | Audit trail. Learns from decisions. | Email inbox | Not public |
| Send (Duck Creek) | Insurers, MGAs, London market | Suggest or fill values | Not found | Triage board. Audit trail. | API and connectors | Not public |
| Artificial Labs | London market | Rules as a tested specification | Not found | Oversight. Activity log. | API, webhooks, PPL | Not public |
| hyperexponential Triage | Carriers on hx pricing | The schema of the pricing model | Not found | Confidence thresholds | hx pricing | Not public |
| Indico Data | Carriers | No-code configuration | Not found | Source link, confidence, and audit for each field | Public API documents | Not public |
| Bevaya (was Roots) | Carriers | Not found | Not found | Calibrated confidence. Low scores go to a reviewer. | API | Not public |
| Paper Insurance | UK MGAs, brokers, coverholders | "Bespoke schemas" for each customer | Not found | Confidence and a trace to the source | Mailbox, own UI, API, robotics, JSON files | Not public. The PRD holds a private quote. |
| Brokit | UK brokers | One mapping for each insurer portal | Not found | Not found | Browser extension. A drop zone in the quote page. | Not public. The PRD holds a private quote. |
| OpenDialog | UK brokers, software houses | One for each quote journey | Not found | Not found | An agent inside a portal | Not public. The PRD holds a private quote. |
| Unitary | MGAs, brokers, carriers | A custom agent for each workflow | Not stated | The customer chooses where review applies | Operates the existing systems, with no API work | A fixed monthly fee, no setup fee |
| Insly Nora (was FormFlow) | MGAs, insurers | Templates | Not found | Escalation set for each client | Insly or other systems | Not public |
| Assist, slice 5, for comparison | SchemeServe staff | The published question set of the open scheme. No kept mapping yet. | Nobody yet. See suggestion 4. | A quotation for each fact. A control for each decision. Core's validation. One Confirm. | The browser calls the SchemeServe API | Not applicable |

## Positioning

1. No competitor that this review found maps an extracted fact to a question of one scheme and then quotes it with the scheme's own rules, rating, and validation. That is Assist's position.
2. AI help for a product build now exists on carrier platforms, and on one UK platform since 2026-06. None covers a copy or a comparison between environments.

## Ingestion and workbench vendors

A separate researcher gathered these entries. The source numbers start with W.

| Vendor | What it does and who buys it | Mapping and who tunes it | Human review | Integration |
|---|---|---|---|---|
| Cytora (Applied Systems since 2025-09) | Turns broker submissions into structured risk data for commercial insurers, brokers, and reinsurers [W4] TP. | The customer owns the schema, adds fields "in natural language", and starts from a library of schemas for each line [W1] VM. | Confidence thresholds for each schema and each field. A missed threshold makes a review task. A click on a field shows the source [W2] VM. Corrections become training data [W5] TP. | REST API with OAuth 2.0. The documents are behind a password [W6] TP. |
| Sixfold | Extracts a submission, checks it against the carrier's appetite, and gives a recommendation with a reason. Carriers buy it [W11] TP. | Maps to appetite, not to a question set. The carrier uploads its guidelines [W8] VM. | "Every fact cited to source" [W10] VM. The carrier sets autonomy for each line, risk size, and action [W8] VM. | REST API. It connects to a workbench or a policy admin system [W9] VM. |
| Kalepa Copilot | An underwriting workbench for US carriers and MGAs. Extends to two London MGAs in 2026-02 [W12] VM, [W14] TP. | Not found. The vendor adds each line [W15] VM. | Not found. | Core systems [W12] VM. |
| Federato | An underwriting platform with rules, triage, and portfolio guidance for carriers and MGAs [W16] VM. | Rules for each program. Federato says the configuration is "self-serve and version-controlled". Its FAQ also says that its own team configures it. About 8 weeks for each added line [W16] VM. | Audit trail. Triage learns from underwriter decisions [W16] [W17] VM. | Email inbox intake [W17] VM. |
| Send (Duck Creek since 2026-07) | A London underwriting workbench for commercial insurers, MGAs, and London market carriers [W20] VM, [W23] TP. | Extracts and will "auto-populate or suggest" values. Who maps fields: not found [W22] VM, from a staging copy of the site. | Inbox and triage board. Audit trail [W21] [W22] VM. | "API-first, with pre-built connectors" for rating engines and policy admin systems [W21] VM. |
| Artificial Labs | Broking and underwriting software for the London market [W26] VM. | "Your underwriting rules become the product spec, and every change is tested before it goes live" [W25] VM. | Human oversight and an activity log [W25] VM. | "A public API and webhooks" and PPL [W25] VM. The documents were not found. |
| Concirrus Inspire | A modular underwriting platform for specialty insurers and MGAs [W28] VM. | Not found. | Audit trail [W28] VM. Claims "a consistent 95-98%" ingestion accuracy [W29] TP, a company claim. | Core systems and rating engines [W28] VM. |
| Planck (Applied Systems since 2024-07) | Data on small businesses for US commercial carriers. It enriches data. Document ingestion: not found [W31] TP. | Not found. | Not found. | Not found. |
| Groundspeed (Insurance Quantified) | Ingests commercial submission documents for US carriers [W32] TP. | "A tailored data schema" [W34], not opened. | The vendor's own staff review the data, under a 98% quality pledge [W33] VM, 2022. | API [W33] VM. |
| hyperexponential Triage | Ingests and ranks submissions for carriers that use hx pricing. Started 2025-09 [W37] VM. | Extraction maps "to the same schema the pricing models use". Schema changes propagate [W35] [W36] VM. | Carriers set confidence thresholds that start a human review [W35] VM. | Feeds hx pricing with no second entry [W37] VM. |
| Indico Data | Submission ingestion for carriers. | No-code configuration [W38] VM. | "Every extracted field includes a source link, confidence score, and audit trail" [W38] VM. | Public developer documents [W39]. |
| Bevaya (was Roots) | Submission intake agents for carriers. | Deploys in 4 to 12 weeks [W41] VM. | A calibrated confidence score for each value. A low score goes to a reviewer [W41] VM. | API [W41] VM. |

The patterns that occur most often:

1. A confidence score for each field, with a threshold that sends the field to a person [W2] [W35].
2. A click on a field shows the source text [W2] [W38].
3. The customer configures the target in plain language or from uploaded documents, with no model training [W1] [W8].
4. The vendor sits beside the policy admin system and the rating engine, with email intake and an API [W21] [W17].
5. An audit trail of each change and each recommendation [W16] [W25].

None of these vendors describes a mapping from a fact to a question of one scheme, followed by a quote.
Cytora and hyperexponential come nearest, with a schema for each line of business.

## Pre-fill tools for UK brokers and MGAs

A separate researcher gathered these entries. The source numbers start with S. SR means a search result only: the page did not open.

| Vendor | What it does and who buys it | Mapping and who tunes it | Human review | Integration |
|---|---|---|---|---|
| Brokit | A browser plugin that fills insurer portals for UK brokers "with one click" [S2] VM. Started in 2024-05 [S1] TP. | Fills from the broker system or from an uploaded PDF or Excel file [S2] VM. Who keeps each portal mapping: not found. | Not found. | Chrome extension [S51] SR. A second product builds digital proposal forms from existing forms [S3] VM. |
| OpenDialog | Conversational AI agents for regulated industries. | In one software house's quote portal, brokers upload proposal forms, and the AI completes the quote journey [S4] VM. Mapping method: not found. | Not found. | An agent inside a software house portal [S4] VM. Chat agents in the Open GI platforms [S5] TP. |
| Unitary | "Virtual Agents" that operate existing systems for MGAs, brokers, and carriers [S7] VM. | Each agent is built for one workflow. "No off-the-shelf templates" [S7] VM. | The customer chooses where review applies. An agent stops and escalates when data is missing [S7] VM. | Works in broker systems, insurer portals, and inboxes [S7] VM. |
| Paper Insurance | Reads submissions, structures the data, and sends it to the customer's systems. Buyers are MGAs, brokers, and coverholders [S8] VM. The researcher identified this vendor with moderate confidence. | "Bespoke schemas" for each customer [S8] VM. Who configures them: not found. | Traces each data point to its source and scores confidence. "Where it's uncertain, a person decides" [S9], an awards entry that the vendor wrote. | Mailbox, own UI, API, robotics, or JSON files [S8] VM. One UK MGA went live in 2026-02 [S9]. |
| Insly Nora (was FormFlow) | Extracts data from broker documents and maps it into the templates of an MGA or insurer [S11] [S12] TP. | Templates. Who sets them: not found. | "Human input and escalation configured to client needs" [S14] VM. | Works with Insly or with other systems [S14] VM. |
| Applied Systems | Bought Planck in 2024-07 and Cytora in 2025-09 [S15] VM, [S16] TP. Started an email-to-quote channel for carriers on Cytora in 2026-08 [S18] VM. | Cytora maps broker documents to the rating API of each carrier [S20] TP. | Brokers review a subset of fields [S19] VM, a sponsored article. | Email, Epic, and the Ivans network [S20] TP. Applied said in 2025-06 that it will withdraw Epic from the UK [S49] SR. |
| Acturis | No public AI intake or pre-fill feature was found for the UK. | In Canada, risk document ingestion is in development [S21] VM. | Not found. | Not found. |
| Duck Creek | A partner API for submission ingestion since 2022 [S23] VM. Bought Send in 2026-07 [S24] TP. | Not found. | Not found. | Marketplace API. |
| Ancep | Agents read a client submission and approach insurers by email, portal, or API, for large brokers. Raised $8.5M in 2026-11 [S26] TP. | Not found. | Brokers review the output [S26] TP. | Email, portal, API. |

Price quotes that the PRD records from private talks with vendors (section 9). They are not public. Remove them before this document leaves SchemeServe.

| Vendor | Quote in the PRD | Effort for SchemeServe in the PRD |
|---|---|---|
| Brokit | £100 to £150 for each user. A setup fee of £1,000 to £3,000. | Low to none. |
| OpenDialog | £30,000 to £40,000 to build and deploy. Then a usage model with a monthly minimum. | A project of two to four months, mainly for tests. |
| Unitary | No fee up front. A proof of concept of 3 months, then a contract of 12 months. £2,000 to £5,000 each month for a workflow. | Not stated. |
| Paper Insurance | A build fee of £10,000 to £15,000 for each client. £2 to £5 for each ingestion. | 6 to 8 weeks for each client. Not on the hosted quotation journey. |

What this group shows:

1. No vendor says that the scheme owner can tune the extraction mapping for each scheme. Each one says "bespoke" or "templates".
2. The tools for brokers fill a portal from outside it. This shows a demand for pre-fill by the platform itself.
3. Each vendor charges a build fee or a build period for each client. The mapping for each scheme is the cost.

## Scheme and product-build platforms

These platforms are near SchemeServe's market. The question for this group: does a vendor sell AI help for the build of a product?

| Vendor | Buyer | How a product is built | AI help for the build |
|---|---|---|---|
| Insly | MGAs, insurers | A low-code product builder. Rating in Insly's engine or the customer's Excel rater. A full build takes 1 to 3 months [S33] VM. | A beta in 2023-12 made a product form from text or an image. Its release state was not found [S34] VM. |
| INSTANDA | Insurers, MGAs | A no-code studio for question sets, rate tables, rules, and documents [S36] VM. | "Evolving AI capabilities to accelerate product setup", with no detail [S36] VM. |
| Ignite Systems | Brokers, MGAs | Not found. | Not found. |
| Novidea | Brokers, MGAs | "Self-service configuration and product build tools" [S40] VM. | Not found. |
| Genasys | Insurers, MGAs, brokers | Low-code tools: rules engine, rating, question sets, version control [S41] VM. | Not found. |
| Socotra | Insurers, MGAs | Configuration Studio, with JSON and plugin code. | Configuration Assistant, 2026-09: starts from natural language, an uploaded filing, or an existing configuration. It builds the data model, the logic, and the rating model. A person approves before the deploy to a test tenant [S43] TP. |
| SSP | UK MGAs, insurers | Pure Product Studio. | Since 2026-06: turns a product description in plain English into configurations with screens, rules, and lists, and with automated tests [S44] [S45] TP. |
| Majesco | Insurers | Product Studio. | Copilot turns "spreadsheets into configurable product elements through natural language" [S46] VM. |
| Duck Creek | Carriers | Manuscript XML. | Agentic Product Configurator, 2026-04: reads manuals, rating guides, and forms. It adds deterministic validation, human approval gates, and an audit lineage. Duck Creek's services team delivers it [S47] VM. |

What this group shows:

1. AI build tools exist for carrier platforms. SSP is the only UK example that the research found.
2. The strong ones have the same three parts as the loop contract: a deterministic check, a human approval, and a test before live use.
3. No vendor describes AI help to copy or compare a product between environments. Slices 9 and 10 have no direct rival in this evidence.
4. No vendor shows one assistant for both jobs, ingestion and build, on one question set model.
5. SSP ships automated tests with a generated product. Slice 11 has coverage checks and no generated test quotes. See suggestion 18.

## Sources

Ingestion and workbench vendors. A separate researcher opened these on 2026-11-27 unless marked.

- [W1] https://cytora.com/configurable-risk-flows
- [W2] https://cytora.com/digital-risk-processing/human-review
- [W4] https://www.insurancetimes.co.uk/news/insurtech-launches-agentic-ai-risk-assessment-tool/1454396.article
- [W5] https://cloud.google.com/blog/topics/financial-services/cytora-uses-generative-ai-to-assess-underwriting-risk
- [W6] https://apis.io/apis/cytora/cytora-platform-api/
- [W8] https://www.sixfold.ai/product/property-casualty-underwriting
- [W9] https://www.sixfold.ai/faq
- [W10] https://www.sixfold.ai/
- [W11] https://www.reinsurancene.ws/sixfold-introduces-ai-underwriter-to-support-insurance-underwriting-decisions/
- [W12] https://kalepa.com/solution
- [W14] https://www.insurancetimes.co.uk/news/us-consolidator-expands-partnership-to-support-its-london-based-mgas/1457797.article
- [W15] https://www.kalepa.com/resources/redefining-management-liability-underwriting-now-possible-with-copilot
- [W16] https://federato.ai/riskops
- [W17] https://www.federato.ai/articles/submission-triage-how-it-works
- [W20] https://www.duckcreek.com/?p=14309
- [W21] https://www.duckcreek.com/faq/
- [W22] https://send.test.betterbrandagency.com/smart-submission/ (a staging copy of the vendor's site, weak)
- [W23] https://coverager.com/duck-creek-acquires-underwriting-platform-send/
- [W25] https://artificial.io/underwriters
- [W26] https://artificial.io/
- [W28] https://concirrus.ai/inspire/
- [W29] https://www.reinsurancene.ws/concirrus-ai-driven-technology-achieves-near-100-submission-accuracy/
- [W31] https://coverager.com/applied-systems-acquires-planck/
- [W32] https://insurancejournal.com/news/midwest/2023/06/22/726983.htm
- [W33] https://www.newswire.com/news/groundspeed-launches-a-comprehensive-workers-compensation-data-product-21776102
- [W34] https://www.celent.com/en/directory/companies/two-sigma-insurance-quantified-lp-dba-insurance-quantified/solutions/988909439 (not opened)
- [W35] https://hyperexponential.com/blog/data-ingestion-software-for-insurers
- [W36] https://www.hyperexponential.com/blog/ai-submission-ingestion-for-insurance
- [W37] https://hyperexponential.com/news/hyperexponential-announces-triage-expanding-its-ai-powered-platform-across-the-full-commercial-p-c-underwriting-journey
- [W38] https://indicodata.ai/submission-ingestion/
- [W39] https://developer.indicodata.ai/docs/getting-started
- [W41] https://www.bevaya.ai/platform/ai-agents/submission-intake

Pre-fill tools and product-build platforms. A separate researcher opened these on 2026-11-27 unless marked SR.

- [S1] https://www.insurancetimes.co.uk/news/insurtech-startup-launches-ai-solution-for-brokers/1451803.article
- [S2] https://brokit.co.uk
- [S3] https://brokit.co.uk/factfinding
- [S4] https://www.opendialog.ai/articles/opendialog-and-durell-announce-strategic-partnership
- [S5] https://www.insurancetimes.co.uk/news/open-gi-inks-ai-partnership-to-save-brokers-time/1453160.article
- [S7] https://unitary.ai/industries/insurance-brokers
- [S8] https://www.paperinsurance.com/
- [S9] https://www.insurancetimes.co.uk/news/insurance-times-awards-2026-paper-insurance-on-solving-a-problem-the-market-has-lived-with-for-decades/1460043.article (an awards entry that the vendor wrote)
- [S11] https://www.insuranceage.co.uk/insight/7955823/insly-creates-ai-tool-to-speed-up-quotes-for-brokers (open paragraphs only)
- [S12] https://coverager.com/new-insly-ai-tool-allows-mgas-and-insurers-to-process-broker-submissions-in-any-format/
- [S14] https://insly.com/en/blog/insly-launches-ai-layer-nora-to-remove-one-insurance-bottleneck-at-a-time/
- [S15] https://www1.appliedsystems.com/en-uk/news/press-releases/applied-systems-acquires-planck
- [S16] https://www.insurancejournal.com/news/national/2025/09/09/838445.htm
- [S18] https://www1.appliedsystems.com/en-us/news/press-releases/2026/applied-launches-new-agentic-email-to-quote-submission-channel/
- [S19] https://www.insurancebusinessmag.com/us/news/technology/brokers-spend-millions-validating-data--applieds-svp-of-product-on-fixing-the-problem-592504.aspx (sponsored)
- [S20] https://iireporter.com/?p=58657
- [S21] https://insurance-canada.ca/2026/03/05/acturis-launches-new-ai-services/
- [S23] https://www.duckcreek.com/blog/cognisure-ai-announces-solution-partnership-with-duck-creek-technologies-for-transforming-unstructured-submission-data-into-risk-insights
- [S24] https://www.insurancejournal.com/news/national/2026/07/15/877681.htm
- [S26] https://tech.eu/2026/11/10/creandum-leads-85m-funding-for-ancep-to-turn-overlooked-insurance-risks-into-revenue/
- [S33] https://insly.com/en/?p=15243
- [S34] https://insly.com/blog/insly-unveils-ai-powered-product-builder-for-rapid-effortless-onboarding/
- [S36] https://instanda.com/product-creation
- [S40] https://mgaa.co.uk/members/novidea/
- [S41] https://www.genasystech.com
- [S43] https://insurance-edge.net/2026/09/28/socotra-launches-configuration-assistant/
- [S44] https://www.insurancetimes.co.uk/news/ssp-joins-the-mgaa-as-it-launches-new-ai-product-platform/1458731.article
- [S45] https://www.insuranceage.co.uk/insight/7958445/ssp-unveils-ai-platform-to-accelerate-mga-and-insurer-product-launches (open paragraphs only)
- [S46] https://www.silicon.co.uk/press-release/majesco-spring-25-release-moving-beyond-insights-to-real-business-impact
- [S47] https://www.duckcreek.com/product/agentic-product-configurator/
- [S49] https://www.insurancetimes.co.uk/news/applied-withdrawing-epic-from-uk-significantly-reduces-choices-for-brokers/1455493.article (SR)
- [S51] https://chromewebstore.google.com/detail/naagbfmpijigbgbmgdejlbhcgnenmgdm (SR)
