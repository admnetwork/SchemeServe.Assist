import { useId } from "react";
import type { NoPriceView } from "../../domain/build/rules/no-price-rules";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { BLOCKS } from "./RatingDecisions";
import { noPriceLine, RATING_TEXT } from "./rating-editor-words";

// The covers that the client can choose and that have no price (slice 12 Part B Task 26b). A case with one refers to an underwriter, and
// the person can take each rule out. With no one level in the rules, the person gives the level here.

const LEVELS = Array.from({ length: 10 }, (_, index) => index + 1);
// The switch has no effect on a cover that a rule of the specification refers, and on one that no rule can refer.
const hasSwitch = ({ state }: NoPriceView) => state === "refers" || state === "needs-level" || state === "without";

export function RatingNoPrice({ job: { review, settings, setSettings } }: { job: RatingEdits }) {
  const id = useId();
  const { noPrice } = review;
  if (noPrice.length === 0) return null;
  const { pricedWithout, noPriceLevel } = settings;
  const choose = (cover: string, isWithout: boolean) => setSettings({ pricedWithout: isWithout ? [...pricedWithout, cover] : pricedWithout.filter((one) => one !== cover) });
  const needsLevel = noPrice.some(({ state }) => state === "needs-level");
  return (
    <section className="export-card" aria-labelledby={id}>
      <h3 id={id} className="export-card__title">
        {RATING_TEXT.noPrice}
      </h3>
      <p className="compare__note">{RATING_TEXT.noPriceNote}</p>
      {(needsLevel || noPriceLevel !== undefined) && (
        <div className="rating-switch rating-switch--row" {...(needsLevel ? BLOCKS : {})}>
          <label className="rating-switch__option">
            {RATING_TEXT.noPriceLevel}
            <select className="input" value={noPriceLevel ?? ""} onChange={({ target }) => setSettings({ noPriceLevel: target.value === "" ? undefined : Number(target.value) })}>
              <option value="">{RATING_TEXT.noLevel}</option>
              {LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {noPrice.map((view) => (
        <div key={view.cover}>
          {hasSwitch(view) ? (
            <fieldset className="rating-switch rating-switch--row">
              <legend className="export-card__label">{view.cover}</legend>
              {[false, true].map((isWithout) => (
                <label key={String(isWithout)} className="rating-switch__option">
                  <input type="radio" name={`${id} ${view.cover}`} checked={(view.state === "without") === isWithout} onChange={() => choose(view.cover, isWithout)} /> {isWithout ? RATING_TEXT.without : RATING_TEXT.refer}
                </label>
              ))}
            </fieldset>
          ) : (
            <span className="export-card__label">{view.cover}</span>
          )}
          <p className="compare__note">{noPriceLine(view)}</p>
        </div>
      ))}
    </section>
  );
}
