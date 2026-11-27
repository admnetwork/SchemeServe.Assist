import { useEffect, useId, useRef, useState } from "react";
import type { QuestionSetVersion } from "../../client/schemes";
import { SUMMARY_FILE, ZIP_MAX_BYTES, type BundleShape } from "../../domain/bundle/shape";
import { useDebug } from "../debug";
import { plural } from "../text";
import type { ExportDone, ExportPlan, ExportState } from "./useExport";

// The export panel of the open scheme, slice 7 Tasks 2 and 3. The person picks the saved or the published question
// set, and Read reads it. The plan then shows the risk groups to choose, the counts, the total size, and the shapes,
// with the recommended shape chosen first. Download gives the files of the chosen shape.
// Export only reads, so the panel shows on every environment.
// No design artboard yet: the panel uses the parts of the compare view.

export const EXPORT_PANEL_TEXT = {
  lead: "Assist reads the question set of this scheme and gives a bundle: a manifest and one batch. You can cut the bundle by risk group.",
  readOnly: "Export only reads. It writes nothing to SchemeServe.",
  names: "Scheme configuration can hold staff names, such as a user list. Keep the files safe.",
  version: "Version",
  read: "Read",
  reading: "Assist is reading the scheme, the question set, and the insurers.",
  riskGroups: "Risk groups",
  riskGroupsNote: "Main and every main page always go with the cut. Choose no risk group to export every risk group.",
  noChoices: "The question set has no risk group apart from Main, so the cut holds the whole set.",
  building: "Assist is building the cut.",
  shape: "Shape",
  summary: `Add ${SUMMARY_FILE}`,
  files: "Save each export in its own folder. The browser renames a second manifest.json, and it can ask you to allow more than one download.",
  download: "Download",
} as const;

const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "published", label: "Published" },
];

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
  onRead: (version: QuestionSetVersion) => void;
  onChoose: (riskGroups: string[]) => void;
  onDownload: (shape: BundleShape, summary: boolean) => void;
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

function unmovedText(count: number, summary: boolean): string {
  const lists = summary ? `The manifest and ${SUMMARY_FILE} list each one with the reason.` : "The manifest lists each one with the reason.";
  return `${plural(count, "item", "items")} of the cut did not go in the bundle. ${lists}`;
}

export function ExportPanel({ name, version, state, off, onRead, onChoose, onDownload }: ExportPanelProps) {
  const { debug } = useDebug();
  const heading = useRef<HTMLHeadingElement>(null);
  const versionId = useId();
  const riskGroupsId = useId();
  const shapeId = useId();
  const versionName = useId();
  const shapeName = useId();
  const [chosen, setChosen] = useState<QuestionSetVersion>(version);
  // The shape that the person picked. Until then, the recommended shape of the plan applies.
  const [shape, setShape] = useState<BundleShape | undefined>(undefined);
  const [summary, setSummary] = useState(true);
  const busy = off || state.status === "reading";
  // The plan shows only for the version that it read.
  const plan = state.status === "ready" && state.plan.version === chosen ? state : undefined;
  const building = plan?.building ?? false;
  const shown: BundleShape | undefined = plan ? (shape ?? plan.plan.recommended) : undefined;

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  let status = "";
  if (state.status === "reading") status = EXPORT_PANEL_TEXT.reading;
  else if (state.status === "failed") status = state.reason;
  else if (plan?.building) status = EXPORT_PANEL_TEXT.building;
  else if (plan?.done) status = doneText(plan.done, plan.plan);

  const toggle = (riskGroup: string, on: boolean) => {
    if (!plan || busy || building) return;
    const names = plan.plan.choices.map((choice) => choice.name).filter((item) => (item === riskGroup ? on : plan.plan.chosen.includes(item)));
    onChoose(names);
  };

  return (
    <article className="proposal compare">
      <header className="proposal__header">
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          Export {name}
        </h1>
      </header>
      <p className="compare__lead">{EXPORT_PANEL_TEXT.lead}</p>
      <p className="compare__note">{EXPORT_PANEL_TEXT.readOnly}</p>
      <p className="compare__note">{EXPORT_PANEL_TEXT.names}</p>
      <div className="compare__choices">
        <fieldset className="find-scheme__versions" aria-labelledby={versionId}>
          <legend id={versionId}>{EXPORT_PANEL_TEXT.version}</legend>
          {VERSIONS.map((choice) => (
            <label key={choice.value} className="find-scheme__version">
              <input
                type="radio"
                name={versionName}
                value={choice.value}
                checked={chosen === choice.value}
                onChange={() => setChosen(choice.value)}
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className="small-button"
          disabled={busy}
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onRead(chosen);
          }}
        >
          {EXPORT_PANEL_TEXT.read}
        </button>
      </div>
      {plan && (
        <>
          {plan.plan.choices.length === 0 ? (
            <p className="compare__note">{EXPORT_PANEL_TEXT.noChoices}</p>
          ) : (
            <fieldset className="find-scheme__versions" aria-labelledby={riskGroupsId}>
              <legend id={riskGroupsId}>{EXPORT_PANEL_TEXT.riskGroups}</legend>
              {plan.plan.choices.map((choice) => (
                <label key={choice.name} className="find-scheme__version">
                  <input
                    type="checkbox"
                    checked={plan.plan.chosen.includes(choice.name)}
                    disabled={busy || building}
                    onChange={(event) => toggle(choice.name, event.target.checked)}
                  />
                  {choice.name}
                </label>
              ))}
              <p className="compare__note">{EXPORT_PANEL_TEXT.riskGroupsNote}</p>
            </fieldset>
          )}
          {!building && <p className="compare__note">{planText(plan.plan)}</p>}
          {!building && <p className="compare__note">{recommendText(plan.plan)}</p>}
          <div className="compare__choices">
            <fieldset className="find-scheme__versions" aria-labelledby={shapeId}>
              <legend id={shapeId}>{EXPORT_PANEL_TEXT.shape}</legend>
              {SHAPES.map((choice) => (
                <label key={choice.value} className="find-scheme__version">
                  <input
                    type="radio"
                    name={shapeName}
                    value={choice.value}
                    checked={shown === choice.value}
                    onChange={() => setShape(choice.value)}
                  />
                  {choice.value === plan.plan.recommended ? `${choice.label} (recommended)` : choice.label}
                </label>
              ))}
              <label className="find-scheme__version">
                <input type="checkbox" checked={summary} onChange={(event) => setSummary(event.target.checked)} />
                {EXPORT_PANEL_TEXT.summary}
              </label>
            </fieldset>
            {shown === "files" && <p className="compare__note">{EXPORT_PANEL_TEXT.files}</p>}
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
        </>
      )}
      <p role="status" className={state.status === "failed" ? "compare__status compare__status--failed" : "compare__status"}>
        {status}
      </p>
      {plan && !building && plan.plan.unmoved > 0 && <p className="compare__note">{unmovedText(plan.plan.unmoved, summary)}</p>}
      {debug && state.status === "failed" && state.debug !== undefined && <p className="compare__note mono">{state.debug}</p>}
    </article>
  );
}
