import { useMemo } from "react";
import { QUESTION_MAP_TEXT, type QuestionNameRow } from "../../domain/bundle/question-map";
import { savedNameText } from "../../jobs/import/words";
import { plural } from "../text";
import { Card } from "./Card";
import { fieldName } from "./field-name";
import { Arrow, StateMark, StatePill } from "./ReviewLine";
import { SearchPicker, type PickItem } from "./SearchPicker";
import { useStepFold } from "./useStepFold";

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

const itemOf = (name: string): PickItem => ({ value: name, label: name });

export function QuestionMapReview({ schemeId, rows, published, onMap, onLeaveOut }: QuestionMapReviewProps) {
  const items = useMemo(() => published.map(itemOf), [published]);
  const open = rows.filter(({ target }) => target === undefined).length;
  const fold = useStepFold({
    isDone: false,
    canFold: true,
    line: plural(rows.length, "question name", "question names"),
    problem: open > 0 ? `${plural(open, "question", "questions")} not mapped` : undefined,
  });
  if (rows.length === 0) return null;
  return (
    <Card title={QUESTION_MAP_TEXT.title} fold={fold}>
      <p className="compare__note">{QUESTION_MAP_TEXT.lead(schemeId)}</p>
      <ul className="map-list" aria-label={QUESTION_MAP_TEXT.title}>
        {rows.map((row) => {
          const state = row.target === undefined ? "unresolved" : "matched";
          return (
            <li key={row.name} className={`map-row map-row--${state}`} aria-label={`Question ${row.name}`}>
              <div className="map-row__head">
                <StateMark state={state} />
                <span className="map-row__name">{row.name}</span>
                {row.target !== undefined && (
                  <>
                    <Arrow />
                    <span className="map-row__target">{row.target}</span>
                  </>
                )}
                <span className="map-row__end">
                  <StatePill state={state} />
                </span>
              </div>
              <div className="map-row__body">
                <p className="map-row__text">{row.target === undefined ? QUESTION_MAP_TEXT.notMapped : QUESTION_MAP_TEXT.mapped(row.target)}</p>
                {row.earlier && <p className="map-row__text">{savedNameText(row, schemeId)}</p>}
                <p className="map-row__text">{QUESTION_MAP_TEXT.testedBy(row.rules.map(({ label }) => label))}</p>
                <div className="map-row__choices">
                  <SearchPicker
                    label={QUESTION_MAP_TEXT.choose(row.name)}
                    name={fieldName("question", row.name)}
                    items={items}
                    suggested={{ title: QUESTION_MAP_TEXT.suggested, allTitle: QUESTION_MAP_TEXT.all, items: row.suggestions.map(itemOf) }}
                    value={row.target ?? ""}
                    placeholder={QUESTION_MAP_TEXT.none}
                    onPick={(name) => onMap(row.name, name === "" ? undefined : name)}
                  />
                  <button type="button" className="small-button" onClick={() => onLeaveOut(row.rules.map(({ key }) => key))}>
                    {QUESTION_MAP_TEXT.leaveOut(row.name)}
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
