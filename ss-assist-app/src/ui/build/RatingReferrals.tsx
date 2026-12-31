import { useId } from "react";
import type { NoPriceView } from "../../domain/build/rules/no-price-rules";
import type { ReferCellView } from "../../domain/build/rules/refer-cells";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { BLOCKS } from "./RatingDecisions";
import { More } from "./RatingMore";
import { cellLine, noPriceLine, RATING_TEXT } from "./rating-editor-words";

// The covers with no price and the cells that refer (slice 12 Part B Tasks 26b and 26c). By default, each such case refers to an
// underwriter, and the person can take each rule out. With no one level in the rules, the person gives the level here.

const LEVELS = Array.from({ length: 10 }, (_, index) => index + 1);
// The switch has no effect when a rule of the specification refers the case, or when no rule can.
const hasSwitch = ({ state }: NoPriceView | ReferCellView) => state === "refers" || state === "needs-level" || state === "without";

export function RatingReferrals({ job }: { job: RatingEdits }) {
  const id = useId();
  const { review, settings, setSettings } = job;
  const { noPrice, referCells } = review;
  if (noPrice.length + referCells.length === 0) return null;
  const { noPriceLevel } = settings;
  const needsLevel = [...noPrice, ...referCells].some(({ state }) => state === "needs-level");
  return (
    <section className="export-card" aria-labelledby={id}>
      <h3 id={id} className="export-card__title">
        {RATING_TEXT.referrals}
      </h3>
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
          {needsLevel && <span className="compare__note">{RATING_TEXT.levelNote}</span>}
        </div>
      )}
      {noPrice.length > 0 && <Covers job={job} />}
      {referCells.length > 0 && <Cells job={job} />}
    </section>
  );
}

function Covers({ job: { review, settings, setSettings } }: { job: RatingEdits }) {
  const id = useId();
  const { pricedWithout } = settings;
  const choose = (cover: string, isWithout: boolean) => setSettings({ pricedWithout: isWithout ? [...pricedWithout, cover] : pricedWithout.filter((one) => one !== cover) });
  return (
    <>
      <h4 className="export-card__label">{RATING_TEXT.noPrice}</h4>
      <p className="compare__note">{RATING_TEXT.noPriceNote}</p>
      <More label={RATING_TEXT.aboutRules}>{RATING_TEXT.noPriceMore}</More>
      {review.noPrice.map((view) => (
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
    </>
  );
}

// One box for each item. A cell with a switch has a check box, and each other cell has its reason.
function Cells({ job: { review, settings, setSettings, say } }: { job: RatingEdits }) {
  const { cellsWithoutRule } = settings;
  const items = new Map<string, ReferCellView[]>();
  for (const view of review.referCells) items.set(view.item, [...(items.get(view.item) ?? []), view]);
  const level = review.referCells.flatMap((view) => (view.state === "refers" ? [view.level] : []))[0];
  return (
    <>
      <h4 className="export-card__label">{RATING_TEXT.cells}</h4>
      <p className="compare__note">
        {RATING_TEXT.cellsNote} {level !== undefined && RATING_TEXT.cellsLevel(level)} {RATING_TEXT.cellsMore}
      </p>
      {[...items].map(([item, views]) => (
        <fieldset key={item} className="rating-switch rating-switch--row">
          <legend className="export-card__label">{views[0]!.itemLabel}</legend>
          {views.map((view) =>
            hasSwitch(view) ? (
              <label key={view.key} className="rating-switch__option">
                <input
                  type="checkbox"
                  aria-label={view.label}
                  checked={view.state !== "without"}
                  onChange={() => setSettings({ cellsWithoutRule: view.state === "without" ? cellsWithoutRule.filter((key) => key !== view.key) : [...cellsWithoutRule, view.key] })}
                />{" "}
                {view.label}
                {view.state === "without" && view.stillBy !== undefined && <span className="compare__note">{RATING_TEXT.stillBy(view.stillBy)}</span>}
                {view.isWider && <span className="compare__note">{RATING_TEXT.wider}</span>}
              </label>
            ) : (
              <span key={view.key} className="compare__note">
                {say(cellLine(view))}
              </span>
            ),
          )}
        </fieldset>
      ))}
    </>
  );
}
