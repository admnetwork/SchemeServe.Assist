import type { TargetItem } from "../../domain/bundle/mapping";
import { ratingCsv } from "../../domain/bundle/rating-csv";
import { isPostRefused } from "../../domain/bundle/rating-import";
import { fileReasonsOf, ratingRoute, stripApplies, type PlannedRating, type RatingRouteCounts, type RatingTarget } from "../../domain/bundle/rating-plan";
import type { TargetRating } from "../../domain/bundle/target-scheme";
import { plural } from "../text";

// What the import does with each rating, and why. The words of slice 12 Tasks 7 and 10.

export const RATINGS_RESULT_TEXT = {
  // Task 10b: the routes. unmoved counts the ratings that show "not moved" or "blocked".
  routes: (post: number, files: number, unmoved: number) =>
    `When the import runs, Assist posts ${plural(post, "rating", "ratings")} and puts ${plural(files, "rating", "ratings")} in the rating files.${
      unmoved === 0 ? "" : ` Confirm does not move ${plural(unmoved, "rating", "ratings")}: the ratings that show "not moved" or "blocked".`
    }`,
  post: "Assist posts this rating when the import runs. If the live ratings of its group change before the post, Assist does not post it.",
  postWithout: (tables: readonly number[]) =>
    `Assist posts this rating without ${plural(tables.length, "table", "tables")} ${tables.join(", ")} when the import runs. If the live ratings of its group change before the post, Assist does not post it.`,
  // P19 of slice 19, Core request R27.
  refusedToFiles:
    "This rating goes in the rating files. It has an empty name or value, and SchemeServe refuses such a rating. Assist sends the post, SchemeServe refuses it and writes nothing, and the rating then goes in the rating files. A rating file keeps the empty item and each table.",
  refusedNotMoved:
    "Confirm does not move this rating. It has an empty name or value, and SchemeServe refuses such a rating. A rating file cannot hold this rating.",
  // P16 of slice 19: what a strip changes, for a rating that goes in the files now.
  stripToPost: "To let Assist post the rating, strip each table below that says that the post keeps it. The post then does not have that table.",
  alreadyPosted: (id: number) => `This rating is on the target from an earlier run, as rating ${id}. Assist does not post it again.`,
  earlierRun: (count: number) => `${plural(count, "more rating is", "more ratings are")} on the target from an earlier run. Assist does not post ${count === 1 ? "it" : "them"} again.`,
  toFiles: (reason: string) => `This rating goes in the rating files. ${reason}`,
  noFile: (reasons: readonly string[]) => `A rating file cannot hold this rating, so Assist gives no file for it. ${reasons.join(" ")}`,
  // For a rating that the import posts and that a rating file cannot hold.
  postOnly: (reasons: readonly string[]) => `A rating file cannot hold this rating, so only the post can move it. ${reasons.join(" ")}`,
  counts: (total: number, mapped: number, notMoved: number, pending: number, blocked: number) =>
    `${plural(total, "rating", "ratings")}: ${mapped} mapped, ${notMoved} not moved, ${pending} pending, ${blocked} blocked.`,
  notMovedState: "not moved",
  postedState: "on the target",
  notMoved: "Not moved. Assist does not post this rating, and a rating file cannot hold it. Confirm does not move it.",
  expired: "Expired",
  // Task 10b: size counts the ratings of the group that Assist posts.
  group: (size: number) =>
    `Assist posts ${size} ratings with this target insurer and risk group. A post deletes the newest live rating of the group, so only the last post of the group stays live.`,
  mapped: "Mapped. Each id has a target id, and each check passed.",
  waitsFor: (items: readonly string[]) => `Pending. Waits for: ${items.join(", ")}.`,
  blocked: "Blocked:",
  // Core's source checks these names, and Nic reports that Core accepts system reserved names. The text asserts neither.
  // Task 10c: the warnings include an empty item, so the text names the items.
  nameWarnings: "Assist cannot confirm that SchemeServe accepts the items below.",
  // For a rating that the import posts. toFiles: a rating file can hold the rating.
  mayRefuse: (toFiles: boolean) =>
    `Assist cannot confirm that SchemeServe accepts the items below. SchemeServe decides when Assist posts the rating. If SchemeServe refuses the post, it writes nothing${toFiles ? ", and the rating goes in the rating files" : ""}.`,
  live: (environment: string, live: readonly TargetRating[]) =>
    `Live ratings of this group on ${environment}: ${live.map(({ id, recordType }) => `rating ${id} (${recordType})`).join(", ")}.`,
  replaces: (id: number, recordType: string) => `A post would replace rating ${id} (${recordType}).`,
  // A post deletes the newest live rating of its group, so each later post of the group replaces the rating of the post
  // before it.
  replacesFirst: (id: number, recordType: string) =>
    `Only the first post of this group would replace rating ${id} (${recordType}). Each later post of the group would replace the rating that the post before it wrote.`,
  noLive: (environment: string) => `This group has no live rating on ${environment}. A post would replace no rating.`,
  newGroup: "The import creates the scheme, the insurer, or the risk group, so this group has no live rating before the run.",
  unread: (reason: string) => `Assist did not read the live ratings of this group. ${reason}`,
  noTarget: "Assist has no target id of the scheme, the insurer, or the risk group, so it cannot read the live ratings of this group.",
  // Task 10d: the strip before the post.
  stripped: "Assist strips these historic tables from the post. Each one refers to a name that the target question set does not have. The rating file keeps them.",
  strippedTable: (table: number, names: readonly string[]) => `Table ${table}: ${names.join(", ")}`,
  keptTables: "You keep these historic tables, so Assist does not post the rating.",
  covers: "In the post, Assist changes each condition GetCover to Cover, with the same parameter. The rating file keeps GetCover.",
  coverTable: (table: number, count: number) => `Table ${table}: ${plural(count, "condition", "conditions")}`,
  indexTables:
    "These tables refer to an IndexLevel name. The post check of SchemeServe refuses these names, so Assist does not post a table with one. Strip a table from the post, or upload the rating file. Core request R23 asks about these names.",
  indexTable: (table: number, names: readonly string[], stripped: boolean) =>
    `Table ${table}: ${names.join(", ")}. ${stripped ? "Assist strips this table from the post." : "The post keeps this table."}`,
  // Task 10f.
  unknownTables:
    "These tables refer to a condition or action name that the post check of SchemeServe does not accept. So Assist does not post a table with one. Strip a table from the post, or upload the rating file.",
  unknownTable: (table: number, names: readonly string[], stripped: boolean) =>
    `Table ${table}: ${names.join(", ")}. ${stripped ? "Assist strips this table from the post." : "The post keeps this table."}`,
} as const;

function insurerText(target: RatingTarget, environment: string, insurers: readonly TargetItem[]): string {
  if ("pending" in target) return `${target.pending} (new)`;
  if ("missing" in target) return "Insurer with no target id";
  const name = insurers.find(({ id }) => id === target.id)?.name;
  return name === undefined ? `Insurer ${target.id} on ${environment}` : `Insurer ${name} (${environment} ${target.id})`;
}

function riskGroupText(target: RatingTarget): string {
  if ("pending" in target) return `${target.pending} (new)`;
  if ("missing" in target) return "risk group with no target id";
  return target.id === 0 ? "main rating" : `risk group ${target.id}`;
}

// The date part of a SchemeServe date and time.
function day(value: string): string {
  return value.slice(0, 10);
}

function datesText({ effectiveFromDate: from, effectiveToDate: to }: PlannedRating): string {
  if (from === undefined) return to === undefined ? "No effective dates" : `No start date, to ${day(to)}`;
  return to === undefined ? `From ${day(from)}, with no end date` : `From ${day(from)} to ${day(to)}`;
}

export function ratingFactsText(rating: PlannedRating, environment: string, insurers: readonly TargetItem[]): string {
  const size = `${plural(rating.tables, "table", "tables")}, ${plural(rating.rows, "row", "rows")}`;
  return `${insurerText(rating.insurer, environment, insurers)}, ${riskGroupText(rating.riskGroup)}. ${rating.recordType}. ${datesText(rating)}. ${size}.`;
}

// True when Assist sends a post that SchemeServe refuses, because the rating has an empty name or value.
export function isRefusalExpected(rating: Pick<PlannedRating, "mapping" | "post" | "kept">): boolean {
  const { mapping, post, kept } = rating;
  if (mapping.state === "blocked" || !post.post) return false;
  // The strip can remove the empty item. The plan of a pending rating has no body.
  if (mapping.state === "mapped") return isPostRefused(mapping.strip && !kept ? mapping.strip.body : mapping.body);
  return (mapping.strip && !kept ? mapping.strip : mapping).isRefused === true;
}

// The tables that the post of the rating does not have, from 1.
export function strippedTables({ mapping, post, kept }: Pick<PlannedRating, "mapping" | "post" | "kept">): number[] {
  if (mapping.state === "blocked" || !post.post || !mapping.strip || kept) return [];
  const { tables, indexTables, unknownTables } = mapping.strip;
  return [...new Set([...tables, ...[...indexTables, ...unknownTables].filter(({ stripped }) => stripped)].map(({ table }) => table))].sort((a, b) => a - b);
}

// Where the rating goes, with the refusal that Assist expects. The run still sends the post. "posted": an earlier run posted
// the rating, and it is live.
export type ExpectedRoute = "post" | "files" | "not moved" | "blocked" | "pending" | "posted";

// A pending rating that Assist does not post goes in the files, as its row says. The run then maps it.
export function expectedRoute(rating: PlannedRating): ExpectedRoute {
  if (rating.posted !== undefined) return "posted";
  const { route } = ratingRoute(rating);
  if (route === "pending") return "files";
  if (route !== "post" || !isRefusalExpected(rating) || rating.mapping.state === "blocked") return route;
  return fileReasonsOf(rating.mapping).length > 0 ? "not moved" : "files";
}

// A rating that an earlier run posted is in no count.
export function expectedRouteCounts(ratings: readonly PlannedRating[]): RatingRouteCounts {
  const routes = ratings.map(expectedRoute);
  const count = (route: ExpectedRoute) => routes.filter((item) => item === route).length;
  return { post: count("post"), files: count("files"), notMoved: count("not moved"), blocked: count("blocked"), pending: count("pending") };
}

// True when the person can strip a table, so that Assist can post the rating. The post needs a table that stays.
export function canStripToPost(rating: PlannedRating): boolean {
  const { mapping, post, kept } = rating;
  if (post.post || kept || mapping.state === "blocked" || !mapping.strip || !stripApplies(rating)) return false;
  const { tables, indexTables, unknownTables } = mapping.strip;
  const choices = [...indexTables, ...unknownTables];
  return choices.some(({ stripped }) => !stripped) && new Set([...tables, ...choices].map(({ table }) => table)).size < rating.tables;
}

// The text above the name warnings. The post sentence shows only for a rating that the import posts. The files sentence
// shows only for a mapped rating that a rating file can hold. The body of a pending rating is not known before the run.
export function ratingWarningText({ mapping, post }: PlannedRating): string {
  if (!post.post) return RATINGS_RESULT_TEXT.nameWarnings;
  return RATINGS_RESULT_TEXT.mayRefuse(mapping.state === "mapped" && ratingCsv(mapping.body).ok);
}
