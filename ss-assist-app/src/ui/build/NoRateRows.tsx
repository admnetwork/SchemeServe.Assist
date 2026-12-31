import type { RatingItem } from "../../domain/build/ratings/items";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { RATING_TEXT, valueText } from "./rating-editor-words";

// The rows of a table for an option or a number that the specification does not give. Each one has its default, until the person gives it the
// rate of another row here, or types a rate in the table.
export function NoRateRows({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const read = job.review.read.items.find(({ id }) => id === item.id);
  const open = (read?.cells ?? []).flatMap(({ noRate, label }, index) => (noRate === undefined ? [] : [{ noRate, label, index }]));
  if (read === undefined || open.length === 0) return null;
  const rates = read.cells.flatMap((_, index) => {
    const cell = item.cells[index]!;
    return cell.state === "built" && !open.some((one) => one.index === index) ? [{ index, cell }] : [];
  });
  return (
    <fieldset className="rating-switch">
      <legend className="export-card__label">{RATING_TEXT.noRate}</legend>
      {open.map(({ noRate, label, index }) => {
        const now = item.cells[index]!;
        const same = now.state === "built" ? rates.find(({ cell }) => valueText(cell) === valueText(now)) : undefined;
        const hasNone = read.cells[index]!.state === "not-built";
        const pick = (to: string) => {
          const from = rates.find((one) => String(one.index) === to)?.cell;
          if (to === "none") job.undoPart(item.id, index, "value");
          else if (to === "refer") job.typeResult(item.id, index, "Refer");
          else if (from?.state === "built") job.typeResult(item.id, index, `${from.discount ? "-" : ""}${from.value}`);
        };
        return (
          <label key={index} className="rating-switch__option">
            <span>{job.say(noRate)}</span>{" "}
            <select aria-label={`Rate for ${label}`} value={now.state === "refer" ? "refer" : now.state !== "built" ? "none" : same === undefined ? "own" : String(same.index)} onChange={({ target }) => pick(target.value)}>
              {hasNone && <option value="none">{RATING_TEXT.noLoadingDefault}</option>}
              <option value="refer">{hasNone ? RATING_TEXT.referOnly : RATING_TEXT.referDefault}</option>
              {now.state === "built" && same === undefined && <option value="own">{`Your value: ${valueText(now)}`}</option>}
              {rates.map(({ index: at, cell }) => (
                <option key={at} value={String(at)}>{`${cell.label}: ${valueText(cell)}`}</option>
              ))}
            </select>
          </label>
        );
      })}
      <span className="compare__note">{RATING_TEXT.noRateNote}</span>
    </fieldset>
  );
}
