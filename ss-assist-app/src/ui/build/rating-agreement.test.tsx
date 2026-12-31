// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kennelSet, kennelSpecOthers } from "../../../test/rating-kennel";
import { itemOf, specItems, specSet } from "../../../test/rating-items";
import type { PriceCase } from "../../domain/build/ratings/case";
import { exampleCases } from "../../domain/build/ratings/example-cases";
import { ratingsPart } from "../../domain/build/ratings/hand-over-ratings";
import type { QuoteType } from "../../domain/build/ratings/quote-types";
import { reviewRating } from "../../domain/build/ratings/review";
import { RATING_SETTINGS } from "../../domain/build/ratings/settings";
import { withParts } from "../../domain/build/built-parts";
import { useRatingEdits } from "../../jobs/build/useRatingEdits";
import { RatingEditor } from "./RatingEditor";

// The two calculations must agree for each cell of the three ratings, and not only for the row that the person is in. Here one of the two
// calculations is wrong for some cases. Synthetic values only.

type Wrong = (priced: PriceCase, type: QuoteType | undefined) => boolean;
const fault: { is: Wrong } = { is: () => false };
vi.mock("../../domain/build/ratings/expected-price", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../domain/build/ratings/expected-price")>();
  const expectedPrice: typeof actual.expectedPrice = (spec, priced, options) => {
    const found = actual.expectedPrice(spec, priced, options);
    return found.ok && fault.is(priced, options?.type) ? { ok: true, price: { ...found.price, total: "1.00", otherSide: undefined } } : found;
  };
  return { ...actual, expectedPrice };
});
afterEach(() => {
  cleanup();
  fault.is = () => false;
});

const READ = specItems();
const SET = specSet();
const IS_WAREHOUSE: Wrong = ({ properties }) => properties[0]!.MP_PropertyType === "Warehouse";
const cellOfWarehouse = itemOf(READ, "buildings-rate").cells.findIndex(({ when }) => when.some((match) => match.kind === "answers" && match.answers[0] === "Warehouse"));

const notEqual = (read: typeof READ, set: typeof SET) => reviewRating({ read, set, edits: [], settings: RATING_SETTINGS, cases: exampleCases(read, set) }).notEqual;

describe("The two calculations", () => {
  it("agree for each cell of the made-up specifications, in the three ratings", () => {
    expect(notEqual(READ, SET)).toEqual([]);
    expect(notEqual(kennelSpecOthers(), kennelSet())).toEqual([]);
  });

  it("name each cell that does not agree, with its type of quote", () => {
    fault.is = IS_WAREHOUSE;
    const found = notEqual(READ, SET);
    expect(found.some(({ item, cell }) => item === "buildings-rate" && cell === cellOfWarehouse)).toBe(true);
    fault.is = (_priced, type) => type === "renewal";
    const renewals = notEqual(kennelSpecOthers(), kennelSet());
    expect(renewals.length).toBeGreaterThan(0);
    expect(renewals.every(({ label }) => label.startsWith("Renewal: "))).toBe(true);
  });

  it("are compared at each end of a band", () => {
    for (const days of ["31", "90"]) {
      fault.is = ({ properties }) => properties[0]!.MP_EmptyDays === days;
      expect(notEqual(READ, SET).map(({ label }) => label).filter((label) => label.includes("31 to 90 days")).length, days).toBeGreaterThan(0);
    }
  });

  it("block the hand over with the same words in each row", () => {
    fault.is = IS_WAREHOUSE;
    const hook = renderHook(() => useRatingEdits({ read: READ, set: SET }));
    const reasons = () => withParts({ set: SET, lookups: [] }, { ratings: ratingsPart({ review: hook.result.current.review, settings: RATING_SETTINGS, units: [] }) }).added.reasons.filter((text) => text.includes("do not agree"));
    const start = reasons();
    expect(start).toHaveLength(1);
    const { notEqual: found } = hook.result.current.review;
    for (const cell of [cellOfWarehouse, 0]) {
      act(() => hook.result.current.showRow({ item: "buildings-rate", cell }));
      expect(reasons()).toEqual(start);
      expect(hook.result.current.review.notEqual).toBe(found);
    }
  });

  it("show each such cell in the decisions, for the way to the problem", () => {
    fault.is = IS_WAREHOUSE;
    const Page = () => <RatingEditor job={useRatingEdits({ read: READ, set: SET })} />;
    render(<Page />);
    const line = within(screen.getByRole("region", { name: "Decisions" })).getAllByText(/do not agree/)[0]!.closest("li")!;
    expect(line.hasAttribute("data-rating-problem")).toBe(true);
    act(() => within(line).getAllByRole("button", { name: /^Go to / })[0]!.click());
    expect(document.activeElement?.getAttribute("data-column")).toBe("value");
  });
});
