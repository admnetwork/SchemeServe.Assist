import type { RatingBody } from "../../domain/change/rating-names";
import type { QuestionTargets } from "../../domain/bundle/question-map";
import { answerTextOf, RATING_CSV_TEXT, ratingCsv, ratingFileList, ratingFileListCsv, ratingFileName, type RatingFileEntry } from "../../domain/bundle/rating-csv";
import { RATING_LIST_FILE } from "../../domain/bundle/read";
import { planRatings, type PlannedRating, type RatingMapping } from "../../domain/bundle/rating-plan";
import type { Resolve } from "../../domain/bundle/remap";
import { setNamesOf } from "../../domain/bundle/target-scheme";
import type { BundleRecord, ManifestRating } from "../../domain/bundle/types";
import { zipBundle } from "../../domain/bundle/zip";
import type { StepOutcome } from "../useConfirm";
import { plural } from "../text";

// The rating files of the ratings step, slice 12 Task 9. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 9. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Interim: mapped CSV files", steps 1 to 6.
//
// The files make no write. The ratings step runs after Publish, so the import map has the target id of each scheme, insurer,
// and risk group that the import creates. In existing mode, the map has the matched risk groups of the target set.
// ratingFilesOf maps each kept rating again with the import map (planRatings), against the insurers of the target
// scheme and the names of its saved set. Each mapped rating that the file builder accepts gets one CSV file. One zip
// holds the files and the list of files. The browser builds the zip, and the person downloads it. Nothing goes to the
// Worker or to storage.
// Each rating with no file is named with its reason: pending, blocked, refused by the file builder (rating-csv.ts), or
// left out. Each of these is a known reason, so the step is done also when no rating gets a file (review O2). Only a
// failed read fails the step. A rating whose state differs from the proposal gets a note (review O3). A pending rating
// that is mapped in the run gets no note, because that is the normal path of a new scheme.
// The saved set goes through the parser of Core's contract (setNamesOf). A set that does not parse fails the step.
// Slice 12 Task 10: the step posts the First Premium ratings first (rating-post-step.ts). A rating that is on the target
// from a post gets no file and no note here. ratingsAtRun gives the plan of the run to both parts.

// parts holds each file with the unit key of its rating and its line of the list, so that a later run can change the files.
export type RatingFiles = { name: string; bytes: Uint8Array; files: number; parts: readonly RatingFilePart[] };
type RatingFilePart = { key: string; entry: RatingFileEntry; bytes: Uint8Array };

export type RatingFilesInput = {
  // The kept ratings of the step, with the unit key and label of the plan.
  ratings: readonly { key: string; label: string; record: BundleRecord }[];
  // The ratings of the step that the plan leaves out, with the reason.
  leftOut: readonly { label: string; reason: string }[];
  entries: readonly ManifestRating[];
  // The target id of each source id, from the import map.
  resolve: Resolve;
  questionNames: QuestionTargets;
  schemeId: number;
  environment: string;
  // The insurers of the target scheme.
  insurers: readonly number[];
  // The read of the saved set of the target scheme.
  set: unknown;
  insurerName: (id: number) => string | undefined;
  // The state of each rating in the proposal, by unit key (plan.ratings). Review O3. Task 10b: "not moved" for a mapped
  // rating that the proposal showed as not moved (ratingRoute).
  proposed?: ReadonlyMap<string, RatingMapping["state"] | "not moved">;
  // Slice 12 Task 10: the unit key of each rating that is on the target from a post.
  posted?: ReadonlySet<string>;
  // Slice 12 Task 10d: the person's Keep of the historic tables, and the person's strip of an IndexLevel table or (Task
  // 10f) of a table with an unknown name, as in the plan. A kept rating with no table left after the strip is not blocked, so it gets a file.
  kept?: (key: string) => boolean;
  indexStrips?: (key: string, table: number) => boolean;
};

// Fixed text from code. Labels, names, and reasons come from the plan and the checks.
export const RATING_FILES_TEXT = {
  done: (files: number, environment: string) =>
    `Assist built ${plural(files, "rating file", "rating files")}. Download the files and the list of files below. Upload each file in the admin site of ${environment} only after the last batch of the import ends. The ratings screen of an insurer has one upload for each record type and risk group. The list gives the insurer, the risk group, the record type, and the effective dates of each file.`,
  noFiles: "Assist built no rating file.",
  pending: (label: string, waitsFor: readonly string[]) => `${label} has no file, because it is pending. It waits for: ${waitsFor.join(", ")}.`,
  blocked: (label: string, reasons: readonly string[]) => `${label} has no file, because it is blocked. ${reasons.join(" ")}`,
  refused: (label: string, reasons: readonly string[]) => `${label} has no file, because a rating file cannot hold it. ${reasons.join(" ")}`,
  leftOut: (label: string, reason: string) => `${label} has no file, because it is left out. ${reason}`,
  // Review O3: the state of a rating in the run differs from its state in the proposal.
  changed: (label: string, before: string, after: string) => `${label} was ${before} in the proposal, and it is ${after} in the run.`,
  setUnreadable: "Assist could not read the saved question set of the target scheme, so it built no rating file. This step made no write.",
  noScheme: "The import map has no scheme, so Assist built no rating file. This step made no write.",
  mainRating: "Main rating",
  unsure: "SchemeServe refused the last post of this rating, or its result is not clear. Check the ratings of the insurer in SchemeServe before you upload this file.",
  listName: RATING_LIST_FILE,
  zipName: (environment: string, schemeId: number) => `rating-files-${environment}-scheme-${schemeId}.zip`,
} as const;

// The state of a mapped rating that the file builder refuses, in the note of a changed state.
const REFUSED = "refused by the file builder";

// The kept ratings of the step, mapped with the import map, or undefined when the saved set does not parse.
export function ratingsAtRun(input: RatingFilesInput): PlannedRating[] | undefined {
  const set = setNamesOf(input.set);
  if (!set) return undefined;
  return planRatings({
    records: input.ratings,
    entries: input.entries,
    resolve: input.resolve,
    // After Publish, no id waits for a later step. An id with no target blocks the rating.
    pending: () => undefined,
    targetInsurers: new Set(input.insurers),
    targetNames: set.ratingNames,
    // The files replace no live rating, so the live ratings are not needed here.
    targetRatings: { live: [] },
    questionNames: input.questionNames,
    ...(input.kept ? { kept: input.kept } : {}),
    ...(input.indexStrips ? { indexStrips: input.indexStrips } : {}),
  });
}

function ratingFilesFrom(name: string, parts: readonly RatingFilePart[]): RatingFiles {
  const files = new Map<string, Uint8Array>(parts.map(({ entry, bytes }) => [entry.fileName, bytes]));
  files.set(RATING_FILES_TEXT.listName, new TextEncoder().encode(ratingFileListCsv(parts.map(({ entry }) => entry))));
  return { name, bytes: zipBundle(files), files: parts.length, parts };
}

// What the ratings step learned about the posts, by unit key (slice 19 Task 24).
// accepted: SchemeServe has the rating from a post. unsure: the post of this run failed, or its result is not clear.
export type RatingResults = { accepted: ReadonlySet<string>; unsure: ReadonlySet<string> };

// The files of the runs before, after the posts of a run. A file of an accepted rating goes, because an upload would add the
// rating a second time. A file of an unsure rating stays, and the list of files says what to check.
export function settleRatingFiles(held: RatingFiles | undefined, { accepted, unsure }: RatingResults): RatingFiles | undefined {
  if (!held?.parts.some(({ key }) => accepted.has(key) || unsure.has(key))) return held;
  const parts = held.parts.filter(({ key }) => !accepted.has(key)).map((part) => (unsure.has(part.key) ? { ...part, entry: { ...part.entry, check: RATING_FILES_TEXT.unsure } } : part));
  return parts.length === 0 ? undefined : ratingFilesFrom(held.name, parts);
}

// The files of the runs before with the files of this run, so that a second Confirm loses no file that the person did not
// download. A newer file for a rating replaces the older one. Two ratings with the same target keep two files, and the later
// one gets a number in its name.
export function mergeRatingFiles(earlier: RatingFiles | undefined, next: RatingFiles): RatingFiles {
  if (!earlier) return next;
  const newer = new Map(next.parts.map((part) => [part.key, part]));
  const older = new Set(earlier.parts.map(({ key }) => key));
  const used = new Set(earlier.parts.filter(({ key }) => !newer.has(key)).map(({ entry }) => entry.fileName));
  const named = (part: RatingFilePart): RatingFilePart => {
    const name = ratingFileName(part.entry);
    let fileName = name;
    for (let count = 2; used.has(fileName); count += 1) fileName = name.replace(/\.csv$/, `-${count}.csv`);
    used.add(fileName);
    return { ...part, entry: { ...part.entry, fileName } };
  };
  const kept = earlier.parts.map((part) => {
    const replaces = newer.get(part.key);
    return replaces ? named(replaces) : part;
  });
  return ratingFilesFrom(next.name, [...kept, ...next.parts.filter(({ key }) => !older.has(key)).map(named)]);
}

// The outcome of the rating files, and the zip when at least one rating gets a file.
export function ratingFilesOf(input: RatingFilesInput): { outcome: StepOutcome; files?: RatingFiles } {
  const set = setNamesOf(input.set);
  const planned = set ? ratingsAtRun(input) : undefined;
  if (!set || !planned) return { outcome: { state: "failed", message: RATING_FILES_TEXT.setUnreadable } };
  const built: { key: string; body: RatingBody; csv: string }[] = [];
  const notes: string[] = [];
  const changes: string[] = [];
  for (const { key, label, mapping } of planned) {
    if (input.posted?.has(key)) continue;
    let state: string = mapping.state;
    if (mapping.state === "pending") notes.push(RATING_FILES_TEXT.pending(label, mapping.waitsFor));
    else if (mapping.state === "blocked") notes.push(RATING_FILES_TEXT.blocked(label, mapping.reasons));
    else {
      const file = ratingCsv(mapping.body);
      if (file.ok) {
        built.push({ key, body: mapping.body, csv: file.csv });
        const answerText = answerTextOf(mapping.body);
        if (answerText !== undefined) notes.push(RATING_CSV_TEXT.answerText(label, answerText));
      } else {
        state = REFUSED;
        notes.push(RATING_FILES_TEXT.refused(label, file.reasons));
      }
    }
    const before = input.proposed?.get(key);
    const same = before === state || (before === "pending" && state === "mapped") || (before === "not moved" && state === REFUSED);
    if (before !== undefined && !same) changes.push(RATING_FILES_TEXT.changed(label, before, state));
  }
  notes.push(...input.leftOut.map(({ label, reason }) => RATING_FILES_TEXT.leftOut(label, reason)), ...changes);
  // Slice 12 Task 10d: one line for each rating.
  if (built.length === 0) return { outcome: { state: "done", message: [RATING_FILES_TEXT.noFiles, ...notes].join("\n") } };

  const riskGroup = (id: number) => (id === 0 ? RATING_FILES_TEXT.mainRating : set.riskGroups.find((group) => group.id === id)?.name);
  const list = ratingFileList(
    built.map(({ body }) => body),
    { insurer: input.insurerName, riskGroup },
  );
  const encoder = new TextEncoder();
  return {
    outcome: { state: "done", message: [RATING_FILES_TEXT.done(built.length, input.environment), ...notes].join("\n") },
    files: ratingFilesFrom(
      RATING_FILES_TEXT.zipName(input.environment, input.schemeId),
      list.map((entry, at) => ({ key: built[at].key, entry, bytes: encoder.encode(built[at].csv) })),
    ),
  };
}
