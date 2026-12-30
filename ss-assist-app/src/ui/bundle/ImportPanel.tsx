import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type MouseEvent } from "react";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { saysBuilt, splitLookups, type LoadRefusal, type SplitLookup } from "../../domain/bundle/read";
import { sourceSchemeName } from "../../domain/bundle/origin";
import { countUnits, KIND_TEXT, UNIT_TEXT } from "../../domain/bundle/summary";
import { BUNDLE_FORMAT, MANIFEST_FILE, type BuiltFileKind, type BundleProblem, type CutItem, type Manifest, type SourceId, type UnitKey } from "../../domain/bundle/types";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { sizeText } from "../../jobs/export/words";
import { EXPORT_PANEL_TEXT } from "./ExportPanel";
import type { ImportChecked, ImportState } from "../../jobs/import/useImport";
import { and, buildImportPlan, importProposal, NO_EDITS, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { laterScheme } from "../../domain/bundle/later-batch";
import { SETTINGS_ACCESS_TEXT, settingsChoiceNeeded } from "../../domain/bundle/settings-access";
import { existingTargetOf, isExistingTarget } from "../../domain/bundle/target-scheme";
import { mappedTemplateIds, templatePickItems, withTemplatePicks, type TemplatePickMode } from "../../domain/bundle/template-pick";
import { RuleMatchReview } from "./RuleMatchReview";
import { questionNamesFit } from "../../domain/bundle/import-choices";
import { withQuestionName } from "../../domain/bundle/question-map";
import { withPageRename } from "../../domain/bundle/add-pages";
import { AddedPagesReview } from "./AddedPagesReview";
import { importMapTarget, withEndorsementMatches } from "../../domain/bundle/endorsement-update";
import { TargetChoice, type TargetMode } from "./TargetChoice";
import type { TargetChooser } from "../../jobs/import/useTargetScheme";
import { bundleRecords, existingTargetReview, reviewMappings, type MappingChoice, type MappingReview as Review } from "../../domain/bundle/mapping";
import { mappedRiskGroups, riskGroupItems } from "../../domain/bundle/risk-group-map";
import { validateProposal } from "../../domain/validate-proposal";
import { EarlierLeftOut, existingSetText, IMPORT_PROPOSAL_TEXT, ImportMapPart, ImportProposal, writeKindsText, type EarlierLeftOutProps } from "./ImportProposal";
import { blockedText, buildOffReason, MappingReview } from "./MappingReview";
import { QuestionMapReview } from "./QuestionMapReview";
import type { MappingRead } from "../../jobs/import/useMapping";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { WorkingLine } from "../parts/WorkingLine";
import type { ImportMap } from "../../domain/bundle/import-map";
import type { ImportRunner } from "../../jobs/import/useImportRun";

// The import panel, slice 7 Task 6. Artboards E07 (entry and drop), E08 (bundle refused), and E09 (bundle summary).
// The person drops a zip or the JSON files of a bundle. Assist checks the whole bundle against its manifest. A whole
// bundle shows its source, cut, counts, and batches. Each problem shows with what to do, and blocks the next step.
// "Map to <env>" opens the mapping review of Task 7 (MappingReview.tsx). "Build the proposal" opens the import proposal
// of Task 8 (ImportProposal.tsx) under it. The proposal builds again on each choice and each edit. With a runner
// (Task 10), the person's Confirm runs the steps of the proposal. Nothing else writes.
// LoopWorkspace offers the panel only in a session that can write.
// Task 12: the person can load manifest.json with only the batch files to run now. A loaded batch whose earlier batch
// is neither loaded nor done in the import map shows as a problem that names each missing batch file. The person can
// load the import map file of an earlier session. The proposal then adds to the scheme that the map records.
// Slice 2a Task 18: a section list at the top links to each part. The import map has a fixed section. "Close this import"
// drops the bundle and the kept choices. It asks first when the person made choices or edits. It writes nothing.

export const IMPORT_TEXT = {
  // Slice 10 Task 6: the first mapping has no risk group of a target scheme.
  riskGroupCounts: "In an import into an existing scheme, each risk group maps to a risk group of that scheme after Assist reads it, so the risk-group counts change then.",
  title: "Import a bundle: no proposal open",
  dropTitle: "Drop a bundle here: a zip, or its JSON files",
  dropLead: "Assist checks the whole bundle against its manifest, then maps each reference to this environment by name. Nothing is written until you press Confirm.",
  choose: "Choose a file",
  kinds: "A zip from an export, or manifest.json with its batch files. A zip suits a bundle below 50 MB. Load a larger bundle as its JSON files. Assist does not check summary.md.",
  later: "For a later batch, load manifest.json with only the batch files to run now. Assist skips each batch that the import map records as done.",
  mapTitle: "Import map of an earlier run",
  mapLead: "Assist reads the import map of this bundle and environment from this browser. On another browser or machine, load the import map file that you downloaded after an earlier run.",
  subset: "The loaded batch files passed every check against the manifest.",
  restDone: "The import map records every other batch as done.",
  notLoaded: (files: readonly string[]) =>
    `${plural(files.length, "batch file is", "batch files are")} not loaded and not done in the import map: ${and(files)}.`,
  onlyLoaded: "Import only these batches",
  readAgain: "Read again",
  schemeGone: (id: number, environment: string) =>
    `Scheme ${id} is not on ${environment}. The import map in this browser names it as the scheme that an earlier run of this bundle created. Start a new import map, then build the proposal again. The first batch then creates a new scheme.`,
  targetGone: (id: number, environment: string) =>
    `Scheme ${id} is not on ${environment}. The import map in this browser names it as the existing target of this bundle. Start a new import map, then choose the target again.`,
  startNewMap: "Start a new import map",
  confirmNewMap: "Confirm: forget this import map in this browser",
  cancel: "Cancel",
  onlyLoadedNote: "The batch files that are not loaded stay out of this import. A later import can add them to the same scheme.",
  mapLoad: "Load an import map",
  checking: "Assist is checking the files against the manifest.",
  whole: "The whole bundle passed every check against its manifest.",
  refusedTitle: "Assist cannot use this bundle",
  blocks: "Blocks the next step",
  fromManifest: "From manifest.json",
  cut: "Cut",
  counts: "Counts",
  batches: "Batches",
  noSplit: "No lookup is split in this bundle.",
  notRead: "Assist did not read the target yet. It checks the whole bundle first.",
  noStorage: "No bundle data is kept in browser storage.",
  mainAlways: "Main and every main page always go with the cut.",
  // Slice 2a Task 18: the section list, the place of the import map, and Close.
  sections: "Sections of this import",
  mapPlace: "Import map",
  mapBefore: (environment: string) =>
    `The import map shows here after the first Confirm on ${environment}. It holds the ids and names of the items that a run creates or matches, and the batches that are done.`,
  close: "Close this import",
  closeAsk: "Close this import?",
  closeLead: "Assist removes your mapping choices and edits from this browser. The import map of the batches that are done stays. Assist writes nothing to SchemeServe.",
  closeRun: "The run summary and the result download go.",
  closeConfirm: "Yes, close this import",
  closeOff: "Close is off while a run is going.",
} as const;

// The name of each section in the section list, in the order of the page.
const SECTION_TEXT = {
  bundle: "Bundle",
  target: "Target scheme",
  review: "Mapping review",
  ruleMatch: "Rule match",
  questions: "Question names",
  pages: "New pages",
  proposal: "Import proposal",
  problems: "Problems in the bundle",
  map: IMPORT_TEXT.mapPlace,
  mapFile: IMPORT_TEXT.mapTitle,
  drop: "Load a bundle",
} as const;

type SectionKey = keyof typeof SECTION_TEXT;

// A link of the section list moves the focus to the first heading of its section, or to the section when it has none.
// Each section heading and the drop zone have tabIndex -1 in their markup, so that they can take the focus.
function goToSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  event.preventDefault();
  (section.querySelector<HTMLElement>("h2") ?? section).focus();
}

export const REFUSAL_TEXT: Readonly<Record<LoadRefusal, string>> = {
  none: "Choose at least one file.",
  kind: "Assist reads a zip, or JSON files with an optional summary.md. Load the files of one export.",
  "zip-with-others": "Load one zip alone, or the JSON files with no zip.",
  "same-name": "Two files have the same name. Load the files of one export only.",
  "bad-zip": "Assist could not open the zip. Download the bundle again.",
  unreadable: "The browser could not read a file. Try again.",
  "too-large": "This zip is too large. Load the JSON files of the export.",
};

// The words of a problem for an export and for a built bundle (slice 11 Task 15). A built bundle has no scheme to export
// again. The person builds it again from the source file.
type Origin = { again: string; newVersion: string; made: string; one: string };
const EXPORTED: Origin = { again: "Export the scheme again.", newVersion: "Export the scheme again with this version of Assist.", made: "the export", one: "one export" };
const BUILT: Origin = { again: "Build the bundle again from the source file.", newVersion: "Build the bundle again from the source file with this version of Assist.", made: "the build", one: "one build" };

function unitText(unit: UnitKey): string {
  const [one] = UNIT_TEXT[unit.kind];
  const part = unit.part === undefined ? "" : `, part ${unit.part + 1}${unit.parts === undefined ? "" : ` of ${unit.parts}`}`;
  return `${one.charAt(0).toUpperCase()}${one.slice(1)} ${String(unit.sourceId)}${part}`;
}

function lookupText({ sourceId, name }: { sourceId: SourceId; name: string | undefined }): string {
  return name === undefined || name === "" ? `Lookup ${String(sourceId)}` : `Lookup ${name} (source id ${String(sourceId)})`;
}

function versionText(format: ImportChecked["format"], { again, newVersion }: Origin): string {
  if (!format || format.name !== BUNDLE_FORMAT.name) {
    return `The manifest does not name the format of an Assist bundle. This Assist reads ${BUNDLE_FORMAT.name}, version ${BUNDLE_FORMAT.version}. ${again}`;
  }
  const stated = typeof format.version === "number" || typeof format.version === "string" ? String(format.version) : "none";
  return `The manifest says format version ${stated}. This Assist reads version ${BUNDLE_FORMAT.version}. ${newVersion}`;
}

// One problem as the panel shows it: a title, the file it names, and what to do.
export type ProblemView = { title: string; file?: string; detail: string };

export function problemView(problem: BundleProblem, checked: Pick<ImportChecked, "files" | "check" | "format">): ProblemView {
  const { manifest } = checked.check;
  const from = manifest?.origin || saysBuilt(checked.files) ? BUILT : EXPORTED;
  const { again, made, one } = from;
  switch (problem.kind) {
    case "missing-file": {
      if (problem.file === MANIFEST_FILE) {
        return { title: "A file is missing", file: problem.file, detail: `Load ${MANIFEST_FILE} with the batch files. Assist checks every file against it.` };
      }
      // Each split lookup that has a part in the missing batch.
      const split = manifest ? splitLookups(manifest).filter((group) => group.batches.includes(problem.file)) : [];
      if (split.length > 0) {
        const groups = split.map((group) => `${lookupText(group)} is in ${group.parts} parts, in ${group.batches.join(", ")}.`);
        return {
          title: "A split lookup is not complete",
          file: problem.file,
          detail: `${groups.join(" ")} ${problem.file} is not loaded. All parts of a split lookup must load in the same import.`,
        };
      }
      return { title: "A file is missing", file: problem.file, detail: "The manifest lists this batch and it was not loaded. Load it with the others." };
    }
    case "changed-hash":
      return {
        title: "A file has changed",
        file: problem.file,
        detail: `Its hash is not the hash in the manifest. The file is not the file that ${made} made. Download the bundle again.`,
      };
    case "size-mismatch":
      return {
        title: "A file has a different size",
        file: problem.file,
        detail: `Its size is not the size in the manifest. The manifest is not the manifest that ${made} made. Download the bundle again.`,
      };
    case "unknown-format":
      return { title: "Unknown format version", file: MANIFEST_FILE, detail: versionText(checked.format, from) };
    case "malformed-manifest":
      return { title: "Assist cannot read the manifest", file: MANIFEST_FILE, detail: `The file is not a manifest that this Assist can read. ${again}` };
    case "duplicate-file":
      return { title: "The manifest lists a file two times", file: problem.file, detail: `The manifest lists this file name more than one time. ${again}` };
    case "malformed-batch":
      return { title: "Assist cannot read a batch file", file: problem.file, detail: `The file is not a batch file of this bundle format. ${again}` };
    case "other-bundle":
      return { title: "A file is from another bundle", file: problem.file, detail: `Its bundle id is not the id in the manifest. Load the files of ${one} only.` };
    case "unknown-dependency":
      return { title: "A batch needs an unknown file", file: problem.file, detail: `It depends on ${problem.dependsOn}, which the manifest does not list. ${again}` };
    case "dependency-order":
      return { title: "The batch order is not correct", file: problem.file, detail: `It depends on ${problem.dependsOn}, which is not an earlier batch. ${again}` };
    case "unit-without-batch":
      return { title: "A unit has no batch", detail: `The manifest lists ${unitText(problem.unit)}, and no loaded batch file holds it. ${again}` };
    case "unit-in-two-batches":
      return { title: "A unit is in two batches", detail: `${unitText(problem.unit)} is in ${problem.batches.join(", ")}. ${again}` };
    case "unlisted-unit":
      return { title: "A batch holds a unit that the manifest does not list", file: problem.file, detail: `${unitText(problem.unit)}. ${again}` };
    case "slot-mismatch":
      return {
        title: "An id in a record does not match its slot",
        file: problem.file,
        detail: `${unitText(problem.unit)}, at ${problem.path}. Import cannot replace the id safely. ${again}`,
      };
    case "slot-overlap":
      return { title: "Two id slots overlap", file: problem.file, detail: `${unitText(problem.unit)}, at ${problem.path}. ${again}` };
    case "unit-parts":
      return {
        title: "The parts of a unit do not match",
        detail: `${unitText(problem.unit)}. The parts must be 0 to n - 1, each one time, with one part count. ${again}`,
      };
    case "batch-mismatch":
      return { title: "A batch does not match the manifest", file: problem.file, detail: `Its unit count or its kinds are not those of the manifest. ${again}` };
    case "earlier-batch-missing": {
      const single = problem.missing.length === 1;
      return {
        title: "An earlier batch is missing",
        file: problem.file,
        detail: `${problem.file} needs ${and(problem.missing)}. ${single ? "It is" : "They are"} not loaded, and the import map in this browser does not record ${single ? "it" : "them"} as done. Load the missing batch files with it, or load the import map file of the earlier run.`,
      };
    }
  }
}

const BUILT_FILE_KIND_TEXT: Readonly<Record<BuiltFileKind, string>> = { acturis: "Acturis workbook", specification: "Specification" };

// Where the bundle comes from, inside a sentence: the source environment, or the file of a built bundle.
function fromText({ source, origin }: Manifest): string {
  return origin ? `, built from ${origin.file}` : `, from ${source.environment}`;
}

// The line in the conversation after a check. It holds counts, the file count, environment names, and the file name of a
// built bundle only.
export function importReply(checked: ImportChecked, environment: EnvironmentName): string {
  const { problems, manifest } = checked.check;
  if (problems.length > 0 || !manifest) {
    return `I cannot use these files. ${plural(problems.length, "problem is", "problems are")} listed. Each problem says what to do. I have not read or written anything on ${environment}.`;
  }
  const loaded = manifest.batches.filter(({ file }) => checked.files.has(file)).length;
  const next = `Every id in it is a source id. Press Map to ${environment} to map each reference to ${environment}.`;
  if (loaded === manifest.batches.length) {
    return `The bundle is whole: ${plural(manifest.batches.length, "batch file", "batch files")}, ${plural(manifest.units.length, "unit", "units")}${fromText(manifest)}. ${next}`;
  }
  // Review R1 of Task 12: a subset is not whole. The line names each batch file that is neither loaded nor done.
  const notLoaded = checked.notLoaded ?? [];
  const rest = notLoaded.length > 0 ? `${and(notLoaded)} ${notLoaded.length === 1 ? "is" : "are"} not loaded and not done in the import map.` : IMPORT_TEXT.restDone;
  return `The loaded batch files passed every check: ${loaded} of ${plural(manifest.batches.length, "batch file", "batch files")}${fromText(manifest)}. ${rest} ${next}`;
}

// The line in the conversation after the mapping review. It holds counts and environment names only.
export function mappingReply(review: Review, environment: EnvironmentName): string {
  const { counts, mappings } = review;
  const groups = mappings.some(({ idKind }) => idKind === "risk-group") ? ` ${IMPORT_TEXT.riskGroupCounts}` : "";
  return `I mapped ${plural(mappings.length, "mapping", "mappings")} to ${environment} by name. On this first mapping, ${plural(counts.matched, "matches", "match")}. ${plural(counts.choice, "needs", "need")} your choice, ${plural(counts.create, "is", "are")} to create, ${plural(counts.unresolved, "is", "are")} not resolved, and ${plural(counts.broken, "is", "are")} broken on the source too. Your choices change these counts, and the mapping review shows the current counts.${groups} I wrote nothing.`;
}

// The loaded bundle as a source in Context. It holds the bundle id, where the bundle comes from, and counts only.
export function importSource(checked: ImportChecked, environment: EnvironmentName): Source {
  const { manifest } = checked.check;
  return {
    id: "bundle",
    // The tag of the row is the target environment. The name gives the environment of the export, or the built file.
    name: !manifest ? "Bundle files" : manifest.origin ? `Bundle ${manifest.bundleId}, built from ${manifest.origin.file}` : `Bundle ${manifest.bundleId} from ${manifest.source.environment}`,
    environment,
    path: "loaded files",
    readAt: checked.readAt,
    size: manifest ? { "batch files": manifest.batches.length, units: manifest.units.length } : { files: checked.files.size },
    note: IMPORT_TEXT.noStorage,
  };
}

function itemsText(label: string, items: readonly CutItem[], note = ""): string {
  if (items.length === 0) return `${label}: all.`;
  return `${label}: ${items.map(({ name }) => name).join(", ")}.${note}`;
}

function cutText({ cut }: Manifest): string {
  return [
    `Kinds: ${cut.kinds.map((kind) => KIND_TEXT[kind]).join(", ")}.`,
    itemsText("Risk groups", cut.riskGroups, ` ${IMPORT_TEXT.mainAlways}`),
    itemsText("Insurers", cut.insurers),
  ].join(" ");
}

function countsText({ units }: Manifest): string {
  const { counts } = countUnits(units);
  const kinds = [...counts].map(([kind, count]) => plural(count, ...UNIT_TEXT[kind]));
  return `${kinds.join(", ")}. ${plural(units.length, "unit", "units")} in all.`;
}

function splitText(group: SplitLookup): string {
  return `${lookupText(group)} is in ${group.parts} parts: ${group.batches.join(", ")}. They must load in the same import.`;
}

function timeText(readAt: string): string {
  const date = new Date(readAt);
  if (Number.isNaN(date.getTime())) return readAt;
  return date.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

// The load of an import map file (Task 12), with the result of the last load.
function MapFileLoad({ onLoad, note }: { onLoad: (file: File) => void; note: { ok: boolean; text: string } | undefined }) {
  const titleId = useId();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {IMPORT_TEXT.mapTitle}
      </h2>
      <p className="compare__note">{IMPORT_TEXT.mapLead}</p>
      <div className="export-row">
        <button type="button" className="small-button" onClick={() => input.current?.click()}>
          {IMPORT_TEXT.mapLoad}
        </button>
      </div>
      <label htmlFor={inputId} className="visually-hidden">
        Import map file
      </label>
      <input
        id={inputId}
        name="import-map-file"
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onLoad(file);
          event.target.value = "";
        }}
      />
      {note &&
        (note.ok ? (
          <p className="compare__note">{note.text}</p>
        ) : (
          <p className="error" role="alert">
            {note.text}
          </p>
        ))}
    </section>
  );
}

// choices: the person's choices of the review (slice 10 Task 6). In existing mode the panel reviews the mappings again
// with them and the risk groups of the target scheme.
type MapProps = {
  mapping: MappingRead;
  review: Review | undefined;
  choices: ReadonlyMap<string, MappingChoice>;
  onMap: () => void;
  onChoose: (key: string, choice: MappingChoice | undefined) => void;
  // Slice 2a Task 13: the edits that browser storage kept for this bundle, and the keep of each new edit.
  keptEdits?: ImportEdits;
  onEdits?: (edits: ImportEdits) => void;
  // The units of the kept edits that the person left out in an earlier session (useMapping.ts).
  earlierLeftOut?: readonly string[];
};

// Slice 10 Task 3: the role check at load. `count` is the number of scheme settings that need the person's choice.
type SettingsChoice = { count: number; chosen: boolean; onChoose: (chosen: boolean) => void };

// The rows that say where the bundle comes from. A built bundle has no source environment, source scheme, or
// question-set version (slice 11 Task 9).
function fromFacts({ source, origin }: Manifest): [string, string, boolean][] {
  if (origin) {
    return [
      ["Origin", `Built from ${origin.file}`, false],
      ["File kind", BUILT_FILE_KIND_TEXT[origin.fileKind], false],
      ["Reference bundle", origin.reference?.bundleId ?? "None", origin.reference !== undefined],
      ["Built", timeText(origin.builtAt), false],
    ];
  }
  return [
    ["Source environment", source.environment, false],
    ["Source scheme", `${source.schemeName}, source id ${String(source.schemeId)}`, false],
    ["Question-set version", source.questionSetVersion === "saved" ? "Saved" : "Published", false],
    ["Exported", timeText(source.readAt), false],
  ];
}

type Subset = { all: boolean; notLoaded: readonly string[]; chosen: boolean; onChoose: (chosen: boolean) => void };

function BundleSummary({
  manifest,
  environment,
  onMap,
  reading,
  subset,
  settings,
}: {
  manifest: Manifest;
  environment: EnvironmentName;
  onMap: () => void;
  reading: boolean;
  subset: Subset;
  settings?: SettingsChoice;
}) {
  const chooseId = useId();
  const settingsId = useId();
  const titleId = useId();
  const nextNoteId = useId();
  const split = splitLookups(manifest);
  const facts: [string, string, boolean][] = [
    ["Bundle id", manifest.bundleId, true],
    ...fromFacts(manifest),
    ["Format version", String(manifest.format.version), true],
  ];
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        Bundle of {sourceSchemeName(manifest)}
      </h2>
      {subset.all ? (
        <p className="banner banner--all-done">{IMPORT_TEXT.whole}</p>
      ) : (
        <p className="banner">{`${IMPORT_TEXT.subset} ${subset.notLoaded.length > 0 ? IMPORT_TEXT.notLoaded(subset.notLoaded) : IMPORT_TEXT.restDone}`}</p>
      )}
      {subset.notLoaded.length > 0 && (
        <div className="export-row">
          <input id={chooseId} name="import-only-loaded" type="checkbox" checked={subset.chosen} onChange={(event) => subset.onChoose(event.target.checked)} />
          <label htmlFor={chooseId}>{IMPORT_TEXT.onlyLoaded}</label>
          <span className="compare__note">{IMPORT_TEXT.onlyLoadedNote}</span>
        </div>
      )}
      <p className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.names}</p>
      <h3 className="export-card__label">{IMPORT_TEXT.fromManifest}</h3>
      <dl className="import-facts">
        {facts.map(([term, value, mono]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd className={mono ? "mono" : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="export-card__label">{IMPORT_TEXT.cut}</h3>
      <p className="compare__note">{cutText(manifest)}</p>
      <h3 className="export-card__label">{IMPORT_TEXT.counts}</h3>
      <p className="compare__note">{countsText(manifest)}</p>
      <h3 className="export-card__label">{IMPORT_TEXT.batches}</h3>
      <div className="export-table">
        <table aria-label={IMPORT_TEXT.batches}>
          <thead>
            <tr>
              <th scope="col">{EXPORT_PANEL_TEXT.batchFile}</th>
              <th scope="col" className="export-table__number">
                {EXPORT_PANEL_TEXT.batchUnits}
              </th>
              <th scope="col" className="export-table__number">
                {EXPORT_PANEL_TEXT.batchSize}
              </th>
              <th scope="col">{EXPORT_PANEL_TEXT.batchDepends}</th>
            </tr>
          </thead>
          <tbody>
            {manifest.batches.map((batch) => (
              <tr key={batch.file}>
                <td className="mono">{batch.file}</td>
                <td className="export-table__number mono">{batch.unitCount}</td>
                <td className="export-table__number mono">{sizeText(batch.bytes)}</td>
                <td className="mono">{batch.dependsOn.length === 0 ? "-" : batch.dependsOn.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {split.length === 0 ? (
        <p className="compare__note">{IMPORT_TEXT.noSplit}</p>
      ) : (
        split.map((group) => (
          <p key={String(group.sourceId)} className="compare__note">
            {splitText(group)}
          </p>
        ))
      )}
      {settings && settings.count > 0 && (
        <>
          <p className="export-panel__flag export-panel__flag--warning">{SETTINGS_ACCESS_TEXT.load(settings.count)}</p>
          <div className="export-row">
            <input id={settingsId} name="import-without-settings" type="checkbox" checked={settings.chosen} onChange={(event) => settings.onChoose(event.target.checked)} />
            <label htmlFor={settingsId}>{SETTINGS_ACCESS_TEXT.choose}</label>
          </div>
          <p className="compare__note">{settings.chosen ? SETTINGS_ACCESS_TEXT.chosen(settings.count) : SETTINGS_ACCESS_TEXT.stop}</p>
        </>
      )}
      <div className="export-row">
        <button type="button" className="primary-button" disabled={reading} aria-describedby={nextNoteId} onClick={onMap}>
          Map to {environment}
        </button>
      </div>
      <p id={nextNoteId} className="compare__note">
        {`Assist reads the insurers and the lookups of ${environment}, maps each reference by name, and writes nothing.`}
      </p>
    </section>
  );
}

function ProblemList({ checked }: { checked: ImportChecked }) {
  const titleId = useId();
  const { problems } = checked.check;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {IMPORT_TEXT.refusedTitle}
      </h2>
      <p className="compare__note">
        {`Assist checked ${plural(checked.files.size, "file", "files")} against the manifest and found ${plural(problems.length, "problem", "problems")}. Each one blocks the mapping review. Assist did not read or write anything on the target.`}
      </p>
      <ProblemRows checked={checked} tag={IMPORT_TEXT.blocks} />
    </section>
  );
}

// The problems of a bundle. The reference step of a build shows them too (slice 11 Task 15).
export function ProblemRows({ checked, tag }: { checked: Pick<ImportChecked, "files" | "check" | "format">; tag?: string }) {
  return (
    <ul className="import-problems">
      {checked.check.problems.map((problem, index) => {
        const view = problemView(problem, checked);
        return (
          <li key={index} className="import-problem" aria-label={view.title}>
            <div className="import-problem__head">
              {tag !== undefined && <span className="import-problem__tag">{tag}</span>}
              <span className="import-problem__title">{view.title}</span>
              {view.file && <span className="mono import-problem__file">{view.file}</span>}
            </div>
            <p className="import-problem__detail">{view.detail}</p>
          </li>
        );
      })}
    </ul>
  );
}

// The line in the conversation after "Build the proposal". It holds counts and environment names only.
export function proposalReply(plan: ImportPlan, environment: EnvironmentName): string {
  const included = plan.steps.filter(({ included: on }) => on).length;
  const base = `I built the import proposal: ${plural(plan.steps.length, "step", "steps")}, ${included} included, on ${environment}.`;
  if (plan.ready && plan.later?.existing) {
    return `${base} Every id that a kept unit needs has a mapping. Your Confirm adds the loaded batches to the existing scheme ${plan.later.schemeId}. ${existingSetText(plan.steps)} I wrote nothing.`;
  }
  if (plan.ready && plan.later) {
    return `${base} Every id that a kept unit needs has a mapping or an entry in the import map. Your Confirm adds the loaded batches to scheme ${plan.later.schemeId}, which an earlier run created. I wrote nothing.`;
  }
  if (plan.ready) return `${base} Every id that a kept unit needs has a mapping. Your Confirm writes ${writeKindsText(plan.steps)}. I wrote nothing.`;
  const reasons: string[] = [];
  if (plan.blocked.length > 0) reasons.push(`${plural(plan.blocked.length, "unit is", "units are")} blocked by a mapping that is not resolved. Resolve it, or leave out those units.`);
  for (const check of plan.checks) {
    if (check.level === "fail" && check.state === "failed" && check.id !== "import:mappings") reasons.push(`${check.title}: ${check.findings.map(({ message }) => message).join(" ")}`);
  }
  for (const issue of plan.issues) if (issue.blocking) reasons.push(issue.reason);
  return `${base} Confirm is blocked. ${reasons.join(" ")} I wrote nothing.`;
}

export type ImportPanelProps = {
  environment: EnvironmentName;
  // readOnly of the session. The proposal is then blocked.
  readOnly: boolean;
  state: ImportState;
  onLoad: (files: File[]) => void;
  // The account of the session, for the destination of each step.
  accountId?: number | string;
  // Called once each time the person presses "Build the proposal".
  onBuilt?: (plan: ImportPlan) => void;
  // True when the user is an AdmSuperUser, who can read back the scheme settings (Task 10a). Without it, a bundle with
  // settings blocks Confirm unless the person leaves out the scheme step.
  settingsReadable?: boolean;
  // The run of the proposal (Task 10). Without it, Confirm stays off.
  runner?: Pick<ImportRunner, "state" | "map" | "saved" | "missing" | "mapFile" | "later" | "show" | "readLater" | "start" | "recreate" | "download" | "downloadResult" | "forget"> &
    Partial<Pick<ImportRunner, "ratingFiles" | "downloadRatingFiles">>;
  // Load the import map file of an earlier session (Task 12).
  onLoadMap?: (file: File) => void;
  // The choice and the read of an existing target scheme (slice 10 Task 4). Without it, the import creates a new scheme.
  target?: Pick<TargetChooser, "search" | "read" | "find" | "readScheme"> & Partial<Pick<TargetChooser, "ruleReads" | "readRules">>;
  // Slice 2a Task 18: close the import. The caller drops the bundle, the review, and the kept choices, and writes nothing.
  onClose?: () => void;
  // True while a run or another write is going. Close is then off.
  closeOff?: boolean;
} & MapProps;

const NONE_EARLIER: readonly string[] = [];

export function ImportPanel({
  environment,
  readOnly,
  state,
  onLoad,
  mapping,
  review: given,
  choices,
  onMap,
  onChoose,
  accountId = "",
  onBuilt,
  runner,
  settingsReadable = false,
  onLoadMap,
  target,
  keptEdits,
  onEdits,
  earlierLeftOut = NONE_EARLIER,
  onClose,
  closeOff = false,
}: ImportPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [over, setOver] = useState(false);
  // The import proposal: shown after "Build the proposal", with the edits of the person. A new map drops both, and takes
  // the kept edits of the bundle (slice 2a Task 13). Each edit goes to onEdits, so that browser storage keeps it.
  const [built, setBuilt] = useState(false);
  const [edits, setEditsState] = useState<ImportEdits>(keptEdits ?? NO_EDITS);
  const kept = useRef(keptEdits);
  kept.current = keptEdits;
  const editsOut = useRef(onEdits);
  editsOut.current = onEdits;
  const setEdits = useCallback((next: ImportEdits) => {
    setEditsState(next);
    editsOut.current?.(next);
  }, []);
  // The import map when the person built the proposal (Task 12). The plan keeps it, so that the saves of a run do not
  // change the steps that the run shows.
  const [planMap, setPlanMap] = useState<ImportMap | undefined>(undefined);
  // Review R1: the person's choice to import only the loaded batches. A new load drops it.
  const [onlyLoaded, setOnlyLoaded] = useState(false);
  // The person pressed Start a new import map after the scheme of the map was not on the target. Confirm forgets it.
  const [forgetting, setForgetting] = useState(false);
  const mapped = mapping.status === "ready" ? mapping.mappings : undefined;
  useEffect(() => {
    setBuilt(false);
    setEditsState(kept.current ?? NO_EDITS);
    setPlanMap(undefined);
  }, [mapped]);
  useEffect(() => setOnlyLoaded(false), [state]);
  // Slice 10 Task 3: the person's choice to create the scheme without its settings. A new load drops it.
  const [withoutSettings, setWithoutSettings] = useState(false);
  useEffect(() => setWithoutSettings(false), [state]);
  // Slice 10 Task 4: "A new scheme" or "An existing scheme". A new load starts with a new scheme.
  const [targetMode, setTargetMode] = useState<TargetMode>("new");
  useEffect(() => setTargetMode("new"), [state]);
  // Review O2: a load of an import map file drops the built proposal, so that the person builds it again with the map.
  const mapFile = runner?.mapFile;
  useEffect(() => {
    setBuilt(false);
    setPlanMap(undefined);
  }, [mapFile]);

  // Slice 2a Task 18: the person pressed Close after choices or edits. The panel asks first. A new load drops the question.
  const [closing, setClosing] = useState(false);
  useEffect(() => setClosing(false), [state]);
  const cancelClose = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeLeadId = useId();
  useEffect(() => {
    if (closing) cancelClose.current?.focus();
  }, [closing]);
  // Review O2: a run that starts closes the question. The person presses Close again after the run.
  const runStarted = closeOff || runner?.state.status === "running";
  useEffect(() => {
    if (runStarted) setClosing(false);
  }, [runStarted]);
  const sectionBase = useId();
  const sectionId = (key: SectionKey) => `${sectionBase}${key}`;
  const mapTitleId = useId();
  const closeNoteId = useId();

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    focusTitle(heading.current);
  }, []);

  function take(files: FileList | null) {
    if (state.status === "checking") return;
    onLoad(files ? Array.from(files) : []);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer?.files ?? null);
  }

  const checked = state.status === "checked" ? state : undefined;
  const notLoaded = checked?.notLoaded ?? [];
  const whole = checked && checked.check.problems.length === 0 ? checked.check.manifest : undefined;
  const files = checked?.files;
  const records = useMemo(() => (files && whole ? bundleRecords(files, whole) : []), [files, whole]);
  const targetInsurers = mapping.status === "ready" ? mapping.target.insurers : undefined;
  // Slice 10 Task 4: the import map of the bundle can name an existing target. The choice is then fixed to it, so that a
  // later batch adds to the same scheme, and Assist reads that scheme.
  const fixedId = whole && runner?.map ? existingTargetOf(whole, runner.map)?.targetId : undefined;
  const existingMode = target !== undefined && (fixedId !== undefined || targetMode === "existing");
  const targetRead = target?.read;
  const readScheme = target?.readScheme;
  useEffect(() => {
    if (fixedId !== undefined && readScheme && targetRead?.schemeId !== fixedId) void readScheme(fixedId);
  }, [fixedId, readScheme, targetRead?.schemeId]);
  const targetScheme = existingMode && targetRead?.status === "ready" && (fixedId === undefined || targetRead.schemeId === fixedId) ? targetRead.target : undefined;
  const buildOff = buildOffReason({ notLoaded, onlyLoaded, existingMode, targetReady: targetScheme !== undefined, targetReading: targetRead?.status === "reading" });
  // Slice 10 Task 7: the target rules that Assist read by id for the rule match.
  const ruleReads = targetScheme && target?.ruleReads?.schemeId === targetScheme.schemeId ? target.ruleReads : undefined;
  const readRules = target?.readRules;
  // Slice 10 Task 6: in existing mode each risk group maps by exact name to a risk group of the target scheme, or to
  // the person's pick (risk-group-map.ts).
  const riskReview = useMemo(
    () =>
      given && whole && targetScheme && mapping.status === "ready"
        ? reviewMappings(mapping.mappings, choices, { ...mapping.target, riskGroups: riskGroupItems(targetScheme), mappedRiskGroups: mappedRiskGroups(runner?.map, whole.bundleId, environment) })
        : given,
    [given, whole, choices, targetScheme, mapping, runner?.map, environment],
  );
  // Slice 10 Task 9: in existing mode a held endorsement maps to the target endorsement of the same identifier and
  // insurer. The mapping review shows it with the title from the target read. The plan makes the same match with the
  // same import map: the map of the build, else the map in this browser, which becomes the map of the build.
  const matchMap = planMap ?? runner?.map;
  const matchedReview = useMemo(
    () => (riskReview && targetScheme && whole ? withEndorsementMatches(riskReview, records, targetScheme, importMapTarget(matchMap, whole.bundleId, environment)) : riskReview),
    [riskReview, records, targetScheme, whole, matchMap, environment],
  );
  // Slice 10 Task 11: a template in place of a template id that the bundle does not hold. For a new scheme, a held
  // template of the bundle. In existing mode, a template of the target scheme, once Assist has read it.
  // Each template of the target scheme shows its insurer, from the insurers that Assist read from the target.
  const pickTemplates = existingMode ? targetScheme?.templates : undefined;
  const pickInsurers = mapping.status === "ready" ? mapping.target.insurers : undefined;
  const pickMode = useMemo<TemplatePickMode | undefined>(
    () => (!existingMode ? { kind: "new" } : pickTemplates ? { kind: "existing", templates: pickTemplates, ...(pickInsurers ? { insurers: pickInsurers } : {}) } : undefined),
    [existingMode, pickTemplates, pickInsurers],
  );
  // The picks apply to the final review: after the risk groups (Task 6) and the endorsement matches (Task 9).
  const review = useMemo(() => matchedReview && withTemplatePicks(matchedReview, pickMode), [matchedReview, pickMode]);
  const templateItems = useMemo(() => (review ? templatePickItems(review.mappings, pickMode) : []), [review, pickMode]);
  // A template id that the import map of this bundle already holds shows that target in place of the picker.
  const pickMap = whole && runner?.map && runner.map.bundleId === whole.bundleId && runner.map.environment === environment ? runner.map : undefined;
  const mappedTemplates = useMemo(() => (review ? mappedTemplateIds(pickMap, review.mappings) : new Map<string, number>()), [review, pickMap]);
  const importMapKeys = useMemo(() => new Set(pickMap?.entries.map(({ key }) => key)), [pickMap]);
  // In existing mode the mapping review offers only the insurers of the target scheme for an insurer (Part A).
  const reviewInsurers = mapping.status === "ready" ? (targetScheme ? mapping.target.insurers.filter(({ id }) => targetScheme.insurers.includes(id)) : mapping.target.insurers) : [];
  // Review R3: a later batch keeps the insurers of the scheme of the map, which the runner reads from the target. In
  // existing mode the target read gives them.
  const laterEntry = whole && planMap ? laterScheme(whole, planMap) : undefined;
  const laterId = laterEntry && !isExistingTarget(laterEntry) ? laterEntry.targetId : undefined;
  const laterRead = runner?.later;
  const schemeInsurers = laterRead?.status === "ready" && laterRead.schemeId === laterId ? laterRead.insurers : undefined;
  const readLater = runner?.readLater;
  // Slice 10 Task 3: the role claim decides this message only. A later batch runs no scheme step, so it needs no choice.
  const settingsCount = whole ? settingsChoiceNeeded({ manifest: whole, settingsReadable, existing: existingMode, later: laterScheme(whole, runner?.map) !== undefined }) : 0;
  // The choice counts only while the message shows. An import map that makes the load a later batch drops it (review).
  const settingsChosen = withoutSettings && settingsCount > 0;
  useEffect(() => {
    if (built && laterId !== undefined && readLater) void readLater(laterId);
  }, [built, laterId, readLater]);
  // In existing mode the plan waits for the read of the target scheme.
  const planFor = (next: ImportEdits, map: ImportMap | undefined): ImportPlan | undefined =>
    whole && review && targetInsurers && (!existingMode || targetScheme)
      ? buildImportPlan({
          manifest: whole,
          records,
          review,
          environment,
          targetInsurers,
          edits: { ...(targetScheme ? questionNamesFit(next, targetScheme.schemeId) : next), onlyLoaded, withoutSettings: settingsChosen },
          earlierLeftOut,
          settingsReadable,
          ...(map ? { map } : {}),
          ...(schemeInsurers ? { schemeInsurers } : {}),
          ...(targetScheme ? { targetScheme } : {}),
          ...(ruleReads ? { ruleReads: ruleReads.read } : {}),
        })
      : undefined;
  const plan = useMemo(
    () => (built ? planFor(edits, planMap) : undefined),
    [built, edits, earlierLeftOut, whole, records, review, environment, targetInsurers, settingsReadable, planMap, onlyLoaded, settingsChosen, schemeInsurers, existingMode, targetScheme, ruleReads],
  );
  // The units that are still left out from an earlier session. With a proposal, only the units that it leaves out because
  // of that choice. A unit that it does not list, such as one of a batch that is not loaded, stays left out. A page that
  // the import never adds to an existing scheme does not count, because the button cannot bring it back.
  const earlierKeys = earlierLeftOut.filter((key) => edits.leftOutUnits.includes(key) && (!plan || plan.leftOut.some((unit) => unit.key === key && unit.by === "you")));
  const earlier: EarlierLeftOutProps | undefined =
    earlierKeys.length > 0
      ? {
          count: earlierKeys.length,
          disabled: runner?.state.status === "running",
          onPutBack: () => setEdits({ ...edits, leftOutUnits: edits.leftOutUnits.filter((key) => !earlierKeys.includes(key)) }),
        }
      : undefined;
  // Slice 10 Task 7: read by id each target rule that the rule match names, before the proposal is ready (R9).
  const unverified = plan?.ruleMatch?.unverified;
  const unverifiedKey = unverified?.join(",") ?? "";
  const targetSchemeId = targetScheme?.schemeId;
  // Slice 2a Task 13, review N1: kept question names of another target scheme go, also from browser storage.
  useEffect(() => {
    if (targetSchemeId === undefined) return;
    const fitted = questionNamesFit(edits, targetSchemeId);
    if (fitted !== edits) setEdits(fitted);
  }, [targetSchemeId, edits, setEdits]);
  useEffect(() => {
    if (unverified && unverified.length > 0 && readRules && targetSchemeId !== undefined) void readRules(targetSchemeId, unverified);
    // unverifiedKey stands for the list, so that a new plan with the same ids does not read again.
  }, [unverifiedKey, readRules, targetSchemeId]);
  const proposal = useMemo(() => (plan && whole ? importProposal(plan, { manifest: whole, accountId, sources: [], notRead: [] }) : undefined), [plan, whole, accountId]);
  const issues = useMemo(() => (proposal ? validateProposal(proposal, { readOnly }) : []), [proposal, readOnly]);
  // The import map of an earlier run of this bundle on this environment, so that the proposal can say so.
  const show = runner?.show;
  const bundleId = whole?.bundleId;
  useEffect(() => {
    if (show && bundleId) show(bundleId, environment);
  }, [show, bundleId, environment]);
  const refused = state.status === "refused";
  // The loop strip of E08 and E09. Load ends with the check. Act and Apply wait for the mapping review (Task 7).
  const loadStatus =
    state.status === "checking"
      ? "checking the files"
      : checked
        ? whole
          ? "bundle loaded"
          : plural(checked.check.problems.length, "problem in the bundle", "problems in the bundle")
        : "no bundle loaded";
  const reviewed = whole && mapping.status === "ready" && review ? review : undefined;
  const ready = plan !== undefined && plan.ready && issues.length === 0;
  const actStatus = plan
    ? `${plural(plan.steps.length, "step", "steps")} drafted`
    : reviewed
      ? blockedText(reviewed)
      : mapping.status === "reading"
        ? "reading the target"
        : "not started";
  const stages: Stage[] = [
    { name: "Load", status: loadStatus, done: whole !== undefined, current: !whole },
    { name: "Act", status: actStatus, done: plan !== undefined, current: whole !== undefined && plan === undefined, state: reviewed && reviewed.counts.unresolved + reviewed.counts.choice > 0 ? "blocked" : undefined },
    {
      name: "Apply",
      status:
        runner?.state.status === "running"
          ? "running"
          : runner?.state.status === "finished"
            ? "run finished"
            : plan
              ? ready
                ? runner
                  ? "ready"
                  : "ready, Confirm writes nothing yet"
                : "blocked"
              : "nothing to apply",
      done: runner?.state.status === "finished",
      current: plan !== undefined,
      state: runner?.state.status === "running" ? "busy" : plan && !ready ? "blocked" : undefined,
    },
  ];
  // The parts that show, in the order of the page. The section list links to each one.
  const shows: Record<SectionKey, boolean> = {
    bundle: Boolean(whole && checked),
    target: Boolean(whole && checked && target),
    review: Boolean(whole && reviewed && mapping.status === "ready"),
    ruleMatch: Boolean(plan?.ruleMatch),
    questions: Boolean(plan?.questions && targetScheme),
    pages: Boolean(plan?.addedPages && plan.addedPages.clashes.length > 0 && targetScheme),
    proposal: Boolean(plan && targetInsurers),
    problems: Boolean(checked && !whole),
    map: true,
    mapFile: Boolean(checked?.check.manifest && onLoadMap),
    drop: true,
  };
  const sections = (Object.keys(SECTION_TEXT) as SectionKey[]).filter((key) => shows[key]);
  // Close: the person's choices and edits of this import. With none, Close needs no question.
  // A run that finished or stopped has a summary and a result download, which Close drops too (review O1).
  const runShown = runner !== undefined && runner.state.status !== "idle";
  const madeChoices =
    runShown || choices.size > 0 || JSON.stringify(edits) !== JSON.stringify(NO_EDITS) || onlyLoaded || withoutSettings || (targetMode === "existing" && fixedId === undefined);
  const runGoing = closeOff || runner?.state.status === "running";
  const closeShown = onClose !== undefined && (state.status === "checked" || state.status === "refused");
  const close = () => {
    if (runGoing) return;
    setClosing(false);
    onClose?.();
    focusTitle(heading.current);
  };
  // Review R1: only the import map of the loaded bundle on this environment shows. The map of an earlier bundle stays
  // in the runner until the next run or close, and its Start a new import map must not show under another bundle.
  const shownMap = whole && runner?.map && runner.map.bundleId === whole.bundleId && runner.map.environment === environment && runner.map.entries.length > 0 ? runner.map : undefined;
  // The scheme that the import map names is not on the target. The message offers Start a new import map, so the map
  // section does not offer it again.
  const schemeGone =
    (built && laterRead?.status === "failed" && laterRead.schemeId === laterId && laterRead.gone) ||
    (fixedId !== undefined && targetRead?.status === "failed" && targetRead.schemeId === fixedId && targetRead.gone);
  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over", refused && "submission-drop__zone--refused"].filter(Boolean).join(" ");

  return (
    <article className="proposal compare export-panel">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {IMPORT_TEXT.title}
        </h1>
        <LoopStrip stages={stages} />
        {closeShown && (
          <div className="export-row">
            <button
              ref={closeButton}
              type="button"
              className="small-button"
              disabled={runGoing}
              {...(runGoing ? { "aria-describedby": closeNoteId } : {})}
              onClick={() => {
                if (runGoing) return;
                if (madeChoices) setClosing(true);
                else close();
              }}
            >
              {IMPORT_TEXT.close}
            </button>
            {runGoing && (
              <span id={closeNoteId} className="compare__note">
                {IMPORT_TEXT.closeOff}
              </span>
            )}
          </div>
        )}
        {closeShown && closing && (
          <div role="group" aria-label={IMPORT_TEXT.closeAsk} aria-describedby={closeLeadId} className="import-close">
            <p id={closeLeadId} className="compare__note">
              {runShown ? `${IMPORT_TEXT.closeLead} ${IMPORT_TEXT.closeRun}` : IMPORT_TEXT.closeLead}
            </p>
            <div className="export-row">
              <button type="button" className="small-button" disabled={runGoing} onClick={close}>
                {IMPORT_TEXT.closeConfirm}
              </button>
              <button
                ref={cancelClose}
                type="button"
                className="small-button"
                onClick={() => {
                  setClosing(false);
                  // Review R2: the question goes, so the focus goes back to Close.
                  closeButton.current?.focus();
                }}
              >
                {IMPORT_TEXT.cancel}
              </button>
            </div>
          </div>
        )}
      </PanelHeader>
      <nav aria-label={IMPORT_TEXT.sections}>
        <ul className="import-sections">
          {sections.map((key) => (
            <li key={key}>
              <a href={`#${sectionId(key)}`} onClick={(event) => goToSection(event, sectionId(key))}>
                {SECTION_TEXT[key]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {state.status === "checking" && (
        <WorkingLine text={IMPORT_TEXT.checking} className="compare__note" />
      )}
      {shows.bundle && whole && checked && (
        <div id={sectionId("bundle")} className="import-section">
          <BundleSummary
            manifest={whole}
            environment={environment}
            onMap={onMap}
            reading={mapping.status === "reading"}
            subset={{ all: whole.batches.every(({ file }) => checked.files.has(file)), notLoaded: notLoaded, chosen: onlyLoaded, onChoose: setOnlyLoaded }}
            settings={{ count: settingsCount, chosen: withoutSettings, onChoose: setWithoutSettings }}
          />
        </div>
      )}
      {shows.target && target && (
        <div id={sectionId("target")} className="import-section">
          <TargetChoice
            environment={environment}
            mode={existingMode ? "existing" : "new"}
            onMode={setTargetMode}
            {...(fixedId !== undefined ? { fixedId } : {})}
            search={target.search}
            onFind={(text) => void target.find(text)}
            onPick={(id) => void target.readScheme(id)}
            read={targetRead}
            onReadAgain={() => {
              if (targetRead) void target.readScheme(targetRead.schemeId);
            }}
            hasRules={whole?.units.some(({ kind }) => kind === "rule") ?? true}
          />
        </div>
      )}
      {whole && mapping.status === "reading" && (
        <WorkingLine text={`Assist is reading the insurers and the lookups of ${environment}.`} className="compare__note" />
      )}
      {whole && mapping.status === "failed" && (
        <p className="error" role="alert">
          {mapping.reason}
        </p>
      )}
      {shows.review && whole && reviewed && mapping.status === "ready" && (
        <div id={sectionId("review")} className="import-section">
          <MappingReview
            schemeName={sourceSchemeName(whole)}
            {...(whole.source ? { sourceEnvironment: whole.source.environment } : {})}
            environment={environment}
            review={existingMode ? existingTargetReview(reviewed, targetScheme, environment) : reviewed}
            insurers={reviewInsurers}
            lookups={mapping.target.lookups}
            {...(pickMode ? { templates: templateItems } : {})}
            mappedTemplates={mappedTemplates}
            importMapKeys={importMapKeys}
            onChoose={onChoose}
            {...(buildOff ? { buildOff } : {})}
            {...((notLoaded.length > 0 && !onlyLoaded) || (existingMode && !targetScheme)
              ? {}
              : {
                  onBuild: () => {
                    const map = runner?.map;
                    setBuilt(true);
                    setPlanMap(map);
                    const next = planFor(edits, map);
                    if (next) onBuilt?.(next);
                  },
                })}
          />
        </div>
      )}
      {schemeGone && (
        <div className="export-row">
          <p className="error" role="alert">
            {fixedId !== undefined ? IMPORT_TEXT.targetGone(fixedId, environment) : IMPORT_TEXT.schemeGone(laterRead?.schemeId ?? 0, environment)}
          </p>
          {runner &&
            (forgetting ? (
              <>
                <button
                  type="button"
                  className="small-button"
                  disabled={runner.state.status === "running"}
                  onClick={() => {
                    setForgetting(false);
                    runner.forget();
                    setBuilt(false);
                    setPlanMap(undefined);
                  }}
                >
                  {IMPORT_TEXT.confirmNewMap}
                </button>
                <button type="button" className="small-button" onClick={() => setForgetting(false)}>
                  {IMPORT_TEXT.cancel}
                </button>
              </>
            ) : (
              <button type="button" className="small-button" disabled={runner.state.status === "running"} onClick={() => setForgetting(true)}>
                {IMPORT_TEXT.startNewMap}
              </button>
            ))}
          {forgetting && <p className="compare__note">{IMPORT_PROPOSAL_TEXT.forget}</p>}
        </div>
      )}
      {built && laterRead?.status === "failed" && laterRead.schemeId === laterId && !laterRead.gone && (
        <div className="export-row">
          <p className="error" role="alert">
            {laterRead.reason}
          </p>
          {readLater && (
            <button type="button" className="small-button" onClick={() => void readLater(laterRead.schemeId)}>
              {IMPORT_TEXT.readAgain}
            </button>
          )}
        </div>
      )}
      {plan?.ruleMatch && plan.ruleMatch.rows.length > 0 && (
        <div id={sectionId("ruleMatch")} className="import-section">
          <RuleMatchReview
            match={plan.ruleMatch}
            edits={edits}
            onEdit={setEdits}
            reads={ruleReads}
            {...(readRules && targetSchemeId !== undefined ? { onReadAgain: (ids: readonly number[]) => void readRules(targetSchemeId, ids, true) } : {})}
          />
        </div>
      )}
      {plan?.questions && targetScheme && (
        <div id={sectionId("questions")} className="import-section">
          <QuestionMapReview
            schemeId={targetScheme.schemeId}
            rows={plan.questions.rows}
            published={targetScheme.published ?? []}
            onMap={(name, to) => setEdits({ ...withQuestionName(questionNamesFit(edits, targetScheme.schemeId), name, to), questionNamesScheme: targetScheme.schemeId })}
            onLeaveOut={(keys) => setEdits({ ...edits, leftOutUnits: [...new Set([...edits.leftOutUnits, ...keys])] })}
          />
        </div>
      )}
      {plan?.addedPages && plan.addedPages.clashes.length > 0 && targetScheme && (
        <div id={sectionId("pages")} className="import-section">
          <AddedPagesReview
            schemeId={targetScheme.schemeId}
            clashes={plan.addedPages.clashes}
            onRename={(name, newName) => setEdits(withPageRename(questionNamesFit(edits, targetScheme.schemeId), name, newName, targetScheme.schemeId))}
            onLeaveOut={(keys) => setEdits({ ...edits, leftOutUnits: [...new Set([...edits.leftOutUnits, ...keys])] })}
          />
        </div>
      )}
      {plan && targetInsurers && (
        <div id={sectionId("proposal")} className="import-section">
          <ImportProposal
            plan={plan}
            issues={issues}
            environment={environment}
            targetInsurers={targetInsurers}
            edits={edits}
            onEdit={setEdits}
            {...(review ? { mappings: review.mappings } : {})}
            onChoose={onChoose}
            mapApart
            {...(earlier ? { earlier } : {})}
            {...(runner && whole && review && proposal && mapping.status === "ready"
              ? {
                  run: {
                    state: runner.state,
                    map: runner.map,
                    saved: runner.saved,
                    missing: runner.missing,
                    onConfirm: () => void runner.start({ plan, proposal, manifest: whole, records, review, target: { insurers: mapping.target.insurers, lookups: mapping.target.lookups } }),
                    onDownload: runner.download,
                    onRecreate: (key: string) => void runner.recreate(key),
                    onDownloadResult: runner.downloadResult,
                    ...(runner.ratingFiles && runner.downloadRatingFiles ? { ratingFiles: { files: runner.ratingFiles.files }, onDownloadRatingFiles: runner.downloadRatingFiles } : {}),
                    onForget: runner.forget,
                  },
                }
              : {})}
          />
        </div>
      )}
      {checked && !whole && (
        <div id={sectionId("problems")} className="import-section">
          <ProblemList checked={checked} />
        </div>
      )}
      <section id={sectionId("map")} className="export-card import-section" aria-labelledby={mapTitleId}>
        <h2 id={mapTitleId} className="export-card__title" tabIndex={-1}>
          {IMPORT_TEXT.mapPlace}
        </h2>
        {shownMap && runner ? (
          <ImportMapPart map={shownMap} saved={runner.saved} running={runner.state.status === "running"} onDownload={runner.download} {...(schemeGone ? {} : { onForget: runner.forget })} />
        ) : (
          <p className="compare__note">{IMPORT_TEXT.mapBefore(environment)}</p>
        )}
        {earlier && <EarlierLeftOut {...earlier} />}
      </section>
      {checked?.check.manifest && onLoadMap && (
        <div id={sectionId("mapFile")} className="import-section">
          <MapFileLoad onLoad={onLoadMap} note={runner?.mapFile} />
        </div>
      )}
      <div
        id={sectionId("drop")}
        tabIndex={-1}
        role="group"
        aria-label="Bundle drop"
        className={zoneClass}
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="submission-drop__title">{IMPORT_TEXT.dropTitle}</span>
        <p className="submission-drop__text">{IMPORT_TEXT.dropLead}</p>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button" disabled={state.status === "checking"} onClick={() => input.current?.click()}>
            {IMPORT_TEXT.choose}
          </button>
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Bundle files
        </label>
        <input
          id={inputId}
          name="bundle-files"
          ref={input}
          type="file"
          multiple
          accept=".zip,.json,.md,application/zip,application/json,text/markdown"
          hidden
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="submission-drop__small">{IMPORT_TEXT.kinds}</p>
        <p className="submission-drop__small">{IMPORT_TEXT.later}</p>
        <p className="submission-drop__small">{EXPORT_PANEL_TEXT.names}</p>
        {refused && (
          <p className="error" role="alert">
            {REFUSAL_TEXT[state.refusal]}
          </p>
        )}
      </div>
    </article>
  );
}
