import type { RatingEdits, RatingRow } from "../../jobs/build/useRatingEdits";
import { EXAMPLE_IPT_RATE } from "../../domain/build/ratings/review";
import { editPlaceText, editValue, RATING_TEXT } from "./rating-editor-words";

// What only the person can decide. It comes before the prices and the tables: a change that a new read crosses, a missing IPT rate, a cell
// with no value, and a question of the checks.

export function RatingDecisions({ job, goTo }: { job: RatingEdits; goTo: (row: RatingRow) => void }) {
  const { review } = job;
  const itemOf = (id: string) => review.shown.items.find((item) => item.id === id);
  const crossed = review.places.filter(({ state }) => state !== "applied");
  const reasons = review.rating.ok || review.faults.length > 0 ? [] : review.rating.reasons;
  if (crossed.length + review.open.length + reasons.length === 0) return null;
  return (
    <section className="export-card rating-decisions" aria-label={RATING_TEXT.decisions}>
      <h3 className="export-card__title">{RATING_TEXT.decisions}</h3>
      {reasons.length > 0 && (
        <p className="error" role="alert">
          {RATING_TEXT.notBuilt} {reasons.join(" ")}
        </p>
      )}
      <ul className="rating-decisions__list">
        {crossed.map((place) => {
          const { key, edit } = place;
          const own = "to" in edit ? editValue(edit, edit.to) : "";
          const name = editPlaceText(edit, itemOf(edit.item));
          if (place.state !== "spec-changed") {
            return (
              <li key={key}>
                <span>{`Your change of ${name} has no place now${own === "" ? "" : `: ${own}`}.`}</span>
                <button type="button" className="small-button" onClick={() => job.undo(key)}>
                  {RATING_TEXT.removeChange}
                </button>
              </li>
            );
          }
          const now = editValue(edit, place.now);
          return (
            <li key={key}>
              <span>{`${name}: you have ${own}, and the specification now has ${now}.`}</span>
              <button type="button" className="small-button" onClick={() => job.keep(key)}>
                Keep {own}
              </button>
              <button type="button" className="small-button" onClick={() => job.undo(key)}>
                Use {now}
              </button>
            </li>
          );
        })}
        {review.open.map(({ kind, item, label, reason, cell }) => {
          const place = itemOf(item)?.label;
          return (
            <li key={`${kind} ${item} ${label} ${reason}`}>
              <span>
                <strong>{place === undefined || place === label ? label : `${place}, ${label}`}</strong>: {reason} {kind === "ipt" && RATING_TEXT.examplesIpt}
              </span>
              {kind === "ipt" && cell !== undefined && (
                <button type="button" className="primary-button primary-button--small" onClick={() => void job.typeResult(item, cell, EXAMPLE_IPT_RATE)}>
                  {RATING_TEXT.useIpt}
                </button>
              )}
              {cell !== undefined && (
                <button type="button" className="small-button" onClick={() => goTo({ item, cell })}>
                  Go to {label}
                </button>
              )}
              {kind === "check" && (
                <button type="button" className="small-button" onClick={() => job.agree(item, reason)}>
                  {RATING_TEXT.agree}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
