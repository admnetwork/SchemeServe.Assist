import { useId, useState, type FormEvent } from "react";
import type { EnvironmentName } from "../../domain/environments";
import { WorkingLine } from "../parts/WorkingLine";
import type { TargetMode } from "../../jobs/import/useImportReview";
import { TARGET_RESULT_TEXT } from "../../jobs/import/words";
import { Card, type CardFold } from "./Card";
import type { TargetRead, TargetSearch } from "../../jobs/import/useTargetScheme";

// The choice of the target of an import, slice 10 Task 4. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A,
// "The target". "A new scheme" is the import of slice 7. "An existing scheme" finds a scheme of the target by name or
// id, and Assist reads it. When the import map of the bundle names an existing target, the choice is fixed to it, so
// that a later batch adds to the same scheme. When an earlier run created the scheme, the import goes on in it: the card
// names the scheme and gives no choice. The panel uses the existing parts of the import panel. No design brief.

export const TARGET_CHOICE_TEXT = {
  ...TARGET_RESULT_TEXT,
  title: "Import into",
  newScheme: "A new scheme",
  existingScheme: "An existing scheme",
  field: "Scheme name or id",
  hint: "Type part of the name, or the scheme id.",
  find: "Find",
  pick: (name: string, id: number) => `Import into ${name} (id ${id})`,
  readAgain: "Read again",
} as const;

export type TargetChoiceProps = {
  environment: EnvironmentName;
  mode: TargetMode;
  onMode: (mode: TargetMode) => void;
  // The scheme that the import map names as the existing target. The choice is then fixed to it.
  fixedId?: number;
  // The scheme that an earlier run created, from the import map.
  continued?: { name: string; schemeId: number } | undefined;
  search: TargetSearch;
  onFind: (text: string) => void;
  onPick: (schemeId: number) => void;
  read: TargetRead | undefined;
  onReadAgain: () => void;
  // Slice 12 Task 10b: false for a bundle with no rules, so that the text does not talk about rules. Default true.
  hasRules?: boolean;
  // The fold of the finished step.
  fold?: CardFold | undefined;
};

export function TargetChoice({ environment, mode, onMode, fixedId, continued, search, onFind, onPick, read, onReadAgain, hasRules = true, fold }: TargetChoiceProps) {
  const fieldId = useId();
  const hintId = useId();
  const [text, setText] = useState("");
  const fixed = fixedId !== undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() !== "") onFind(text);
  }

  if (continued) {
    return (
      <Card title={TARGET_CHOICE_TEXT.title} fold={fold}>
        <p>{TARGET_CHOICE_TEXT.continues(continued.name, continued.schemeId)}</p>
        <p className="compare__note">{TARGET_CHOICE_TEXT.continuesNote}</p>
      </Card>
    );
  }

  return (
    <Card title={TARGET_CHOICE_TEXT.title} fold={fold}>
      <fieldset className="export-choices">
        <legend className="visually-hidden">{TARGET_CHOICE_TEXT.title}</legend>
        {(["new", "existing"] as const).map((value) => (
          <label key={value} className="export-grid__item">
            <input type="radio" name="import-target" value={value} checked={mode === value} disabled={fixed} onChange={() => onMode(value)} />
            {value === "new" ? TARGET_CHOICE_TEXT.newScheme : TARGET_CHOICE_TEXT.existingScheme}
          </label>
        ))}
      </fieldset>
      {mode === "existing" && (
        <>
          <p className="compare__note">{hasRules ? TARGET_CHOICE_TEXT.existingNote : TARGET_CHOICE_TEXT.existingNoteNoRules}</p>
          {fixed ? (
            <p className="compare__note">{TARGET_CHOICE_TEXT.fixed(fixedId, environment)}</p>
          ) : (
            <>
              <form className="export-row" onSubmit={submit}>
                <label className="field__label" htmlFor={fieldId}>
                  {TARGET_CHOICE_TEXT.field}
                </label>
                <input id={fieldId} className="input" type="search" autoComplete="off" aria-describedby={hintId} value={text} onChange={(event) => setText(event.target.value)} />
                <button type="submit" className="small-button">
                  {TARGET_CHOICE_TEXT.find}
                </button>
                <span className="field__hint" id={hintId}>
                  {TARGET_CHOICE_TEXT.hint}
                </span>
              </form>
              {search.status === "finding" && <WorkingLine text={TARGET_CHOICE_TEXT.finding} className="compare__note" />}
              {search.status === "failed" && (
                <p className="error" role="alert">
                  {search.message}
                </p>
              )}
              {search.status === "done" && search.items.length === 0 && <p className="compare__note">{TARGET_CHOICE_TEXT.none}</p>}
              {search.status === "done" && search.items.length > 0 && (
                <ul className="map-list" aria-label="Schemes found">
                  {search.items.map((item) => (
                    <li key={item.schemeId} className="map-row">
                      <button type="button" className="small-button" aria-pressed={read?.schemeId === item.schemeId} onClick={() => onPick(item.schemeId)}>
                        {TARGET_CHOICE_TEXT.pick(item.name, item.schemeId)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {search.status === "done" && search.full && <p className="compare__note">{TARGET_CHOICE_TEXT.full}</p>}
            </>
          )}
          {read?.status === "reading" && <WorkingLine text={TARGET_CHOICE_TEXT.reading(read.schemeId)} className="compare__note" />}
          {read?.status === "failed" && (
            <div className="export-row">
              <p className="error" role="alert">
                {read.reason}
              </p>
              <button type="button" className="small-button" onClick={onReadAgain}>
                {TARGET_CHOICE_TEXT.readAgain}
              </button>
            </div>
          )}
          {read?.status === "ready" && (
            <>
              <p className="banner banner--all-done">{TARGET_CHOICE_TEXT.summary(read.target)}</p>
              {read.target.published === null && <p className="compare__note">{hasRules ? TARGET_CHOICE_TEXT.noPublished : TARGET_CHOICE_TEXT.noPublishedNoRules}</p>}
            </>
          )}
        </>
      )}
    </Card>
  );
}
