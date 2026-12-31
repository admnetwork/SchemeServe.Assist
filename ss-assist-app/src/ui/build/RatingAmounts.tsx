import { amountLine, type AmountRow } from "../../domain/build/ratings/rate-base";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { RATING_TEXT } from "./rating-editor-words";

// The amount that each price multiplies (slice 12 Part B Task 24). Each row has the way to correct it: another question for the amount, or
// only one of the parts that add up.
export function RatingAmounts({ job, rows, label }: { job: RatingEdits; rows: readonly AmountRow[]; label: string }) {
  const placeOf = (key: string) => job.review.places.find((place) => place.key === key)?.edit;
  return (
    <ul className="rating-decisions__texts" aria-label={label}>
      {rows.map((row) => (
        // The amount changes in the row, so it is not in the key. The focus then stays in the list of amounts.
        <li key={`${row.cover} ${row.parts[0]?.kind === "count" ? row.parts[0].item : ""}`}>
          <span>{amountLine(row)}</span>
          {row.parts.map((part) => {
            const name = row.parts.length > 1 ? part.item : row.cover;
            return (
              part.choices.length > 0 && (
                <label key={part.item} className="rating-switch__option">
                  {row.parts.length > 1 ? `${RATING_TEXT.amount}, ${part.item}` : RATING_TEXT.amount}
                  <select className="input" aria-label={RATING_TEXT.amountOf(name)} value={part.question} onChange={({ target }) => job.setAmount(part, target.value)}>
                    <option value={part.question}>{part.text}</option>
                    {part.choices.map(({ question, text }) => (
                      <option key={question} value={question}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              )
            );
          })}
          {row.parts.map(
            ({ item, limits }) =>
              limits && (
                <label key={item} className="rating-switch__option">
                  {RATING_TEXT.limits}
                  <select className="input" aria-label={RATING_TEXT.limitsOf(item)} value={limits.question} onChange={({ target }) => job.setLimits(item, target.value === limits.was)}>
                    {limits.choices.map(({ question, text }) => (
                      <option key={question} value={question}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              ),
          )}
          {row.parts.length > 1 &&
            row.parts.map((part) => (
              <button key={part.item} type="button" className="small-button" onClick={() => job.setOnePart(row.cover, part.item)}>
                {RATING_TEXT.useOnly(part.text)}
              </button>
            ))}
          {row.undo.map((key) => {
            const edit = placeOf(key);
            const words = edit?.kind === "amount" || edit?.kind === "count" ? RATING_TEXT.backTo(job.textOf(edit.was)) : RATING_TEXT.addAgain;
            return (
              <button key={key} type="button" className="small-button" aria-label={`${words}: ${row.cover}`} onClick={() => job.undo(key)}>
                {words}
              </button>
            );
          })}
        </li>
      ))}
    </ul>
  );
}
