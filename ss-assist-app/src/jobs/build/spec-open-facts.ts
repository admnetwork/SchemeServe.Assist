import type { Review } from "../../domain/build/rules/review";
import { notesOfKept } from "../../domain/build/spec-asked-twice";
import { RATINGS_HAND_OVER_TEXT } from "../../domain/build/ratings/hand-over-ratings";
import type { DocumentsReview } from "../../domain/build/documents/review";
import type { RequestedItem } from "../../domain/build/documents/requested";
import type { useSpecRatings } from "./useSpecRatings";
import { sectionMarks } from "./spec-progress";
import type { SpecBuildState } from "./useSpecBuild";
import type { Opposites } from "./useOpposites";

// The points that the parts of a build show as open, and that block nothing (slice 19 Task 16). With one of them, the build is not green.

// The rules that Assist cannot build, and the texts and lines with no rule that the person must read. An item that waits or failed is a reason that
// blocks.
export function openRules({ items, notes, units }: { items: readonly Pick<Review["items"][number], "state" | "open">[] } & Pick<Review, "notes" | "units">): number {
  const notBuilt = items.filter(({ state, open }) => state === "not-built" && open.length === 0).length;
  const toRead = notes.filter(({ isAboutRules, isMissedRow }) => isAboutRules || isMissedRow).length;
  return notBuilt + toRead + units.filter(({ state, openLines }) => state !== "waiting" && openLines.length > 0).length;
}

// Why the rules are not all compared with the whole specification (rules/opposite.ts). missing: the model left out a rule. Only running asks nothing of
// the person, so it is not a point, but the build is not complete with it.
export type RuleCheck = "running" | "failed" | "missing";
export const ruleCheckOf = ({ check, missing }: Pick<Opposites, "check" | "missing">): RuleCheck | undefined => (check === "running" || check === "failed" ? check : check === "done" && missing > 0 ? "missing" : undefined);

const CHARGES = RATINGS_HAND_OVER_TEXT.noCharge([]).split(":")[0]!;

// What the rating does not have, or takes from a default. notes: the notes of the hand over, which name the charges that the price can miss.
export function openRates({ job, units }: Pick<ReturnType<typeof useSpecRatings>, "job" | "units">, notes: readonly string[]): number {
  const { read, open, notBuilt, noRow, places } = job.review;
  const parts = new Set(units.filter(({ state }) => state === "not-built").map(({ unit }) => unit.sectionTitle));
  // A cell with no value blocks. The rate of IPT and a default do not.
  const defaults = open.filter(({ kind, blocks }) => kind !== "cell" && !blocks).length;
  const changed = places.filter((place) => place.state === "spec-changed" && place.whenNow === undefined).length;
  // A text that Assist did not build is normally in notBuilt too.
  return Math.max(parts.size, notBuilt.length) + noRow.length + (read.notSent?.length ?? 0) + defaults + changed + notes.filter((note) => note.startsWith(CHARGES)).length;
}

// The decisions of the rating that block the import. The outcome counts them as reasons, so openRates does not have them.
export const blockingRates = ({ job }: Pick<ReturnType<typeof useSpecRatings>, "job">): number => job.review.open.filter(({ kind, blocks }) => kind === "cell" || blocks).length;

// The items of the documents with a match that is not certain, those that a default of Assist or a missing rule leaves out, and the texts about
// the documents that Assist did not use. base: the items before each choice of the person.
export function openDocumentItems({ items, mentions }: Pick<DocumentsReview, "items" | "mentions">, base: readonly RequestedItem[]): number {
  const offFirst = new Set(base.filter(({ state, reason }) => state === "not-built" && reason === "off").map(({ id }) => id));
  const isOff = ({ id, reason }: RequestedItem) => reason === "rules" || (reason === "off" && offFirst.has(id));
  return mentions.length + items.filter((item) => (item.state === "built" ? !item.isCertain : item.state === "not-built" && isOff(item))).length;
}

// What the plan and its sections leave to check. The parts that ask for something on no page are in the list of the parts that are not covered.
export function openPlanPoints(spec: SpecBuildState): number {
  const { placed = [], askedAgainst, unclearItems = [], noAsks, division } = spec;
  const { builtIds } = sectionMarks(spec);
  const notFound = division === undefined ? 0 : division.by === "code" ? 1 : division.failedParts;
  // The sentences of the model that are not one clear sentence in the text. One of them can change a question.
  const notUsed = division === undefined ? 0 : division.generalNotUsed + division.changesNotUsed;
  return placed.length + askedAgainst.length + unclearItems.length + noAsks.filter(({ sectionId }) => !builtIds.has(sectionId)).length + notFound + notUsed;
}

// The accepted suggestions that the build does not have, the notes about a question of the build, and a look that this build did not have,
// or a failed call for the questions that the rules need.
// notRead: the parts that the last look did not read. They have their own count.
export function openSuggestPoints({ suggest, result, askedTwice, canSuggestAgain, factsFailed, work }: SpecBuildState, notRead: number): number {
  const notes = suggest === undefined ? 0 : notesOfKept(suggest.notes, askedTwice.names).length;
  return (result?.suggested.notAdded.length ?? 0) + notes + Number(factsFailed === true) + Number(work === undefined && canSuggestAgain && notRead === 0);
}
