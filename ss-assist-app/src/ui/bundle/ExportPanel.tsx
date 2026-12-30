import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { LOOKUP_POST_MAX_BYTES } from "../../client/data-lookups";
import type { QuestionSetVersion } from "../../client/schemes";
import { DEFAULT_BATCH_LIMITS, MIN_BATCH_BYTES } from "../../domain/bundle/batch";
import { HISTORIC_SIGNALS, type HistoricItem, type HistoricSignal } from "../../domain/bundle/historic";
import type { ExclusionChoice } from "../../domain/bundle/scheme";
import { SUMMARY_FILE, ZIP_MAX_BYTES, type BundleShape } from "../../domain/bundle/shape";
import type { BundleKind } from "../../domain/bundle/types";
import { useDebug } from "../debug";
import { plural } from "../text";
import { EXPORT_KINDS, type ExportCut, type ExportDone, type ExportPlan, type ExportState, type PlanBatch } from "../../jobs/export/useExport";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";

// What the panel gives to Read beside the version and the kinds (useExport, ExportExtras). Slice 10 Task 17.
export type ReadExtras = { ratingFiles: string[]; picked: number[] };

// The export panel of the open scheme, slice 7 Tasks 2, 3, 4, 5, and 13. The person picks the saved or the published
// question set and the kinds, and Read reads them. The plan then shows the risk groups and the insurers to choose, the
// lookups, endorsements, and templates to exclude, the counts, the references, the total size, and the shapes, with the recommended shape
// chosen first. Download gives the files of the chosen shape. The person can change the batch limits, and the plan
// shows each batch with its size and the batches that it depends on.
// Export only reads, so the panel shows on every environment.
// Task 5a adds the historic groups. No design artboard yet: the panel uses the parts of the compare view. Task 5c
// rebuilds it to artboards E01 to E06.

export const EXPORT_PANEL_TEXT = {
  lead: "Assist reads this scheme and gives a bundle: a manifest and one or more batches for each kind. You can cut the bundle by risk group and by insurer.",
  readOnly: "Export only reads. It writes nothing to SchemeServe.",
  names: "Scheme configuration can hold staff names, such as a user list. Keep the files safe.",
  version: "Version of the question set",
  readTitle: "Read",
  readOff: "You cannot change the version or the kinds until the read is complete.",
  // Task 10a (Nic, 2026-11-30). SchemeServe gives every scheme setting except AddressLookup only to AdmSuperUsers.
  settingsLimited:
    "You are not signed in as an AdmSuperUser. SchemeServe gives every scheme setting except AddressLookup only to AdmSuperUsers, so the bundle holds at most one scheme setting, AddressLookup.",
  pending: "The cut and the plan show when the read is complete.",
  cutTitle: "Cut",
  cutSubtitle: "what goes in the bundle",
  bundleTitle: "Bundle",
  bundleSubtitle: "the files Assist gives",
  planTitle: "The plan",
  mainAlways: "always in the cut",
  batchFile: "Batch file",
  batchUnits: "Units",
  batchSize: "Size",
  batchDepends: "It depends on",
  deletedParametersTitle: "Deleted parameters.",
  read: "Read",
  reading: "Assist is reading the scheme, the question set, the insurers, and the chosen kinds.",
  kinds: "Kinds",
  kindsNote: "A choice of Rules also chooses Endorsements and Lookups, so that each rule takes the items that it uses. Read again after a change of the kinds.",
  riskGroups: "Risk groups",
  riskGroupsNote: "Main and every main page always go with the cut. Choose no risk group to export every risk group.",
  riskGroupsRules: "The risk-group choice does not cut the rules, the endorsements, the lookups, or the templates.",
  // Slice 12 Task 3.
  riskGroupsRatings: "The main ratings always go with the cut. A rating of a risk group goes only when the cut holds its risk group.",
  insurers: "Insurers",
  insurersNote: "Choose no insurer to export the rules and endorsements of every insurer. Every rule under any insurer always goes with the cut.",
  // Slice 12 Task 3: the note with the Ratings kind.
  insurersRatingsNote:
    "Choose no insurer to export the rules, endorsements, and ratings of every insurer. Every rule and rating under any insurer always goes with the cut.",
  ratingsInCut: (count: number) => `The cut holds ${plural(count, "rating", "ratings")}.`,
  historic: "Historic items",
  historicNote:
    "Assist found these items from fields of the records. A checked group is left out of the bundle, and the manifest and summary.md list each item with the reason. Open a group to put one item back.",
  historicMissingQuestion:
    "SchemeServe's source cannot show that such a rule never fires, so Assist keeps these rules unless you leave them out.",
  items: "Lookups, endorsements, and templates",
  // Slice 10 Task 10: the size of a lookup alone is no reason to clear it.
  itemsNote: `The lookups come largest first. A held lookup moves with its rows, whatever its size. Import creates a lookup above ${LOOKUP_POST_MAX_BYTES / (1024 * 1024)} MB from an uploaded file. Clear a lookup to export it as a reference only: its name and columns, with no rows. Import must then find a lookup with the same name and columns on the target. Clear an endorsement or a template to leave it out. The manifest lists each cleared item as not held.`,
  deletedParameters: "Assist leaves out each deleted condition and action of a rule. SchemeServe gives no marker for a deleted parameter, so a rule can keep one.",
  noChoices: "The question set has no risk group apart from Main, so the cut holds the whole set.",
  building: "Assist is building the cut.",
  limits: "Batch limits",
  rulesLimit: "Rules in a batch",
  bytesLimit: "Megabytes in a batch",
  applyLimits: "Apply limits",
  limitsNote: `Assist starts with ${DEFAULT_BATCH_LIMITS.maxRules} rules and ${DEFAULT_BATCH_LIMITS.maxBytes / (1024 * 1024)} MB in a batch. A unit larger than the size limit alone gets its own batch. A lookup larger than the size limit, or with more rows than a part holds, splits into parts.`,
  manyBatches: "That is a large count of files to download and to load. Raise the limits to make fewer batches.",
  badLimits: "Enter a whole number of rules from 1, and a size from 0.001 MB.",
  batches: "Batches",
  overUnit: "It is over the size limit, because one unit alone is larger than the limit.",
  overSet: "It is over the size limit. The question set does not split, because SchemeServe saves the whole set at once.",
  shape: "Shape",
  summary: `Add ${SUMMARY_FILE}`,
  files: "Save each export in its own folder. The browser renames a second manifest.json, and it can ask you to allow more than one download.",
  download: "Download",
  // Slice 10 Task 17.
  ratingFile: "Rating CSV files (optional)",
  ratingFileNote:
    "With Lookups, Assist reads the ratings of the scheme and holds each lookup that a rating names. A rating file adds the lookups that it names. Assist reads the file in the browser, keeps no copy, and sends it to no service.",
  pickTitle: "Pick lookups of the account",
  pickNote: "Pick a lookup that nothing names, and read again. The bundle then holds it.",
  pickFilter: "Find a lookup by name",
  readPicks: "Read again with the picked lookups",
} as const;

// The most lookups of the account that the pick list shows. Type in the find box to show others.
export const PICK_LIST_MAX = 200;

const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "published", label: "Published" },
];

const KIND_LABELS: Readonly<Record<BundleKind, string>> = {
  "question-set": "Question set",
  rules: "Rules",
  endorsements: "Endorsements",
  lookups: "Lookups",
  templates: "Templates",
  ratings: "Ratings",
};

const ITEM_LABELS: Readonly<Record<ExclusionChoice["kind"], string>> = { lookup: "Lookup", endorsement: "Endorsement", template: "Template" };

// The label of a lookup, an endorsement, or a template. A lookup also shows its row count and the size of its rows.
// An endorsement also shows its insurer. A template shows its insurer and the size of its file, as "file", because the
// batch holds the file as base64, which is a third larger.
export function itemLabel(item: ExclusionChoice): string {
  const name = `${ITEM_LABELS[item.kind]} ${item.name || String(item.sourceId)}`;
  if (item.kind === "endorsement") return item.insurer ? `${name}, ${item.insurer}` : name;
  if (item.kind === "template") return [name, ...(item.insurer ? [item.insurer] : []), ...(item.bytes === undefined ? [] : [`file ${sizeText(item.bytes)}`])].join(", ");
  if (item.rows === undefined || item.bytes === undefined) return name;
  return `${name}, ${plural(item.rows, "row", "rows")}, ${sizeText(item.bytes)}`;
}

// The label of each historic group, with its count.
const HISTORIC_LABELS: Readonly<Record<HistoricSignal, [string, string]>> = {
  "other-insurer": ["rule under an insurer that is not on the scheme", "rules under insurers that are not on the scheme"],
  disabled: ["disabled rule", "disabled rules"],
  "missing-question": ["rule that names a question not in the question set", "rules that name a question not in the question set"],
  "other-insurer-endorsement": [
    "endorsement under an insurer that is not on the scheme, that no rule of the bundle names",
    "endorsements under insurers that are not on the scheme, that no rule of the bundle names",
  ],
  "other-insurer-template": [
    "template under an insurer that is not on the scheme, that no item of the bundle names",
    "templates under insurers that are not on the scheme, that no item of the bundle names",
  ],
};

function historicItemLabel(item: HistoricItem): string {
  if (item.kind === "rule") return `Rule ${String(item.sourceId)}`;
  const name = `${item.kind === "template" ? "Template" : "Endorsement"} ${item.name || String(item.sourceId)}`;
  return item.insurer ? `${name}, ${item.insurer}` : name;
}

// The items of a historic group: rules by id, endorsements by code and templates by name, then by insurer.
export function historicOrder(items: readonly HistoricItem[]): HistoricItem[] {
  return [...items].sort(
    (a, b) =>
      (a.kind === "rule" && b.kind === "rule" ? 0 : compareText(a.name, b.name) || compareText(a.insurer ?? "", b.insurer ?? "")) ||
      compareText(String(a.sourceId), String(b.sourceId)),
  );
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

// Labels that are unique in a list. A label that two items share also shows each item's id.
export function uniqueLabels<T extends { kind: string; sourceId: string | number }>(items: readonly T[], label: (item: T) => string): Map<T, string> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(label(item), (counts.get(label(item)) ?? 0) + 1);
  return new Map(items.map((item) => [item, (counts.get(label(item)) ?? 0) > 1 ? `${label(item)}, id ${String(item.sourceId)}` : label(item)]));
}

const SHAPES: readonly { value: BundleShape; label: string }[] = [
  { value: "zip", label: "Zip" },
  { value: "files", label: "Separate JSON files" },
];

export type ExportPanelProps = {
  name: string;
  // The version of the open scheme. It is the first choice.
  version: QuestionSetVersion;
  state: ExportState;
  // True while another run is in progress. Read and Download are then off.
  off: boolean;
  onRead: (version: QuestionSetVersion, kinds: BundleKind[], extras: ReadExtras) => void;
  // True when the signed-in user is not an AdmSuperUser. The Read card then warns that scheme settings are missing.
  settingsLimited?: boolean;
  onChoose: (cut: ExportCut) => void;
  onDownload: (shape: BundleShape, summary: boolean) => void;
  // Told while the panel holds a choice that it alone has. The cut of the plan is in useExport.
  onUnsent?: ReportUnsent;
};

// A size in bytes, KB, or MB, with one decimal place above 1 KB.
export function sizeText(bytes: number): string {
  if (bytes < 1024) return plural(bytes, "byte", "bytes");
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function planText(plan: ExportPlan): string {
  return `The cut holds ${plural(plan.units, "unit", "units")} in ${plural(plan.batches, "batch", "batches")}.`;
}

function recommendText(plan: ExportPlan): string {
  const size = `The manifest and the batch files have a total size of ${sizeText(plan.bytes)}.`;
  if (plan.recommended === "zip") return `${size} Assist recommends the zip, because the size is not more than ${sizeText(ZIP_MAX_BYTES)}.`;
  return `${size} Assist recommends separate files, because the size is more than ${sizeText(ZIP_MAX_BYTES)}. The browser builds a zip in memory.`;
}

function doneText(done: ExportDone, plan: ExportPlan): string {
  if (done.shape === "zip") {
    const holds = done.summary ? `the manifest, ${SUMMARY_FILE}, and` : "the manifest and";
    return `Assist made ${done.files[0]}. It holds ${holds} ${plural(plan.batches, "batch", "batches")} with ${plural(plan.units, "unit", "units")}.`;
  }
  return `Assist gave ${plural(done.files.length, "file", "files")}: ${done.files.join(", ")}.`;
}

const MEGABYTE = 1024 * 1024;

// The smallest size limit that the panel takes, in megabytes. It rounds to 1049 bytes, not less than MIN_BATCH_BYTES, so
// an empty batch file never exceeds it.
const SMALLEST_MEGABYTES = 0.001;

// Above this count of batches, the panel warns.
export const MANY_BATCHES = 200;

// A byte limit as megabytes, with up to three decimal places.
function megabytes(bytes: number): string {
  return String(Number((bytes / MEGABYTE).toFixed(3)));
}

function batchText(batch: PlanBatch): string {
  const depends = batch.dependsOn.length === 0 ? "It depends on no other batch." : `It depends on ${batch.dependsOn.join(", ")}.`;
  const over = !batch.overLimit ? "" : batch.kinds.includes("question-set") ? ` ${EXPORT_PANEL_TEXT.overSet}` : ` ${EXPORT_PANEL_TEXT.overUnit}`;
  return `${batch.file}: ${plural(batch.unitCount, "unit", "units")}, ${sizeText(batch.bytes)}. ${depends}${over}`;
}

function referencesText(plan: ExportPlan): string {
  const { total, held } = plan.references;
  return `The cut refers to ${plural(total, "item", "items")}. The bundle holds ${held} of them. The manifest lists each reference.`;
}

// The first batches that the table shows before "Show the other batch files".
export const FIRST_BATCHES = 10;

function percent({ done, total }: { done: number; total: number }): number {
  return Math.min(100, Math.floor((done / total) * 100));
}

function overText(batch: PlanBatch): string {
  return batch.kinds.includes("question-set") ? EXPORT_PANEL_TEXT.overSet : EXPORT_PANEL_TEXT.overUnit;
}

// The counts of the read, from the sources of the plan.
function readCompleteText(plan: ExportPlan): string {
  const sizeOf = (id: string, key: string): number | undefined => {
    const value = plan.sources.find((source) => source.id === id)?.size[key];
    return typeof value === "number" ? value : undefined;
  };
  const parts: string[] = [];
  const rules = sizeOf("export-rules", "rules");
  const lookups = sizeOf("export-lookups", "lookups");
  const endorsements = sizeOf("export-endorsements", "endorsements");
  const templates = sizeOf("export-template-files", "templates");
  if (rules !== undefined) parts.push(plural(rules, "rule", "rules"));
  if (lookups !== undefined) parts.push(plural(lookups, "lookup", "lookups"));
  if (endorsements !== undefined) parts.push(plural(endorsements, "endorsement", "endorsements"));
  if (templates !== undefined) parts.push(plural(templates, "template", "templates"));
  if (plan.kinds.includes("question-set")) parts.push("1 question set");
  return parts.length === 0 ? "Read complete." : `Read complete: ${parts.join(", ")}.`;
}

function endorsementsText(items: readonly ExclusionChoice[]): string {
  const cleared = items.filter((item) => item.excluded).length;
  return `${plural(items.length, "endorsement", "endorsements")}, ${cleared} cleared`;
}

function templatesText(items: readonly ExclusionChoice[]): string {
  const cleared = items.filter((item) => item.excluded).length;
  return `${plural(items.length, "template", "templates")}, ${cleared} cleared`;
}

function sameKinds(a: readonly BundleKind[], b: readonly BundleKind[]): boolean {
  return a.length === b.length && a.every((kind) => b.includes(kind));
}

function unmovedText(count: number, summary: boolean): string {
  const lists = summary ? `The manifest and ${SUMMARY_FILE} list each one with the reason.` : "The manifest lists each one with the reason.";
  return `${plural(count, "item", "items")} of the cut did not go in the bundle. ${lists}`;
}

const FIRST_KINDS: BundleKind[] = ["question-set", "ratings"];

type ItemBoxProps = Pick<ExclusionChoice, "kind" | "sourceId"> & {
  checked: boolean;
  disabled: boolean;
  label: string;
  onToggle: (item: Pick<ExclusionChoice, "kind" | "sourceId">, hold: boolean) => void;
};

// One lookup, endorsement, or template of the cut. A scheme can have hundreds, so it is a memo.
const ItemBox = memo(function ItemBox({ kind, sourceId, checked, disabled, label, onToggle }: ItemBoxProps) {
  return (
    <label className="export-grid__item">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onToggle({ kind, sourceId }, event.target.checked)} />
      <span>{label}</span>
    </label>
  );
});

export function ExportPanel({ name, version, state, off, settingsLimited = false, onRead, onChoose, onDownload, onUnsent }: ExportPanelProps) {
  const { debug } = useDebug();
  const heading = useRef<HTMLHeadingElement>(null);
  const versionId = useId();
  const kindsId = useId();
  const insurersId = useId();
  const itemsId = useId();
  const historicId = useId();
  const readTitleId = useId();
  const cutTitleId = useId();
  const bundleTitleId = useId();
  // The batch table shows the first batches until the person asks for the rest.
  const [showAllBatches, setShowAllBatches] = useState(false);
  const riskGroupsId = useId();
  const shapeId = useId();
  const versionName = useId();
  const shapeName = useId();
  const [chosen, setChosen] = useState<QuestionSetVersion>(version);
  // Slice 12 Task 3: the export chooses the ratings by default, as part of the whole scheme.
  const [kinds, setKinds] = useState<BundleKind[]>(FIRST_KINDS);
  // The shape that the person picked. Until then, the recommended shape of the plan applies.
  const [shape, setShape] = useState<BundleShape | undefined>(undefined);
  const [summary, setSummary] = useState(true);
  const limitsId = useId();
  // The limits as the person types them. They apply only on Apply limits.
  const [rulesText, setRulesText] = useState("");
  const [megabytesText, setMegabytesText] = useState("");
  const [badLimits, setBadLimits] = useState(false);
  // Slice 10 Task 17: the text of each rating file that the person gave, in memory only, and the picked lookups.
  const [ratingFiles, setRatingFiles] = useState<string[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [pickFilter, setPickFilter] = useState("");
  // The count of file choices. Only the text of the last choice goes in ratingFiles.
  const ratingChoice = useRef(0);
  const ratingFileId = useId();
  const pickId = useId();
  const busy = off || state.status === "reading";
  // The plan shows only for the version and the kinds that it read.
  const plan = state.status === "ready" && state.plan.version === chosen && sameKinds(state.plan.kinds, kinds) ? state : undefined;
  const building = plan?.building ?? false;
  const shown: BundleShape | undefined = plan ? (shape ?? plan.plan.recommended) : undefined;

  // The fields show the limits of each new plan.
  const planRules = plan?.plan.limits.maxRules;
  const planBytes = plan?.plan.limits.maxBytes;
  useEffect(() => {
    if (planRules === undefined || planBytes === undefined) return;
    setRulesText(String(planRules));
    setMegabytesText(megabytes(planBytes));
    setBadLimits(false);
  }, [planRules, planBytes]);

  // The picks of each new read. useExport gives the same array for each plan of one read, so a change of the cut or a
  // download does not reset the ticks.
  const planPicked = plan?.plan.picked;
  useEffect(() => {
    if (planPicked !== undefined) setPicked(planPicked);
  }, [planPicked]);

  const typedLimits = planRules !== undefined && planBytes !== undefined && (rulesText !== String(planRules) || megabytesText !== megabytes(planBytes));
  const ownPicks = picked.length !== (planPicked?.length ?? 0) || picked.some((id) => !planPicked?.includes(id));
  useUnsent(chosen !== version || !sameKinds(kinds, FIRST_KINDS) || shape !== undefined || !summary || typedLimits || ratingFiles.length > 0 || ownPicks, onUnsent);

  // The extras of a read: the rating files and the picks go only with the Lookups kind.
  const extrasOf = (): ReadExtras => (kinds.includes("lookups") ? { ratingFiles, picked } : { ratingFiles: [], picked: [] });

  // Read each rating file in the browser. A new choice of files replaces the earlier files. The text of an older choice
  // that comes after a newer choice is dropped.
  const takeRatingFiles = (files: FileList | null) => {
    const choice = ++ratingChoice.current;
    const keep = (texts: string[]) => {
      if (choice === ratingChoice.current) setRatingFiles(texts);
    };
    void Promise.all([...(files ?? [])].map((file) => file.text())).then(keep, () => keep([]));
  };

  const togglePick = (id: number, on: boolean) => setPicked((current) => (on ? [...current.filter((item) => item !== id), id] : current.filter((item) => item !== id)));

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    heading.current?.focus();
  }, []);


  // The cut of the plan, with one change.
  const cutOf = (current: ExportPlan, change: Partial<ExportCut>): ExportCut => ({
    limits: current.limits,
    riskGroups: current.chosen,
    insurers: current.chosenInsurers,
    excluded: current.exclusions.filter((item) => item.excluded).map(({ kind, sourceId }) => ({ kind, sourceId })),
    historic: current.historicCut,
    ...change,
  });

  // Leave out a whole historic group, or hold it.
  const toggleHistoric = (signal: HistoricSignal, leaveOut: boolean) => {
    if (!plan || busy) return;
    const { leftOut, kept } = plan.plan.historicCut;
    const next = HISTORIC_SIGNALS.filter((item) => (item === signal ? leaveOut : leftOut.includes(item)));
    onChoose(cutOf(plan.plan, { historic: { leftOut: next, kept } }));
  };

  // Put one item of a left-out group back, or leave it out again.
  const toggleHistoricItem = (item: HistoricItem, hold: boolean) => {
    if (!plan || busy) return;
    const { leftOut, kept } = plan.plan.historicCut;
    const others = kept.filter((other) => other.kind !== item.kind || other.sourceId !== item.sourceId);
    onChoose(cutOf(plan.plan, { historic: { leftOut, kept: hold ? [...others, { kind: item.kind, sourceId: item.sourceId }] : others } }));
  };

  const toggle = (riskGroup: string, on: boolean) => {
    if (!plan || busy) return;
    const names = plan.plan.choices.map((choice) => choice.name).filter((item) => (item === riskGroup ? on : plan.plan.chosen.includes(item)));
    onChoose(cutOf(plan.plan, { riskGroups: names }));
  };

  const toggleInsurer = (insurerId: number, on: boolean) => {
    if (!plan || busy) return;
    const ids = plan.plan.insurerChoices
      .map((choice) => choice.sourceId)
      .filter((id): id is number => typeof id === "number")
      .filter((id) => (id === insurerId ? on : plan.plan.chosenInsurers.includes(id)));
    onChoose(cutOf(plan.plan, { insurers: ids }));
  };

  // The cut choices stay open while the plan builds. Each choice shows at once, and the plan builds once the person
  // stops (useExport, CHOOSE_PAUSE_MS). The batch limits and Download wait for the build.
  const toggleItem = (item: Pick<ExclusionChoice, "kind" | "sourceId">, hold: boolean) => {
    if (!plan || busy) return;
    const excluded = plan.plan.exclusions
      .filter((other) => (other.kind === item.kind && other.sourceId === item.sourceId ? !hold : other.excluded))
      .map(({ kind, sourceId }) => ({ kind, sourceId }));
    onChoose(cutOf(plan.plan, { excluded }));
  };

  // Apply the typed limits: a whole number of rules from 1, and a size from 0.001 MB.
  const applyLimits = () => {
    if (!plan || busy || building) return;
    const rules = Number(rulesText);
    const size = Number(megabytesText);
    if (rulesText.trim() === "" || megabytesText.trim() === "" || !Number.isSafeInteger(rules) || rules < 1 || !Number.isFinite(size) || size < SMALLEST_MEGABYTES) {
      setBadLimits(true);
      return;
    }
    setBadLimits(false);
    const limits = { ...plan.plan.limits, maxRules: rules, maxBytes: Math.max(MIN_BATCH_BYTES, Math.round(size * MEGABYTE)) };
    onChoose(cutOf(plan.plan, { limits }));
  };

  // A choice of Rules also chooses Endorsements and Lookups. Each can then be cleared.
  const toggleKind = (kind: BundleKind, on: boolean) => {
    const next = new Set(kinds);
    if (on) next.add(kind);
    else next.delete(kind);
    if (on && kind === "rules") {
      next.add("endorsements");
      next.add("lookups");
    }
    // The rating files go only with Lookups. A clear of Lookups drops them, and drops a file read in progress.
    if (!next.has("lookups")) {
      ratingChoice.current += 1;
      setRatingFiles([]);
    }
    setKinds(EXPORT_KINDS.filter((item) => next.has(item)));
  };

  const showInsurers =
    plan !== undefined && (["rules", "endorsements", "ratings"] as const).some((kind) => plan.plan.kinds.includes(kind)) && plan.plan.insurerChoices.length > 0;

  const reading = state.status === "reading" ? state : undefined;
  const lookups = plan?.plan.exclusions.filter((item) => item.kind === "lookup") ?? [];
  const endorsements = plan?.plan.exclusions.filter((item) => item.kind === "endorsement") ?? [];
  const templates = plan?.plan.exclusions.filter((item) => item.kind === "template") ?? [];
  const shownBatches = plan === undefined ? [] : showAllBatches ? plan.plan.batchList : plan.plan.batchList.slice(0, FIRST_BATCHES);
  const hiddenBatches = plan === undefined ? 0 : plan.plan.batchList.length - shownBatches.length;

  const endorsementLabels = uniqueLabels(endorsements, itemLabel);
  const templateLabels = uniqueLabels(templates, itemLabel);
  // The same function for each render, so that a tick draws again only the box that changed. It calls the toggle of the
  // last render.
  const lastToggle = useRef(toggleItem);
  useEffect(() => {
    lastToggle.current = toggleItem;
  });
  const onToggleItem = useCallback((item: Pick<ExclusionChoice, "kind" | "sourceId">, hold: boolean) => lastToggle.current(item, hold), []);
  const itemBox = (item: ExclusionChoice) => (
    <ItemBox
      key={`${item.kind}-${String(item.sourceId)}`}
      kind={item.kind}
      sourceId={item.sourceId}
      checked={!item.excluded}
      disabled={Boolean(busy)}
      label={endorsementLabels.get(item) ?? templateLabels.get(item) ?? itemLabel(item)}
      onToggle={onToggleItem}
    />
  );

  return (
    <article className="proposal compare export-panel">
      <header className="proposal__header">
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          Export {name}
        </h1>
      </header>
      <p className="compare__lead">{EXPORT_PANEL_TEXT.lead}</p>
      <p className="export-panel__flag">{EXPORT_PANEL_TEXT.readOnly}</p>
      <p className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.names}</p>

      <section className="export-card" aria-labelledby={readTitleId}>
        <h2 id={readTitleId} className="export-card__title">
          {EXPORT_PANEL_TEXT.readTitle}
        </h2>
        {settingsLimited && <p className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.settingsLimited}</p>}
        <fieldset className="export-card__field" aria-labelledby={versionId}>
          <legend id={versionId} className="export-card__label">
            {EXPORT_PANEL_TEXT.version}
          </legend>
          <div className="export-row">
            {VERSIONS.map((choice) => (
              <label key={choice.value} className="export-grid__item">
                <input
                  type="radio"
                  name={versionName}
                  value={choice.value}
                  checked={chosen === choice.value}
                  disabled={busy}
                  onChange={() => setChosen(choice.value)}
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="export-card__field" aria-labelledby={kindsId}>
          <legend id={kindsId} className="export-card__label">
            {EXPORT_PANEL_TEXT.kinds}
          </legend>
          <div className="export-row">
            {EXPORT_KINDS.map((kind) => (
              <label key={kind} className="export-grid__item">
                <input type="checkbox" checked={kinds.includes(kind)} disabled={busy} onChange={(event) => toggleKind(kind, event.target.checked)} />
                <span>{KIND_LABELS[kind]}</span>
              </label>
            ))}
          </div>
          <p className="compare__note">{EXPORT_PANEL_TEXT.kindsNote}</p>
        </fieldset>
        {kinds.includes("lookups") && (
          <div className="export-card__field">
            <label htmlFor={ratingFileId} className="export-card__label">
              {EXPORT_PANEL_TEXT.ratingFile}
            </label>
            <input
              id={ratingFileId}
              type="file"
              accept=".csv,text/csv"
              multiple
              disabled={busy}
              onChange={(event) => takeRatingFiles(event.target.files)}
            />
            {ratingFiles.length > 0 && <p className="compare__note">{`${plural(ratingFiles.length, "rating file", "rating files")} read.`}</p>}
            <p className="compare__note">{EXPORT_PANEL_TEXT.ratingFileNote}</p>
          </div>
        )}
        <div className="export-row">
          <button
            type="button"
            className="small-button"
            disabled={busy || kinds.length === 0}
            aria-disabled={busy || kinds.length === 0}
            onClick={() => {
              if (!busy && kinds.length > 0) onRead(chosen, kinds, extrasOf());
            }}
          >
            {EXPORT_PANEL_TEXT.read}
          </button>
          {reading && <span className="compare__note">{EXPORT_PANEL_TEXT.readOff}</span>}
        </div>
        {reading && (
          <div className="export-progress">
            <p className="export-progress__line">
              <WorkingLine text={reading.progress ?? EXPORT_PANEL_TEXT.reading} as="span" />
              {reading.count && reading.count.total > 0 && <span>{`${percent(reading.count)}%`}</span>}
            </p>
            {reading.count && reading.count.total > 0 && (
              <div className="export-progress__bar" aria-hidden="true">
                <div className="export-progress__fill" style={{ width: `${percent(reading.count)}%` }} />
              </div>
            )}
            {reading.wait && <p className="banner banner--unknown-outcome">{reading.wait}</p>}
          </div>
        )}
        {state.status === "failed" && (
          <p role="status" className="banner banner--stop">
            {state.reason}
          </p>
        )}
        {/* The line stays while the plan builds, so the Cut card under it does not move on each click. */}
        {plan && <p className="banner banner--all-done">{readCompleteText(plan.plan)}</p>}
        {[...(plan?.plan.lookupNotes ?? []), ...(plan?.plan.ratingNotes ?? [])].map((note) => (
          <p key={note} className="banner banner--unknown-outcome">
            {note}
          </p>
        ))}
        {debug && state.status === "failed" && state.debug !== undefined && <p className="compare__note mono">{state.debug}</p>}
      </section>

      {reading && <p className="export-panel__pending">{EXPORT_PANEL_TEXT.pending}</p>}

      {plan && (
        <section className="export-card" aria-labelledby={cutTitleId}>
          <h2 id={cutTitleId} className="export-card__title">
            {EXPORT_PANEL_TEXT.cutTitle} <span className="export-card__subtitle">{EXPORT_PANEL_TEXT.cutSubtitle}</span>
          </h2>
          {!plan.plan.kinds.includes("question-set") ? null : plan.plan.choices.length === 0 ? (
            <p className="compare__note">{EXPORT_PANEL_TEXT.noChoices}</p>
          ) : (
            <fieldset className="export-card__field" aria-labelledby={riskGroupsId}>
              <legend id={riskGroupsId} className="export-card__label">
                {EXPORT_PANEL_TEXT.riskGroups}
              </legend>
              <div className="export-grid">
                <label className="export-grid__item">
                  <input type="checkbox" checked disabled />
                  <span>
                    Main <span className="compare__note">{EXPORT_PANEL_TEXT.mainAlways}</span>
                  </span>
                </label>
                {plan.plan.choices.map((choice) => (
                  <label key={choice.name} className="export-grid__item">
                    <input
                      type="checkbox"
                      checked={plan.plan.chosen.includes(choice.name)}
                      disabled={busy}
                      onChange={(event) => toggle(choice.name, event.target.checked)}
                    />
                    <span>{choice.name}</span>
                  </label>
                ))}
              </div>
              <p className="compare__note">
                {EXPORT_PANEL_TEXT.riskGroupsNote}
                {plan.plan.kinds.includes("rules") ? ` ${EXPORT_PANEL_TEXT.riskGroupsRules}` : ""}
                {plan.plan.kinds.includes("ratings") ? ` ${EXPORT_PANEL_TEXT.riskGroupsRatings}` : ""}
              </p>
            </fieldset>
          )}
          {showInsurers && (
            <fieldset className="export-card__field" aria-labelledby={insurersId}>
              <legend id={insurersId} className="export-card__label">
                {EXPORT_PANEL_TEXT.insurers}
              </legend>
              <div className="export-grid">
                {plan.plan.insurerChoices.map((choice) => (
                  <label key={String(choice.sourceId)} className="export-grid__item">
                    <input
                      type="checkbox"
                      checked={typeof choice.sourceId === "number" && plan.plan.chosenInsurers.includes(choice.sourceId)}
                      disabled={busy || typeof choice.sourceId !== "number"}
                      onChange={(event) => {
                        if (typeof choice.sourceId === "number") toggleInsurer(choice.sourceId, event.target.checked);
                      }}
                    />
                    <span>{choice.name || `Insurer ${String(choice.sourceId)}`}</span>
                  </label>
                ))}
              </div>
              <p className="compare__note">{plan.plan.kinds.includes("ratings") ? EXPORT_PANEL_TEXT.insurersRatingsNote : EXPORT_PANEL_TEXT.insurersNote}</p>
            </fieldset>
          )}
          {plan.plan.ratings !== undefined && <p className="compare__note">{EXPORT_PANEL_TEXT.ratingsInCut(plan.plan.ratings)}</p>}
          {plan.plan.historic.length > 0 && (
            <fieldset className="export-card__field" aria-labelledby={historicId}>
              <legend id={historicId} className="export-card__label">
                {EXPORT_PANEL_TEXT.historic}
              </legend>
              <div className="export-list">
                {HISTORIC_SIGNALS.map((signal) => {
                  const items = historicOrder(plan.plan.historic.filter((item) => item.signal === signal));
                  const labels = uniqueLabels(items, historicItemLabel);
                  if (items.length === 0) return null;
                  const groupOut = plan.plan.historicCut.leftOut.includes(signal);
                  return (
                    <div key={signal} className="export-list__group">
                      <label className="export-grid__item">
                        <input type="checkbox" checked={groupOut} disabled={busy} onChange={(event) => toggleHistoric(signal, event.target.checked)} />
                        <span>{`Leave out ${plural(items.length, ...HISTORIC_LABELS[signal])}`}</span>
                      </label>
                      {signal === "missing-question" && <p className="compare__note">{EXPORT_PANEL_TEXT.historicMissingQuestion}</p>}
                      {groupOut && (
                        <details className="export-list__details">
                          <summary>{`${plural(items.filter((item) => !item.leftOut).length, "item", "items")} put back`}</summary>
                          <div className="export-grid">
                            {items.map((item) => (
                              <label key={`${item.kind}-${String(item.sourceId)}`} className="export-grid__item">
                                <input type="checkbox" checked={!item.leftOut} disabled={busy} onChange={(event) => toggleHistoricItem(item, event.target.checked)} />
                                <span>{labels.get(item)}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="compare__note">{EXPORT_PANEL_TEXT.historicNote}</p>
            </fieldset>
          )}
          {plan.plan.exclusions.length > 0 && (
            <fieldset className="export-card__field" aria-labelledby={itemsId}>
              <legend id={itemsId} className="export-card__label">
                {EXPORT_PANEL_TEXT.items}
              </legend>
              {lookups.length > 0 && <div className="export-grid export-grid--wide">{lookups.map(itemBox)}</div>}
              {endorsements.length > 0 && (
                <details className="export-list__details">
                  <summary>{endorsementsText(endorsements)}</summary>
                  <div className="export-grid">{endorsements.map(itemBox)}</div>
                </details>
              )}
              {templates.length > 0 && (
                <details className="export-list__details">
                  <summary>{templatesText(templates)}</summary>
                  <div className="export-grid">{templates.map(itemBox)}</div>
                </details>
              )}
              <p className="compare__note">{EXPORT_PANEL_TEXT.itemsNote}</p>
            </fieldset>
          )}
          {plan.plan.kinds.includes("lookups") && plan.plan.accountLookups.length > 0 && (
            <fieldset className="export-card__field" aria-labelledby={pickId}>
              <legend id={pickId} className="export-card__label">
                {EXPORT_PANEL_TEXT.pickTitle}
              </legend>
              <input type="search" aria-label={EXPORT_PANEL_TEXT.pickFilter} placeholder={EXPORT_PANEL_TEXT.pickFilter} value={pickFilter} onChange={(event) => setPickFilter(event.target.value)} />
              <div className="export-grid export-grid--wide export-pick">
                {plan.plan.accountLookups
                  .filter((item) => picked.includes(item.id) || item.name.toLowerCase().includes(pickFilter.trim().toLowerCase()))
                  .slice(0, PICK_LIST_MAX)
                  .map((item) => (
                    <label key={item.id} className="export-grid__item">
                      <input type="checkbox" checked={picked.includes(item.id)} disabled={busy} onChange={(event) => togglePick(item.id, event.target.checked)} />
                      <span>{item.name || `Lookup ${item.id}`}</span>
                    </label>
                  ))}
              </div>
              <p className="compare__note">{EXPORT_PANEL_TEXT.pickNote}</p>
              <div className="export-row">
                <button type="button" className="small-button" disabled={busy} aria-disabled={busy} onClick={() => !busy && onRead(chosen, kinds, extrasOf())}>
                  {EXPORT_PANEL_TEXT.readPicks}
                </button>
              </div>
            </fieldset>
          )}
          {plan.plan.kinds.includes("rules") && (
            <p className="compare__note">
              <strong>{EXPORT_PANEL_TEXT.deletedParametersTitle}</strong> {EXPORT_PANEL_TEXT.deletedParameters}
            </p>
          )}
          <fieldset className="export-card__field" aria-labelledby={limitsId}>
            <legend id={limitsId} className="export-card__label">
              {EXPORT_PANEL_TEXT.limits}
            </legend>
            <div className="export-row export-row--end">
              <label className="export-limit">
                <span>{EXPORT_PANEL_TEXT.rulesLimit}</span>
                <input type="number" min={1} step={1} value={rulesText} disabled={busy || building} onChange={(event) => setRulesText(event.target.value)} />
              </label>
              <label className="export-limit">
                <span>{EXPORT_PANEL_TEXT.bytesLimit}</span>
                <input
                  type="number"
                  min={SMALLEST_MEGABYTES}
                  step="any"
                  value={megabytesText}
                  disabled={busy || building}
                  onChange={(event) => setMegabytesText(event.target.value)}
                />
              </label>
              <button type="button" className="small-button" disabled={busy || building} aria-disabled={busy || building} onClick={applyLimits}>
                {EXPORT_PANEL_TEXT.applyLimits}
              </button>
            </div>
            <p className="compare__note">{EXPORT_PANEL_TEXT.limitsNote}</p>
            {badLimits && <p className="banner banner--stop">{EXPORT_PANEL_TEXT.badLimits}</p>}
          </fieldset>
        </section>
      )}

      {plan && (
        <section className="export-card" aria-labelledby={bundleTitleId}>
          <h2 id={bundleTitleId} className="export-card__title">
            {EXPORT_PANEL_TEXT.bundleTitle} <span className="export-card__subtitle">{EXPORT_PANEL_TEXT.bundleSubtitle}</span>
          </h2>
          {building ? (
            <WorkingLine text={EXPORT_PANEL_TEXT.building} className="compare__note" />
          ) : (
            <>
              <h3 className="export-card__label">{EXPORT_PANEL_TEXT.planTitle}</h3>
              <p className="compare__note">{planText(plan.plan)}</p>
              {plan.plan.batches > MANY_BATCHES && (
                <p className="banner banner--unknown-outcome">{`The plan gives ${plan.plan.batches} batch files. ${EXPORT_PANEL_TEXT.manyBatches}`}</p>
              )}
              <div className="export-table">
                <table aria-label={EXPORT_PANEL_TEXT.batches}>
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
                    {shownBatches.map((batch) => (
                      <tr key={batch.file} aria-label={batchText(batch)}>
                        <td>
                          <span className="mono">{batch.file}</span>
                          {batch.overLimit && <span className="export-table__warning">{overText(batch)}</span>}
                        </td>
                        <td className="export-table__number mono">{batch.unitCount}</td>
                        <td className="export-table__number mono">{sizeText(batch.bytes)}</td>
                        <td className="mono">{batch.dependsOn.length === 0 ? "-" : batch.dependsOn.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hiddenBatches > 0 && (
                <button type="button" className="small-button" onClick={() => setShowAllBatches(true)}>
                  {`Show the other ${plural(hiddenBatches, "batch file", "batch files")}`}
                </button>
              )}
              {plan.plan.references.total > 0 && <p className="compare__note">{referencesText(plan.plan)}</p>}
              {plan.plan.unmoved > 0 && <p className="banner banner--unknown-outcome">{unmovedText(plan.plan.unmoved, summary)}</p>}
              <fieldset className="export-card__field" aria-labelledby={shapeId}>
                <legend id={shapeId} className="export-card__label">
                  {EXPORT_PANEL_TEXT.shape}
                </legend>
                <div className="export-row">
                  {SHAPES.map((choice) => (
                    <label key={choice.value} className="export-grid__item">
                      <input type="radio" name={shapeName} value={choice.value} checked={shown === choice.value} onChange={() => setShape(choice.value)} />
                      <span>{choice.value === plan.plan.recommended ? `${choice.label} (recommended)` : choice.label}</span>
                    </label>
                  ))}
                </div>
                <p className="compare__note">{recommendText(plan.plan)}</p>
                {shown === "files" && <p className="compare__note">{EXPORT_PANEL_TEXT.files}</p>}
                <label className="export-grid__item">
                  <input type="checkbox" checked={summary} onChange={(event) => setSummary(event.target.checked)} />
                  <span>{EXPORT_PANEL_TEXT.summary}</span>
                </label>
              </fieldset>
              <div className="export-row">
                <button
                  type="button"
                  className="small-button"
                  disabled={busy || building}
                  aria-disabled={busy || building}
                  onClick={() => {
                    if (!busy && !building && shown) onDownload(shown, summary);
                  }}
                >
                  {EXPORT_PANEL_TEXT.download}
                </button>
              </div>
              {plan.done && (
                <p role="status" className="banner banner--all-done">
                  {doneText(plan.done, plan.plan)}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </article>
  );
}
