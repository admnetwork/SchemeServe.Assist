import { EXAMPLE_IPT_RATE, NOT_EQUAL, type ExampleView, type PriceView } from "../../domain/build/ratings/review";
import { ROW_CASE } from "../../jobs/build/useRatingEdits";
import { absentText, priceText, pounds, RATING_TEXT, signedPounds } from "./rating-editor-words";

// The example prices of the rating editor. They stay in view while the person edits.

type Say = (message: string) => string;

function Now({ price, say }: { price: PriceView; say: Say }) {
  const notes = "amounts" in price ? [...(price.text === null ? [] : [price.text]), ...(price.kind === "part" ? price.reasons : []), ...price.notes] : price.reasons;
  return (
    <>
      <strong>{priceText(price)}</strong>
      {"amounts" in price && (
        <span className="rating-prices__detail">
          Premium {pounds(price.amounts.net)}, IPT {pounds(price.amounts.ipt)}, fee {pounds(price.amounts.fee)}, commission {pounds(price.amounts.insurerCommission)}
        </span>
      )}
      {notes.map((note) => (
        <span key={note} className="rating-prices__detail">
          {say(note)}
        </span>
      ))}
    </>
  );
}

type Props = { examples: readonly ExampleView[]; usesDefaultIpt: boolean; hasChanges: boolean; absent: number; say: Say };

const nameOf = ({ id, label }: ExampleView) => (id === ROW_CASE ? `The row ${label}` : label);

// absent: the number of the parts that the rating does not have.
export function RatingPrices({ examples, usesDefaultIpt, hasChanges, absent, say }: Props) {
  // A screen reader hears the example of the changed row, or the first example that changed.
  const told = hasChanges ? (examples.find(({ id }) => id === ROW_CASE) ?? examples.find(({ change }) => change !== null && Number(change) !== 0)) : undefined;
  return (
    <section className="export-card rating-prices" aria-label={RATING_TEXT.prices}>
      <div className="export-card__head">
        <h3 className="export-card__title">{RATING_TEXT.prices}</h3>
        <span className="mapping-pill mapping-pill--quiet">{RATING_TEXT.calculated}</span>
        {usesDefaultIpt && <span className="compare__note">With IPT of {EXAMPLE_IPT_RATE}%</span>}
      </div>
      <div className="export-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Case</th>
              <th scope="col" className="export-table__number">
                Specification
              </th>
              <th scope="col" className="export-table__number">
                Now
              </th>
              <th scope="col" className="export-table__number">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {examples.map((one) => (
              <tr key={one.id} {...(one.now.kind === "unknown" && one.now.reasons.includes(NOT_EQUAL) ? { "data-rating-problem": "", tabIndex: -1 } : {})}>
                <th scope="row">{nameOf(one)}</th>
                <td className="export-table__number">{priceText(one.before)}</td>
                <td data-column="now" className="export-table__number">
                  <Now price={one.now} say={say} />
                </td>
                <td className="export-table__number">{one.change === null ? "" : signedPounds(one.change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p role="status" className="visually-hidden">
        {told === undefined ? "" : `${nameOf(told)}: ${priceText(told.now)}${told.change === null ? "" : `, ${signedPounds(told.change)}`}`}
      </p>
      {absent > 0 && <p className="compare__note">{absentText(absent)}</p>}
      <p className="compare__note">{RATING_TEXT.pricesNote}</p>
    </section>
  );
}
