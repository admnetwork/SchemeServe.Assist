---
type: Guide
title: "Spec: Slice 7, scheme export and import"
description: Export a whole scheme or a logical cut of it to files, signed in to the source environment only. Then import the files on dev, labs, or beta as a new scheme, or open them as the start of a new-scheme proposal. Cuts by kind, risk group, and insurer, in batches for very large schemes. No second sign-in.
tags: [spec, slice-7, export, import, scheme-copy, rules, endorsements, templates, write]
timestamp: 2026-11-27T00:00:00Z
---

# Spec: Slice 7, scheme export and import

Status: approved by Nic, 2026-11-27.
Source: Nic's request of 2026-11-27 in session. It replaces the old slice 7 row, "Rules and endorsement moves", in [Rewrite Brief](../../rewrite-brief.md#slice-order), and takes parts of the old slices 9 and 10.
Core facts cite `../SchemeServe.Core` at commit `e4dafc793`.
Depends on: [Slice 1](../done/slice-1-domain-library.md) for the question-set parser. [Slice 2](../done/slice-2-scheme-edit.md) for the Confirm surface, the step runner, save, and Publish. [Slice 3](../done/slice-3-rules-view.md) for the rules parser and the endorsement and template reads.

- [Objective](#objective)
- [Decisions for this slice](#decisions-for-this-slice)
- [Changes to the slice order](#changes-to-the-slice-order)
- [Assumptions to confirm](#assumptions-to-confirm)
- [Facts from Core](#facts-from-core)
- [The bundle](#the-bundle)
- [Cuts and batches](#cuts-and-batches)
- [The loop](#the-loop)
- [Tech stack](#tech-stack)
- [Commands](#commands)
- [Project structure](#project-structure)
- [Module structure](#module-structure)
- [Code style](#code-style)
- [Testing strategy](#testing-strategy)
- [Boundaries](#boundaries)
- [Success criteria](#success-criteria)
- [Risks](#risks)
- [Open questions](#open-questions)

## Objective

Today a scheme moves between environments by hand, or by the admin screens' copy and import. Import fails from beta to live, and ids break between sites.
The experiment's copy read the source through a second sign-in and bound two sessions together. Its ledger and id mapping were never fully solved.

Slice 7 splits the copy into two halves with files between them:

1. **Export.** Signed in to the source environment, the person picks a scheme and a cut. Assist reads it and gives one or more files to download.
2. **Import.** Signed in to the target environment, the person loads the files. Assist maps names to the target, shows the proposal, and writes a new scheme after one Confirm.

Each half uses one session only. No second sign-in exists.

A new scheme is also the only route today that gives a scheme an insurer that it did not have. `POST /schemes/` takes insurer ids, and `PATCH /schemes/{id}` always fails ([R12](../../core-issues/r12-scheme-patch-not-implemented.md)).
So the import proposal lets the person add insurers to the new scheme.

Cuts let a person move a very large scheme in parts. Each part is small enough to check in full.

The user is a SchemeServe staff member in `Administrators` or `AdmSuperUsers`.

User stories, phase 1, export:

1. With a scheme open on any environment, including live, I choose Export.
2. I choose the cut: the whole scheme, or a set of kinds, risk groups, and insurers.
3. Assist reads the cut and shows a plan: the count of each kind, the dependencies, the batches, and anything it cannot export with the reason.
4. Assist recommends a file shape from the size of the cut. I can choose another shape.
5. I download the files. The manifest lists every unit of the cut and the batch that holds it.

User stories, phase 2, import as a proposal:

6. Signed in to dev, labs, or beta, I load the files of one bundle.
7. Assist checks the files against the manifest: format version, file hashes, and coverage of every unit. A missing or changed file blocks the import.
8. Assist maps each insurer, lookup, template, and endorsement reference to the target by name. I see every mapping and can change it.
   For an insurer with no match, I can create it on the target from the source record, or pick an existing insurer. I can also map a source insurer to a different target insurer on purpose.
9. The proposal shows the new scheme: its name, its insurers, and each part with its counts. I can rename the scheme, add or remove insurers, and leave parts out.
10. Checks run on the proposal. Confirm stays blocked while a check fails or a mapping is not resolved. Phase 2 writes nothing.

User stories, phase 3, import write:

11. After Confirm, Assist creates the scheme with its insurers, then the lookups, endorsements, question set, and rules, in that order.
12. Assist reads back each write and compares it with the bundle. The result lists each created id, each failure, and anything that did not move.
13. Publish of the question set is a step that I can leave out, as in slice 2.
14. Assist keeps an import map of source ids to target ids in browser storage, and offers it as a download.
15. A later batch of the same bundle adds to the scheme that the first batch created. It uses the import map for its references.

User stories, phase 4, templates:

16. A cut can include document templates with their settings and file bytes.
17. Import creates each template on the new scheme before the question set and the rules, and maps the template ids in both.

## Decisions for this slice

Nic's answers of 2026-11-27:

| Decision | Choice |
|---|---|
| Scope | Export and import in slice 7. The second sign-in of the experiment is not carried over. |
| Cuts | Question set, rules with endorsements and lookups, and document templates. Ratings wait for [slice 12](slice-12-ratings.md). |
| File shape | All three shapes are options: a zip with a manifest, separate JSON files, and either of these with a readable summary. The right shape can depend on the size of the scheme. |
| Cut grain | By kind, by risk group, and by insurer. Very large cuts split into batches. |
| Target | A new scheme only. A later batch may add to a scheme that an earlier batch of the same bundle created. |
| Model | None. Export, mapping, and import are deterministic code. |
| Slice order | Approved as written in [Changes to the slice order](#changes-to-the-slice-order). |
| Zip library | Add `fflate`. |
| Size limits | Set by Nic on 2026-11-29: the working defaults stay. 500 rules or 20 MB in a batch, 250,000 rows in a lookup part. On 2026-12-31 the zip limit changed from 50 MB to 512 MB of unzipped files, which is the limit of the import (`ZIP_READ_MAX_BYTES`). An export of 280 MB gave 31 separate downloads, and Nic asked for one zip. The person can change the batch limits in the panel. The labs measures in [Measures](#measures) are enough; no live measure is needed. |
| Historic items | Added by Nic on 2026-11-28. After Read, code finds historic items by fixed signals and leaves them out by default. The person can put each group back. Each item left out goes in `unmoved` with its reason. See [Historic items](#historic-items). |
| Reference-only lookups | Added by Nic on 2026-11-28. The person can export a large lookup as a reference only: its name and columns, with no rows. Import must find it on the target by exact name and the same columns. Every excluded lookup is a reference only. The reference holds `lookup`: the columns and the row count at export. |
| Missing insurer | Import offers to create it on the target as a step behind Confirm. The person can instead pick an existing target insurer. |
| Cut by risk group | All main pages always go with the cut. |
| Re-target | The import proposal can map one source insurer to another target insurer. Its endorsements and rules then move to that insurer. Slice 8 reuses this mapping. |
| Summary | Markdown, `summary.md`. |

Nic's answers of 2026-11-29, at Checkpoint 2:

| Decision | Choice |
|---|---|
| Live export | Labs is enough. Checkpoint 2 and the export manual checks use labs. Export still works on live. |
| Import test route | Export on labs, import on dev. |
| Missing reference-only lookup | When the target has no lookup with the same name and columns, import offers to create it with its columns and no rows. The person can instead pick a target lookup. The proposal, the result, and `summary.md` mark each empty create and name each rule and question that uses it, because an `In_File` test against an empty lookup gives a different result with no error. |
| Publish | Import saves the question set. Publish is a choice in the proposal, off by default. |
| Large held lookups | Import writes each held lookup in the parts of the bundle, one part at a time, and reads back the row count after each part. The panel shows the progress. Measure the time on dev with a small lookup first. |
| Order of work | Tasks 6 and 9 run in parallel. |
| Held lookups | A held lookup is used again only when the target lookup of the same name has the same columns. Else the person picks another lookup, with the same check, or creates it from the bundle. |
| Primary category | The primary category is the scheme type. Its ids are the same on every environment and site, so import keeps the source id. |
| Condition and action types | The type ids are the same on every environment, so import keeps the source id. Where Assist has the target's table, it checks the name, and a new name needs the person to confirm the same id. A type is never mapped by name to another id. |

Nic's answers of 2026-11-30, before Task 8:

| Decision | Choice |
|---|---|
| References broken on the source | A reference that is already broken on the source moves as it is, with no id mapped for it: an endorsement code that exists only under another insurer or not in the library, a document name that no template of the scheme has, and a lookup that the export could not read (403 or 404). The mapping review shows the state "Broken on the source too". The review, the result, and `summary.md` list each one. It does not block. |
| Partial import | The person can leave out each blocked unit, for example a rule that needs a template before Task 14, or the units of an insurer that the person does not create. The proposal lists each unit left out, with the reason. Confirm is on when nothing open remains. |
| Order after Task 8 | Changed by Nic on 2026-11-30, after the first proposal on dev: Tasks 10, 14, then 11. Template ids block most of the question set and many rules of a real scheme (on scheme 2313, 9 of 15 pages and about 88 rules), so templates move before the question set and the rules. Task 14 depends on Tasks 10 and 13, and Task 11 depends on Task 14. |
| Failure part way | The steps that depend on a failure stop. The result lists what exists on the target. The import map keeps each new id, so a second run continues from there and creates nothing again. |
| Lookups in parts | Import joins the parts of a held lookup in the browser and sends them in one create, because Core has no route that adds rows to a lookup. Above 250,000 rows, Core's read after the create gives 400, so Assist finds the lookup by exact name, against the ids that it read before, and reads its row count with a paged read. This replaces "one part at a time" of 2026-11-29. |
| A held lookup too large for one create | The mapping review offers "Create it empty instead (no rows)" for a held lookup too (Nic, 2026-11-30). After an empty create, the row offers "Create it from the bundle" again (Task 17). Core probably refuses a create body over about 30 MB, and scheme 2313 holds five lookups of 45 to 71 MB. The empty create uses the step and the warning of a reference-only lookup created empty, and no part of the lookup is sent. |
| A template id that the bundle does not hold, on a question that is not a document control | Import sends the field empty and the proposal of the question set names each id (Nic, 2026-11-30). On scheme 2313, 147 questions of 10 pages (Radio, Text, Number, and others) hold one of two ids that are not templates of the scheme, in all three template fields. Only the Download Documents and the Privacy, Terms & Conditions controls use these fields (QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:292-294), and Core stores them without a check (QuestionSetSerializerService.cs:634-671). Such an id on a document control, or in a field with other text, still blocks. |
| A template that a rule names by document name | The rule needs only the held templates of that name that fit its insurer: the same insurer, a template under any insurer, or every one for a rule under any insurer, as for endorsements (Nic, 2026-11-30). A case of the new scheme has an insurer of the scheme, so the template of another insurer is never the one it generates. When no template of the name fits, the rule needs every one, as before. On scheme 2313, 47 held templates belong to 9 insurers that are not on the scheme, and leaving them out left out 35 rules of the scheme insurers. |
| Scheme settings | The export adds the base fields and the settings list of the source scheme, with the ids removed. The import sends them on the scheme create and reads them back. This is a new task, Task 10a, after Task 10 and before Task 11. |
| Scheme record contents | The scheme record holds the base fields and the settings of the scheme. It leaves out the user id of the person who set the scheme live, email addresses, the template and finance-provider settings, and a setting key that is not a plain name; `leftOut` in the manifest names each one with its code. A plain key that SchemesApi does not define is kept and listed in `summary.md` (Nic, 2026-11-30), because other Core services read such keys, for example `AddressLookupProvider` and `LedgerInsurersPayable`. The secondary category keeps its id, like the primary category. `schemeSetLiveDate` and `isSharedScheme` go as fields. Import creates the copy as not shared and says so (Nic, 2026-11-30), because a shared scheme shows in the shared schemes list of every account on the target. An export by a user who is not an AdmSuperUser holds at most the `AddressLookup` setting, and the export panel warns about this. |
| Pace of writes | Keep 1 second from the last create of the run before each create. |
| A mapped item missing on the target | Assist offers to create that one item again, behind its own Confirm, and updates the import map. The create goes through every check of a create: the read by name first and the write check. |
| Unused template uploads | Accepted (Task 14). An upload whose template create or attach fails stays in the upload store of SchemeServe. The run result names each one by its correlation id and message id, so that someone can clean it up. |
| A mapped template with no file | Accepted (Task 14). The next Confirm uploads and attaches the file again, with no Confirm of its own. It never creates the template again. |
| A template file that the step would refuse | The proposal blocks the template before Confirm (manager's answer, by the rule "validate every proposal before the UI shows it as ready"). The person leaves it out, with each unit that needs it. |
| Risk groups named by id (Task 11) | SchemeServe creates a risk group, and its id, only on Publish. When the bundle names a risk group by id (the `RiskGroup` commission parameter, `Commission_<id>`, or `RISKGROUP_ID_<id>`, in rules, pages, or the question-set settings), Publish is required and cannot be turned off, and the proposal says why. The import saves the set less the parts that hold such ids, publishes, reads the new ids by exact name, saves the whole set with them, publishes again, and then creates the rules. The new scheme ends published. The import map records each pass, so a resume repeats none. Without such ids, Publish stays optional and off by default. Fallback if the two passes misbehave on dev: the old tool's rule, block the units that hold such ids and publish once. |
| Rules under any insurer (Task 11) | Keep the R3 safety net: a rule under any insurer that the target refuses does not move, and the result says why. |

## Changes to the slice order

This slice changes three rows of the brief. Nic approved the change on 2026-11-27, and the brief now shows it.

| Slice | Old outcome | New outcome |
|---|---|---|
| 7 | Copy rules, endorsements, and lookups to a new scheme in one environment. Then manual twins, one change across schemes, and the starter rule set. | Scheme export and import, as this spec says. Manual twins, one change across schemes, and the starter rule set move to a later slice. |
| 9 | Source read from another environment, compare, and specification export. | Compare and specification export. A compare can read two bundles, or a bundle and an open scheme. The read from another environment is removed. |
| 10 | Copy between environments with a new ledger design, templates, and rating lookups. | The parts that slice 7 leaves: rating lookups over the size limit, the template cases that slice 7 blocks, and import into an existing scheme if Nic still wants it. |

## Assumptions to confirm

1. Export only reads, so it works on every environment, including live. Import writes on dev, labs, and beta only.
2. The bundle holds scheme configuration only. It holds no case or client data. The browser builds it and the Worker never receives it.
3. The bundle records the source environment name and the source scheme id and name. It records no user name, account, or token.
4. Import maps by name on the target: insurers by name, lookups by exact name, templates by name, endorsements by identifier within the insurer. The person reviews every mapping. Equal numeric ids across environments prove nothing.
5. An insurer that is not on the target gets one of two choices: create it from the source record, or pick an existing target insurer. An insurer with no choice blocks the parts that need it. Confirmed by Nic on 2026-11-29.
6. A rule under any insurer needs R3 on the target environment. Where R3 is absent, the rule does not move, and the result says why. Nic said on 2026-11-29 that R3 is on dev, labs, and beta.
7. The import map in browser storage holds ids and names only. That matches the rule for job and ledger state.
8. A rule whose condition names a question that is not in the question set cannot fire on the target. Core's source cannot confirm it: the scheme rule engine is in the legacy library, which has no source in Core (contract question 41, `docs/specs/done/slice-3-rules-view.md`). `QuoteApi/BLL/RuleEvaluationService.cs` evaluates question-set validators and triggers only. So that signal is counted and kept by default. The person can leave the group out. Nic kept this default on 2026-11-29. It stays open until a person who knows the legacy engine confirms it.

## Facts from Core

| Fact | Source |
|---|---|
| `POST /schemes/` creates the scheme, then adds the insurer ids in its body to the scheme. | `SchemeServe.SchemesApi/BLL/SchemesService.cs:48` |
| `PATCH /schemes/{id}` saves the scheme before its insurer step, then fails with 500. No route adds an insurer to an existing scheme. | `SchemesService.cs:105-129`, [R12](../../core-issues/r12-scheme-patch-not-implemented.md) |
| `POST /riskgroups` needs a service credential. A user token cannot create a risk group directly. | `SchemeServe.RiskGroupsApi/Controllers/RiskGroupsController.cs:157` |
| A question-set save resolves risk groups by name against the scheme's risk groups. So a save on the new scheme assigns the risk-group ids, and Assist reads them back by name. | `SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:146-178` |
| `POST /questionsets/scheme/{id}/` saves a set. `POST /questionsets/scheme/{id}:publish` publishes it. Slice 2 already calls both. | `QuestionSetsController.cs:164`, `:192`, `ss-assist-app/src/client/question-sets.ts:73-85` |
| `POST /rules` refuses `InsurerId` 0 on builds without R3. R3 is on Core master since 2026-11-26. | [R3](../../core-issues/r3-rule-post-insurer-zero.md) |
| `GET /rules` returns deleted conditions, actions, and parameters with no marker. Export must leave them out. | [R9](../../core-issues/r9-rules-list-deleted-children.md) |
| Templates: `POST /documenttemplates` creates the record. `POST /documenttemplates/{id}:uploaddocument` uploads the file and answers 202. When the file is ready is unknown. | `SchemeServe.DocumentTemplatesApi/Controllers/*.cs:24`, `:125`, [question 30](../../core-contract-questions.md#templates-and-documents) |
| `POST /insurers/` needs `Name` (letters, digits, and spaces, up to 50), `Prefix` (up to 50), `PolicyRefPrefix` (up to 50), and `Fullname` (up to 256). `Regulator` (up to 256) and `TradeDeclaration` (up to 8000) are optional. The logo is a separate upload, which slice 7 does not move. | `SchemeServe.InsurersApi/Models/Insurer.cs:36-50`, `Controllers/InsurersController.cs:99` |
| Lookups: `POST /datalookups/fromfile` creates a lookup from a file. Paging over 250,000 rows is unknown. | `SchemeServe.DataLookupsApi/Controllers/DataLookupsController.cs:34`, [question 26](../../core-contract-questions.md#rules-endorsements-and-lookups) |

The plan's first task reads the create bodies of rules, endorsements, lookups, and templates in full and adds them here with file and line.

## The bundle

A bundle is the output of one export. It has one manifest and one or more batch files.

The manifest (`manifest.json`) holds:

- `format`: the bundle format name and version. Import refuses a version that it does not know.
- `bundleId`: a random id for this export.
- `source`: the environment name, the scheme id, the scheme name, the question-set version (saved or published), and the time of the read.
- `scheme`: the fields that import needs to create the scheme, apart from its name. These are the primary category, by source id and name, and each insurer of the scheme. An insurer holds its source id, `name`, `prefix`, `policyRefPrefix`, `fullname`, `regulator`, and `tradeDeclaration`. The logo does not move. The scheme and its insurers are not units, because the person does not pick them for a cut.
- `cut`: the kinds, risk groups, and insurers that the person chose.
- `units`: every unit of the cut, by kind and source id, with the batch that holds it.
  - A part of a split lookup also holds `part`, from 0, and `parts`, the part count. The parts of one lookup must be 0 to `parts` - 1, each once, with one part count. The same lookup cannot also be whole. Export and import both refuse other parts as a `unit-parts` problem.
- `batches`: for each batch, the file name, the kinds, the unit count, the byte size, the SHA-256 hash, and the batches it depends on. A batch depends only on a batch earlier in the list. A batch that depends on itself or on a later batch is a `dependency-order` problem, and export and import both refuse it.
  - The unit count and the kinds must match the records of the batch file. Import refuses a difference as a `batch-mismatch` problem.
- `limits`: the batch limits of the export: `maxRules`, `maxBytes`, and `maxLookupRows`. `maxBytes` is at least 1024, so a batch file with no record never exceeds it. A bundle from before slice 7 Task 5 has no `limits`.
- `references`: every insurer, lookup, template, endorsement, risk group, condition type, and action type that a unit refers to, with its source id and name, and whether the bundle holds it.
  - A rule can name an endorsement by identifier and a template by document name. When the match finds no source item, the reference has `sourceId` null and `byName` true. A source id of 0 is never this mark, because insurer 0 means any insurer.
  - `reason` is optional fixed text. It says why the bundle does not hold the item, for example that Assist could not read the template list.
- `unmoved`: each item of the cut that the export left out, with the reason.

Each batch file holds the records of its units as Core returned them, less the fields that Core sets on create, such as ids and audit dates. Source ids stay in a separate field so that import can map them.

Each record lists the source ids in its body as slots. A slot holds the path in the body, the kind of id, and the source id. The body keeps the source value at that path without change, so import must replace every slot before a write.

- `name`: optional. The source name of the item, when import maps it by name, such as a condition type name.
- `match` and `at`: present together when the id is inside a string, such as a test value or `DOCUMENTTEMPLATE_ID_31`. `match` is the exact text that holds the id. `at` is its character offset in the string. In the value "13,3", the id 3 is at offset 3, not inside 13.

Import replaces only the text at the offset. If the text at the offset differs from `match`, the import check refuses the slot. Export runs the same check and refuses the slot before it makes a file. Code never changes a number that only looks like an id.

Batch files and their names:

- The batches go in the order of import: lookups, endorsements, templates, the question set, then rules.
- Each file name is the kind and a number from 1: `lookups-1.json`, `endorsements-1.json`, `templates-1.json`, `question-set-1.json`, `rules-1.json`, `rules-2.json`. The same cut and limits give the same names.
- A template record holds the create fields and `file`: the extension, the byte count, and the bytes as base64. The batch size counts the base64 text.
- The parts of a split lookup go in `lookups-<n>.json` files like other lookups. The manifest units say which part each file holds.
- Each part holds the same fields and slots as the lookup, and a run of its rows. The parts in order of `part` join back to the lookup.

An id that Core sets on create, such as the id of a risk group in the question set, also keeps a slot. Its path names the field that the body no longer holds. Import never sends it. It finds the target id after the write, by name.

The three shapes:

| Shape | Contents | Fits |
|---|---|---|
| Zip | One `.zip` with the manifest and every batch file. | Every cut up to 512 MB of manifest and batch files. One download, nothing lost. |
| Separate files | The manifest and each batch file as its own `.json` download. Assist makes, checks, and gives one batch file at a time. | Cuts above 512 MB, because the import cannot load a zip above that size, and cuts that a person wants to read or edit. |
| With summary | Either shape above, plus `summary.md`: the cut, the counts, the references, and the unmoved list in words. | A cut that an underwriter reviews before import. |

Assist recommends a shape from the total size. The person can choose another.

Memory of each shape:

- Both shapes keep the records of the reads in memory, and the bytes of the manifest. No shape keeps the bytes of every batch after the plan is built.
- Separate files: Assist makes one batch file, checks its hash, and gives it, before it makes the next. The browser keeps each given file until it revokes the download URL, 60 seconds after the click.
- Zip: Assist makes one batch file, checks its hash, compresses it, and drops it, before it makes the next. Only the compressed parts stay in memory until the download. The import unzips all the files into memory at once.

## Cuts and batches

A cut is a set of kinds, with an optional filter by risk group and an optional filter by insurer.

| Kind | Units | Filter by risk group | Filter by insurer |
|---|---|---|---|
| Question set | Pages and their questions. A risk group's pages go with that risk group. | Only those risk groups, plus all main pages. | Not applicable. |
| Rules | Rules, with conditions, actions, and parameters. | Rules whose conditions or actions name a question of those risk groups. | Rules of those insurers, plus rules under any insurer. |
| Endorsements | Library endorsements. | Endorsements that a rule in the cut refers to. | Endorsements of those insurers. |
| Lookups | Data lookups with their rows. A large lookup splits into row batches. | Lookups that a question or rule in the cut refers to. | Lookups that a rule in the cut refers to. |
| Templates | Template settings and file bytes. | Templates that a question or rule in the cut refers to. | Templates of those insurers. |

Dependencies follow the references. A rule in the cut pulls in the lookups, endorsements, and templates that it names, unless the person excludes them. An excluded dependency goes in `references` as not held, and import must find it on the target or block the units that need it. An excluded lookup is a reference only: its reference also holds its columns and its row count at export, so import can check the columns of the target lookup.

Batching:

1. Code splits each kind into batches under a size limit per batch, and the rules also under a rule limit. A unit larger than the size limit alone gets its own batch. A lookup over the size limit or the row limit splits into parts. The question set never splits, because Core saves the whole set at once.
2. Every unit appears in exactly one batch. The manifest proves it, and import checks it again.
3. A batch depends on the batches that hold its references. Import runs batches in dependency order.
4. A batch can import in a later session. The import map of the earlier batches supplies its target ids.
5. The parts of one lookup are one group. `POST /datalookups` creates a lookup from one body (`DataLookupsApi/DAL/DataLookupData.cs:48-58`), so import joins every part before it creates the lookup. Every batch that holds a part of one lookup must load in the same import. Import refuses a set of files that holds some, but not all, of those batches. The manifest marks the group: the units of the lookup have `part` and `parts`, and their `batch` names each file of the group. `dependsOn` alone does not mark it, because an earlier part does not depend on a later one.

Assist never truncates a cut silently. A unit that it cannot export goes in `unmoved` with the reason.

### Historic items

A scheme collects configuration that no longer applies. Code finds it after Read, from fields in the records, with no model call. Each signal is one group with a count. The person can put a whole group back, or one item.

| Signal | Kind | Default | Why |
|---|---|---|---|
| The rule's insurer is not 0 and is not an insurer of the scheme. | Rule | Left out | The rule cannot run on this scheme. Import has no insurer to map it to. |
| The rule is disabled. | Rule | Left out | The rule does not run. |
| A condition or action names a question, in a `QuestionName` parameter, that is not in the question set that the export read. A deleted condition or action does not count. | Rule | Shown, kept | See assumption 8. |
| The endorsement's insurer is not an insurer of the scheme, and no kept rule names it. | Endorsement | Left out | Only rules of other insurers can use it. |
| The template's insurer is not an insurer of the scheme, and no kept item names it. Added by Task 13. | Template | Left out | Only cases of other insurers can use it. |

Rules:

1. A signal reads the record only. It never uses a date or a name pattern.
2. A lookup, endorsement, or template that only left-out rules name is not pulled in. The existing dependency walk does this.
3. Each item that a signal leaves out goes in `unmoved` with the signal as its reason. `summary.md` gives the count for each signal.
4. Each item has one reason. When more than one signal applies, the first row of the table gives the reason.
5. The cut by insurer stays. A historic rule is left out even when the person chooses no insurer.

### Measures

The first measure: scheme 15272 on labs, published version, all kinds, on 2026-11-28. The plan records the details under "Found in use, 2026-11-28".

| Measure | Value |
|---|---|
| Units | 2,745 in 21 batches: 1,555 rules, 1,127 endorsements, 31 lookups, 15 pages, 1 settings unit |
| Batch files | 270,652,400 bytes in total. The largest is 20,507,694 bytes. |
| Lookup rows | 5,583,321 rows in 33 named lookups. Five lookups split into 4 or 5 parts. |
| Rules batches | 744 KB to 1.07 MB for 500 rules |
| Read time | Not measured for this run. The run before it reached lookup 3237 after about 31 minutes. The 1-second pause between rule reads gives about 26 of those minutes. |
| Historic rules | 873 of 1,555 rules have at least one signal. 869 are under 14 insurers that are not on the scheme. |
| Historic size | Rules that apply now still need 291.6 MB of the 298.1 MB of lookup rows. Six lookups hold most of it. |

## The loop

Export:

1. **Load.** Read the scheme, the question set (saved or published), the risk groups, the insurers, and the chosen kinds, as slices 1 and 3 already do. Read each referenced lookup and template.
2. **Act.** Code builds the cut, follows the references, splits the batches, and builds the manifest. Checks run: coverage, hashes, and references.
3. **Apply.** No write. The person downloads the files.

Import:

1. **Load.** Read the files. Read the target's insurers, lookups, and templates. Read the import map if a batch follows an earlier one.
2. **Act.** Code checks the manifest, maps the references by name, and builds the ordered steps. The person reviews the mappings and edits the proposal.
3. **Apply.** One Confirm runs the steps: create the scheme, lookups, endorsements, templates, the question set (save, then optional Publish), and the rules. Each step reads back its write. A failure stops the steps that depend on it, not the others.

A step that may have written, such as a timeout after a create, shows as uncertain. Assist does not retry it automatically.

## Tech stack

As in the [brief](../../rewrite-brief.md): TypeScript, React with Vite, vitest, Cloudflare Workers. No model call.

A zip needs a library. Nic approved `fflate` on 2026-11-27. It runs in the browser with no native code, and it can stream a large zip.
SHA-256 uses the browser's `crypto.subtle`.

## Commands

As in `CLAUDE.md`. Run each command from `ss-assist-app/` under Node 22:

```bash
fish -c 'nvm use 22 >/dev/null; and pnpm test'
fish -c 'nvm use 22 >/dev/null; and pnpm build'
fish -c 'nvm use 22 >/dev/null; and pnpm dev'
```

## Project structure

All work is inside `ss-assist-app/`. No Worker route is added, because the browser makes every SchemeServe call and builds every file.

## Module structure

| Path | Contents |
|---|---|
| `src/domain/bundle/` | The bundle types, the manifest, the cut, reference walk, batching, coverage, hashes, and the check that a loaded bundle is whole. Pure code. |
| `src/domain/bundle/import-plan.ts` | Name mapping against the target, the ordered steps, and the import map. Pure code. |
| `src/domain/checks/bundle/` | The checks on an export plan and on an import proposal. |
| `src/client/` | The create routes that slice 7 adds: scheme, rule, endorsement, lookup, and template. Each in the file of its service. |
| `src/ui/bundle/` | The export panel, the import panel, the mapping review, and the import steps for the step runner. |

## Code style

As in [Coding Standards](../../coding-standards.md). Domain code is pure and takes parsed records. Client code returns `ApiResult`. A step uses the slice 2 step runner and its read-back.

## Testing strategy

- vitest, offline. Fake the API client as earlier slices do.
- Fixtures are synthetic. A fixture made from a real scheme needs every identifying feature removed first.
- Round trip: export a synthetic scheme, load the files, and check that the import steps carry every unit with the right mapped ids.
- Batching: for many cut sizes, each unit is in exactly one batch, and dependency order holds.
- Whole-bundle check: a missing file, a changed hash, an unknown format version, and a unit with no batch each block the import.
- Mapping: an insurer with no match, two matches, and a case or whitespace variant each need review. An unresolved nonzero insurer never becomes 0.
- UI: the export panel shows the plan and gives the files. The import panel blocks Confirm on a failed check. Confirm runs the steps and shows the read-back.

## Boundaries

Always:

- Read the source with the signed-in session of the source environment. Write with the signed-in session of the target environment.
- Check every file of a bundle against its manifest before import.
- Show every mapping before Confirm.
- Read back every write.
- Treat every id in a bundle as a source id. Map it to a target id before a write, including ids in text, type ids, and category ids. The plan's [Id switching](slice-7-scheme-export-import-plan.md#id-switching-for-every-task) section lists them.

Ask first:

- Add a dependency other than `fflate`.
- Import into a scheme that the bundle did not create.

Never:

- Ask for a second sign-in, or hold two sessions at once.
- Put case or client data, a user name, or a token in a bundle.
- Send a bundle to the Worker.
- Write to live.
- Turn an unresolved insurer into any insurer (0).
- Create an insurer without the person's choice in the mapping review and Confirm.
- Retry a write whose result is uncertain without the person's choice.

## Success criteria

1. On live, Nic exports a whole scheme and a cut by risk group. He downloads each shape. The manifest covers every unit.
2. On dev, Nic loads the bundle, sees each mapping, renames the scheme, adds an insurer, and sees Confirm blocked until each mapping resolves.
3. After Confirm on dev, the new scheme has the chosen insurers, the question set, the rules, the endorsements, and the lookups of the cut. The read-back matches the bundle.
4. A second batch of the same bundle, loaded in a new session, adds to the same new scheme with the right ids.
5. A cut with templates imports with each template id mapped in the question set and the rules.
6. Tests pass offline. No test calls SchemeServe.

## Risks

- **Size.** A very large lookup or template set may not fit in browser memory as one zip. The separate-files shape and row batches are the answer. The limits need a measure on a real large scheme.
- **Personal data in configuration.** Rules can hold staff names in user and assignee lists. A lookup can hold names. These are scheme configuration, but the bundle is a file on the person's machine. The summary should say that the bundle may hold such names.
- **Async template upload.** `:uploaddocument` answers 202. If the file is not ready when the rules step runs, the read-back may fail. Question 30 is open.
- **Risk groups.** Assist cannot create a risk group directly. A cut by risk group depends on the question-set save to create them by name.
- **Insurer create.** A created insurer has no logo, and its name must pass Core's character check. A source name with other characters needs an edit in the mapping review.
- **Partial import.** A failure part way leaves a new scheme with some parts. The result and the import map must say what exists, so that a person can finish or remove it.

## Open questions

None. Nic answered open question 1 (the batch and zip limits) on 2026-11-29. See [Decisions for this slice](#decisions-for-this-slice).

## Follow-ups

- Slice 11 may use a bundle as a starting point for a scheme built from a specification. Keep the bundle format open for it.
- Slice 8 reuses the insurer mapping and the re-target of this slice.
