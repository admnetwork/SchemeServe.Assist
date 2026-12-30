import { ADD_PAGES_TEXT, type QuestionClash } from "../../domain/bundle/add-pages";
import { plural } from "../text";
import { Card } from "./Card";
import { fieldName } from "./field-name";
import { Arrow, StateMark, StatePill } from "./ReviewLine";
import { useStepFold } from "./useStepFold";

// The new names of an import that adds pages to an existing scheme, slice 10 Task 18. It lists each question of a new
// page whose name the question set of the target has. The person gives each one a new name, or leaves out its page.
// The plan checks each name and gives the problem (add-pages.ts). The review uses the parts of the mapping review. No
// design brief.

export type AddedPagesReviewProps = {
  schemeId: number;
  clashes: readonly QuestionClash[];
  onRename: (name: string, newName: string) => void;
  // Leave out these pages, by plan unit key.
  onLeaveOut: (keys: string[]) => void;
};

export function AddedPagesReview({ schemeId, clashes, onRename, onLeaveOut }: AddedPagesReviewProps) {
  const open = clashes.filter(({ newName, problem }) => newName === undefined || problem !== undefined).length;
  const fold = useStepFold({
    isDone: false,
    canFold: true,
    line: plural(clashes.length, "question name", "question names"),
    problem: open > 0 ? `${plural(open, "name needs", "names need")} a change` : undefined,
  });
  if (clashes.length === 0) return null;
  return (
    <Card title={ADD_PAGES_TEXT.title} fold={fold}>
      <p className="compare__note">{ADD_PAGES_TEXT.lead(schemeId)}</p>
      <ul className="map-list" aria-label={ADD_PAGES_TEXT.title}>
        {clashes.map((clash) => {
          const ok = clash.newName !== undefined && clash.problem === undefined;
          const state = ok ? "matched" : "unresolved";
          return (
            <li key={`${clash.page}:${clash.name}`} className={`map-row map-row--${state}`} aria-label={`Question ${clash.name}`}>
              <div className="map-row__head">
                <StateMark state={state} />
                <span className="map-row__name">{clash.name}</span>
                {ok && (
                  <>
                    <Arrow />
                    <span className="map-row__target">{clash.newName}</span>
                  </>
                )}
                <span className="map-row__end">
                  <StatePill state={state} />
                </span>
              </div>
              <div className="map-row__body">
                <p className="map-row__text">{ADD_PAGES_TEXT.onPage(clash.pageLabel)}</p>
                {clash.problem !== undefined && <p className="map-row__text">{clash.problem}</p>}
                {clash.newName === undefined && <p className="map-row__text">{ADD_PAGES_TEXT.clash(clash.name, schemeId)}</p>}
                <div className="map-row__choices">
                  <input
                    type="text"
                    className="input"
                    name={fieldName("page-rename", clash.name)}
                    aria-label={ADD_PAGES_TEXT.field(clash.name)}
                    value={clash.newName ?? ""}
                    onChange={(event) => onRename(clash.name, event.target.value)}
                  />
                  <button type="button" className="small-button" onClick={() => onLeaveOut([clash.page])}>
                    {ADD_PAGES_TEXT.leaveOut(clash.pageLabel)}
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
