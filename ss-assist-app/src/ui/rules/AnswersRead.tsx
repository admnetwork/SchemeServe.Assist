import { useState, type ReactNode } from "react";
import type { QuestionTexts } from "../../domain/rules/words";
import type { LoadedView } from "../../jobs/rules/rule-test-choices";
import { Chevron } from "../icons";
import { plural } from "../text";

// The answers of the case that the conditions of the last run read, in the card of the case in Context. Artboard R06 (row RT9
// of slice 19). They come from React state, with the values on the case. A Set Answer of the run does not change them.

const SHOWN = 6;

function AnswersRead({ view, names }: { view: LoadedView; names: QuestionTexts }) {
  const [all, setAll] = useState(false);
  const read = view.result?.answersRead ?? [];
  const shown = all ? read : read.slice(0, SHOWN);
  return (
    <div className="answers-read">
      <p className="answers-read__head">
        <strong>Current answers the rules read</strong> {`${read.length} of ${plural(view.read.answers.length, "answer", "answers")}`}
      </p>
      {shown.length > 0 && (
        <dl className="answers-read__list">
          {shown.map(({ questionName, value }) => (
            <div key={questionName}>
              <dt>{names.get(questionName) ?? <code>{questionName}</code>}</dt>
              <dd>{value === null || value === "" ? "empty" : <code>{value}</code>}</dd>
            </div>
          ))}
        </dl>
      )}
      {read.length > shown.length && (
        <button type="button" className="export-link" onClick={() => setAll(true)}>
          <Chevron open />
          Show all {read.length} answers the rules read
        </button>
      )}
    </div>
  );
}

// The content of the card of the case, or undefined when no run shows a result.
export function answersReadInside(view: LoadedView | undefined, names: QuestionTexts): { sourceId: string; content: ReactNode } | undefined {
  if (view === undefined || view.result === null || view.result.refused !== null) return undefined;
  return { sourceId: view.source.id, content: <AnswersRead key={view.openId} view={view} names={names} /> };
}
