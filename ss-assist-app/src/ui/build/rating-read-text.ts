import { NO_PRICE_TEXT } from "../../domain/build/ratings/left-texts";
import type { ReadFailure } from "../../domain/build/ratings/read";
import { plural } from "../text";

// The words of the read of the rates (slice 12 Task 19).

export const RATING_READ_TEXT = {
  title: "Rating",
  lead: "Assist reads the rates of the specification and makes a First Premium rating from them. Compare each value with its text.",
  start: "Read the rates",
  startNote: "The model gets the parts of the specification that can have a rate, with the questions of the build.",
  notReady: "Assist can read the rates when the build is complete and no other model call runs.",
  nothing: `Assist found no part with a rate in the specification, so there is nothing to read. The import creates no rating. ${NO_PRICE_TEXT}`,
  noItem: `Assist built no rate from the texts that it read. The import creates no rating. ${NO_PRICE_TEXT}`,
  working: (done: number, of: number, atWork: string) => `Assist reads the rates: ${done} of ${of} texts complete${atWork}.`,
  tryingAgain: (count: number) => ` The model gave no sign for ${plural(count, "call", "calls")}. Assist makes ${count === 1 ? "it" : "each one"} one more time.`,
  keepOpen: "Keep this page open. If you close or reload it, Assist loses the rates and your changes.",
  stop: "Stop the reading of the rates",
  goOn: "Go on with the rates",
  again: "Run them again",
  gone: "Some of these rates name a question that is no longer in the build, because you kept the other one.",
  readGone: "Read these rates again",
  stopped: {
    person: "You stopped the reading. The results so far stay.",
    failures: "The reading stopped, because too many calls in a row failed. The results so far stay.",
  },
  notComplete: "Assist did not read all the texts.",
  done: (count: number) => `Assist read ${plural(count, "text", "texts")} about rates.`,
  tooLarge: (count: number) => `${plural(count, "text and the questions", "texts and the questions")} are too large for one call of the model. A new try can fail again. You can also import with no ratings.`,
  failed: (count: number, message: string) => `Assist could not read ${plural(count, "text", "texts")}. ${message}`,
  unreadable: "The model gave a reply that Assist cannot read.",
  withoutRatings: "You chose to import with no ratings, so the import creates no rating. Your changes stay on this page.",
  open: (rule: string) => `${rule} (this rule needs a decision)`,
} as const;

export function readFailureText(failure: ReadFailure, count: number): string {
  if (failure.kind === "too-large") return RATING_READ_TEXT.tooLarge(count);
  return RATING_READ_TEXT.failed(count, failure.kind === "unreadable" ? RATING_READ_TEXT.unreadable : failure.message);
}
