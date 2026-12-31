import { useId, useRef } from "react";
import type { LoadedReference, ReferenceRead } from "../../domain/build/reference-bundle";
import { REFUSAL_TEXT } from "../../jobs/import/problem-words";
import { ProblemRows } from "../bundle/ImportPanel";
import { WorkingLine } from "../parts/WorkingLine";

// The reference scheme of the build (slice 11 Task 15): a bundle that Assist exported. It is optional. The browser reads
// it, and nothing leaves the browser. A bundle with a problem gives its problems, and the build keeps the reference
// that it had, if any.

export const REFERENCE_TEXT = {
  title: "Reference scheme (optional)",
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
// loaded stays while Assist reads another bundle, and when Assist refuses that bundle.
export type ReferenceState = { loaded?: LoadedReference; reading: boolean; failed?: Extract<ReferenceRead, { ok: false }> };

export function ReferenceStep({ state: { loaded, reading, failed }, lead = REFERENCE_TEXT.lead, onFiles, onRemove }: { state: ReferenceState; lead?: string; onFiles: (files: File[]) => void; onRemove: (done: () => void) => void }) {
  const titleId = useId();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {REFERENCE_TEXT.title}
      </h2>
      <p className="compare__note">{lead}</p>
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
    </section>
  );
}
