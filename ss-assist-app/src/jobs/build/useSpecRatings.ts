import { useMemo, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { ratingReferrals, ratingsPart } from "../../domain/build/ratings/hand-over-ratings";
import type { RatingSpec } from "../../domain/build/ratings/items";
import { ratingSpecOf, readUnits } from "../../domain/build/ratings/read";
import type { SpecReferrals } from "../../domain/build/rules/no-price-rules";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { useRatingEdits } from "./useRatingEdits";
import { useRatingRead } from "./useRatingRead";
import { useSameContent } from "./useSameContent";

// The ratings of a specification build (slice 12 Part B Tasks 19 to 21): the calls that read the rates, the state of the editor, and what
// the bundle gets.

// The calls go through the usage job of the build, so their cost counts there.
export type RatingCalls = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void };
// - sections: a new list is a new build, so the read, the changes, and the choice go.
// - rules: what the review of the rules gives for the covers with no price.
// - set: the set after the warnings and the rules. The rating starts from it. callSet: the set that the model gets, with no such question.
type Options = { sections: readonly SpecSection[]; set: QuestionSet; callSet: QuestionSet; calls: RatingCalls; rules?: SpecReferrals };

const NO_ITEMS: RatingSpec = { covers: [], items: [] };

export type SpecRatingsState = ReturnType<typeof useSpecRatings>;

export function useSpecRatings({ sections, set, callSet, calls: { send, onCall, onSessionEnded }, rules }: Options) {
  const reading = useRatingRead({ send, onCall, onSessionEnded, sections, set: callSet });
  const { read } = reading;
  const [held, setHeld] = useState({ sections, withoutRatings: false });
  let own = held;
  if (own.sections !== sections) {
    own = { sections, withoutRatings: false };
    setHeld(own);
  }
  const { withoutRatings } = own;
  const found = useMemo(() => (read === undefined ? NO_ITEMS : ratingSpecOf(read, set).spec), [read, set]);
  const units = useMemo(() => (read === undefined ? [] : readUnits(read, set)), [read, set]);
  const job = useRatingEdits({ read: found, set, owner: sections, rules });
  // The example prices of the review change when the person only moves to another row. The bundle must not change then.
  const { read: source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal } = job.review;
  const review = useSameContent(useMemo(() => ({ read: source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal }), [source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal]));
  const { settings } = job;
  const refused = useSameContent(useMemo(() => job.refused.map(({ label }) => label), [job.refused]));
  // This is the one call of ratingsPart.
  const part = useMemo(() => ratingsPart(read === undefined ? undefined : { review, settings, units, refused }, { withoutRatings }), [read, review, settings, units, refused, withoutRatings]);
  // The rules for the covers with no price and for the cells that refer. A bundle with no rating has none.
  const hasRating = !withoutRatings && review.read.items.length > 0;
  const referrals = useMemo(() => (hasRating ? ratingReferrals(review) : []), [hasRating, review]);
  const chooseWithoutRatings = (chosen: boolean) => setHeld((old) => ({ ...old, withoutRatings: chosen }));
  // The sections with an item, or with a text that the review of the rating shows as not built. undefined: no reading yet. With no rating in the
  // import, no section is used.
  const hasEnded = withoutRatings || (read !== undefined && reading.work === undefined);
  const rated = useMemo(() => (!hasEnded ? undefined : new Set(withoutRatings ? [] : units.flatMap(({ unit, state }) => (state === "no-rate" || state === "not-sent" ? [] : [unit.sectionId])))), [hasEnded, withoutRatings, units]);
  return { reading, units, rated, job, part, referrals, hasRating, withoutRatings, chooseWithoutRatings };
}
