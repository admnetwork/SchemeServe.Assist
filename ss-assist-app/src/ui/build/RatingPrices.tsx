import { EXAMPLE_IPT_RATE, type ExampleView, type PriceView } from "../../domain/build/ratings/review";
import { ROW_CASE } from "../../jobs/build/useRatingEdits";
import { priceText, pounds, RATING_TEXT, signedPounds } from "./rating-editor-words";

// The example prices of the rating editor. They stay in view while the person edits.

function Now({ price }: { price: PriceView }) {
  const notes = "amounts" in price ? [...(price.text === null ? [] : [price.text]), ...(price.kind === "part" ? price.reasons : []), ...price.notes] : price.reasons;
  return (
    <>
      <strong>{priceText(price)}</strong>
      {"amounts" in price && (
        <span className="rating-prices__detail">
          Premium {pounds(price.amounts.net)}, IPT {pounds(price.amounts.ipt)}, fee {pounds(price.amounts.fee)}
        </span>
      )}
      {notes.map((note) => (
        <span key={note} className="rating-prices__detail">
          {note}
        </span>
      ))}
    </>
  );
}

export function RatingPrices({ examples, usesDefaultIpt }: { examples: readonly ExampleView[]; usesDefaultIpt: boolean }) {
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
            {examples.map(({ id, label, before, now, change }) => (
              <tr key={id}>
                <th scope="row">{id === ROW_CASE ? `The row ${label}` : label}</th>
                <td className="export-table__number">{priceText(before)}</td>
                <td data-column="now" className="export-table__number">
                  <Now price={now} />
                </td>
                <td className="export-table__number">{change === null ? "" : signedPounds(change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="compare__note">{RATING_TEXT.pricesNote}</p>
    </section>
  );
}
