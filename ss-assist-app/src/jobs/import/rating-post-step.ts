import { NOT_SENT_FAILURES, type ApiClient } from "../../client/api";
import { createRating, getRating, listRatingIds } from "../../client/ratings";
import type { CreateResult } from "../../client/write-issues";
import { ratingCsv } from "../../domain/bundle/rating-csv";
import { isFirstPremium, RATING_POST_RULE_TEXT, type PlannedRating } from "../../domain/bundle/rating-plan";
import { stripKey } from "../../domain/bundle/rating-strip";
import type { TargetRating } from "../../domain/bundle/target-scheme";
import type { SourceId } from "../../domain/bundle/types";
import { parseRatingRead, readsAsPosted, type RatingBody } from "../../domain/change/rating-names";
import type { ReadBackRow, StepState } from "../../domain/proposal";
import type { RatingResults } from "./rating-files-step";
import { readLiveRatings, type LiveRating, type LiveRatingsRead } from "./target-read";

// The First Premium post of the ratings step, slice 12 Task 10. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 10.
// Spec: docs/specs/doing/slice-12-ratings.md, "Part A, The post". RA is SchemeServe.RatingsApi.
//
// Until R21 is on the target, Core's post deletes the newest live rating of the same scheme, insurer, and risk group, of
// any record type, after its commit (RA/BLL/RatingsService.cs:35, :46, :55-58, RA/DAL/RatingsDb.cs:340-345). The plan
// gives the post rule of each rating (firstPremiumPost in rating-plan.ts). The person saw it in the proposal, and the
// step runs only after the person's Confirm. For each rating of the step, in plan order and one at a time:
// 1. A rating that the import map holds as posted is skipped. A run again never posts it twice.
// 2. A rating that the rule of the proposal does not post, or that the run does not map, is not posted. It goes in the
//    rating files when a file can hold it. A warning, such as an empty item (Task 10c), does not stop the post.
// 3. Assist reads the live ratings of the scheme again, with the owner check of Task 6 (readLiveRatings). The live
//    ratings of the target group must be the ratings of the proposal, and the newest must be a First Premium rating.
//    Else Assist does not post the rating, and it goes in the rating files with the reason. A proposal
//    that is built again has the live ratings of that time. For the scheme of an earlier run, a live rating with other
//    content then gives a file by default (otherContent in rating-plan.ts), so a manual upload stays unless the person
//    chooses the post over it. One exception: when the newest live rating is a First
//    Premium rating with the same content, an earlier post with an unknown outcome wrote it. The map records it. The same
//    applies when the proposal has that rating, because Assist read the live ratings after the failed post.
// 4. Assist posts the mapped body with the person's own token (createRating), records the new id in the import map at
//    once, then reads the new rating back and compares it with readsAsPosted.
// 5. A 400 from the post means that Core wrote nothing and deleted nothing: Core runs ValidateRating before the write and
//    the delete (RA/BLL/RatingsService.cs:31-33, then :35-58), and a BadRequestException gives 400
//    (BaseApi/Middleware/BadRequestExceptionWriter.cs). So the step names the refusal with Core's messages, and it goes on
//    with the next rating. The refused rating is not in `posted`, so the rating files give it a file. A run again posts
//    it again, and Core decides again.
// 6. Any other failed post, a failed read, or a difference stops the step. Core can fail after its commit (review O2).
//    No later rating is posted, and no file is given. A run again continues from that rating.
// After the last rating, Assist reads the ratings list again and names each posted rating that is not live.
// Slice 12 Task 10g: an id of the import map can be not live, when a later run with another import map posted the
// rating again and Core deleted the older one. So before the step trusts an id of the map (step 1), it reads the live
// ratings once (readLiveRatings, with the cache of the run):
// - The id is live: the step trusts it, as before.
// - The id is not live, and the newest live rating of the same insurer and risk group is a First Premium rating with the
//   content of the post body (after the strip): the map gets the id of that rating, and the line says so. A rating that
//   the import posted for another source rating is never used.
// - Else the rating is not posted. It goes to the post rule of steps 2 to 6, and a new post replaces the id in the map.
// - The read fails: the step trusts the id, as before. The final check then names the rating when it is not live.
// The final check uses the same match: a posted rating that is not live is "not live" only when no live rating of its
// group has the content. Else the map gets the id of that live rating, and the line says so.
// Slice 12 Task 10d: Assist posts the post body of the run (`strip` of the mapping, rating-strip.ts): no historic table,
// no IndexLevel table or unknown-name table (Task 10f) that the person stripped, and Cover in place of GetCover. The check for the same content and the
// read-back compare with the post body. A block of the strip at run time, such as a reserved name of a rating that was
// pending in the proposal, stops the post of the rating. It goes in the rating files when a file can hold it.
// Review item 2c: the person saw the strip of the proposal. When the strip of the run differs from it (stripKey), Assist
// does not post the rating, and it goes in the rating files. Review item 2d: the line of a posted rating names each
// table that the post stripped and the count of GetCover changes.

// Fixed text from code. Labels come from the plan, ids and record types from SchemeServe reads.
export const RATING_POST_TEXT = {
  posted: (label: string, id: number) => `Assist posted ${label} as rating ${id}. It reads back with the same content.`,
  // Task 10d. Tables count from 1.
  stripped: (tables: readonly { table: number; names: readonly string[] }[], covers: number) =>
    [
      tables.length === 0 ? "" : `The post did not have ${tables.map(({ table, names }) => `table ${table} (${names.join(", ")})`).join(", ")}.`,
      covers === 0 ? "" : `The post had Cover in place of GetCover in ${covers === 1 ? "1 condition" : `${covers} conditions`}.`,
    ]
      .filter(Boolean)
      .join(" "),
  stripChanged: "The strip of the rating at run time differs from the strip that the proposal showed, so Assist does not post the rating.",
  already: (label: string, id: number) => `${label} is rating ${id} on the target from an earlier run, so Assist did not post it again.`,
  // Task 10g.
  relinked: (label: string, stale: number, id: number) =>
    `${label}: the import map held rating ${stale}, but it is not live. The newest live rating of its insurer and risk group, rating ${id}, has the same content. Assist found the rating with a new id and added rating ${id} to the import map.`,
  mapNotLive: (label: string, stale: number) =>
    `${label}: the import map held rating ${stale}, but it is not live, and the newest live rating of its insurer and risk group does not have the same content. Assist uses the post rule for the rating.`,
  liveAs: (label: string, stale: number, id: number) =>
    `${label} (rating ${stale}) is not live after the last post, but rating ${id} of its insurer and risk group has the same content. Assist added rating ${id} to the import map.`,
  found: (label: string, id: number) =>
    `${label}: the newest live rating of its group, rating ${id}, has the same content. An earlier post wrote it, so Assist did not post the rating again. Assist added rating ${id} to the import map.`,
  live: (label: string, id: number) => `${label} is on the target already as rating ${id}, with the same content. So Assist did not post it again. Assist added rating ${id} to the import map.`,
  notPosted: (label: string, reason: string) => `${label} goes in the rating files. ${reason}`,
  groupChanged: (label: string, live: readonly TargetRating[]) =>
    `${label} goes in the rating files. The live ratings of its insurer and risk group changed after the proposal. They are now: ${
      live.length === 0 ? "no rating" : live.map(({ id, recordType }) => `rating ${id} (${recordType})`).join(", ")
    }. A post could delete one of them, so Assist did not post the rating.`,
  notInProposal: "The proposal does not hold this rating, so Assist does not post it.",
  readFailed: (label: string, reason: string) => `Assist could not read the live ratings again before the post of ${label}, so it did not post the rating. ${reason}`,
  // Review O2: Core can fail after its commit (RA/BLL/RatingsService.cs:46-61), so the text does not say that no rating
  // was written. The text of `stopped` tells the person to run the import again, which reads the group first.
  refused: (label: string) => `SchemeServe refused ${label}.`,
  // A 400 comes from Core's validation before any write, so the text can say that SchemeServe wrote nothing.
  refusedPost: (label: string, messages: string) =>
    `SchemeServe refused the post of ${label} and wrote nothing, so ${label} goes in the rating files. SchemeServe said: ${messages}`,
  postedOther: (id: number) =>
    `The newest live rating of its insurer and risk group is rating ${id}, which the import posted for another rating of the bundle. A post would delete it, so Assist did not post this rating.`,
  notSent: (label: string) => `Assist did not send ${label}, because this session cannot write now.`,
  unknown: (label: string) => `Assist did not get a clear answer from SchemeServe for ${label}. SchemeServe may have written it.`,
  mapNotSaved: (label: string, id: number) =>
    `Assist posted ${label} as rating ${id}, but the browser did not save the import map. Download the import map before you run the import again.`,
  readBackFailed: (label: string, id: number) => `Assist posted ${label} as rating ${id}, but it could not read rating ${id} back. Check the rating in SchemeServe.`,
  differs: (label: string, id: number) => `SchemeServe wrote ${label} as rating ${id}, but it does not read back with the same content.`,
  stopped:
    "Assist posted no later rating and built no rating file. Run the import again to continue from this rating. A run again reads the live ratings of each group before it posts a rating.",
  notLive: (label: string, id: number) => `${label} (rating ${id}) is not live after the last post. SchemeServe may have deleted it. Check the ratings of the scheme in SchemeServe.`,
  listFailed: "Assist could not read the ratings list again after the last post, so it cannot tell if each posted rating is still live.",
} as const;

export type RatingPostInput = {
  writes: ApiClient;
  reads: ApiClient;
  schemeId: number;
  // The MasterAccountId claim of the session. Undefined fails closed: no post.
  accountId: number | undefined;
  // The kept ratings of the step at run time (planRatings with the import map), in plan order.
  planned: readonly PlannedRating[];
  // The ratings of the proposal, with the post rule and the live ratings that the person saw.
  proposed: readonly PlannedRating[];
  // The id of the new rating that an earlier run posted, from the import map.
  postedId: (sourceId: SourceId) => number | undefined;
  // Review O1: the source rating of a rating that the import posted, from the import map, or undefined.
  postedFor: (ratingId: number) => SourceId | undefined;
  // True when the import created the scheme. The step then never posts over a rating that the import map does not name.
  isOwnScheme: boolean;
  // Records the new rating in the import map. False when the browser did not save the map. Task 10g: `stale` is the id
  // that the map holds for the source rating and that is not live. The new id replaces it.
  record: (sourceId: SourceId, id: number, stale?: number) => boolean;
  // Sends one write, with the wait between writes of the import.
  write: <T>(send: () => Promise<T>) => Promise<T>;
  progress?: (done: number, total: number) => void;
};

// The result of the posts. A stop gives no files. Else `posted` holds the unit key of each rating that is on the target
// from a post of this run or of an earlier run, so that it gets no file.
// results is for the files that the page holds from the runs before (settleRatingFiles).
export type RatingPostResult =
  | { stopped: false; state: StepState; posted: ReadonlySet<string>; lines: string[]; rows: ReadBackRow[]; results: RatingResults }
  | { stopped: true; state: StepState; lines: string[]; rows: ReadBackRow[]; results: RatingResults };

// isOver: the proposal showed that the newest live rating has other content, and the person chose the post over it (otherContent).
type Candidate = { rating: PlannedRating; body: RatingBody; expected: readonly number[]; isOver: boolean };

// The facts of a rating for the read-back table. The table shows no item of a rating.
function ratingShape(body: RatingBody): Record<string, unknown> {
  return {
    insurerId: body.insurerId,
    riskGroupId: body.riskGroupId,
    recordType: body.recordType,
    effectiveFromDate: body.effectiveFromDate ?? null,
    effectiveToDate: body.effectiveToDate ?? null,
    tables: body.tables.length,
    rows: body.tables.reduce((sum, table) => sum + table.rows.length, 0),
  };
}

// The body that the step posts for a rating: the post body after the strip (Task 10d). Undefined when the run does not
// map the rating.
function postBodyOf(rating: PlannedRating): RatingBody | undefined {
  return rating.mapping.state === "mapped" ? (rating.mapping.strip?.body ?? rating.mapping.body) : undefined;
}

// The live ratings of the target group of a body, newest first.
function groupOf(list: readonly LiveRating[], body: RatingBody): LiveRating[] {
  return list.filter((live) => live.insurerId === body.insurerId && live.riskGroupId === body.riskGroupId).sort((a, b) => b.id - a.id);
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  const left = [...a].sort((x, y) => x - y);
  const right = [...b].sort((x, y) => x - y);
  return left.length === right.length && left.every((id, at) => id === right[at]);
}

export async function runRatingPosts(input: RatingPostInput): Promise<RatingPostResult> {
  const proposed = new Map(input.proposed.map((rating) => [rating.key, rating]));
  const lines: string[] = [];
  const rows: ReadBackRow[] = [];
  const posted = new Map<string, { label: string; id: number; sourceId: SourceId; body: RatingBody | undefined }>();
  const candidates: Candidate[] = [];
  let written = 0;
  // The ratings whose post failed or has no clear result, and the posted ratings that are not live.
  const unsure = new Set<string>();
  const results = (): RatingResults => ({ accepted: new Set([...posted.keys()].filter((key) => !unsure.has(key))), unsure });
  const stop = (state: StepState, line: string): RatingPostResult => {
    // A stop before any write of this run is "not run" only when no rating was written.
    const final = state === "not run" && written > 0 ? "failed" : state;
    return { stopped: true, state: final, lines: [...lines, line, RATING_POST_TEXT.stopped], rows, results: results() };
  };
  const known = new Map<number, LiveRating>();
  // Task 10g: the source ratings whose map id is not live, with that id. A new id for the rating replaces it.
  const stale = new Map<string, number>();
  // True when a live rating can stand for the source rating: the import did not post it for another source rating.
  const freeFor = (id: number, sourceId: SourceId) => {
    const other = input.postedFor(id);
    return other === undefined || String(other) === String(sourceId);
  };
  let mapRead: LiveRatingsRead | undefined;
  for (const rating of input.planned) {
    const mapId = input.postedId(rating.sourceId);
    if (mapId !== undefined) {
      mapRead ??= await readLiveRatings(input.reads, input.schemeId, input.accountId, known);
      const body = postBodyOf(rating);
      if (!mapRead.ok || mapRead.list.some(({ id }) => id === mapId)) {
        posted.set(rating.key, { label: rating.label, id: mapId, sourceId: rating.sourceId, body });
        lines.push(RATING_POST_TEXT.already(rating.label, mapId));
        continue;
      }
      const newest = body ? groupOf(mapRead.list, body).at(0) : undefined;
      if (body && newest && isFirstPremium(newest.recordType) && newest.read && readsAsPosted(newest.read, body) && freeFor(newest.id, rating.sourceId)) {
        if (!input.record(rating.sourceId, newest.id, mapId)) return stop("failed", RATING_POST_TEXT.mapNotSaved(rating.label, newest.id));
        posted.set(rating.key, { label: rating.label, id: newest.id, sourceId: rating.sourceId, body });
        lines.push(RATING_POST_TEXT.relinked(rating.label, mapId, newest.id));
        continue;
      }
      stale.set(rating.key, mapId);
      lines.push(RATING_POST_TEXT.mapNotLive(rating.label, mapId));
    }
    if (!isFirstPremium(rating.recordType)) continue;
    const proposal = proposed.get(rating.key);
    if (!proposal) {
      lines.push(RATING_POST_TEXT.notPosted(rating.label, RATING_POST_TEXT.notInProposal));
      continue;
    }
    if (!proposal.post.post) {
      // Task 10b: a rating that no file can hold gets its note from the rating files (rating-files-step.ts).
      if (rating.mapping.state !== "mapped" || ratingCsv(rating.mapping.body).ok) lines.push(RATING_POST_TEXT.notPosted(rating.label, proposal.post.reason));
      continue;
    }
    // A rating that the run does not map gets its note from the rating files (rating-files-step.ts).
    if (rating.mapping.state !== "mapped") continue;
    const { strip } = rating.mapping;
    const shown = proposal.mapping.state === "blocked" ? undefined : proposal.mapping.strip;
    const reason = stripKey(strip) !== stripKey(shown) ? RATING_POST_TEXT.stripChanged : strip && strip.blocks.length > 0 ? strip.blocks.join(" ") : undefined;
    if (reason !== undefined) {
      if (ratingCsv(rating.mapping.body).ok) lines.push(RATING_POST_TEXT.notPosted(rating.label, reason));
      continue;
    }
    // The rule never posts to an unread group. The check stays here, so that no change of the rule can post to one.
    if (proposal.target.state === "unread") {
      lines.push(RATING_POST_TEXT.notPosted(rating.label, RATING_POST_RULE_TEXT.unread));
      continue;
    }
    candidates.push({ rating, body: strip?.body ?? rating.mapping.body, expected: proposal.target.state === "read" ? proposal.target.live.map(({ id }) => id) : [], isOver: proposal.otherContent === true });
  }

  input.progress?.(0, candidates.length);
  for (const [at, { rating, body, expected, isOver }] of candidates.entries()) {
    const { label } = rating;
    // A rating that the step does not post goes in the files. The progress moves on.
    const skip = (line: string) => {
      lines.push(line);
      input.progress?.(at + 1, candidates.length);
    };
    const read = await readLiveRatings(input.reads, input.schemeId, input.accountId, known);
    if (!read.ok) {
      if (read.account) {
        skip(RATING_POST_TEXT.notPosted(label, read.reason));
        continue;
      }
      return stop("not run", RATING_POST_TEXT.readFailed(label, read.reason));
    }
    const group = groupOf(read.list, body);
    const newest = group.at(0);
    // Review O1: never delete a rating that the import posted for another rating, such as in an earlier batch.
    const postedFor = newest ? input.postedFor(newest.id) : undefined;
    if (newest && postedFor !== undefined && String(postedFor) !== String(rating.sourceId)) {
      skip(RATING_POST_TEXT.notPosted(label, RATING_POST_TEXT.postedOther(newest.id)));
      continue;
    }
    if (!sameIds(group.map(({ id }) => id), expected)) {
      if (newest && !expected.includes(newest.id) && isFirstPremium(newest.recordType) && newest.read && readsAsPosted(newest.read, body)) {
        if (!input.record(rating.sourceId, newest.id, stale.get(rating.key))) return stop("failed", RATING_POST_TEXT.mapNotSaved(label, newest.id));
        posted.set(rating.key, { label, id: newest.id, sourceId: rating.sourceId, body });
        skip(RATING_POST_TEXT.found(label, newest.id));
        continue;
      }
      skip(RATING_POST_TEXT.groupChanged(label, group));
      continue;
    }
    // The proposal can hold the rating of an earlier post with no clear answer. A second post would only replace it with itself.
    if (newest && isFirstPremium(newest.recordType) && newest.read && readsAsPosted(newest.read, body)) {
      if (!input.record(rating.sourceId, newest.id, stale.get(rating.key))) return stop("failed", RATING_POST_TEXT.mapNotSaved(label, newest.id));
      posted.set(rating.key, { label, id: newest.id, sourceId: rating.sourceId, body });
      skip(RATING_POST_TEXT.live(label, newest.id));
      continue;
    }
    // The person can choose the post over the newest live rating, when Assist showed that its content is not the same.
    const chosen = isOver ? newest?.id : undefined;
    const other = input.isOwnScheme ? group.find(({ id }) => id !== chosen && input.postedFor(id) === undefined) : undefined;
    if (other) {
      skip(RATING_POST_TEXT.notPosted(label, RATING_POST_RULE_TEXT.notOfImport(other.id)));
      continue;
    }
    if (newest && !isFirstPremium(newest.recordType)) {
      skip(RATING_POST_TEXT.notPosted(label, RATING_POST_RULE_TEXT.newestOther(newest.id, newest.recordType)));
      continue;
    }

    let sent: CreateResult;
    try {
      sent = await input.write(() => createRating(input.writes, body));
    } catch {
      unsure.add(rating.key);
      return stop("outcome unknown", RATING_POST_TEXT.unknown(label));
    }
    if (!sent.ok) {
      // Only a 400 is "invalid" (write-issues.ts, postCreate). Core wrote nothing, so the step goes on.
      if (sent.kind === "invalid") {
        skip(RATING_POST_TEXT.refusedPost(label, sent.issues.map((issue) => issue.message).join(" ")));
        continue;
      }
      if (NOT_SENT_FAILURES.has(sent.kind)) return stop("not run", RATING_POST_TEXT.notSent(label));
      unsure.add(rating.key);
      if (sent.kind === "http" && sent.status !== undefined && sent.status >= 400 && sent.status < 500) return stop("failed", RATING_POST_TEXT.refused(label));
      return stop("outcome unknown", RATING_POST_TEXT.unknown(label));
    }
    const id = sent.data.id;
    written += 1;
    posted.set(rating.key, { label, id, sourceId: rating.sourceId, body });
    if (!input.record(rating.sourceId, id, stale.get(rating.key))) return stop("failed", RATING_POST_TEXT.mapNotSaved(label, id));

    const back = await getRating(input.reads, id);
    const parsed = back.ok ? parseRatingRead(back.data) : undefined;
    if (!parsed || parsed.ratingId !== id) return stop("outcome unknown", RATING_POST_TEXT.readBackFailed(label, id));
    const matches = readsAsPosted(parsed, body);
    rows.push({ field: `${label} (rating ${id})`, intended: ratingShape(body), readBack: ratingShape(parsed.body), matches });
    if (!matches) return stop("failed", RATING_POST_TEXT.differs(label, id));
    known.set(id, { id, insurerId: parsed.body.insurerId, riskGroupId: parsed.body.riskGroupId, recordType: parsed.body.recordType, read: parsed });
    const stripped = rating.mapping.state === "mapped" ? rating.mapping.strip : undefined;
    // Task 10f: a table with an IndexLevel name and an unknown name is in both lists. The line names it once, with each name.
    const choices = new Map<number, string[]>();
    for (const { table, names } of stripped ? [...stripped.indexTables, ...stripped.unknownTables].filter((item) => item.stripped) : []) choices.set(table, [...(choices.get(table) ?? []), ...names]);
    const tables = stripped ? [...stripped.tables, ...[...choices].map(([table, names]) => ({ table, names }))].sort((a, b) => a.table - b.table) : [];
    const note = RATING_POST_TEXT.stripped(tables, stripped?.covers.length ?? 0);
    skip(note === "" ? RATING_POST_TEXT.posted(label, id) : `${RATING_POST_TEXT.posted(label, id)} ${note}`);
  }

  let state: StepState = "done";
  if (posted.size > 0) {
    const list = await listRatingIds(input.reads, input.schemeId);
    if (!list.ok) {
      state = "outcome unknown";
      lines.push(RATING_POST_TEXT.listFailed);
    } else {
      const live = new Set(list.data);
      const gone = [...posted.entries()].filter(([, { id }]) => !live.has(id));
      // Task 10g: a rating that is not live by its id can be live with a new id. The live ratings are read only then.
      const again = gone.length > 0 ? await readLiveRatings(input.reads, input.schemeId, input.accountId, known) : undefined;
      for (const [key, entry] of gone) {
        const { label, id, sourceId, body } = entry;
        const match =
          again?.ok && body ? groupOf(again.list, body).find((other) => other.read !== undefined && readsAsPosted(other.read, body) && freeFor(other.id, sourceId)) : undefined;
        if (!match) {
          unsure.add(key);
          state = "failed";
          lines.push(RATING_POST_TEXT.notLive(label, id));
          continue;
        }
        if (!input.record(sourceId, match.id, id)) {
          state = "failed";
          lines.push(RATING_POST_TEXT.mapNotSaved(label, match.id));
          continue;
        }
        posted.set(key, { ...entry, id: match.id });
        lines.push(RATING_POST_TEXT.liveAs(label, id, match.id));
      }
    }
  }
  return { stopped: false, state, posted: new Set(posted.keys()), lines, rows, results: results() };
}
