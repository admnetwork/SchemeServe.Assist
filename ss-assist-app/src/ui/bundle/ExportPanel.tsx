import { useEffect, useId, useRef, useState } from "react";
import type { QuestionSetVersion } from "../../client/schemes";
import { useDebug } from "../debug";
import { plural } from "../text";
import type { ExportState } from "./useExport";

// The export panel of the open scheme, slice 7 Task 2. The person picks the saved or the published question set.
// Export reads it and gives one zip with the manifest and one batch. It only reads, so it shows on every environment.
// No design artboard yet: the panel uses the parts of the compare view.

export const EXPORT_PANEL_TEXT = {
  lead: "Assist reads the question set of this scheme and gives one zip file. The zip holds a manifest and one batch.",
  readOnly: "Export only reads. It writes nothing to SchemeServe.",
  names: "Scheme configuration can hold staff names, such as a user list. Keep the file safe.",
  version: "Version",
  download: "Download zip",
  reading: "Assist is reading the scheme, the question set, and the insurers.",
} as const;

const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "published", label: "Published" },
];

export type ExportPanelProps = {
  name: string;
  // The version of the open scheme. It is the first choice.
  version: QuestionSetVersion;
  state: ExportState;
  // True while another run is in progress. Download is then off.
  off: boolean;
  onExport: (version: QuestionSetVersion) => void;
};

function doneText(file: string, batches: number, units: number): string {
  return `Assist made ${file}. It holds the manifest and ${plural(batches, "batch", "batches")} with ${plural(units, "unit", "units")}.`;
}

function unmovedText(count: number): string {
  return `${plural(count, "page", "pages")} did not go in the bundle. The manifest lists each one with the reason.`;
}

export function ExportPanel({ name, version, state, off, onExport }: ExportPanelProps) {
  const { debug } = useDebug();
  const heading = useRef<HTMLHeadingElement>(null);
  const legendId = useId();
  const [chosen, setChosen] = useState<QuestionSetVersion>(version);
  const busy = off || state.status === "reading";

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  let status = "";
  if (state.status === "reading") status = EXPORT_PANEL_TEXT.reading;
  else if (state.status === "failed") status = state.reason;
  else if (state.status === "exported") status = doneText(state.file, state.batches, state.units);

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
        <fieldset className="find-scheme__versions" aria-labelledby={legendId}>
          <legend id={legendId}>{EXPORT_PANEL_TEXT.version}</legend>
          {VERSIONS.map((choice) => (
            <label key={choice.value} className="find-scheme__version">
              <input
                type="radio"
                name="export-version"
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
            if (!busy) onExport(chosen);
          }}
        >
          {EXPORT_PANEL_TEXT.download}
        </button>
      </div>
      <p role="status" className={state.status === "failed" ? "compare__status compare__status--failed" : "compare__status"}>
        {status}
      </p>
      {state.status === "exported" && state.unmoved > 0 && <p className="compare__note">{unmovedText(state.unmoved)}</p>}
      {debug && state.status === "failed" && state.debug !== undefined && <p className="compare__note mono">{state.debug}</p>}
    </article>
  );
}
