import type { ImportEdits } from "../../domain/bundle/import-plan";
import type { TargetItem } from "../../domain/bundle/mapping";
import { answerTextOf, RATING_CSV_TEXT, ratingCsv } from "../../domain/bundle/rating-csv";
import { fileReasonsOf, RATING_PLAN_TEXT, ratingRoute, ratingRouteCounts, stripApplies, type PlannedRating, type RatingTarget } from "../../domain/bundle/rating-plan";
import { indexStripKey } from "../../domain/bundle/rating-strip";
import type { TargetRating } from "../../domain/bundle/target-scheme";
import type { EnvironmentName } from "../../domain/environments";
import { plural } from "../text";

// The ratings step in the import proposal, slice 12 Task 7. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 7.
// Spec: docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", steps 6 to 8. The part shows each kept rating of the
// plan (planRatings) with its target insurer and risk group, its record type, dates, and size, its marks, its state,
// and the live ratings of its target group. The person can leave out one rating, or each expired rating in one action.
// A leave-out goes to leftOutUnits of the edits, so the plan lists the rating with the other units left out. Task 9 gives
// the rating files when the import runs. Slice 12 Task 10: each row says if the import posts the rating (the post rule of
// the plan), or why it goes in the rating files. A mapped rating that a rating file cannot hold shows the reasons of the
// file builder. A mapped or pending rating with warnings shows each warning. A warning changes no state and no post.
// Slice 12 Task 10b: each row shows one route (ratingRoute). A mapped or pending rating that neither the post nor a file can move
// shows the state "not moved". The group note and the replace text count only the ratings that Assist posts.
// Slice 12 Task 10d: a First Premium rating with a strip (rating-strip.ts) shows each historic table that the post strips,
// with its missing names, and each GetCover that the post changes to Cover. Keep turns the strip of the historic tables
// off, and Strip puts it back. Apart from these, each table with an IndexLevel name shows with its own Strip action and
// undo (Core request R23, docs/core-issues/r23-rating-post-index-level-names.md). Task 10f: each table with a condition or
// action name that Core does not know shows in its own list, with the same Strip action and undo. The edits keep each
// choice (keptRatings, indexStrips), so a choice stays after a reload.

export const RATINGS_REVIEW_TEXT = {
  heading: "Ratings",
  intro:
    "When the import runs, this step posts each First Premium rating that the post rule allows, one at a time. Until Core request R21 is fixed, a post deletes the newest live rating of its insurer and risk group, of any record type. So Assist posts a First Premium rating only when the import has no other First Premium rating for its group. The group must have no live rating, or its newest live rating must be a First Premium rating. Assist reads the live ratings of the group again before each post. Each other rating goes in a mapped rating file. The step gives the files and a list of the files in one download. Upload each file in the admin site only after the last batch of the import ends. The ratings screen of an insurer has one upload for each record type and risk group. Before a post, Assist strips each table that refers to a question name that the target question set does not have. These names are historic data. In the post, Assist also changes the condition GetCover to Cover. A rating file keeps each table and GetCover.",
  // Task 10b: the routes. unmoved counts the ratings that show "not moved" or "blocked".
  routes: (post: number, files: number, unmoved: number) =>
    `When the import runs, Assist posts ${plural(post, "rating", "ratings")} and puts ${plural(files, "rating", "ratings")} in the rating files.${
      unmoved === 0 ? "" : ` Confirm does not move ${plural(unmoved, "rating", "ratings")}: the ratings that show "not moved" or "blocked".`
    }`,
  post: "Assist posts this rating when the import runs. If the live ratings of its group change before the post, Assist does not post it.",
  toFiles: (reason: string) => `This rating goes in the rating files. ${reason}`,
  noFile: (reasons: readonly string[]) => `A rating file cannot hold this rating, so Assist gives no file for it. ${reasons.join(" ")}`,
  // For a rating that the import posts and that a rating file cannot hold.
  postOnly: (reasons: readonly string[]) => `A rating file cannot hold this rating, so only the post can move it. ${reasons.join(" ")}`,
  counts: (total: number, mapped: number, notMoved: number, pending: number, blocked: number) =>
    `${plural(total, "rating", "ratings")}: ${mapped} mapped, ${notMoved} not moved, ${pending} pending, ${blocked} blocked.`,
  notMovedState: "not moved",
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
  warningList: (label: string) => `Warnings of ${label}`,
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
  strippedList: (label: string) => `Historic tables of ${label}`,
  strippedTable: (table: number, names: readonly string[]) => `Table ${table}: ${names.join(", ")}`,
  keep: (label: string) => `Keep the historic tables of ${label}`,
  keptTables: "You keep these historic tables, so Assist does not post the rating.",
  strip: (label: string) => `Strip the historic tables of ${label}`,
  covers: "In the post, Assist changes each condition GetCover to Cover, with the same parameter. The rating file keeps GetCover.",
  coverList: (label: string) => `GetCover changes of ${label}`,
  coverTable: (table: number, count: number) => `Table ${table}: ${plural(count, "condition", "conditions")}`,
  indexTables:
    "These tables refer to an IndexLevel name. The post check of SchemeServe refuses these names, so Assist does not post a table with one. Strip a table from the post, or upload the rating file. Core request R23 asks about these names.",
  indexList: (label: string) => `IndexLevel tables of ${label}`,
  indexTable: (table: number, names: readonly string[], stripped: boolean) =>
    `Table ${table}: ${names.join(", ")}. ${stripped ? "Assist strips this table from the post." : "The post keeps this table."}`,
  // Task 10f.
  unknownTables:
    "These tables refer to a condition or action name that the post check of SchemeServe does not accept. So Assist does not post a table with one. Strip a table from the post, or upload the rating file.",
  unknownList: (label: string) => `Tables with unknown names of ${label}`,
  unknownTable: (table: number, names: readonly string[], stripped: boolean) =>
    `Table ${table}: ${names.join(", ")}. ${stripped ? "Assist strips this table from the post." : "The post keeps this table."}`,
  stripIndex: (label: string, table: number) => `Strip table ${table} of ${label}`,
  keepIndex: (label: string, table: number) => `Put back table ${table} of ${label}`,
  leaveOut: (label: string) => `Leave out ${label}`,
  leaveOutExpired: (count: number) => (count === 1 ? "Leave out the expired rating" : `Leave out the ${count} expired ratings`),
} as const;

export type RatingsReviewProps = {
  ratings: readonly PlannedRating[];
  environment: EnvironmentName;
  targetInsurers: readonly TargetItem[];
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
};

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

function factsText(rating: PlannedRating, environment: string, insurers: readonly TargetItem[]): string {
  const size = `${plural(rating.tables, "table", "tables")}, ${plural(rating.rows, "row", "rows")}`;
  return `${insurerText(rating.insurer, environment, insurers)}, ${riskGroupText(rating.riskGroup)}. ${rating.recordType}. ${datesText(rating)}. ${size}.`;
}

// The text above the name warnings. The post sentence shows only for a rating that the import posts. The files sentence
// shows only for a mapped rating that a rating file can hold. The body of a pending rating is not known before the run.
function warningText({ mapping, post }: PlannedRating): string {
  if (!post.post) return RATINGS_REVIEW_TEXT.nameWarnings;
  return RATINGS_REVIEW_TEXT.mayRefuse(mapping.state === "mapped" && ratingCsv(mapping.body).ok);
}

const ROW_CLASS = { mapped: "matched", pending: "create", blocked: "unresolved" } as const;

// posted: the count of the ratings of the group that Assist posts.
function TargetFacts({ rating, environment, posted }: { rating: PlannedRating; environment: string; posted: number }) {
  const { target } = rating;
  if (target.state === "new") return <p className="compare__note">{RATINGS_REVIEW_TEXT.newGroup}</p>;
  if (target.state === "unread") return <p className="compare__note">{target.reason === RATING_PLAN_TEXT.noGroup ? RATINGS_REVIEW_TEXT.noTarget : RATINGS_REVIEW_TEXT.unread(target.reason)}</p>;
  if (target.live.length === 0) return <p className="compare__note">{RATINGS_REVIEW_TEXT.noLive(environment)}</p>;
  return (
    <>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.live(environment, target.live)}</p>
      {/* The post rule posts one rating of a group today, so "Each later post" shows only if the rule changes after R21. */}
      {target.replaces && rating.post.post && (
        <p className="compare__note">{(posted > 1 ? RATINGS_REVIEW_TEXT.replacesFirst : RATINGS_REVIEW_TEXT.replaces)(target.replaces.id, target.replaces.recordType)}</p>
      )}
    </>
  );
}

// The route of the rating: the post, the files with the reason, or not moved with the reasons. A blocked rating shows
// its blocks only.
function PostFacts({ rating }: { rating: PlannedRating }) {
  const { mapping, post } = rating;
  if (mapping.state === "blocked") return null;
  const fileReasons = fileReasonsOf(mapping);
  if (post.post) {
    return (
      <>
        <p className="compare__note">{RATINGS_REVIEW_TEXT.post}</p>
        {fileReasons.length > 0 && <p className="compare__note">{RATINGS_REVIEW_TEXT.postOnly(fileReasons)}</p>}
      </>
    );
  }
  if (fileReasons.length > 0) {
    return (
      <>
        <p className="error">{RATINGS_REVIEW_TEXT.notMoved}</p>
        <p className="compare__note">{post.reason}</p>
        <p className="error">{RATINGS_REVIEW_TEXT.noFile(fileReasons)}</p>
      </>
    );
  }
  const answerText = mapping.state === "mapped" ? answerTextOf(mapping.body) : mapping.answerText;
  return (
    <>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.toFiles(post.reason)}</p>
      {answerText !== undefined && <p className="compare__note">{RATING_CSV_TEXT.answerText("This rating", answerText)}</p>}
    </>
  );
}

// Task 10d: the strip of the rating, with the person's choices. onKeep turns the strip of the historic tables off (true) or
// on (false). onIndex strips an IndexLevel table or a table with an unknown name (true), or puts it back (false).
type StripChoices = { onKeep: (key: string, keep: boolean) => void; onIndex: (key: string, table: number, strip: boolean) => void };

function StripFacts({ rating, onKeep, onIndex }: { rating: PlannedRating } & StripChoices) {
  const { mapping, label, key } = rating;
  // Review item 3: a rating that the group rule does not post shows no strip.
  if (mapping.state === "blocked" || !mapping.strip || !stripApplies(rating)) return null;
  const { strip } = mapping;
  const kept = rating.kept === true;
  const covers = new Map<number, number>();
  for (const { table } of strip.covers) covers.set(table, (covers.get(table) ?? 0) + 1);
  return (
    <>
      {strip.tables.length > 0 && (
        <>
          <p className="compare__note">{kept ? RATINGS_REVIEW_TEXT.keptTables : RATINGS_REVIEW_TEXT.stripped}</p>
          <ul className="mapping-list" aria-label={RATINGS_REVIEW_TEXT.strippedList(label)}>
            {strip.tables.map(({ table, names }) => (
              <li key={table} className="compare__note">
                {RATINGS_REVIEW_TEXT.strippedTable(table, names)}
              </li>
            ))}
          </ul>
          <div className="export-row">
            <button type="button" className="small-button" onClick={() => onKeep(key, !kept)}>
              {kept ? RATINGS_REVIEW_TEXT.strip(label) : RATINGS_REVIEW_TEXT.keep(label)}
            </button>
          </div>
        </>
      )}
      {!kept && covers.size > 0 && (
        <>
          <p className="compare__note">{RATINGS_REVIEW_TEXT.covers}</p>
          <ul className="mapping-list" aria-label={RATINGS_REVIEW_TEXT.coverList(label)}>
            {[...covers].map(([table, count]) => (
              <li key={table} className="compare__note">
                {RATINGS_REVIEW_TEXT.coverTable(table, count)}
              </li>
            ))}
          </ul>
        </>
      )}
      {!kept && strip.indexTables.length > 0 && (
        <>
          <p className="compare__note">{RATINGS_REVIEW_TEXT.indexTables}</p>
          <ul className="mapping-list" aria-label={RATINGS_REVIEW_TEXT.indexList(label)}>
            {strip.indexTables.map(({ table, names, stripped }) => (
              <li key={table} className="compare__note">
                {RATINGS_REVIEW_TEXT.indexTable(table, names, stripped)}{" "}
                <button type="button" className="small-button" onClick={() => onIndex(key, table, !stripped)}>
                  {stripped ? RATINGS_REVIEW_TEXT.keepIndex(label, table) : RATINGS_REVIEW_TEXT.stripIndex(label, table)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!kept && strip.unknownTables.length > 0 && (
        <>
          <p className="compare__note">{RATINGS_REVIEW_TEXT.unknownTables}</p>
          <ul className="mapping-list" aria-label={RATINGS_REVIEW_TEXT.unknownList(label)}>
            {strip.unknownTables.map(({ table, names, stripped }) => (
              <li key={table} className="compare__note">
                {RATINGS_REVIEW_TEXT.unknownTable(table, names, stripped)}{" "}
                <button type="button" className="small-button" onClick={() => onIndex(key, table, !stripped)}>
                  {stripped ? RATINGS_REVIEW_TEXT.keepIndex(label, table) : RATINGS_REVIEW_TEXT.stripIndex(label, table)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type RowProps = { rating: PlannedRating; environment: string; targetInsurers: readonly TargetItem[]; posted: number; onLeaveOut: (keys: readonly string[]) => void } & StripChoices;

function RatingRow({ rating, environment, targetInsurers, posted, onLeaveOut, onKeep, onIndex }: RowProps) {
  const { mapping } = rating;
  const notMoved = ratingRoute(rating).route === "not moved";
  // Task 10d: when the strip applies, the warnings are of the post body (strip.warnings).
  const warnings = mapping.state === "blocked" ? [] : mapping.strip && stripApplies(rating) && !rating.kept ? mapping.strip.warnings : (mapping.warnings ?? []);
  const rowClass = notMoved ? "unresolved" : ROW_CLASS[mapping.state];
  return (
    <li className={`mapping-row mapping-row--${rowClass}`} aria-label={rating.label}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{rating.label}</span>
        <span className={`mapping-pill mapping-pill--${rowClass}`}>{notMoved ? RATINGS_REVIEW_TEXT.notMovedState : mapping.state}</span>
        {rating.expired && <span className="mapping-pill mapping-pill--choice">{RATINGS_REVIEW_TEXT.expired}</span>}
      </div>
      <p className="compare__note">{factsText(rating, environment, targetInsurers)}</p>
      {/* The post rule posts one rating of a group today, so this note shows only if the rule changes after R21. */}
      {rating.post.post && posted > 1 && <p className="compare__note">{RATINGS_REVIEW_TEXT.group(posted)}</p>}
      {mapping.state === "mapped" && !notMoved && <p className="compare__note">{RATINGS_REVIEW_TEXT.mapped}</p>}
      {mapping.state === "pending" && !notMoved && <p className="compare__note">{RATINGS_REVIEW_TEXT.waitsFor(mapping.waitsFor)}</p>}
      {warnings.length > 0 && (
        <>
          <p className="compare__note">{warningText(rating)}</p>
          <ul className="mapping-list" aria-label={RATINGS_REVIEW_TEXT.warningList(rating.label)}>
            {warnings.map((warning, index) => (
              <li key={index} className="compare__note">
                {warning}
              </li>
            ))}
          </ul>
        </>
      )}
      {mapping.state === "blocked" && (
        <>
          <p className="error">{RATINGS_REVIEW_TEXT.blocked}</p>
          <ul className="mapping-list" aria-label={`Reasons that block ${rating.label}`}>
            {mapping.reasons.map((reason, index) => (
              <li key={index} className="error">
                {reason}
              </li>
            ))}
          </ul>
        </>
      )}
      <StripFacts rating={rating} onKeep={onKeep} onIndex={onIndex} />
      <PostFacts rating={rating} />
      <TargetFacts rating={rating} environment={environment} posted={posted} />
      <div className="export-row">
        <button type="button" className="small-button" onClick={() => onLeaveOut([rating.key])}>
          {RATINGS_REVIEW_TEXT.leaveOut(rating.label)}
        </button>
      </div>
    </li>
  );
}

export function RatingsReview({ ratings, environment, targetInsurers, edits, onEdit }: RatingsReviewProps) {
  if (ratings.length === 0) return null;
  // Each rating counts once: a rating that is not moved counts apart from its state.
  const count = (state: PlannedRating["mapping"]["state"]) => ratings.filter((rating) => rating.mapping.state === state && ratingRoute(rating).route !== "not moved").length;
  const routes = ratingRouteCounts(ratings);
  // The count of the ratings that Assist posts, for each group.
  const posted = new Map<string, number>();
  for (const { group, post } of ratings) if (post.post) posted.set(group, (posted.get(group) ?? 0) + 1);
  const expired = ratings.filter((rating) => rating.expired).map(({ key }) => key);
  const leaveOut = (keys: readonly string[]) => onEdit({ ...edits, leftOutUnits: [...edits.leftOutUnits, ...keys.filter((key) => !edits.leftOutUnits.includes(key))] });
  const toggle = (list: readonly string[], item: string, on: boolean) => (on ? [...list.filter((other) => other !== item), item] : list.filter((other) => other !== item));
  const onKeep = (key: string, keep: boolean) => onEdit({ ...edits, keptRatings: toggle(edits.keptRatings ?? [], key, keep) });
  const onIndex = (key: string, table: number, strip: boolean) => onEdit({ ...edits, indexStrips: toggle(edits.indexStrips ?? [], indexStripKey(key, table), strip) });
  return (
    <>
      <h3 className="export-card__label">{RATINGS_REVIEW_TEXT.heading}</h3>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.intro}</p>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.routes(routes.post, routes.files, routes.notMoved + routes.blocked)}</p>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.counts(ratings.length, count("mapped"), routes.notMoved, count("pending"), count("blocked"))}</p>
      {expired.length > 0 && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => leaveOut(expired)}>
            {RATINGS_REVIEW_TEXT.leaveOutExpired(expired.length)}
          </button>
        </div>
      )}
      <ul className="mapping-list" aria-label="Ratings">
        {ratings.map((rating) => (
          <RatingRow key={rating.key} rating={rating} environment={environment} targetInsurers={targetInsurers} posted={posted.get(rating.group) ?? 0} onLeaveOut={leaveOut} onKeep={onKeep} onIndex={onIndex} />
        ))}
      </ul>
    </>
  );
}
