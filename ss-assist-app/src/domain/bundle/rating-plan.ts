import { parseRatingRead, ratingContentHash, readsAsPosted, type RatingBody, type RatingRead } from "../change/rating-names";
import type { QuestionTargets } from "./question-map";
import { answerTextOf, ratingCsv } from "./rating-csv";
import { emptyItemWarning, isPostRefused, mappedRating, unmappedRiskGroupWarnings } from "./rating-import";
import { RATING_STRIP_TEXT, stripChanges, stripForPost, type RatingStrip, type RatingStripView } from "./rating-strip";
import type { Resolve } from "./remap";
import type { LiveContent, TargetRating, TargetRatingsRead, TargetScheme } from "./target-scheme";
import type { BundleRecord, IdKind, ManifestRating, SourceId } from "./types";

// The ratings of the import plan, slice 12 Task 5. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 5. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", steps 1 to 6 and 8. Pure functions. No request, no write.
//
// planRatings gives each kept rating of the plan with its target ids, its marks, its group, and its mapping:
// - mapped: each id has a target id now, and the plan knows the target names. The body is the post body of mappedRating.
// - pending: the import creates an id that the rating needs, such as the scheme, an insurer, a lookup, or a risk group
//   that Publish creates. Or the plan does not know the target names or the insurers of the target scheme. The rules
//   step does the same: it maps each id at run time, after the step that creates it. The run maps the rating again.
// - blocked: a check of mappedRating fails, with each reason.
// A mapped or a pending rating can have `warnings`: the names and empty items that Assist cannot confirm (mappedRating). A warning does
// not change the state or the post rule of the rating.
// A pending rating still gets each check that needs no target id. A placeholder id stands in for each id that the
// import creates. A placeholder is 2^31 or more, so it is never a SchemeServe id, which is an int. The body of a pending
// rating is not kept. A reason can quote a name or a parameter that holds a placeholder, so each placeholder in a reason
// changes back to its source id. So no placeholder leaves this module. A source id with leading zeros, such as "007",
// shows as 7.
// An item that the import creates but that the rating cannot use, such as a new insurer of an existing scheme, blocks the
// rating with the reason of `refused`. Its placeholder lets the other checks run.
// The group of a rating is its target scheme, insurer, and risk group. A post deletes the newest live rating of its group
// (Core facts 4 and 5), so a group with more than one rating needs a mark.
//
// Slice 12 Task 6: the live ratings of the target group of each rating (spec, "Part A, Import plan", step 7). Task 7
// shows them, and the First Premium rule of Task 10 reads them:
// - read: each live rating of the group, newest first. `replaces` is the newest: a post deletes it (Core fact 4).
// - new: the import creates the scheme, the insurer, or the risk group, so the group has no live rating before the run.
// - unread: Assist could not read the live ratings, or an id of the group has no target. The reason says why. A post
//   must not use an unread group as a group with no live rating.
//
// Slice 12 Task 10: `post` gives the First Premium post rule of each rating (firstPremiumPost).
//
// Slice 12 Task 10b: ratingRoute gives the one route of each rating: the post, a rating file, not moved, blocked, or
// pending. Task 10c: an empty item gives a warning only (mappedRating), so it does not change the route. A pending rating that Assist does not post gets its route at run time, because its body is not known.
//
// Slice 12 Task 10d: the strip before the post (rating-strip.ts). For a First Premium rating, `strip` gives what the post
// changes when it differs from the bundle body, or when Core's check refuses it. A mapped rating has the post body in
// strip.body. The bundle body stays in `body` for the rating file, with each table. The strip of the historic tables is
// on by default:
// - `warnings` of the mapping are of the bundle body. strip.warnings are of the post body: an empty item only, because
//   the strip shows the missing names and its blocks show the unknown item names. Task 10h: strip.warnings also give each
//   risk group id with no slot, with the tables of the bundle.
// - a block of the strip, such as a reserved IndexLevel name, an unknown item name, or no table left, stops the post. It
//   is a block of the post only: the rating goes in the rating files when a file can hold it.
// The person's Keep (`kept` of the input, keptRatings of the edits) turns the strip off for a rating with a historic
// table. The rating goes in the rating files when a file can hold it. Apart from the Keep, the person can strip each table
// with an IndexLevel name (`indexStrips` of the input and of the edits). Core request R23
// (docs/core-issues/r23-rating-post-index-level-names.md) asks about these names. Task 10f: the same choice strips a
// table with a condition or action name that is not in Core's enums.
// Review item 2: a pending rating gets its strip too, so the proposal shows it. Without the target names, the strip uses
// `stripNames`: the names of the bundle's own question set (bundleRatingNames). The run compares its strip with the strip
// of the proposal (rating-post-step.ts). The strip of a pending rating has no body, and a placeholder in a name changes
// back to its source id.
// Review item 3: the group rule comes first. The strip applies only to a rating that the rule otherwise allows
// (stripApplies).

// The target of an id: the target id, the label of the item that the import creates, or no target.
export type RatingTarget = { id: number } | { pending: string } | { missing: true };

export type TargetGroupRatings = { state: "read"; live: TargetRating[]; replaces?: TargetRating } | { state: "new" } | { state: "unread"; reason: string };

export type RatingMapping =
  | { state: "mapped"; body: RatingBody; warnings?: string[]; strip?: PlannedStrip & { body: RatingBody } }
  // fileReasons: why a rating file cannot hold the rating (ratingCsv). These checks need no target id, so the plan knows
  // them before the run. answerText: an answer text that SchemeServe stores as a range (answerTextOf). isRefused: SchemeServe
  // refuses the post of the rating (isPostRefused).
  | { state: "pending"; waitsFor: string[]; warnings?: string[]; strip?: PlannedStrip; fileReasons?: string[]; answerText?: string; isRefused?: true }
  | { state: "blocked"; reasons: string[] };

// Slice 12 Task 10d: the strip of a rating in the plan, with the warnings of the post body. isRefused: SchemeServe refuses the
// post body too (isPostRefused).
export type PlannedStrip = RatingStripView & { warnings: string[]; isRefused?: true };

// Slice 12 Task 10: true when the import posts the rating (firstPremiumPost), else the reason that it goes in the rating
// files.
export type RatingPost = { post: true } | { post: false; reason: string };

export type PlannedRating = {
  // The unit key of the plan (planUnitKey) and the label of the unit.
  key: string;
  label: string;
  sourceId: SourceId;
  insurer: RatingTarget;
  // Risk group 0 is the main rating.
  riskGroup: RatingTarget;
  recordType: string;
  effectiveFromDate?: string;
  effectiveToDate?: string;
  tables: number;
  rows: number;
  expired: boolean;
  // The same text for each rating with the same target scheme, insurer, and risk group.
  group: string;
  // The count of the kept ratings of the group.
  groupSize: number;
  mapping: RatingMapping;
  // Slice 12 Task 6: the live ratings of the target group.
  target: TargetGroupRatings;
  // Slice 12 Task 10: the First Premium post rule.
  post: RatingPost;
  // The live rating that an earlier run posted for this rating, from the import map. The run does not post it again, so no
  // route applies to it.
  posted?: number;
  // Slice 12 Task 10d: true when the person keeps the historic tables, so their strip is off.
  kept?: true;
  // Slice 12 Part B Task 21: true when the person takes the rating as a file, in place of the post.
  asFile?: true;
  // True when the scheme of an earlier run has a rating with other content for the group.
  otherContent?: true;
  // The choice to post over that rating, for ImportEdits.postRatings.
  postOver?: string;
};

export type RatingPlanInput = {
  // The kept ratings of the plan, in plan order.
  records: readonly { key: string; label: string; record: BundleRecord }[];
  // The manifest entries of the ratings.
  entries: readonly ManifestRating[];
  // The target id of each id that has one before the run: from the import map, then from a matched mapping.
  resolve: Resolve;
  // The label of an item that the import creates, for an id with no target id before the run. Undefined otherwise.
  pending: (idKind: IdKind, sourceId: SourceId) => string | undefined;
  // The reason that blocks a rating that needs an item that the import creates but that the rating cannot use.
  refused?: (idKind: IdKind, sourceId: SourceId) => string | undefined;
  // The insurers of the target scheme. Undefined when the plan does not know them.
  targetInsurers?: ReadonlySet<number>;
  // The names that the post accepts in the target set after the import, as for MappedRatingInput. Undefined when the
  // plan does not know them before the run.
  targetNames?: readonly string[];
  // Slice 12 Task 10b: the words for the set of targetNames in a name warning (MappedRatingInput).
  namesSet?: string;
  // Slice 12 Task 6: the live ratings of the target scheme, or the reason that the plan does not know them.
  // read: the content of the rating, for isContinued.
  targetRatings: { live: readonly LiveContent[] } | { unread: string };
  // True when the person chose the post over that live rating (postOverKey).
  postsOver?: (choice: string) => boolean;
  // The id of the new rating that an earlier run posted for a source rating, from the import map.
  postedId?: (sourceId: SourceId) => number | undefined;
  // The source rating that this import posted as a live rating, from the import map.
  postedFor?: (ratingId: number) => SourceId | undefined;
  // True when the import continues in the scheme that an earlier run created (ratingTargets). A live
  // rating with other content then stays by default, because somebody can have changed it.
  isContinued?: boolean;
  questionNames: QuestionTargets;
  // Slice 12 Task 10: true for a rating of the bundle that the person left out. The post rule counts the First Premium
  // ratings of a group in each batch of the bundle, from the manifest, apart from these.
  leftOut?: (sourceId: SourceId) => boolean;
  // Slice 12 Task 10d: true for the unit key of a rating whose historic tables the person keeps.
  kept?: (key: string) => boolean;
  // Slice 12 Part B Task 21: true for the unit key of a rating that the person takes as a file.
  asFile?: (key: string) => boolean;
  // Slice 12 Task 10d: true for a table, from 1, with an IndexLevel name that the person strips (R23). Task 10f: or with
  // an unknown item name.
  indexStrips?: (key: string, table: number) => boolean;
  // Slice 12 Task 10d, review item 2a: the names of the bundle's question set, for the strip when targetNames is
  // undefined. Undefined when the bundle has no question set.
  stripNames?: readonly string[];
  // Slice 12 Task 10h: the source risk group ids that the bundle knows, for the warning of a risk group id with no slot
  // (MappedRatingInput).
  sourceRiskGroupIds?: ReadonlySet<SourceId>;
};

// Fixed text from code: what a pending rating waits for, apart from the items that the import creates.
export const RATING_PLAN_TEXT = {
  names: "The question names of the target set after the import",
  insurers: "The insurers of the target scheme",
  // Core request R12: an import adds no insurer to an existing scheme.
  newInsurer: (name: string) => `Insurer ${name} is new. A new insurer does not join an existing scheme, so SchemeServe refuses the rating.`,
  // Slice 12 Task 6.
  ratingsNotRead: "Assist has not read the live ratings of the target scheme.",
  noGroup: "The rating has no target scheme, insurer, or risk group, so Assist cannot find the live ratings of its group.",
  unreadNote: (reason: string) =>
    `${reason} So Assist cannot tell which live rating a post would replace. Assist must read the live ratings again before it posts a rating.`,
} as const;

// Slice 12 Task 10: why the import does not post a rating. Fixed text from code, with an id and a record type of a read.
// Task 10b: a reason says why Assist does not post the rating. The text of the route says where the rating goes.
export const RATING_POST_RULE_TEXT = {
  recordType: (recordType: string) =>
    `Until Core request R21 is fixed, Assist posts only a First Premium rating. This rating is ${recordType === "" ? "of no record type" : recordType}.`,
  blocked: "The rating is blocked, so Assist does not post it.",
  otherContent: "SchemeServe has a rating with other content for this group. Somebody can have changed it.",
  asFile: "You take this rating as a file, so Assist does not post it.",
  unknownGroup:
    "Assist does not know the target insurer or risk group of each First Premium rating of the bundle. So it cannot tell if another one has the same group. Assist does not post the rating.",
  noEntry: "The manifest of the bundle does not list this rating, so Assist does not post it.",
  twoInGroup: (count: number) =>
    `The import has ${count} First Premium ratings for this insurer and risk group. A post deletes the newest live rating of the group, so Assist posts none of them.`,
  unread: "Assist did not read the live ratings of this group, so it does not post the rating.",
  newestOther: (id: number, recordType: string) =>
    `The newest live rating of this group is rating ${id} (${recordType}). A post would delete it, so Assist does not post this rating.`,
  notOfImport: (id: number) => `Rating ${id} is on the scheme already, and the import map does not name it. Assist does not replace it.`,
} as const;

// Publish comes before the ratings, so a scheme with each rating in a file has no price for some time.
export const NO_RATING_TEXT = "The scheme is published with no rating. A case has no price until you upload the file.";
// True when the target scheme has no live rating of any insurer or risk group. Unread ratings are not known, so they give false.
export const hasNoLiveRating = (ratings: RatingPlanInput["targetRatings"]): boolean => "live" in ratings && ratings.live.length === 0;

// The content of a live rating, when Assist could read it.
const contentAt = ({ targetRatings }: RatingPlanInput, id: number): RatingRead | undefined => ("live" in targetRatings ? targetRatings.live.find((rating) => rating.id === id)?.read : undefined);

// The choice of the person holds the id and the content of the live rating. After a later change of either one, Assist asks again.
export const postOverKey = (key: string, ratingId: number, content: string): string => JSON.stringify([key, ratingId, content]);

// Slice 12 Task 10b: the one route of a rating.
// - post: Assist posts the rating when the import runs.
// - files: a rating file holds the rating. `reason` says why Assist does not post it.
// - not moved: Assist does not post the rating, and a rating file cannot hold it. Confirm does not move it. A pending
//   rating can have this route too: the run never posts a rating that the proposal does not post (rating-post-step.ts).
// - blocked: a check blocks the rating, so neither route moves it.
// - pending: the run maps the rating. Its route is known at run time only.
export type RatingRoute =
  | { route: "post" }
  | { route: "files"; reason: string }
  | { route: "not moved"; reasons: string[] }
  | { route: "blocked"; reasons: string[] }
  | { route: "pending" };

// The reasons why a rating file cannot hold the rating. Empty when a file can hold it, or when a check blocks the rating.
export function fileReasonsOf(mapping: RatingMapping): readonly string[] {
  if (mapping.state === "blocked") return [];
  if (mapping.state === "pending") return mapping.fileReasons ?? [];
  const file = ratingCsv(mapping.body);
  return file.ok ? [] : file.reasons;
}

export function ratingRoute({ mapping, post }: Pick<PlannedRating, "mapping" | "post">): RatingRoute {
  if (mapping.state === "blocked") return { route: "blocked", reasons: mapping.reasons };
  if (post.post) return { route: "post" };
  const reasons = fileReasonsOf(mapping);
  if (reasons.length > 0) return { route: "not moved", reasons: [post.reason, ...reasons] };
  return mapping.state === "pending" ? { route: "pending" } : { route: "files", reason: post.reason };
}

// The count of each route. Confirm moves neither a rating that is not moved nor a blocked rating.
export type RatingRouteCounts = { post: number; files: number; notMoved: number; blocked: number; pending: number };

export function ratingRouteCounts(ratings: readonly Pick<PlannedRating, "mapping" | "post">[]): RatingRouteCounts {
  const counts: RatingRouteCounts = { post: 0, files: 0, notMoved: 0, blocked: 0, pending: 0 };
  const key = { post: "post", files: "files", "not moved": "notMoved", blocked: "blocked", pending: "pending" } as const;
  for (const rating of ratings) counts[key[ratingRoute(rating).route]] += 1;
  return counts;
}

// Core reads the record type as the name of its enum, such as FirstPremium. The name attribute of the enum value is
// First Premium (RA/Models/RatingScheme.cs:12-18). Both name the First Premium record type.
export function isFirstPremium(recordType: string): boolean {
  return recordType.replace(/\s/g, "").toLowerCase() === "firstpremium";
}

// Slice 12 Task 10: the First Premium post rule (spec, "Part A, The post"). Until R21 is on the target, Core's post
// deletes the newest live rating of the same scheme, insurer, and risk group, of any record type (RA/BLL/
// RatingsService.cs:35, :55-58, RA/DAL/RatingsDb.cs:340-345). So the import posts a rating only when each of these holds:
// - it is a First Premium rating, and it is not blocked. A warning does not stop the post (Task 10c).
// - it is the only First Premium rating of its target group in the plan, and in the manifest. The manifest gives the
//   ratings of the batches that the person did not load too.
// - its target group is new, or Assist read the group and it has no live rating, or its newest live rating is a First
//   Premium rating. An unread group never gets a post.
// - in a continued import, the import map names each live rating of the group. The person most likely uploaded any other
//   rating from the rating files of the earlier run, and that file can hold tables that a post strips.
// The step reads the live ratings of the group again before each post (rating-post-step.ts).
function firstPremiumPost(rating: Omit<PlannedRating, "post">, planned: readonly Omit<PlannedRating, "post">[], input: RatingPlanInput): RatingPost {
  if (!isFirstPremium(rating.recordType)) return { post: false, reason: RATING_POST_RULE_TEXT.recordType(rating.recordType) };
  if (rating.mapping.state === "blocked") return { post: false, reason: RATING_POST_RULE_TEXT.blocked };
  const inPlan = planned.filter((other) => other.group === rating.group && isFirstPremium(other.recordType)).length;
  const own = input.entries.find((entry) => String(entry.sourceId) === String(rating.sourceId));
  // checkBundle makes sure that each rating unit has a manifest entry. Without one, the rule fails closed.
  if (!own) return { post: false, reason: RATING_POST_RULE_TEXT.noEntry };
  // Review O1: the target group of each First Premium rating of the manifest, also of a batch that is not loaded. Two
  // source groups can have one target group. An item that the import creates is a group of its own. A target that the
  // plan does not know fails closed.
  const partOf = (idKind: IdKind, sourceId: SourceId): string | undefined => {
    if (String(sourceId) === "0") return "0";
    const id = input.resolve(idKind, sourceId);
    if (id !== undefined) return String(id);
    return input.pending(idKind, sourceId) === undefined ? undefined : `new:${idKey(idKind, sourceId)}`;
  };
  const groupOf = (entry: ManifestRating): string | undefined => {
    const insurer = partOf("insurer", entry.insurerId);
    const riskGroup = partOf("risk-group", entry.riskGroupId);
    return insurer === undefined || riskGroup === undefined ? undefined : JSON.stringify([insurer, riskGroup]);
  };
  const ownGroup = groupOf(own);
  const others = input.entries.filter((entry) => isFirstPremium(entry.recordType) && !(input.leftOut?.(entry.sourceId) ?? false));
  const groups = others.map(groupOf);
  if (ownGroup === undefined || groups.some((group) => group === undefined)) return { post: false, reason: RATING_POST_RULE_TEXT.unknownGroup };
  const inBundle = groups.filter((group) => group === ownGroup).length;
  const count = Math.max(inPlan, inBundle);
  if (count !== 1) return { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(count) };
  const { target } = rating;
  if (target.state === "unread") return { post: false, reason: RATING_POST_RULE_TEXT.unread };
  // The newest live rating can have the content of this rating, from a post with no clear answer. The step then adds it to the import map.
  // With other content, the person can choose the post over it (otherContent). No post goes over a rating that Assist cannot compare.
  const compared = target.state === "read" && target.replaces !== undefined && contentAt(input, target.replaces.id) !== undefined ? target.replaces.id : undefined;
  const other = target.state === "read" && input.isContinued ? target.live.find(({ id }) => id !== compared && input.postedFor?.(id) === undefined) : undefined;
  if (other) return { post: false, reason: RATING_POST_RULE_TEXT.notOfImport(other.id) };
  if (target.state === "read" && target.replaces && !isFirstPremium(target.replaces.recordType)) {
    return { post: false, reason: RATING_POST_RULE_TEXT.newestOther(target.replaces.id, target.replaces.recordType) };
  }
  if (rating.otherContent && !(rating.postOver !== undefined && input.postsOver?.(rating.postOver) === true)) return { post: false, reason: RATING_POST_RULE_TEXT.otherContent };
  if (rating.asFile) return { post: false, reason: RATING_POST_RULE_TEXT.asFile };
  // Task 10d, review item 3: after the group rule, the person keeps the historic tables, or Core's check refuses the post
  // body.
  if (rating.kept) return { post: false, reason: RATING_STRIP_TEXT.kept };
  const { mapping } = rating;
  if (mapping.strip && mapping.strip.blocks.length > 0) return { post: false, reason: mapping.strip.blocks.join(" ") };
  return { post: true };
}

// Slice 12 Task 10d, review item 3: true when the proposal shows the strip of the rating and its actions. The strip
// applies to a rating that the post rule allows, or that the strip itself keeps from the post: the Keep, or a block of
// the strip. A rating that the group rule does not post shows the group reason only.
export function stripApplies(rating: Pick<PlannedRating, "mapping" | "post" | "kept">): boolean {
  const { mapping, post } = rating;
  if (mapping.state === "blocked" || !mapping.strip) return false;
  return post.post || rating.kept === true || post.reason === mapping.strip.blocks.join(" ");
}

// Publish makes these rates for each risk group id (spec, Core fact 18). The post accepts them as a question reference.
const RATE_PREFIXES = ["Basic", "Net", "Commission", "CommissionFromInsurer"] as const;

export function rateNames(riskGroupIds: readonly number[]): string[] {
  return riskGroupIds.flatMap((id) => RATE_PREFIXES.map((prefix) => `${prefix}_${id}`));
}

// The target insurers, names, and live ratings of the import mode:
// - existing: the scheme that Assist read, or undefined when it has not read it. The post checks the names against the
//   last saved set (spec, Core fact 7), so the names are the names that the post accepts in the saved set, the charge
//   and modifier names included (ratingNamesOf in target-scheme.ts). With no saved set, the plan knows no name. The
//   live ratings come from the read of the scheme.
// - later: the insurers and the live ratings of the scheme that an earlier run created, when Assist read them. The person
//   can upload a rating file after a run, so without a good read the live ratings are unread. The plan does not know the
//   names of that set.
// - insurers: a new scheme, with the target ids of its insurers. The scheme does not exist before the run, so it has no
//   live rating. `inScheme` is set when the import map holds the scheme already but no batch of it is done. The live
//   ratings then come from a read too.
export function ratingTargets(
  mode:
    | { existing: TargetScheme | undefined }
    | { later: readonly number[] | undefined; ratings?: TargetRatingsRead | undefined }
    | { insurers: ReadonlySet<number>; inScheme?: { ratings: TargetRatingsRead | undefined } | undefined },
): Pick<RatingPlanInput, "targetInsurers" | "targetNames" | "targetRatings" | "isContinued"> {
  const notRead = { unread: RATING_PLAN_TEXT.ratingsNotRead };
  const ratingsOf = (read: TargetRatingsRead | undefined) => (!read ? notRead : read.ok ? { live: read.list } : { unread: read.reason });
  if ("insurers" in mode) return { targetInsurers: mode.insurers, ...(mode.inScheme ? { targetRatings: ratingsOf(mode.inScheme.ratings), isContinued: true } : { targetRatings: { live: [] } }) };
  if ("later" in mode) return { ...(mode.later ? { targetInsurers: new Set(mode.later) } : {}), targetRatings: ratingsOf(mode.ratings), isContinued: true };
  const scheme = mode.existing;
  if (!scheme) return { targetRatings: notRead };
  return {
    targetInsurers: new Set(scheme.insurers),
    targetNames: scheme.ratingNames ?? [],
    targetRatings: ratingsOf(scheme.ratings),
  };
}

const PLACEHOLDER_FROM = 2 ** 31;

function idKey(idKind: IdKind, sourceId: SourceId): string {
  return JSON.stringify([idKind, typeof sourceId, sourceId]);
}

type Size = Pick<PlannedRating, "recordType" | "effectiveFromDate" | "effectiveToDate" | "tables" | "rows" | "expired">;

function datesOf(dated: { effectiveFromDate?: string; effectiveToDate?: string }): Pick<Size, "effectiveFromDate" | "effectiveToDate"> {
  return {
    ...(dated.effectiveFromDate === undefined ? {} : { effectiveFromDate: dated.effectiveFromDate }),
    ...(dated.effectiveToDate === undefined ? {} : { effectiveToDate: dated.effectiveToDate }),
  };
}

// The marks and the size of a rating, from its manifest entry. checkBundle makes sure that each rating unit has one.
// Without one, they come from the body, with no expired mark.
function sizeOf(record: BundleRecord, entry: ManifestRating | undefined): Size {
  if (entry) return { recordType: entry.recordType, ...datesOf(entry), tables: entry.tables, rows: entry.rows, expired: entry.expired };
  const body = parseRatingRead({ ...(record.body as object), ratingId: 0 })?.body;
  if (body === undefined) return { recordType: "", tables: 0, rows: 0, expired: false };
  return { recordType: body.recordType, ...datesOf(body), tables: body.tables.length, rows: body.tables.reduce((sum, table) => sum + table.rows.length, 0), expired: false };
}

export function planRatings(input: RatingPlanInput): PlannedRating[] {
  const placeholders = new Map<string, number>();
  const placeholderOf = (idKind: IdKind, sourceId: SourceId): number => {
    const key = idKey(idKind, sourceId);
    const found = placeholders.get(key);
    if (found !== undefined) return found;
    const next = PLACEHOLDER_FROM + placeholders.size;
    placeholders.set(key, next);
    return next;
  };

  // The target of the id at a path that holds the whole id. A path with no slot holds 0: the main risk group, or no
  // insurer.
  const targetAt = (record: BundleRecord, path: string): { target: RatingTarget; part: string } => {
    const slot = record.sourceIds.find((item) => item.path === path && item.match === undefined);
    if (!slot) return { target: { id: 0 }, part: "0" };
    const id = input.resolve(slot.idKind, slot.sourceId);
    if (id !== undefined) return { target: { id }, part: String(id) };
    const label = input.pending(slot.idKind, slot.sourceId);
    const part = `${label === undefined ? "none" : "new"}:${idKey(slot.idKind, slot.sourceId)}`;
    return { target: label === undefined ? { missing: true } : { pending: label }, part };
  };

  const mappingOf = (record: BundleRecord, insurer: RatingTarget, firstPremium: boolean, key: string): { mapping: RatingMapping; kept?: true; postBody?: RatingBody } => {
    const waitsFor: string[] = [];
    const refusals: string[] = [];
    // The source id of each placeholder that this rating uses.
    const sources = new Map<number, string>();
    const insurers = new Set(input.targetInsurers ?? []);
    const names = input.targetNames === undefined ? undefined : [...input.targetNames];
    const resolve: Resolve = (idKind, sourceId) => {
      const id = input.resolve(idKind, sourceId);
      if (id !== undefined) return id;
      const refusal = input.refused?.(idKind, sourceId);
      const label = refusal === undefined ? input.pending(idKind, sourceId) : undefined;
      if (refusal === undefined && label === undefined) return undefined;
      if (refusal !== undefined && !refusals.includes(refusal)) refusals.push(refusal);
      if (label !== undefined && !waitsFor.includes(label)) waitsFor.push(label);
      const placeholder = placeholderOf(idKind, sourceId);
      sources.set(placeholder, String(sourceId));
      return placeholder;
    };
    const restored = (reason: string) => reason.replace(/(?<![0-9])[0-9]{10,}(?![0-9])/g, (digits) => sources.get(Number(digits)) ?? digits);
    // Each placeholder insurer is on the target scheme, and each placeholder risk group has its rate names.
    for (const slot of record.sourceIds) {
      if (input.resolve(slot.idKind, slot.sourceId) !== undefined) continue;
      const id = resolve(slot.idKind, slot.sourceId);
      if (id === undefined) continue;
      if (slot.idKind === "insurer") insurers.add(id);
      if (slot.idKind === "risk-group") names?.push(...rateNames([id]));
    }
    if (names === undefined) waitsFor.push(RATING_PLAN_TEXT.names);
    const placeholderRateNames = record.sourceIds.flatMap((slot) => {
      if (slot.idKind !== "risk-group" || input.resolve(slot.idKind, slot.sourceId) !== undefined) return [];
      const id = resolve(slot.idKind, slot.sourceId);
      return id === undefined ? [] : rateNames([id]);
    });
    if (input.targetInsurers === undefined) {
      waitsFor.push(RATING_PLAN_TEXT.insurers);
      if ("id" in insurer) insurers.add(insurer.id);
    }
    const result = mappedRating(record, {
      resolve,
      questionNames: input.questionNames,
      targetInsurers: insurers,
      ...(names ? { targetNames: names } : {}),
      ...(input.namesSet === undefined ? {} : { namesSet: input.namesSet }),
      ...(input.sourceRiskGroupIds === undefined ? {} : { sourceRiskGroupIds: input.sourceRiskGroupIds }),
    });
    const reasons = [...refusals, ...(result.ok ? [] : result.reasons.map(restored))];
    if (reasons.length > 0 || !result.ok) return { mapping: { state: "blocked", reasons: [...new Set(reasons)] } };
    const warnings = [...new Set(result.warnings.map(restored))];
    const warned = warnings.length > 0 ? { warnings } : {};
    // Task 10d: the strip of a First Premium rating, with the target names, else with the names of the bundle's set. Each
    // placeholder risk group has its rate names in both.
    const stripNames = names ?? (input.stripNames === undefined ? undefined : [...input.stripNames, ...placeholderRateNames]);
    // Task 10h: the strip shows the warnings of a risk group id with no slot too, with the tables of the bundle.
    const unmapped = unmappedRiskGroupWarnings(record, input.sourceRiskGroupIds);
    const strip = firstPremium && stripNames !== undefined ? stripOf(result.body, stripNames, key, unmapped) : undefined;
    const kept = strip !== undefined && strip.tables.length > 0 && (input.kept?.(key) ?? false) ? ({ kept: true } as const) : {};
    // With no placeholder, each id is an id of the target. A pending rating can then wait for the names only.
    const postBody = sources.size === 0 ? { postBody: strip?.body ?? result.body } : {};
    if (waitsFor.length > 0) {
      const file = ratingCsv(result.body);
      const answerText = answerTextOf(result.body);
      const pending = {
        state: "pending" as const,
        waitsFor,
        ...warned,
        ...(file.ok ? {} : { fileReasons: file.reasons.map(restored) }),
        ...(answerText === undefined ? {} : { answerText }),
        ...(isPostRefused(result.body) ? { isRefused: true as const } : {}),
      };
      if (!strip) return { mapping: pending, ...postBody };
      const { body: _body, ...view } = strip;
      return { mapping: { ...pending, strip: restoredStrip(view, restored) }, ...kept, ...postBody };
    }
    return { mapping: { state: "mapped", body: result.body, ...warned, ...(strip ? { strip } : {}) }, ...kept, ...postBody };
  };

  // Task 10d: the strip of the body of a First Premium rating, or undefined when the post body is the bundle body and
  // Core's check can accept it.
  const stripOf = (body: RatingBody, names: readonly string[], key: string, unmapped: readonly string[]): (PlannedStrip & { body: RatingBody }) | undefined => {
    const tables = new Set(body.tables.map((_table, t) => t + 1).filter((table) => input.indexStrips?.(key, table) ?? false));
    const strip = stripForPost(body, names, tables);
    if (!stripChanges(strip)) return undefined;
    const empty = emptyItemWarning(body);
    return { ...strip, warnings: [...(empty === undefined ? [] : [empty]), ...unmapped], ...(isPostRefused(strip.body) ? { isRefused: true as const } : {}) };
  };

  // The live ratings of the group of the target ids. A target that the import creates has no live rating yet.
  const targetOf = (scheme: RatingTarget, insurer: RatingTarget, riskGroup: RatingTarget): TargetGroupRatings => {
    if ([scheme, insurer, riskGroup].some((target) => "pending" in target)) return { state: "new" };
    if (!("id" in scheme) || !("id" in insurer) || !("id" in riskGroup)) return { state: "unread", reason: RATING_PLAN_TEXT.noGroup };
    if ("unread" in input.targetRatings) return { state: "unread", reason: input.targetRatings.unread };
    const live = input.targetRatings.live.filter((rating) => rating.insurerId === insurer.id && rating.riskGroupId === riskGroup.id).sort((a, b) => b.id - a.id);
    return live.length > 0 ? { state: "read", live, replaces: live[0] } : { state: "read", live };
  };

  const isChanged = (target: TargetGroupRatings, body: RatingBody | undefined): boolean => {
    if (!input.isContinued || target.state !== "read" || target.replaces === undefined) return false;
    const read = contentAt(input, target.replaces.id);
    return read !== undefined && (body === undefined || !readsAsPosted(read, body));
  };

  const overOf = (key: string, target: TargetGroupRatings): string => {
    const id = target.state === "read" ? target.replaces?.id : undefined;
    const read = id === undefined ? undefined : contentAt(input, id);
    return postOverKey(key, id ?? 0, read === undefined ? "not read" : `${read.isMainRiskGroup} ${ratingContentHash(read.body)}`);
  };

  const planned = input.records.map(({ key, label, record }) => {
    const scheme = targetAt(record, "schemeId");
    const insurer = targetAt(record, "insurerId");
    const riskGroup = targetAt(record, "riskGroupId");
    const entry = input.entries.find((item) => item.sourceId === record.unit.sourceId);
    const size = sizeOf(record, entry);
    const { mapping, kept, postBody } = mappingOf(record, insurer.target, isFirstPremium(size.recordType), key);
    const target = targetOf(scheme.target, insurer.target, riskGroup.target);
    const mapId = input.postedId?.(record.unit.sourceId);
    const isPosted = mapId !== undefined && target.state === "read" && target.live.some(({ id }) => id === mapId);
    return {
      key,
      label,
      sourceId: record.unit.sourceId,
      insurer: insurer.target,
      riskGroup: riskGroup.target,
      ...size,
      group: JSON.stringify([scheme.part, insurer.part, riskGroup.part]),
      groupSize: 0,
      mapping,
      target,
      ...(isPosted ? { posted: mapId } : {}),
      ...(kept ? { kept } : {}),
      ...(input.asFile?.(key) ? { asFile: true as const } : {}),
      ...(!isPosted && isFirstPremium(size.recordType) && isChanged(target, postBody) ? { otherContent: true as const, postOver: overOf(key, target) } : {}),
    };
  });
  const sizes = new Map<string, number>();
  for (const { group } of planned) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  const sized = planned.map((rating) => ({ ...rating, groupSize: sizes.get(rating.group) ?? 1 }));
  return sized.map((rating) => ({ ...rating, post: firstPremiumPost(rating, sized, input) }));
}

// Each placeholder in a name of the strip changes back to its source id, so no placeholder leaves the plan.
function restoredStrip(view: PlannedStrip, restored: (text: string) => string): PlannedStrip {
  return {
    ...view,
    tables: view.tables.map((table) => ({ ...table, names: table.names.map(restored) })),
    indexTables: view.indexTables.map((table) => ({ ...table, names: table.names.map(restored) })),
    unknownTables: view.unknownTables.map((table) => ({ ...table, names: table.names.map(restored) })),
    blocks: view.blocks.map(restored),
    warnings: view.warnings.map(restored),
  };
}
