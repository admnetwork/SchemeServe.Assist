import type { ReviewForHandOver } from "../../domain/build/rules/hand-over-rules";
import { notesOfKept } from "../../domain/build/spec-asked-twice";
import { RATINGS_HAND_OVER_TEXT } from "../../domain/build/ratings/hand-over-ratings";
import type { RequestedItem } from "../../domain/build/documents/requested";
import type { useSpecRatings } from "./useSpecRatings";
import { sectionMarks } from "./spec-progress";
import type { SpecBuildState } from "./useSpecBuild";

// The points that the parts of a build show as open, and that block nothing (slice 19 Task 16). With one of them, the build is not green.

// The rules that Assist cannot build. An item that waits or failed is a reason that blocks.
export const openRules = ({ items }: Pick<ReviewForHandOver, "items">): number => items.filter(({ state, open }) => state === "not-built" && open.length === 0).length;

const CHARGES = RATINGS_HAND_OVER_TEXT.noCharge([]).split(":")[0]!;

// What the rating does not have, or takes from a default. notes: the notes of the hand over, which name the charges that the price can miss.
export function openRates({ job, units }: Pick<ReturnType<typeof useSpecRatings>, "job" | "units">, notes: readonly string[]): number {
  const { read, open, notBuilt, places } = job.review;
  const parts = new Set(units.filter(({ state }) => state === "not-built").map(({ unit }) => unit.sectionTitle));
  const defaults = open.filter(({ kind, blocks }) => kind === "check" && !blocks).length;
  const changed = places.filter((place) => place.state === "spec-changed" && place.whenNow === undefined).length;
  return parts.size + notBuilt.length + (read.notSent?.length ?? 0) + defaults + changed + notes.filter((note) => note.startsWith(CHARGES)).length;
}

// The items of the documents with a match that is not certain, and those that a default of Assist leaves out. base: the items before each
// choice of the person.
export function openDocumentItems(items: readonly RequestedItem[], base: readonly RequestedItem[]): number {
  const offFirst = new Set(base.filter(({ state, reason }) => state === "not-built" && reason === "off").map(({ id }) => id));
  return items.filter(({ id, state, reason, isCertain }) => (state === "built" && !isCertain) || (state === "not-built" && reason === "off" && offFirst.has(id))).length;
}

// What the plan and its sections leave to check. The parts that ask for something on no page are in the list of the parts that are not covered.
export function openPlanPoints(spec: SpecBuildState): number {
  const { placed = [], askedAgainst, unclearItems = [], noAsks, division } = spec;
  const { builtIds } = sectionMarks(spec);
  const notFound = division === undefined ? 0 : division.by === "code" ? 1 : division.failedParts;
  return placed.length + askedAgainst.length + unclearItems.length + noAsks.filter(({ sectionId }) => !builtIds.has(sectionId)).length + notFound;
}

// The accepted suggestions that the build does not have, the notes about a question of the build, and a look that this build did not have.
// notRead: the parts that the last look did not read. They have their own count.
export function openSuggestPoints({ suggest, result, askedTwice, canSuggestAgain, work }: SpecBuildState, notRead: number): number {
  const notes = suggest === undefined ? 0 : notesOfKept(suggest.notes, askedTwice.names).length;
  return (result?.suggested.notAdded.length ?? 0) + notes + Number(work === undefined && canSuggestAgain && notRead === 0);
}
