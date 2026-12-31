import { memo, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { QuestionSetVersion } from "../../client/schemes";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { HISTORIC_SIGNALS, type HistoricItem, type HistoricSignal } from "../../domain/bundle/historic";
import type { ExclusionChoice } from "../../domain/bundle/scheme";
import { SUMMARY_FILE, type BundleShape } from "../../domain/bundle/shape";
import { fileDocument, markdownDocument } from "../../domain/office/file-document";
import { MANIFEST_FILE, type BundleKind } from "../../domain/bundle/types";
import { EXPORT_KINDS, type ExportDone, type ExportState } from "../../jobs/export/useExport";
import { SMALLEST_MEGABYTES, useExportChoices, type ExportChoicesOptions } from "../../jobs/export/useExportChoices";
import {
  batchText,
  clearedText,
  cutText,
  doneText,
  EXPORT_RESULT_TEXT,
  LOOKUP_FILE_MEGABYTES,
  makingText,
  manyBatchesText,
  overText,
  partsText,
  planText,
  readCompleteText,
  recommendText,
  referencesText,
  sizeText,
  unmovedCountText,
  unmovedText,
} from "../../jobs/export/words";
import { useDebug } from "../debug";
import { Chevron, JobIcon, LockIcon, StageIcon, WarningIcon } from "../icons";
import { plural } from "../text";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { dropQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { ViewButton, ViewFiles } from "../parts/FileViewer";
import { TemplateView } from "../parts/TemplateView";
import { WorkingLine } from "../parts/WorkingLine";
import { LoopStrip, type Stage } from "../Proposal";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { Card, type CardFold } from "./Card";

// The export has a Load only. Act and Apply say so, as in artboards E01 to E06.
function stagesOf(state: ExportState): Stage[] {
  const load: Omit<Stage, "name"> =
    state.status === "ready"
      ? { status: `${plural(state.plan.sources.length, "read", "reads")} done`, done: true, current: false }
      : state.status === "reading"
        ? { status: "reading", done: false, current: true, state: "busy" }
        : state.status === "failed"
          ? { status: "stopped", done: false, current: true, state: "stopped" }
          : { status: "no export yet", done: false, current: true };
  return [
    { name: "Load", ...load },
    { name: "Act", status: "no change asked for", done: false, current: false },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];
}

// The export panel of the open scheme, slice 7 Tasks 2, 3, 4, 5, and 13. The person picks the saved or the published
// question set and the kinds, and Read reads them. The plan then shows the risk groups and the insurers to choose, the
// lookups, endorsements, and templates to exclude, the counts, the references, the total size, and the shapes, with the recommended shape
// chosen first. Download gives the files of the chosen shape. The person can change the batch limits, and the plan
// shows each batch with its size and the batches that it depends on.
// Export only reads, so the panel shows on every environment.
// Task 5a adds the historic groups. No design artboard yet: the panel uses the parts of the compare view. Task 5c
// rebuilds it to artboards E01 to E06.
// Slice 19 Task 5: useExportChoices holds each choice that changes the result. This view holds only what it shows: the open
// batch list, the open groups, the text of the find box, and the focus.

export const EXPORT_PANEL_TEXT = {
  ...EXPORT_RESULT_TEXT,
  lead: "Assist reads this scheme and gives a bundle: a manifest and one or more batches for each kind. You can cut the bundle by risk group and by insurer.",
  readOnly: "Export only reads. It writes nothing to SchemeServe.",
  names: "Scheme configuration can hold staff names, such as a user list. Keep the files safe.",
  version: "Version of the question set",
  readTitle: "Read",
  pendingRead: "The cut and the plan show after a read, for the version and the kinds that the read covered.",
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
  kindsNote: "A choice of Rules also chooses Endorsements and Lookups. Each can then be cleared. Read again after a change of the kinds.",
  riskGroups: "Risk groups",
  riskGroupsNote: "Main and every main page always go with the cut. Choose no risk group to export every risk group.",
  riskGroupsSet: "The choice cuts the question set only.",
  // Slice 12 Task 3.
  riskGroupsRatings: "The choice cuts the question set and the ratings. The main ratings always go.",
  insurers: "Insurers",
  // Slice 19, P6: a choice of its own.
  allInsurers: "All insurers",
  insurersNote: "Every rule under any insurer always goes with the cut.",
  // Slice 12 Task 3: the note with the Ratings kind.
  insurersRatingsNote: "Every rule and rating under any insurer always goes with the cut.",
  historic: "Historic items",
  historicNote: "A checked group is left out of the bundle. The manifest lists each item with the reason. Open a group to put one item back.",
  historicMissingQuestion:
    "SchemeServe's source cannot show that such a rule never fires, so Assist keeps these rules unless you leave them out.",
  items: "Lookups, endorsements, and templates",
  itemsNote: "Clear an item to leave it out of the bundle. A cleared lookup goes as a reference only.",
  itemsMoreTitle: "More about the lookups",
  // Slice 10 Task 10: the size of a lookup alone is no reason to clear it.
  itemsMore: `The lookups come largest first. A held lookup moves with its rows, whatever its size. Import creates a lookup above ${LOOKUP_FILE_MEGABYTES} MB empty, and you upload its rows in SchemeServe. Clear a lookup to export it as a reference only: its name and columns, with no rows. Import then uses a lookup with the same name and columns on the target, or creates it empty.`,
  deletedParameters: "Assist leaves out each deleted condition and action of a rule. SchemeServe gives no marker for a deleted parameter, so a rule can keep one.",
  building: "Assist is building the cut.",
  limits: "Batch limits",
  rulesLimit: "Rules in a batch",
  bytesLimit: "Megabytes in a batch",
  applyLimits: "Apply limits",
  limitsNote: `Assist starts with ${DEFAULT_BATCH_LIMITS.maxRules} rules and ${DEFAULT_BATCH_LIMITS.maxBytes / (1024 * 1024)} MB in a batch. A lookup that is too large for one batch splits into parts.`,
  batches: "Batches",
  shape: "Shape",
  summary: `Add ${SUMMARY_FILE}`,
  files: "Save each export in its own folder. The browser renames a second manifest.json, and it can ask you to allow more than one download.",
  download: "Download",
  filesInUse: "A run uses the files now. Wait for its end, then press Use edits again.",
  viewSummary: "View summary",
  // Slice 10 Task 17.
  ratingFile: "Rating CSV files (optional)",
  ratingFileNote: "A rating file adds the lookups that it names. Assist reads the file in the browser, keeps no copy, and sends it to no service.",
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

export type ExportPanelProps = ExportChoicesOptions & {
  name: string;
  // True when the signed-in user is not an AdmSuperUser. The Read card then warns that scheme settings are missing.
  settingsLimited?: boolean;
  // Told while the panel holds a choice that it alone has. The cut of the plan is in useExport.
  onUnsent?: ReportUnsent;
};

// The first batches that the table shows before "Show the other batch files".
export const FIRST_BATCHES = 10;

function percent({ done, total }: { done: number; total: number }): number {
  return Math.min(100, Math.floor((done / total) * 100));
}

function endorsementsText(items: readonly ExclusionChoice[]): string {
  const cleared = items.filter((item) => item.excluded).length;
  return `${plural(items.length, "endorsement", "endorsements")}, ${cleared} cleared`;
}

function templatesText(items: readonly ExclusionChoice[]): string {
  const cleared = items.filter((item) => item.excluded).length;
  return `${plural(items.length, "template", "templates")}, ${cleared} cleared`;
}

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
      <span>
        {label}
        {!checked && <span className="compare__note">{` ${clearedText(kind)}`}</span>}
      </span>
    </label>
  );
});

// An item with View beside it, when it is a template of the scheme.
function WithView({ item: { kind, sourceId, name }, children }: { item: { kind: string; sourceId: string | number; name?: string }; children: ReactNode }) {
  if (kind !== "template" || typeof sourceId !== "number") return children;
  return (
    <div className="export-grid__viewed">
      {children}
      <TemplateView id={sourceId} name={name} />
    </div>
  );
}

// A list that opens under its own line. The items stay on the page when the list is closed, so a tick is not lost.
function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="export-fold">
      <button type="button" className="export-link" id={`${id}-control`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        <Chevron open={open} size={13} />
        {label}
      </button>
      <div id={id} role="group" aria-labelledby={`${id}-control`} className="export-fold__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

// The folds of the Read card and the Cut card. Each download folds both. A card with the focus in its body stays open, because
// the person works in it. A card that holds a problem, or an input that the bundle does not use, stays open and has no fold.
// A new read, or a failure, opens both.
function useCardFolds(state: ExportState, done: ExportDone | undefined, keepOpen: { read: boolean; cut: boolean }) {
  const [open, setOpen] = useState(done === undefined ? undefined : { read: false, cut: false });
  const lastDone = useRef(done);
  const readBody = useRef<HTMLDivElement>(null);
  const cutBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done === undefined || done === lastDone.current) return;
    lastDone.current = done;
    const hasFocus = (body: HTMLElement | null) => body?.contains(document.activeElement) ?? false;
    setOpen({ read: keepOpen.read || hasFocus(readBody.current), cut: keepOpen.cut || hasFocus(cutBody.current) });
  }, [done, keepOpen.read, keepOpen.cut]);
  const isReady = state.status === "ready";
  useEffect(() => {
    if (!isReady) setOpen(undefined);
  }, [isReady]);
  const foldOf = (card: "read" | "cut", line: string): CardFold | undefined =>
    open && !keepOpen[card] ? { open: open[card], line, toggle: () => setOpen((value) => value && { ...value, [card]: !value[card] }) } : undefined;
  return { readBody, cutBody, foldOf };
}

export function ExportPanel({ name, settingsLimited = false, onUnsent, ...options }: ExportPanelProps) {
  const choices = useExportChoices(options);
  const { state, plan, done, making, busy, building, readOff, limitsOff, downloadOff, kinds, picked, shape, summary } = choices;
  // Only the edits of a rating file need a question before a leave. The other choices are quick to do again.
  const edited = choices.editedFileCount;
  useUnsent(choices.hasUnsent, onUnsent, edited);
  const leaving = useLeave();
  const { debug } = useDebug();
  const heading = useRef<HTMLHeadingElement>(null);
  const versionId = useId();
  const kindsId = useId();
  const insurersId = useId();
  const itemsId = useId();
  const historicId = useId();
  const limitsProblemId = useId();
  const { readBody, cutBody, foldOf } = useCardFolds(state, done, { read: choices.readOpen, cut: choices.cutOpen });
  // The batch table shows the first batches until the person asks for the rest.
  const [showAllBatches, setShowAllBatches] = useState(false);
  const riskGroupsId = useId();
  const shapeId = useId();
  const versionName = useId();
  const shapeName = useId();
  const limitsId = useId();
  const [pickFilter, setPickFilter] = useState("");
  const ratingFileId = useId();

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    focusTitle(heading.current);
  }, []);

  const reading = state.status === "reading" ? state : undefined;
  const lookups = plan?.exclusions.filter((item) => item.kind === "lookup") ?? [];
  const endorsements = plan?.exclusions.filter((item) => item.kind === "endorsement") ?? [];
  const templates = plan?.exclusions.filter((item) => item.kind === "template") ?? [];
  const shownBatches = plan === undefined ? [] : showAllBatches ? plan.batchList : plan.batchList.slice(0, FIRST_BATCHES);
  const manyBatches = plan && manyBatchesText(plan);
  const otherBatches = plan === undefined ? 0 : plan.batchList.length - FIRST_BATCHES;
  const limitsProblem = choices.limitsProblem === undefined ? undefined : limitsProblemId;
  const notes = [...(plan?.lookupNotes ?? []), ...(plan?.ratingNotes ?? [])];
  const warnings = notes.length + (settingsLimited ? 1 : 0);

  const endorsementLabels = uniqueLabels(endorsements, itemLabel);
  const templateLabels = uniqueLabels(templates, itemLabel);
  const itemBox = (item: ExclusionChoice) => (
    <ItemBox
      key={`${item.kind}-${String(item.sourceId)}`}
      kind={item.kind}
      sourceId={item.sourceId}
      checked={!item.excluded}
      disabled={Boolean(busy)}
      label={endorsementLabels.get(item) ?? templateLabels.get(item) ?? itemLabel(item)}
      onToggle={choices.holdItem}
    />
  );

  return (
    <article className="proposal compare export-panel export-bundle">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          Export {name}
        </h1>
        <LoopStrip stages={stagesOf(state)} />
      </PanelHeader>
      <LeaveBox leaving={leaving} />
      <p className="compare__lead">{EXPORT_PANEL_TEXT.lead}</p>
      <div className="export-flags">
        <span className="export-flags__item">
          <LockIcon />
          <span className="export-panel__flag">{EXPORT_PANEL_TEXT.readOnly}</span>
        </span>
        <span className="export-flags__item export-flags__item--warning">
          <JobIcon name="person" size={12} />
          <span className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.names}</span>
        </span>
      </div>

      <Card title={EXPORT_PANEL_TEXT.readTitle} bodyRef={readBody} fold={plan && foldOf("read", `${readCompleteText(plan)}${warnings === 0 ? "" : ` ${plural(warnings, "warning", "warnings")}.`}`)}>
        {settingsLimited && <p className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.settingsLimited}</p>}
        <fieldset className="export-card__field" aria-labelledby={versionId}>
          <legend id={versionId} className="export-card__label">
            {EXPORT_PANEL_TEXT.version}
          </legend>
          <div className="export-choices">
            {VERSIONS.map((choice) => (
              <label key={choice.value} className="export-grid__item">
                <input
                  type="radio"
                  name={versionName}
                  value={choice.value}
                  checked={choices.version === choice.value}
                  disabled={busy}
                  onChange={() => choices.chooseVersion(choice.value)}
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
          <div className="export-choices">
            {EXPORT_KINDS.map((kind) => (
              <label key={kind} className="export-grid__item">
                <input type="checkbox" checked={kinds.includes(kind)} disabled={busy} onChange={({ target }) => {
                    const on = target.checked;
                    // A clear of Lookups drops the rating files.
                    leaving.ask(kind === "lookups" && !on ? dropQuestion("remove", { ratingFileEdits: edited }) : undefined, () => choices.holdKind(kind, on));
                  }} />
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
              onChange={({ target }) => {
                const files = [...(target.files ?? [])];
                // After "Stay here", the control must not name the files that Assist did not take.
                leaving.ask(dropQuestion("replace", { ratingFileEdits: edited }), () => choices.takeRatingFiles(files), () => (target.value = ""));
              }}
            />
            {choices.ratingFileCount > 0 && <p className="compare__note">{`${plural(choices.ratingFileCount, "rating file", "rating files")} read.`}</p>}
            <ViewFiles
              names={choices.ratingFiles.map(({ name }) => name)}
              open={(name) => {
                const file = choices.ratingFiles.find((one) => one.name === name);
                return file && fileDocument({ name, type: "text/csv", content: file.text, place: "rating-upload" });
              }}
              editsOf={(name) => ({ use: ({ content }) => (choices.editRatingFile(choices.ratingFiles.findIndex((one) => one.name === name), content as string) ? undefined : EXPORT_PANEL_TEXT.filesInUse) })}
            />
            <p className="compare__note">{EXPORT_PANEL_TEXT.ratingFileNote}</p>
          </div>
        )}
        {state.status === "failed" && (
          <div role="status" className="banner banner--stop">
            <strong className="banner__title">{EXPORT_PANEL_TEXT.failedTitle}</strong>
            <span className="export-message__text">{state.reason}</span>
          </div>
        )}
        <div className="export-row">
          <button
            type="button"
            className="primary-button"
            disabled={readOff}
            aria-disabled={readOff}
            onClick={choices.read}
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
        {/* The line stays while the plan builds, so the Cut card under it does not move on each click. */}
        {plan && <p className="banner banner--all-done">{readCompleteText(plan)}</p>}
        {notes.map((note) => (
          <p key={note} className="banner banner--unknown-outcome">
            {note}
          </p>
        ))}
        {debug && state.status === "failed" && state.debug !== undefined && <p className="compare__note mono">{state.debug}</p>}
      </Card>

      {reading && <p className="export-panel__pending">{EXPORT_PANEL_TEXT.pending}</p>}
      {!reading && !plan && state.status !== "failed" && <p className="export-panel__pending">{EXPORT_PANEL_TEXT.pendingRead}</p>}

      {plan && (
        <Card title={EXPORT_PANEL_TEXT.cutTitle} subtitle={EXPORT_PANEL_TEXT.cutSubtitle} bodyRef={cutBody} fold={foldOf("cut", cutText(plan, choices.canCutInsurers))}>
          {!plan.kinds.includes("question-set") ? null : plan.choices.length === 0 ? (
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
                {plan.choices.map((choice) => (
                  <label key={choice.name} className="export-grid__item">
                    <input
                      type="checkbox"
                      checked={plan.chosen.includes(choice.name)}
                      disabled={busy}
                      onChange={(event) => choices.holdRiskGroup(choice.name, event.target.checked)}
                    />
                    <span>{choice.name}</span>
                  </label>
                ))}
              </div>
              <p className="compare__note">
                {EXPORT_PANEL_TEXT.riskGroupsNote} {plan.kinds.includes("ratings") ? EXPORT_PANEL_TEXT.riskGroupsRatings : EXPORT_PANEL_TEXT.riskGroupsSet}
              </p>
            </fieldset>
          )}
          {choices.canCutInsurers && (
            <fieldset className="export-card__field" aria-labelledby={insurersId}>
              <legend id={insurersId} className="export-card__label">
                {EXPORT_PANEL_TEXT.insurers}
              </legend>
              <div className="export-grid">
                <label className="export-grid__item">
                  <input type="checkbox" checked={choices.allInsurers} disabled={busy} onChange={() => choices.chooseInsurers([])} />
                  <span>{EXPORT_PANEL_TEXT.allInsurers}</span>
                </label>
                {plan.insurerChoices.map((choice) => (
                  <label key={String(choice.sourceId)} className="export-grid__item">
                    <input
                      type="checkbox"
                      checked={typeof choice.sourceId === "number" && plan.chosenInsurers.includes(choice.sourceId)}
                      disabled={busy || typeof choice.sourceId !== "number"}
                      onChange={(event) => {
                        if (typeof choice.sourceId === "number") choices.holdInsurer(choice.sourceId, event.target.checked);
                      }}
                    />
                    <span>{choice.name || `Insurer ${String(choice.sourceId)}`}</span>
                  </label>
                ))}
              </div>
              <p className="compare__note">{plan.kinds.includes("ratings") ? EXPORT_PANEL_TEXT.insurersRatingsNote : EXPORT_PANEL_TEXT.insurersNote}</p>
            </fieldset>
          )}
          {plan.ratings !== undefined && <p className="compare__note">{EXPORT_PANEL_TEXT.ratingsInCut(plan.ratings)}</p>}
          {plan.historic.length > 0 && (
            <fieldset className="export-card__field" aria-labelledby={historicId}>
              <legend id={historicId} className="export-card__label">
                {EXPORT_PANEL_TEXT.historic}
              </legend>
              <div className="export-list">
                {HISTORIC_SIGNALS.map((signal) => {
                  const items = historicOrder(plan.historic.filter((item) => item.signal === signal));
                  const labels = uniqueLabels(items, historicItemLabel);
                  if (items.length === 0) return null;
                  const groupOut = plan.historicCut.leftOut.includes(signal);
                  return (
                    <div key={signal} className="export-list__group">
                      <label className="export-grid__item">
                        <input type="checkbox" checked={groupOut} disabled={busy} onChange={(event) => choices.leaveOutHistoric(signal, event.target.checked)} />
                        <span>{`Leave out ${plural(items.length, ...HISTORIC_LABELS[signal])}`}</span>
                      </label>
                      {signal === "missing-question" && <p className="compare__note">{EXPORT_PANEL_TEXT.historicMissingQuestion}</p>}
                      {groupOut && (
                        <Fold label={`${plural(items.filter((item) => !item.leftOut).length, "item", "items")} put back`}>
                          <div className="export-grid">
                            {items.map((item) => (
                              <WithView key={`${item.kind}-${String(item.sourceId)}`} item={item}>
                                <label className="export-grid__item">
                                  <input type="checkbox" checked={!item.leftOut} disabled={busy} onChange={(event) => choices.holdHistoricItem(item, event.target.checked)} />
                                  <span>{labels.get(item)}</span>
                                </label>
                              </WithView>
                            ))}
                          </div>
                        </Fold>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="compare__note">{EXPORT_PANEL_TEXT.historicNote}</p>
            </fieldset>
          )}
          {plan.exclusions.length > 0 && (
            <fieldset className="export-card__field" aria-labelledby={itemsId}>
              <legend id={itemsId} className="export-card__label">
                {EXPORT_PANEL_TEXT.items}
              </legend>
              {lookups.length > 0 && <div className="export-grid export-grid--wide">{lookups.map(itemBox)}</div>}
              {endorsements.length > 0 && (
                <Fold label={endorsementsText(endorsements)}>
                  <div className="export-grid">{endorsements.map(itemBox)}</div>
                </Fold>
              )}
              {templates.length > 0 && (
                <Fold label={templatesText(templates)}>
                  <div className="export-grid">
                    {templates.map((item) => (
                      <WithView key={String(item.sourceId)} item={item}>
                        {itemBox(item)}
                      </WithView>
                    ))}
                  </div>
                </Fold>
              )}
              <p className="compare__note">{EXPORT_PANEL_TEXT.itemsNote}</p>
              {lookups.length > 0 && (
                <Fold label={EXPORT_PANEL_TEXT.itemsMoreTitle}>
                  <p className="compare__note">{EXPORT_PANEL_TEXT.itemsMore}</p>
                </Fold>
              )}
            </fieldset>
          )}
          {plan.kinds.includes("lookups") && plan.accountLookups.length > 0 && (
            <Fold label={`${EXPORT_PANEL_TEXT.pickTitle}: ${plural(plan.accountLookups.length, "lookup", "lookups")}, ${picked.length} picked`}>
              <input type="search" aria-label={EXPORT_PANEL_TEXT.pickFilter} placeholder={EXPORT_PANEL_TEXT.pickFilter} value={pickFilter} onChange={(event) => setPickFilter(event.target.value)} />
              <div className="export-grid export-grid--wide export-pick">
                {plan.accountLookups
                  .filter((item) => picked.includes(item.id) || item.name.toLowerCase().includes(pickFilter.trim().toLowerCase()))
                  .slice(0, PICK_LIST_MAX)
                  .map((item) => (
                    <label key={item.id} className="export-grid__item">
                      <input type="checkbox" checked={picked.includes(item.id)} disabled={busy} onChange={(event) => choices.holdPick(item.id, event.target.checked)} />
                      <span>{item.name || `Lookup ${item.id}`}</span>
                    </label>
                  ))}
              </div>
              <p className="compare__note">{EXPORT_PANEL_TEXT.pickNote}</p>
              <div className="export-row">
                <button type="button" className="small-button" disabled={busy} aria-disabled={busy} onClick={choices.read}>
                  {EXPORT_PANEL_TEXT.readPicks}
                </button>
              </div>
            </Fold>
          )}
          {plan.kinds.includes("rules") && (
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
                <input type="number" min={1} step={1} value={choices.rulesText} disabled={limitsOff} aria-invalid={choices.badRules || undefined} aria-describedby={limitsProblem} onChange={(event) => choices.typeRules(event.target.value)} />
              </label>
              <label className="export-limit">
                <span>{EXPORT_PANEL_TEXT.bytesLimit}</span>
                <input
                  type="number"
                  min={SMALLEST_MEGABYTES}
                  step="any"
                  value={choices.megabytesText}
                  disabled={limitsOff}
                  aria-invalid={choices.badMegabytes || undefined}
                  aria-describedby={limitsProblem}
                  onChange={(event) => choices.typeMegabytes(event.target.value)}
                />
              </label>
              <button type="button" className="small-button" disabled={limitsOff} aria-disabled={limitsOff} onClick={choices.applyLimits}>
                {EXPORT_PANEL_TEXT.applyLimits}
              </button>
            </div>
            {/* A new element for each refused try, so that a screen reader says the alert again. */}
            {choices.limitsProblem !== undefined && (
              <p key={choices.refusedLimits} id={limitsProblem} role="alert" className="export-problem">
                <StageIcon state="stopped" />
                {choices.limitsProblem}
              </p>
            )}
            <p className="compare__note">{EXPORT_PANEL_TEXT.limitsNote}</p>
          </fieldset>
        </Card>
      )}

      {plan && (
        <Card title={EXPORT_PANEL_TEXT.bundleTitle} subtitle={EXPORT_PANEL_TEXT.bundleSubtitle}>
          {building ? (
            <WorkingLine text={EXPORT_PANEL_TEXT.building} className="compare__note" />
          ) : (
            <>
              <h3 className="export-card__label">{EXPORT_PANEL_TEXT.planTitle}</h3>
              <p className="compare__note">{planText(plan)}</p>
              {manyBatches !== undefined && <p className="banner banner--unknown-outcome">{manyBatches}</p>}
              <div className="export-table export-plan">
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
                          {[partsText(batch), batch.overLimit ? overText(batch) : undefined].map(
                            (text) =>
                              text !== undefined && (
                                <span key={text} className="export-table__warning">
                                  <WarningIcon />
                                  <span>{text}</span>
                                </span>
                              ),
                          )}
                        </td>
                        <td className="export-table__number mono">{batch.unitCount}</td>
                        <td className="export-table__number mono">{sizeText(batch.bytes)}</td>
                        <td className="mono">{batch.dependsOn.length === 0 ? "\u2014" : batch.dependsOn.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {otherBatches > 0 && (
                <button type="button" className="export-link" aria-expanded={showAllBatches} onClick={() => setShowAllBatches((value) => !value)}>
                  <Chevron open={showAllBatches} size={13} />
                  {showAllBatches ? `Show only the first ${FIRST_BATCHES} batch files` : otherBatches === 1 ? "Show the other batch file" : `Show the other ${otherBatches} batch files`}
                </button>
              )}
              {plan.references.total > 0 && <p className="compare__note">{referencesText(plan)}</p>}
              {plan.unmoved > 0 && (
                <p className="export-unmoved">
                  <WarningIcon />
                  <span>{done ? unmovedCountText(plan.unmoved) : unmovedText(plan.unmoved, summary)}</span>
                </p>
              )}
              <fieldset className="export-card__field" aria-labelledby={shapeId}>
                <legend id={shapeId} className="export-card__label">
                  {EXPORT_PANEL_TEXT.shape}
                </legend>
                <div className="export-choices">
                  {SHAPES.map((choice) => (
                    <label key={choice.value} className="export-grid__item">
                      <input type="radio" name={shapeName} value={choice.value} checked={shape === choice.value} onChange={() => choices.chooseShape(choice.value)} />
                      <span>{choice.value === plan.recommended ? `${choice.label} (recommended)` : choice.label}</span>
                    </label>
                  ))}
                </div>
                <p className="compare__note">{recommendText(plan)}</p>
                {shape === "files" && <p className="compare__note">{EXPORT_PANEL_TEXT.files}</p>}
                <label className="export-grid__item">
                  <input type="checkbox" checked={summary} onChange={(event) => choices.chooseSummary(event.target.checked)} />
                  <span>{EXPORT_PANEL_TEXT.summary}</span>
                </label>
              </fieldset>
              <div className="export-row">
                <button
                  type="button"
                  className="primary-button"
                  disabled={downloadOff}
                  aria-disabled={downloadOff || making !== undefined}
                  onClick={choices.download}
                >
                  {EXPORT_PANEL_TEXT.download}
                </button>
                {done?.summaryText !== undefined && <ViewButton label={EXPORT_PANEL_TEXT.viewSummary} file={() => markdownDocument(SUMMARY_FILE, done.summaryText!, "export-summary")} />}
              </div>
              {options.onViewFile && !building && (
                <ViewFiles
                  names={[MANIFEST_FILE, ...plan.batchList.map(({ file }) => file)]}
                  open={async (name) => {
                    const content = await options.onViewFile?.(name);
                    return content && fileDocument({ name, type: "application/json", content, place: "export-bundle" });
                  }}
                />
              )}
              {making && <WorkingLine text={makingText(making)} className="compare__note" />}
              {done && (
                <div role="status" className="banner banner--all-done">
                  <strong className="banner__title">{doneText(done, plan)}</strong>
                  {plan.unmoved > 0 && <span className="export-message__text">{unmovedText(plan.unmoved, done.summary)}</span>}
                </div>
              )}
            </>
          )}
        </Card>
      )}
    </article>
  );
}
