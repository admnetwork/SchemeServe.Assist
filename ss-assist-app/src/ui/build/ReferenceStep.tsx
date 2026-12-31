import { useId, useRef } from "react";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { ReferenceState } from "../../jobs/build/useBuild";
import { REFUSAL_TEXT } from "../../jobs/import/problem-words";
import { Card, type CardFold } from "../bundle/Card";
import { ProblemRows } from "../bundle/ImportPanel";
import { WorkingLine } from "../parts/WorkingLine";

// The reference scheme of the build (slice 11 Task 15): a bundle that Assist exported. It is optional. The browser reads
// it, and nothing leaves the browser. A bundle with a problem gives its problems, and the build keeps the reference
// that it had, if any.

export const REFERENCE_TEXT = {
  title: "Reference scheme (optional)",
  none: "No reference scheme.",
  note: "Load the bundle of a scheme that Assist exported.",
  more: "What the build uses from it",
  lead: "Load the bundle of a scheme that Assist exported. The build copies its fixed pages and its risk groups, and it uses its category, insurers, and settings. It copies no rule, endorsement, document, or rating.",
  input: "Reference bundle",
  choose: "Choose a reference bundle",
  other: "Choose another reference bundle",
  kinds: "A zip, or manifest.json with all its batch files.",
  reading: "Assist is checking the reference bundle.",
  loaded: (name: string, environment: string) => `The build uses "${name}" from ${environment}.`,
  facts: ({ exported, source }: LoadedReference) => `Scheme id ${String(source.schemeId)}, ${exported.questionSetVersion} question set, exported ${new Date(exported.readAt).toLocaleDateString("en-GB")}.`,
  remove: "Remove the reference scheme",
  refused: "Assist cannot use this reference bundle:",
  kept: (name: string) => `The build still uses "${name}". Nothing changed.`,
  without: "The build has no reference scheme now. You can go on without one, or choose another bundle.",
} as const;

// onRemove gets what to do after the removal, because the panel can ask first.

export function ReferenceStep({ state: { loaded, reading, failed }, lead = REFERENCE_TEXT.lead, note = REFERENCE_TEXT.note, fold, onFiles, onRemove }: { state: ReferenceState; lead?: string; note?: string; fold?: CardFold | undefined; onFiles: (files: File[]) => void; onRemove: (done: () => void) => void }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  return (
    <Card title={REFERENCE_TEXT.title} fold={fold}>
      <p className="compare__note">{note}</p>
      {reading && <WorkingLine text={REFERENCE_TEXT.reading} />}
      {loaded && (
        <div role="status">
          <p className="banner banner--all-done">{REFERENCE_TEXT.loaded(loaded.source.schemeName, loaded.exported.environment)}</p>
          <p className="compare__note">{REFERENCE_TEXT.facts(loaded)}</p>
        </div>
      )}
      {failed && (
        <div role="alert">
          <p className="error">{[REFERENCE_TEXT.refused, ...(failed.kind === "files" ? [REFUSAL_TEXT[failed.refusal]] : failed.kind === "unusable" ? [failed.text] : [])].join(" ")}</p>
          {failed.kind === "bundle" && <ProblemRows checked={failed.checked} />}
          <p className="compare__note">{loaded ? REFERENCE_TEXT.kept(loaded.source.schemeName) : REFERENCE_TEXT.without}</p>
        </div>
      )}
      {/* The button stays on while a bundle loads, because a button that goes off loses the focus. A newer load replaces an
          older one. */}
      <div className="export-row">
        <button ref={choose} type="button" className="small-button" onClick={() => input.current?.click()}>
          {loaded ? REFERENCE_TEXT.other : REFERENCE_TEXT.choose}
        </button>
        {loaded && (
          <button
            type="button"
            className="small-button"
            // This button goes, so the focus goes to the one that stays.
            onClick={() => onRemove(() => choose.current?.focus())}
          >
            {REFERENCE_TEXT.remove}
          </button>
        )}
      </div>
      <label htmlFor={inputId} className="visually-hidden">
        {REFERENCE_TEXT.input}
      </label>
      <input
        id={inputId}
        name="reference-bundle"
        ref={input}
        type="file"
        multiple
        accept=".zip,.json,.md,application/zip,application/json"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          if (files.length > 0) onFiles(files);
          event.target.value = "";
        }}
      />
      <p className="compare__note">{REFERENCE_TEXT.kinds}</p>
      <details className="submission-drop__more">
        <summary>{REFERENCE_TEXT.more}</summary>
        <p className="compare__note">{lead}</p>
      </details>
    </Card>
  );
}
