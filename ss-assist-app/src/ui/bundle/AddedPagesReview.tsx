import { useId } from "react";
import { ADD_PAGES_TEXT, type QuestionClash } from "../../domain/bundle/add-pages";
import { fieldName } from "./field-name";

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
  const titleId = useId();
  if (clashes.length === 0) return null;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {ADD_PAGES_TEXT.title}
      </h2>
      <p className="compare__note">{ADD_PAGES_TEXT.lead(schemeId)}</p>
      <ul className="mapping-list" aria-label={ADD_PAGES_TEXT.title}>
        {clashes.map((clash) => {
          const ok = clash.newName !== undefined && clash.problem === undefined;
          return (
            <li key={`${clash.page}:${clash.name}`} className={`mapping-row mapping-row--${ok ? "matched" : "unresolved"}`} aria-label={`Question ${clash.name}`}>
              <div className="mapping-row__head">
                <span className="mapping-row__name">{clash.name}</span>
                {ok && <span className="mapping-row__target-name">{clash.newName}</span>}
              </div>
              <p className="compare__note">{ADD_PAGES_TEXT.onPage(clash.pageLabel)}</p>
              {clash.problem !== undefined && <p className="compare__note">{clash.problem}</p>}
              {clash.newName === undefined && <p className="compare__note">{ADD_PAGES_TEXT.clash(clash.name, schemeId)}</p>}
              <div className="export-row">
                <input
                  type="text"
                  className="mapping-row__picker"
                  name={fieldName("page-rename", clash.name)}
                  aria-label={ADD_PAGES_TEXT.field(clash.name)}
                  value={clash.newName ?? ""}
                  onChange={(event) => onRename(clash.name, event.target.value)}
                />
                <button type="button" className="small-button" onClick={() => onLeaveOut([clash.page])}>
                  {ADD_PAGES_TEXT.leaveOut(clash.pageLabel)}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
