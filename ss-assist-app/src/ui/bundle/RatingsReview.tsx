import type { ImportEdits } from "../../domain/bundle/import-plan";
import type { TargetItem } from "../../domain/bundle/mapping";
import { answerTextOf, RATING_CSV_TEXT } from "../../domain/bundle/rating-csv";
import { fileReasonsOf, RATING_PLAN_TEXT, RATING_POST_RULE_TEXT, stripApplies, type PlannedRating } from "../../domain/bundle/rating-plan";
import type { EnvironmentName } from "../../domain/environments";
import { withRatingAsFile, withRatingKept, withTableStripped, withUnitsLeftOut } from "../../jobs/import/edits";
import { canStripToPost, expectedRoute, expectedRouteCounts, isRefusalExpected, ratingFactsText, RATINGS_RESULT_TEXT, ratingWarningText, strippedTables } from "../../jobs/import/ratings-words";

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
  ...RATINGS_RESULT_TEXT,
  heading: "Ratings",
  intro:
    "When the import runs, this step posts each First Premium rating that the post rule allows, one at a time. Until Core request R21 is fixed, a post deletes the newest live rating of its insurer and risk group, of any record type. So Assist posts a First Premium rating only when the import has no other First Premium rating for its group. The group must have no live rating, or its newest live rating must be a First Premium rating. Assist reads the live ratings of the group again before each post. Each other rating goes in a mapped rating file. The step gives the files and a list of the files in one download. Upload each file in the admin site only after the last batch of the import ends. The ratings screen of an insurer has one upload for each record type and risk group. Before a post, Assist strips each table that refers to a question name that the target question set does not have. These names are historic data. In the post, Assist also changes the condition GetCover to Cover. A rating file keeps each table and GetCover.",
  warningList: (label: string) => `Warnings of ${label}`,
  strippedList: (label: string) => `Historic tables of ${label}`,
  keep: (label: string) => `Keep the historic tables of ${label}`,
  strip: (label: string) => `Strip the historic tables of ${label}`,
  coverList: (label: string) => `GetCover changes of ${label}`,
  indexList: (label: string) => `IndexLevel tables of ${label}`,
  unknownList: (label: string) => `Tables with unknown names of ${label}`,
  stripIndex: (label: string, table: number) => `Strip table ${table} of ${label}`,
  keepIndex: (label: string, table: number) => `Put back table ${table} of ${label}`,
  leaveOut: (label: string) => `Leave out ${label}`,
  asFile: (label: string) => `Take ${label} as a file, do not post it`,
  asPost: (label: string) => `Let Assist post ${label}`,
  leaveOutExpired: (count: number) => (count === 1 ? "Leave out the expired rating" : `Leave out the ${count} expired ratings`),
} as const;

export type RatingsReviewProps = {
  ratings: readonly PlannedRating[];
  environment: EnvironmentName;
  targetInsurers: readonly TargetItem[];
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
};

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
    // SchemeServe refuses the post, so the row says before Confirm where the rating goes.
    if (isRefusalExpected(rating)) {
      if (fileReasons.length === 0) return <p className="compare__note">{RATINGS_REVIEW_TEXT.refusedToFiles}</p>;
      return (
        <>
          <p className="error">{RATINGS_REVIEW_TEXT.refusedNotMoved}</p>
          <p className="error">{RATINGS_REVIEW_TEXT.noFile(fileReasons)}</p>
        </>
      );
    }
    const tables = strippedTables(rating);
    return (
      <>
        <p className="compare__note">{tables.length > 0 ? RATINGS_REVIEW_TEXT.postWithout(tables) : RATINGS_REVIEW_TEXT.post}</p>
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
  const canStrip = canStripToPost(rating);
  const answerText = mapping.state === "mapped" ? answerTextOf(mapping.body) : mapping.answerText;
  return (
    <>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.toFiles(post.reason)}</p>
      {canStrip && <p className="compare__note">{RATINGS_REVIEW_TEXT.stripToPost}</p>}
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

type RowProps = { rating: PlannedRating; onAsFile: (rating: PlannedRating, asFile: boolean) => void; environment: string; targetInsurers: readonly TargetItem[]; posted: number; onLeaveOut: (keys: readonly string[]) => void } & StripChoices;

// A rating that an earlier run posted. The import does nothing with it, so the row shows no route, no strip, and no warning.
function PostedRow({ rating, id, environment, targetInsurers }: { rating: PlannedRating; id: number; environment: string; targetInsurers: readonly TargetItem[] }) {
  return (
    <li className="mapping-row mapping-row--matched" aria-label={rating.label}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{rating.label}</span>
        <span className="mapping-pill mapping-pill--matched">{RATINGS_REVIEW_TEXT.postedState}</span>
      </div>
      <p className="compare__note">{ratingFactsText(rating, environment, targetInsurers)}</p>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.alreadyPosted(id)}</p>
    </li>
  );
}

function RatingRow({ rating, environment, targetInsurers, posted, onLeaveOut, onAsFile, onKeep, onIndex }: RowProps) {
  const { mapping } = rating;
  const notMoved = expectedRoute(rating) === "not moved";
  // Only the choice of the person can go back to the post. Another reason stays.
  const isFile = !rating.post.post && rating.post.reason === RATING_POST_RULE_TEXT.asFile;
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
      <p className="compare__note">{ratingFactsText(rating, environment, targetInsurers)}</p>
      {/* The post rule posts one rating of a group today, so this note shows only if the rule changes after R21. */}
      {rating.post.post && posted > 1 && <p className="compare__note">{RATINGS_REVIEW_TEXT.group(posted)}</p>}
      {/* Slice 19 Task 9, P16: first what happens to the rating, then what a strip changes. */}
      <PostFacts rating={rating} />
      <StripFacts rating={rating} onKeep={onKeep} onIndex={onIndex} />
      {mapping.state === "mapped" && !notMoved && <p className="compare__note">{RATINGS_REVIEW_TEXT.mapped}</p>}
      {mapping.state === "pending" && !notMoved && <p className="compare__note">{RATINGS_REVIEW_TEXT.waitsFor(mapping.waitsFor)}</p>}
      {warnings.length > 0 && (
        <>
          <p className="compare__note">{ratingWarningText(rating)}</p>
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
      <TargetFacts rating={rating} environment={environment} posted={posted} />
      <div className="export-row">
        {(isFile || expectedRoute(rating) === "post") && (
          <button type="button" className="small-button" onClick={() => onAsFile(rating, !isFile)}>
            {isFile ? RATINGS_REVIEW_TEXT.asPost(rating.label) : RATINGS_REVIEW_TEXT.asFile(rating.label)}
          </button>
        )}
        <button type="button" className="small-button" onClick={() => onLeaveOut([rating.key])}>
          {RATINGS_REVIEW_TEXT.leaveOut(rating.label)}
        </button>
      </div>
    </li>
  );
}

export function RatingsReview({ ratings, environment, targetInsurers, edits, onEdit }: RatingsReviewProps) {
  if (ratings.length === 0) return null;
  const open = ratings.filter((rating) => rating.posted === undefined);
  // Each rating counts once: a rating that is not moved counts apart from its state.
  const count = (state: PlannedRating["mapping"]["state"]) => open.filter((rating) => rating.mapping.state === state && expectedRoute(rating) !== "not moved").length;
  const routes = expectedRouteCounts(ratings);
  // The count of the ratings that Assist posts, for each group.
  const posted = new Map<string, number>();
  for (const { group, post } of open) if (post.post) posted.set(group, (posted.get(group) ?? 0) + 1);
  const expired = open.filter((rating) => rating.expired).map(({ key }) => key);
  const leaveOut = (keys: readonly string[]) => onEdit(withUnitsLeftOut(edits, keys));
  const onKeep = (key: string, keep: boolean) => onEdit(withRatingKept(edits, key, keep));
  const onAsFile = (rating: PlannedRating, asFile: boolean) => onEdit(withRatingAsFile(edits, rating.key, asFile));
  const onIndex = (key: string, table: number, strip: boolean) => onEdit(withTableStripped(edits, key, table, strip));
  return (
    <>
      <h4 className="export-card__label">{RATINGS_REVIEW_TEXT.heading}</h4>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.routes(routes.post, routes.files, routes.notMoved + routes.blocked)}</p>
      <p className="compare__note">{RATINGS_REVIEW_TEXT.counts(open.length, count("mapped"), routes.notMoved, count("pending"), count("blocked"))}</p>
      {open.length < ratings.length && <p className="compare__note">{RATINGS_REVIEW_TEXT.earlierRun(ratings.length - open.length)}</p>}
      <details className="map-row__text">
        <summary>How this step decides</summary>
        <p className="compare__note">{RATINGS_REVIEW_TEXT.intro}</p>
      </details>
      {expired.length > 0 && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => leaveOut(expired)}>
            {RATINGS_REVIEW_TEXT.leaveOutExpired(expired.length)}
          </button>
        </div>
      )}
      <ul className="mapping-list" aria-label="Ratings">
        {ratings.map((rating) =>
          rating.posted !== undefined ? (
            <PostedRow key={rating.key} rating={rating} id={rating.posted} environment={environment} targetInsurers={targetInsurers} />
          ) : (
            <RatingRow key={rating.key} rating={rating} environment={environment} targetInsurers={targetInsurers} posted={posted.get(rating.group) ?? 0} onLeaveOut={leaveOut} onAsFile={onAsFile} onKeep={onKeep} onIndex={onIndex} />
          ),
        )}
      </ul>
    </>
  );
}
