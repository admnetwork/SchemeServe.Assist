import type { RatingItem } from "../../domain/build/ratings/items";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { RATING_TEXT, valueText } from "./rating-editor-words";

// The rows of a table for an option or a number that the specification does not give. Each one has its default, until the person gives it the
// rate of another row here, or types a rate in the table.
export function NoRateRows({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const read = job.review.read.items.find(({ id }) => id === item.id);
  const open = (read?.cells ?? []).flatMap(({ noRate, above, label }, index) => (noRate === undefined ? [] : [{ noRate, above, label, index }]));
  if (read === undefined || open.length === 0) return null;
  const rates = read.cells.flatMap((_, index) => {
    const cell = item.cells[index]!;
    return cell.state === "built" && !open.some((one) => one.index === index) ? [{ index, cell }] : [];
  });
  return (
    <fieldset className="rating-switch">
      <legend className="export-card__label">{RATING_TEXT.noRate}</legend>
      <div className="rating-switch__rates">
        {open.map(({ noRate, above, label, index }) => {
          const now = item.cells[index]!;
          const same = now.state === "built" ? rates.find(({ cell }) => valueText(cell) === valueText(now)) : undefined;
          const hasNone = read.cells[index]!.state === "not-built";
          const isDiscount = rates.length > 0 && rates.every(({ cell }) => cell.discount);
          const words = above === undefined ? { none: RATING_TEXT.noLoading, refer: RATING_TEXT.referOnly } : RATING_TEXT.above(above, isDiscount);
          const pick = (to: string) => {
            const from = rates.find((one) => String(one.index) === to)?.cell;
            if (to === "none") job.setNoLoading(item.id, index);
            else if (to === "refer") job.typeResult(item.id, index, "Refer");
            else if (from?.state === "built") job.typeResult(item.id, index, `${from.discount ? "-" : ""}${from.value}`);
          };
          return (
            <label key={index} className="rating-switch__option">
              <span>{job.say(noRate)}</span>{" "}
              <select aria-label={`Rate for ${label}`} value={now.state === "refer" ? "refer" : now.state !== "built" ? "none" : same === undefined ? "own" : String(same.index)} onChange={({ target }) => pick(target.value)}>
                {(hasNone || above !== undefined) && <option value="none">{`${words.none}${hasNone ? RATING_TEXT.isDefault : ""}`}</option>}
                <option value="refer">{`${words.refer}${hasNone ? "" : RATING_TEXT.isDefault}`}</option>
                {now.state === "built" && same === undefined && <option value="own">{`Your value: ${valueText(now)}`}</option>}
                {rates.map(({ index: at, cell }) => (
                  <option key={at} value={String(at)}>{`${cell.label}: ${valueText(cell)}`}</option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <span className="compare__note">{RATING_TEXT.noRateNote}</span>
    </fieldset>
  );
}

// The same choice beside the note about these numbers: no loading above the last band, or a referral.
export function AboveChoices({ job }: { job: RatingEdits }) {
  const rows = job.review.spec.items.flatMap((item) => {
    const discounts = item.cells.flatMap((cell) => (cell.state === "built" ? [cell.discount === true] : []));
    return item.cells.flatMap(({ above, state, label }, index) => (above === undefined ? [] : [{ item, index, isNone: state === "not-built", name: `${item.label}, ${label}`, words: RATING_TEXT.above(above, discounts.length > 0 && !discounts.includes(false)) }]));
  });
  return (
    <>
      {rows.map(({ item, index, isNone, name, words }) => (
        <fieldset key={`${item.id} ${index}`} className="rating-switch rating-switch--row">
          <legend>{name}</legend>
          {[false, true].map((none) => (
            <label key={String(none)} className="rating-switch__option">
              <input type="radio" name={`above ${item.id} ${index}`} checked={isNone === none} onChange={() => (none ? job.setNoLoading(item.id, index) : job.typeResult(item.id, index, "Refer"))} /> {none ? words.none : words.refer}
            </label>
          ))}
        </fieldset>
      ))}
    </>
  );
}
