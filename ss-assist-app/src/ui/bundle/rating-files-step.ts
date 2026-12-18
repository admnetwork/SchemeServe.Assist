import type { RatingBody } from "../../domain/change/rating-names";
import type { QuestionTargets } from "../../domain/bundle/question-map";
import { ratingCsv, ratingFileList, ratingFileListCsv } from "../../domain/bundle/rating-csv";
import { planRatings } from "../../domain/bundle/rating-plan";
import type { Resolve } from "../../domain/bundle/remap";
import { ratingNamesOf, type RatingNameSource } from "../../domain/bundle/target-scheme";
import type { BundleRecord, ManifestRating } from "../../domain/bundle/types";
import { zipBundle } from "../../domain/bundle/zip";
import type { StepOutcome } from "../useConfirm";
import { plural } from "../text";

// The rating files of the ratings step, slice 12 Task 9. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 9. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Interim: mapped CSV files", steps 1 to 6.
//
// The ratings step makes no write. It runs after Publish, so the import map has the target id of each scheme, insurer,
// and risk group that the import creates. In existing mode, the map has the matched risk groups of the target set.
// ratingFilesOf maps each kept rating again with the import map (planRatings), against the insurers of the target
// scheme and the names of its saved set. Each mapped rating that the file builder accepts gets one CSV file. One zip
// holds the files and the list of files. The browser builds the zip, and the person downloads it. Nothing goes to the
// Worker or to storage.
// Each rating with no file is named with its reason: pending, blocked, refused by the file builder (rating-csv.ts), or
// left out.
// Task 10 adds the First Premium post. A rating that Assist posts then gets no file.

export type RatingFiles = { name: string; bytes: Uint8Array; files: number };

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
};

// Fixed text from code. Labels, names, and reasons come from the plan and the checks.
export const RATING_FILES_TEXT = {
  done: (files: number, environment: string) =>
    `Assist built ${plural(files, "rating file", "rating files")} and made no write. Download the files and the list of files below. Upload each file in the admin site of ${environment}. The ratings screen of an insurer has one upload for each record type and risk group. The list gives the insurer, the risk group, the record type, and the effective dates of each file.`,
  noFiles: "Assist built no rating file and made no write.",
  pending: (label: string, waitsFor: readonly string[]) => `${label} has no file, because it is pending. It waits for: ${waitsFor.join(", ")}.`,
  blocked: (label: string, reasons: readonly string[]) => `${label} has no file, because it is blocked. ${reasons.join(" ")}`,
  refused: (label: string, reasons: readonly string[]) => `${label} has no file, because a rating file cannot hold it. ${reasons.join(" ")}`,
  leftOut: (label: string, reason: string) => `${label} has no file, because it is left out. ${reason}`,
  setUnreadable: "Assist could not read the saved question set of the target scheme, so it built no rating file. This step made no write.",
  noScheme: "The import map has no scheme, so Assist built no rating file. This step made no write.",
  mainRating: "Main rating",
  listName: "rating-files.csv",
  zipName: (environment: string, schemeId: number) => `rating-files-${environment}-scheme-${schemeId}.zip`,
} as const;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

// The names that a rating may use in the saved set (ratingNamesOf), and the risk groups with their names. This read
// takes only these parts, and a missing list counts as empty. A missing name then blocks a rating, so a part that the
// read lacks never lets a rating through. Undefined when the read is not an object.
export function ratingSetOf(data: unknown): { names: string[]; riskGroups: { id: number; name: string }[] } | undefined {
  if (!isObject(data)) return undefined;
  const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
  const formName = (value: Json) => (typeof value.formName === "string" ? value.formName : null);
  const named = (value: unknown) => list(value).map((item) => ({ formName: formName(item) }));
  const groups = list(data.riskGroups);
  const source: RatingNameSource = {
    questionPages: list(data.questionPages).map((page) => ({
      questions: list(page.questions).map((question) => ({ formName: formName(question), columns: named(question.columns), charges: named(question.charges), modifiers: named(question.modifiers) })),
    })),
    riskGroups: groups.map((group) => ({ ...(isId(group.id) ? { id: group.id } : {}), modifiers: named(group.modifiers) })),
  };
  return {
    names: ratingNamesOf(source),
    riskGroups: groups.flatMap((group) => (isId(group.id) && typeof group.name === "string" ? [{ id: group.id, name: group.name }] : [])),
  };
}

// The outcome of the ratings step, and the zip when at least one rating gets a file.
export function ratingFilesOf(input: RatingFilesInput): { outcome: StepOutcome; files?: RatingFiles } {
  const set = ratingSetOf(input.set);
  if (!set) return { outcome: { state: "failed", message: RATING_FILES_TEXT.setUnreadable } };
  const planned = planRatings({
    records: input.ratings,
    entries: input.entries,
    resolve: input.resolve,
    // After Publish, no id waits for a later step. An id with no target blocks the rating.
    pending: () => undefined,
    targetInsurers: new Set(input.insurers),
    targetNames: set.names,
    // The files replace no live rating, so the live ratings are not needed here.
    targetRatings: { live: [] },
    questionNames: input.questionNames,
  });
  const built: { body: RatingBody; csv: string }[] = [];
  const notes: string[] = [];
  for (const { label, mapping } of planned) {
    if (mapping.state === "pending") notes.push(RATING_FILES_TEXT.pending(label, mapping.waitsFor));
    else if (mapping.state === "blocked") notes.push(RATING_FILES_TEXT.blocked(label, mapping.reasons));
    else {
      const file = ratingCsv(mapping.body);
      if (file.ok) built.push({ body: mapping.body, csv: file.csv });
      else notes.push(RATING_FILES_TEXT.refused(label, file.reasons));
    }
  }
  notes.push(...input.leftOut.map(({ label, reason }) => RATING_FILES_TEXT.leftOut(label, reason)));
  if (built.length === 0) return { outcome: { state: "failed", message: [RATING_FILES_TEXT.noFiles, ...notes].join(" ") } };

  const riskGroup = (id: number) => (id === 0 ? RATING_FILES_TEXT.mainRating : set.riskGroups.find((group) => group.id === id)?.name);
  const list = ratingFileList(
    built.map(({ body }) => body),
    { insurer: input.insurerName, riskGroup },
  );
  const encoder = new TextEncoder();
  const files = new Map<string, Uint8Array>(list.map((entry, at) => [entry.fileName, encoder.encode(built[at].csv)]));
  files.set(RATING_FILES_TEXT.listName, encoder.encode(ratingFileListCsv(list)));
  return {
    outcome: { state: "done", message: [RATING_FILES_TEXT.done(built.length, input.environment), ...notes].join(" ") },
    files: { name: RATING_FILES_TEXT.zipName(input.environment, input.schemeId), bytes: zipBundle(files), files: built.length },
  };
}
