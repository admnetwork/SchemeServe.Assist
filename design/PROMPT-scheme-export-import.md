# Prompt for Claude Design: export a scheme to files, and import the files as a new scheme

Paste everything below the line into the Claude Design project of `PROMPT-loop-workspace.md`, so that the frame and components carry over.
Attach nothing. Slice 7 builds from the result. See `docs/specs/doing/slice-7-scheme-export-import.md` and its plan.
The export panel is built (plan Tasks 2 to 5). The texts below in quotes are its real texts. The import panel is not built (Tasks 6 to 12).

---

Add artboards to the SchemeServe Assist project. Use my design system `SchemeServe`, and the frame, panels, and components of the accepted workspace artboards, the R, C, and S artboards. Do not change the frame. Artboard `A08` showed a scheme copy with a second sign-in. That design is replaced: the copy is now two halves with files between them, and each half uses one session only.

## Who and what

SchemeServe staff who administer insurance schemes. Today a scheme moves between environments by hand, or by the copy and import of the admin screens. That import fails from beta to live, and ids break between sites.

Assist splits the move into two halves:

1. **Export.** Signed in to the source environment, the person opens a scheme and chooses a cut. Assist reads it and gives files to download. Export only reads, so it works on every environment, live too.
2. **Import.** Signed in to the target environment, the person loads the files. Assist maps each reference to the target by name, shows the proposal, and creates a new scheme after one Confirm. Import works on dev, labs, and beta only.

No model runs in either half. All of it is code. Only Confirm writes. A typed "yes" never confirms.

## Words used below

- **Bundle.** The output of one export: one manifest (`manifest.json`) and one or more batch files. Optionally `summary.md`, a readable summary.
- **Kind.** Question set, rules, endorsements, lookups, and later templates.
- **Cut.** The kinds, risk groups, and insurers that the person chooses. All main pages always go with the cut.
- **Unit.** One item of the cut, such as one rule or one lookup. The manifest lists every unit and the batch that holds it.
- **Batch.** One file of units, under a size limit, and for rules also under a rule limit. File names are the kind and a number: `lookups-1.json`, `endorsements-1.json`, `question-set-1.json`, `rules-1.json`, `rules-2.json`. Batches go in this order of import, and a batch can depend on earlier batches.
- **Split lookup.** A lookup that is too large for one batch goes in parts. Every batch that holds a part of one lookup must load in the same import.
- **Reference.** An insurer, lookup, template, endorsement, risk group, condition type, or action type that a unit names. The bundle holds it, or lists it as not held.
- **Unmoved.** An item of the cut that did not go in the bundle, or did not reach the target, with the reason.
- **Source id and target id.** Every id in a bundle is a source id. It means nothing on the target. Equal numbers on two environments prove nothing.
- **Import map.** Source ids to target ids, for one bundle on one target environment. It holds ids and names only.

## The export panel, as built

The person opens a scheme, then presses "Export" in the subject bar, beside "Compare versions" and "Add a submission". The export panel takes the proposal column. It has no proposal, no change list, and no Confirm. Part 1 Context says "No export yet." until a read is complete. Then it lists the reads: "Scheme", "Question set, saved", "Insurers of the scheme", "Lookups of the account", and "Document templates".

Today the panel is one long column of fieldsets and notes, in the parts of the compare view. Improve its layout. Do not add a feature that the list below does not name. If you think that something is missing, say so in your note, and do not draw it as built.

From top to bottom, the panel shows:

1. **Title and notes.** "Export <scheme name>". The lead: "Assist reads this scheme and gives a bundle: a manifest and one or more batches for each kind. You can cut the bundle by risk group and by insurer." Two notes: "Export only reads. It writes nothing to SchemeServe." and "Scheme configuration can hold staff names, such as a user list. Keep the files safe."
2. **Version.** "Saved" or "Published", for the question set.
3. **Kinds.** Check boxes: Question set, Rules, Endorsements, Lookups. A choice of Rules also chooses Endorsements and Lookups. Each can then be cleared. Note: "Read again after a change of the kinds."
4. **Read.** One button. The plan below shows only for the version and the kinds that the last read covered.
5. **The long read.** Assist reads each rule by id, one read at a time, with a pause of 1 second after each answer. A scheme of 1,063 rules reads for about 18 minutes. The status line shows counts only: "Assist read 412 of 1,063 rules." When SchemeServe answers 429, Assist waits and reads again, up to 6 retries for one read. The status line then adds: "SchemeServe asked Assist to send fewer reads. Assist waits 20 seconds, then reads again. This is retry 2 of 6." Each 429 also doubles the pause, up to 10 seconds. Lookups show "Assist read 3 of 8 lookups." Read and the kinds are off during the read.
6. **Risk groups.** A check box for each risk group. "Main and every main page always go with the cut. Choose no risk group to export every risk group." With rules chosen: "The risk-group choice cuts the question set only." A set with no risk group apart from Main shows a note in place of the list.
7. **Insurers.** A check box for each insurer of the scheme, when rules or endorsements are chosen. "Choose no insurer to export the rules and endorsements of every insurer. Every rule under any insurer always goes with the cut."
8. **Lookups and endorsements.** One check box for each referenced item, ticked. "Clear an item to leave it out of the bundle. The manifest then lists it as not held." A real scheme can have dozens of these.
9. **Deleted parameters.** With rules chosen: "Assist leaves out each deleted condition and action of a rule. SchemeServe gives no marker for a deleted parameter, so a rule can keep one."
10. **Batch limits.** "Rules in a batch" (default 500) and "Megabytes in a batch" (default 20), with "Apply limits". The values apply only on that button. A bad value shows "Enter a whole number of rules from 1, and a size from 0.001 MB."
11. **The plan.** "The cut holds 1,890 units in 9 batches." Then one line for each batch: "rules-2.json: 500 units, 6.2 MB. It depends on lookups-1.json, endorsements-1.json." A batch over the limit adds one of two notes. One unit alone is larger than the limit. Or the batch is the question set: "The question set does not split, because SchemeServe saves the whole set at once."
12. **Many batches.** Over 200 batch files: "The plan gives 230 batch files. That is a large count of files to download and to load. Raise the limits to make fewer batches."
13. **References.** "The cut refers to 64 items. The bundle holds 61 of them. The manifest lists each reference."
14. **Shape.** "Zip" or "Separate JSON files". The recommended one is first selected and reads "(recommended)". The reason: up to 50 MB in total Assist recommends the zip. Above it, Assist recommends separate files, "The browser builds a zip in memory." A check box "Add summary.md", ticked by default. With separate files: "Save each export in its own folder. The browser renames a second manifest.json, and it can ask you to allow more than one download."
15. **Download.** One button. After it, the status line says what Assist gave, for example "Assist made assist-bundle-live-scheme-4821-saved.zip. It holds the manifest, summary.md, and 9 batches with 1,890 units."
16. **Unmoved.** "3 items of the cut did not go in the bundle. The manifest and summary.md list each one with the reason." Examples of a reason: a lookup whose rows have no stable order between pages, or a rule whose lookup test value Assist cannot map.

**summary.md** has the sections "Bundle of <scheme name>", "Cut", "Counts", "References", and "Not moved". A split lookup has a line "Lookup 77 is in 3 parts." Show it as the person opens it in a text editor, so that the panel and the file use the same words.

## The import panel, not built

Design this with the same care as the export panel. It is the half that writes.

### Open and load

- The import opens with no scheme open. It is a new kind of work, not an action on a scheme. Propose where its entry lives: a starting point on the empty workspace, the subject bar, or both.
- The entry shows on dev, labs, and beta only. On live it does not show at all.
- The person drops a zip, or a set of JSON files. A later batch can be one or more batch files with the manifest.
- Assist checks the whole bundle against the manifest before anything else. Each problem blocks the next step. The problem kinds, in the person's words:
  - unknown format version, and a manifest that Assist cannot read,
  - a missing file, a file loaded twice, and a file of another bundle,
  - a changed hash: the file is not the file that the export made,
  - a batch file that Assist cannot read, or whose unit count or kinds differ from the manifest,
  - a unit with no batch, a unit in two batches, and a unit that the manifest does not list,
  - a batch that depends on an unknown batch, or on a later batch,
  - the parts of a split lookup that are not complete,
  - an id in a text value that is not at the place that the manifest names.
- A whole bundle shows its summary: the source environment, the source scheme name and its source id, the question-set version, the time of the export, the cut, the count of each kind, and the batches. Show a split lookup as one group of batches.

### The mapping review

Assist reads the target's insurers, lookups, and templates, and maps each reference by name. Each mapping has one of four states:

- **Matched.** One exact match by name on the target.
- **Needs a choice.** A case or whitespace variant, or two matches. The person picks.
- **Create.** Import creates the item on the target.
- **Not resolved.** No match and no choice yet. It blocks every part that needs it.

The rows, by kind:

- **Insurers.** For an insurer with no match, the person chooses: create it from the source record, or pick an existing target insurer. The person can also map a source insurer to another target insurer on purpose. Its endorsements and rules then move to that insurer. An unresolved insurer never becomes "any insurer".
- **Insurer create.** The row opens to show the fields from the source record, each one editable, with Core's rules: `Name` (letters, digits, and spaces, up to 50), `Prefix` (up to 50), `PolicyRefPrefix` (up to 50), `Fullname` (up to 256), and optional `Regulator` (up to 256) and `TradeDeclaration` (up to 8000). A source name with other characters, such as "Example & Partners", must change before create. The logo does not move.
- **Lookups.** Lookups belong to the account, not to a scheme. An exact name match on the target is reused, not created again. A held lookup with no match is created.
- **Templates.** By name. Templates come in a later phase of the slice. Leave room for them.
- **Endorsements.** Held endorsements are created on the new scheme. They match a rule by identifier within the insurer.
- **Condition and action types.** By name. Each rule needs every one of its types on the target.
- **Primary category.** One choice for the new scheme. Category ids can differ between environments.
- **Risk groups.** The question-set save creates them by name. Assist reads their new ids back after the save. No choice here, but show them, so that the person sees what the save creates.

Show a summary line of counts at the top of the review, with each count as a link, as in `S03`.

### The proposal

- The person can rename the scheme (up to 64 characters), add or remove insurers, and leave out parts. Leaving out a part also leaves out each step that depends on it, and the proposal says so.
- One step for each kind in each batch, not one step for each record. In this order: create insurers, create the scheme, lookups, endorsements, then templates in the later phase, save the question set, Publish, and rules. Each step names its count and its dependencies, for example "Create 500 rules from rules-2.json".
- Publish is a step that the person can leave out, as in slice 2.
- Confirm is blocked while any mapping is not resolved or any check fails. The blocked reason says what is left, for example "2 insurers and 1 action type not resolved".
- The Confirm button names the count and the environment, as in the frame.

### The result

- Each step reads back each record that it wrote. Open a step to see one read-back row for each record: the source name, the new target id, and match or differs.
- A step is done only when every record is done. Otherwise it is failed or outcome unknown, and its rows say which records exist. A step that depends on a failed step shows "Not run". Other steps still run.
- An outcome unknown is never sent again by itself. It needs the person's choice.
- A rule under any insurer can fail on a target without the Core fix R3. It goes in the unmoved list with the reason.
- The import map saves in browser storage, and the result offers it as a download.
- The unmoved list of the target: what did not move, with the reason.

### A later batch

- A later batch can load in a new session, also on another machine. Assist finds the import map in browser storage by the bundle id and the target environment, or the person loads the downloaded map file.
- The proposal adds to the scheme that the first batch created. The subject bar shows that scheme.
- Assist refuses, and names what is missing: a batch whose earlier batches are not in the map, a set of files with some but not all batches of a split lookup, and a target scheme that this map did not create.

## Open questions

These three are open. Where it matters, draw both options, and label each "Option A" or "Option B".

1. **A main page that refers to a left-out risk group.** A cut by risk group keeps each main page whole. A main page can hold a question that names a risk group outside the cut. The target then has no such risk group, and the question-set save is blocked.
   - Option A: export removes those questions from the main page, and lists each one as unmoved. The choice shows in the export panel.
   - Option B: import offers to leave those questions out, and lists each one in the result. The choice shows in the mapping review.
2. **A trigger whose rule tests a question on a left-out page.** The trigger stays in the cut, because Core's read keeps it. After import, the trigger can test a question that does not exist. Show it as a warning on the import proposal, or as a row on the read-back. It never blocks.
3. **The RiskGroup parameter of a commission action.** Assist reads a digits-only value of this parameter as a risk-group id. Core does not prove this reading. Mark such a mapping as Assist's reading, in the assistant style.

## Rules that shape the screens

- Only Confirm writes. Export has no Confirm, because it writes nothing.
- Live is read-only. Export works on live. Import does not show on live.
- A source id never looks like a target id. Show it with the word "source" and the source environment tag. Before Confirm, an item to create shows "new", never a number. A target id shows only from a read of the target.
- Before and after values come from the record. In the read-back, "intended" comes from the bundle and "read back" from the target.
- The bundle can hold staff names, in rule user lists and in lookups. Show that note on export and on import.
- No bundle data goes to browser storage. Only the import map does, with ids and names.
- Assist never truncates a cut silently. Every left-out item is listed with its reason.

## Artboards

Use the same frame on every artboard. Only the content changes.

1. **Export, before Read.** A scheme open on `LIVE`. The subject bar with "Export". The panel with version, kinds, and Read. Context: "No export yet."
2. **Export, long read.** All four kinds chosen. 1,063 rules. The status line at "Assist read 412 of 1,063 rules." with a 429 wait at retry 2 of 6. A second panel: the read failed after the last retry, with no file made.
3. **Export, plan.** A whole scheme. Risk groups, three insurers, ten lookups and endorsements with one cleared, the limits, 9 batches with sizes and dependencies, the references line, the zip recommended, `summary.md` ticked, Download. Context lists the five reads.
4. **Export, large cut.** Separate files recommended above 50 MB. A lookup in 3 parts. The question-set batch over the limit with its note. Two unmoved items.
5. **Export, limits.** The rule limit set to 5. The many-batches note with 230 batch files. A second panel: the bad-limits message.
6. **Export, done.** After Download, with the status line. Beside it, `summary.md` open as text.
7. **Import, entry and drop.** The empty workspace on `DEV` with the import entry. The drop area for a zip or JSON files. A second panel: the same workspace on `LIVE`, with no import entry.
8. **Import, bundle refused.** Four problems: a missing file, a changed hash, an unknown format version, and a split lookup with one of its 3 batches missing.
9. **Import, bundle summary.** A whole bundle from `LIVE`, loaded on `LABS`: source, cut, counts, and batches.
10. **Mapping review.** Three insurers: matched, needs a choice for a case variant, and not resolved. Lookups with one reused and one to create. One action type not resolved. The primary category to choose. Risk groups that the save creates. The summary line.
11. **Insurer choices close up.** Every state of the insurer row: create with the fields open and a name that fails Core's check, pick an existing insurer, and a mapping to another insurer on purpose.
12. **Import proposal, blocked.** The scheme renamed. One insurer added. The steps in order, with lookups left out and the steps that depend on them left out too. Confirm blocked with the reason.
13. **Import proposal, ready.** On `DEV`. Every mapping resolved. Publish included. Confirm enabled.
14. **Import result, done.** Every step done. The rules step open with its read-back rows. The import map download. One rule under any insurer in the unmoved list.
15. **Import result, partial.** The rules step failed after 47 of 120 rules, with one record at outcome unknown. A later step not run. The rows that say which records exist.
16. **Later batch.** A new session on `DEV`. `rules-2.json` loaded, the import map found in browser storage, and the new scheme in the subject bar. A second panel: three refusals, each naming what is missing.
17. **Open question 1.** Option A in the export panel, and option B in the mapping review, side by side.
18. **Narrow width.** Artboards 3 and 10 at 900 pixels wide, inside a host page.
19. **Dark theme.** Artboards 3 and 12.

## Rules for the artboards

- Use synthetic data only. Invent the scheme, insurer, lookup, and person names. Use `example.com` for emails.
- Ids, file names, hashes, field names, and environment names are in mono.
- The assistant's words and the record's data never share a style.
- A count always says what it counts.
- Colour is never the only signal for a state. Use a label or an icon too.
- Every interactive control has a visible focus state.
- Every Confirm names its target environment.

## What I need back

- The artboards above, in the same project. Name them E01 onwards.
- New components with their states: export plan, batch row, shape choice, bundle problem row, bundle summary, mapping row, insurer create form, import step, import read-back row, import map row. Add them to the components artboard.
- Where the import entry lives, and why.
- How the export panel behaves during a read of 18 minutes: what stays visible, and what the person can do in the meantime.
