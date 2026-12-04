import { useId } from "react";
import { QUESTION_MAP_TEXT, type QuestionNameRow } from "../../domain/bundle/question-map";
import { fieldName } from "./field-name";

// The question-name review of an import into an existing scheme, slice 10 Task 5. It lists each name that a kept rule
// tests and that the published question set of the target scheme does not have. The person maps each name to a
// question of the published set, or leaves out the rules that test it. The suggestions come from code: an exact name,
// then a case or whitespace variant (question-map.ts). The review uses the parts of the mapping review. No design brief.
// Slice 10 Task 16: a row shows the choice that the import map saved in an earlier run, and why the plan does not use
// it when the published set does not have its target name.

export type QuestionMapReviewProps = {
  schemeId: number;
  rows: readonly QuestionNameRow[];
  // The form names of the published set of the target scheme.
  published: readonly string[];
  // The choice of the person. Undefined clears it.
  onMap: (name: string, target: string | undefined) => void;
  // Leave out these rules, by plan unit key.
  onLeaveOut: (keys: string[]) => void;
};

// Slice 10 Task 16: the note of a choice that the import map saved in an earlier run.
function earlierText(row: QuestionNameRow, schemeId: number): string | undefined {
  if (!row.earlier) return undefined;
  if (row.target === undefined) return row.earlier.usable ? QUESTION_MAP_TEXT.savedCleared(row.earlier.target) : QUESTION_MAP_TEXT.savedGone(row.earlier.target, schemeId);
  return row.target === row.earlier.target ? QUESTION_MAP_TEXT.savedUsed(row.earlier.target) : QUESTION_MAP_TEXT.savedReplaced(row.earlier.target);
}

export function QuestionMapReview({ schemeId, rows, published, onMap, onLeaveOut }: QuestionMapReviewProps) {
  const titleId = useId();
  if (rows.length === 0) return null;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {QUESTION_MAP_TEXT.title}
      </h2>
      <p className="compare__note">{QUESTION_MAP_TEXT.lead(schemeId)}</p>
      <ul className="mapping-list" aria-label={QUESTION_MAP_TEXT.title}>
        {rows.map((row) => (
          <li key={row.name} className={`mapping-row mapping-row--${row.target === undefined ? "unresolved" : "matched"}`} aria-label={`Question ${row.name}`}>
            <div className="mapping-row__head">
              <span className="mapping-row__name">{row.name}</span>
              {row.target !== undefined && <span className="mapping-row__target-name">{row.target}</span>}
            </div>
            <p className="compare__note">{row.target === undefined ? QUESTION_MAP_TEXT.notMapped : QUESTION_MAP_TEXT.mapped(row.target)}</p>
            {row.earlier && <p className="compare__note">{earlierText(row, schemeId)}</p>}
            <p className="compare__note">{QUESTION_MAP_TEXT.testedBy(row.rules.map(({ label }) => label))}</p>
            <div className="export-row">
              <select
                className="mapping-row__picker"
                name={fieldName("question", row.name)}
                aria-label={QUESTION_MAP_TEXT.choose(row.name)}
                value={row.target ?? ""}
                onChange={(event) => onMap(row.name, event.target.value === "" ? undefined : event.target.value)}
              >
                <option value="">{QUESTION_MAP_TEXT.none}</option>
                {row.suggestions.length > 0 && (
                  <optgroup label={QUESTION_MAP_TEXT.suggested}>
                    {row.suggestions.map((name) => (
                      <option key={`s:${name}`} value={name}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={QUESTION_MAP_TEXT.all}>
                  {published.map((name) => (
                    <option key={`p:${name}`} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <button type="button" className="small-button" onClick={() => onLeaveOut(row.rules.map(({ key }) => key))}>
                {QUESTION_MAP_TEXT.leaveOut(row.name)}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
