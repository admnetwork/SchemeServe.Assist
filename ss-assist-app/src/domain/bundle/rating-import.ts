import { applyRatingChanges, checkedQuestionNames, parseRatingRead, RATING_LIMIT_TEXT, ratingNameChanges, ratingNameKey, rebuildLimits, unknownItemNames, type RatingBody } from "../change/rating-names";
import type { QuestionTargets } from "./question-map";
import { isReservedName } from "./rating-strip";
import { unslottedRiskGroupIds } from "./ratings";
import { remapRecord, type RemapBlock, type Resolve } from "./remap";
import type { BundleRecord, IdKind, SourceId } from "./types";

// The mapped rating, slice 12 Task 4. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 4. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", steps 3 to 5. RA is SchemeServe.RatingsApi.
// Pure functions. No request, no model.
//
// mappedRating gives the post body of one rating record of the bundle (ratings.ts) for the target:
// 1. remapRecord changes each id slot to its target id. An id with no target blocks the rating.
// 2. The question name choices (slice 10 Task 5) of the import change each name in a condition, an action, and a
//    formula (ratingNameChanges, applyRatingChanges).
// 3. Each check below blocks the rating with its reason:
//    - a limit of rebuildLimits: the post cannot rebuild the rating exactly.
//    - insurer 0, or an insurer that is not on the target scheme. The post refuses both: InsurerId is 1 or more
//      (RA/Models/Rating.cs:18), and it must be an insurer of the scheme (RA/BLL/RatingsService.cs:68-71, Core fact 7).
//      Insurer 0 means any insurer in a rule, not in a rating. A main rating has risk group 0 and a real insurer.
//    - The risk group of another scheme (RA/BLL/RatingsService.cs:74-80) is not checked here. The import map gives a
//      risk group of the target scheme.
// 4. Each check below gives a warning only. The rating keeps its mapped body, and the import posts it as for any rating.
//    Core's source checks these names against the last saved set and its enums (RA/BLL/RatingsService.cs:83-158). Nic
//    reports (2026-12-18) that Core accepts system reserved names, such as CurrentInsurer, Claims_Table_RowCount, and
//    MP_*. So Assist cannot confirm these names, and Core decides. A 400 from the post writes nothing
//    (rating-post-step.ts), and the rating then goes in the rating files.
//    - an item name that is not in the condition and action names that Assist knows (unknownItemNames).
//    - a question name that the post checks and that the target set does not hold after the import. See Core fact 7.
//    - Slice 12 Task 10c: an empty item name or value (emptyItemWarning). The source marks Name and Value as [Required]
//      (RA/Models/Rating.cs:182, :184). But the source was wrong for names before, and a range condition can have an
//      empty value (spec, "What the build found", "Review of a ratings-only import"). A rating file holds an empty
//      value (RA/BLL/RatingsService.cs:391-394). The slice 15 rebuild keeps this limit as a block (rebuildLimits).
//    - Slice 12 Task 10h: a number in a rating item that equals a source risk group id and has no slot
//      (unslottedRiskGroupIds in ratings.ts). The number can be a risk group id in a form that the export does not know.
//    Any other check blocks the rating.
// 5. Slice 12 Task 10b: a reserved name <base>_IndexLevel<n> gives no warning. Task 10d review item 4: whatever its base. Core's post check in the source accepts only the four rate names of each risk group
//    (RA/BLL/RatingsService.cs:108-112, :133-139). Nic reports other reserved names, such as
//    Commission_<id>_IndexLevel0, that no question set holds. Task 10d: Core refused such a name at a post (2026-12-21),
//    so it blocks the post of a First Premium rating (rating-strip.ts). A rating file holds it.
// Slice 12 Task 10d: for a First Premium rating, the strip of the import plan (rating-plan.ts, rating-strip.ts) shows the
// missing question names and the unknown item names in place of the warnings of step 4.
// csvReasons gives the limits of a rating file. Slice 12 Task 10: they do not block the mapped rating, because a post can
// send each of them. The file builder (rating-csv.ts) refuses the file of such a rating:
//    - a header parameter that holds ":". The engine's reader keeps only the part after the first ":" up to the next ":"
//      (rating-lookups.ts, ratingCsvItems). So a rating file cannot hold the parameter (Core fact 13).
//    - an item name that holds ":". The reader takes the name from the part before the first ":" of the header, so a
//      rating file cannot hold the name.
//    - a name, a parameter, or a value with a line break. The engine's reader splits the file at each line break.

export type MappedRatingInput = {
  // The target id of each source id. Use mapResolver of the import map.
  resolve: Resolve;
  // The question name choices of the person: source name to target name (questionTargetsOf).
  questionNames: QuestionTargets;
  // The insurers of the target scheme.
  targetInsurers: ReadonlySet<number>;
  // The names that the post accepts as a question reference in the target set after the import: each question,
  // column, charge, and modifier name, each risk group modifier name, and the rate names of each target risk group
  // (RA/BLL/RatingsService.cs:83-119). The check ignores the case, as Core does.
  // Slice 12 Task 5: undefined when the import plan does not know the names before the run. The name check then does
  // not run, and the plan keeps the rating pending.
  targetNames?: readonly string[];
  // Slice 12 Task 10b: the words for the set of targetNames in a warning, such as RATING_IMPORT_TEXT.savedSet(id).
  // Undefined: the target question set after the import.
  namesSet?: string;
  // Slice 12 Task 10h: the risk group ids of the source set that the bundle knows (bundleRiskGroupIds). Each number in a
  // rating item that equals one of them and has no slot gives a warning. Undefined: no such check.
  sourceRiskGroupIds?: ReadonlySet<SourceId>;
};

// warnings: the names and the empty items that Assist cannot confirm. Empty when Assist can confirm each item.
export type MappedRatingResult = { ok: true; body: RatingBody; warnings: string[] } | { ok: false; reasons: string[] };

const ID_KIND_TEXT: Partial<Record<IdKind, string>> = { "risk-group": "risk group" };

// Fixed text from code. Names and ids come from the bundle and the import map.
export const RATING_IMPORT_TEXT = {
  noTarget: (idKind: IdKind, sourceId: SourceId) => `The ${ID_KIND_TEXT[idKind] ?? idKind} ${sourceId} of the bundle has no target id, so Assist cannot map the rating.`,
  slotMismatch: (path: string) => `The rating does not hold the id of the bundle at ${path}, so Assist cannot map the rating.`,
  unreadable: "The mapped rating does not have the form of a rating.",
  nameChoice: "A question name choice does not fit the rating, so Assist cannot change the name.",
  noInsurer: "The rating has insurer 0. SchemeServe needs an insurer of the scheme, so it refuses the post.",
  insurer: (insurerId: number) => `Insurer ${insurerId} is not on the target scheme, so SchemeServe refuses the post.`,
  // Slice 12 Task 10b: a warning has no sentence about the post. The review adds one only for a rating that Assist posts.
  missingQuestion: (name: string, set = "the target question set after the import") => `The rating refers to the name ${name}, but ${set} does not have it.`,
  unknownName: (name: string) => `The item name ${name} is not a condition or action name that Assist knows.`,
  savedSet: (schemeId: number) => `the last saved question set of scheme ${schemeId}`,
  // Tables, rows, and columns count from 1. Task 10c: a warning, with no sentence about the post, as for a name.
  emptyItem: (table: number, row: number, column: number, others: number) =>
    `Table ${table}, row ${row}, column ${column} has an empty name or an empty value${
      others === 0 ? "" : `, and ${others === 1 ? "1 other item is" : `${others} other items are`} empty`
    }.`,
  // Slice 12 Task 10h: a warning only. Tables, rows, and columns count from 1.
  unmappedRiskGroupId: (table: number, row: number, column: number, sourceId: SourceId) =>
    `Table ${table}, row ${row}, column ${column} holds the number ${sourceId}. It is a risk group id of the bundle, but Assist does not change it to the target id. Make sure that the number is not a risk group id.`,
  colon: (name: string, parameter: string) =>
    `The parameter ${parameter} of ${name} holds ":". The rating file reader keeps only the part after the first ":" up to the next ":", so a rating file cannot hold this parameter.`,
  nameColon: (name: string) =>
    `The item name ${name} holds ":". The rating file reader takes the name from the part before the first ":" of the header, so a rating file cannot hold this name.`,
  lineBreak: "A name, a parameter, or a value holds a line break. The rating file reader splits the file at each line break, so a rating file cannot hold the rating.",
} as const;

function blockText(block: RemapBlock): string {
  return block.why === "no-target" ? RATING_IMPORT_TEXT.noTarget(block.idKind, block.sourceId) : RATING_IMPORT_TEXT.slotMismatch(block.path);
}

const LINE_BREAK = /[\r\n]/;

// The reasons of the CSV checks. The header of a column is "Name" or "Name:Parameter". rating-csv.ts uses them too.
export function csvReasons(body: RatingBody): string[] {
  const reasons: string[] = [];
  for (const table of body.tables) {
    for (const row of table.rows) {
      for (const item of [...row.conditions, ...row.actions]) {
        if (item.name.includes(":")) reasons.push(RATING_IMPORT_TEXT.nameColon(item.name));
        if (item.parameter !== null && item.parameter.includes(":")) reasons.push(RATING_IMPORT_TEXT.colon(item.name, item.parameter));
        if ([item.name, item.parameter, item.value].some((text) => text !== null && LINE_BREAK.test(text))) reasons.push(RATING_IMPORT_TEXT.lineBreak);
      }
    }
  }
  return reasons;
}

// The warning of each question name that the post checks, that the target names do not hold, and that is not a reserved
// name. With no target names, the check does not run.
function missingQuestions(body: RatingBody, input: MappedRatingInput): string[] {
  if (input.targetNames === undefined) return [];
  const names = new Set(input.targetNames.map(ratingNameKey));
  return checkedQuestionNames(body)
    .filter((name) => !names.has(ratingNameKey(name)) && !isReservedName(name))
    .map((name) => RATING_IMPORT_TEXT.missingQuestion(name, input.namesSet));
}

const isEmpty = (text: string | null) => text === null || text.trim() === "";

// The warning of the empty items: the place of the first one, in run index order and column order, and the count of
// the others. Undefined when no item is empty.
export function emptyItemWarning(body: RatingBody): string | undefined {
  const places = body.tables.flatMap((table, t) =>
    table.rows.flatMap((row, r) =>
      [...row.conditions, ...row.actions]
        .filter((item) => isEmpty(item.name) || isEmpty(item.value))
        .sort((a, b) => a.columnIndex - b.columnIndex)
        .map((item) => ({ table: t + 1, row: r + 1, column: item.columnIndex + 1 })),
    ),
  );
  const [first] = places;
  return first === undefined ? undefined : RATING_IMPORT_TEXT.emptyItem(first.table, first.row, first.column, places.length - 1);
}

// True when a condition or an action has an empty name, or has an empty value and is not a range. SchemeServe refuses the post of
// such a rating (docs/core-issues/r27-rating-post-refuses-empty-value.md). The value is proved (2026-12-30). The name has the same
// [Required] mark (RA/Models/Rating.cs:182).
export function isPostRefused(body: RatingBody): boolean {
  return body.tables.some(({ rows }) => rows.some((row) => [...row.conditions, ...row.actions].some((item) => isEmpty(item.name) || (isEmpty(item.value) && item.rangeMin === undefined && item.rangeMax === undefined))));
}

// Slice 12 Task 10h: the warning of each number in a rating item that equals a source risk group id and has no slot.
// With no source risk group ids, no warning.
export function unmappedRiskGroupWarnings(record: BundleRecord, sourceRiskGroupIds: ReadonlySet<SourceId> | undefined): string[] {
  if (sourceRiskGroupIds === undefined) return [];
  return unslottedRiskGroupIds(record, sourceRiskGroupIds).map(({ table, row, column, sourceId }) => RATING_IMPORT_TEXT.unmappedRiskGroupId(table, row, column, sourceId));
}

// Slice 12 Task 16: a built bundle names its scheme by its bundle id, which is text (origin.ts). remapRecord keeps the
// type of the value, so the target id comes back as digits in text. A rating needs the number.
function schemeNumber(schemeId: unknown): unknown {
  return typeof schemeId === "string" && /^[1-9][0-9]*$/.test(schemeId) ? Number(schemeId) : schemeId;
}

// The post body of one rating record for the target, or each reason that blocks it.
export function mappedRating(record: BundleRecord, input: MappedRatingInput): MappedRatingResult {
  const remapped = remapRecord(record, input.resolve);
  if (!remapped.ok) return { ok: false, reasons: [...new Set(remapped.blocked.map(blockText))] };
  // The body of a rating record has no rating id (ratings.ts). The parser needs one, and the post body does not use it.
  const mapped = remapped.body as { schemeId?: unknown } | null;
  const read = parseRatingRead({ ...mapped, schemeId: schemeNumber(mapped?.schemeId), ratingId: 0 });
  if (read === undefined) return { ok: false, reasons: [RATING_IMPORT_TEXT.unreadable] };

  const targetOf = (name: string) => (Object.hasOwn(input.questionNames, name) ? input.questionNames[name] : undefined);
  const body = applyRatingChanges(read.body, ratingNameChanges(read.body, targetOf));
  if (body === undefined) return { ok: false, reasons: [RATING_IMPORT_TEXT.nameChoice] };

  const reasons = [
    // Task 10c: an empty item gives a warning only (emptyItemWarning).
    ...rebuildLimits(read).filter((limit) => limit !== RATING_LIMIT_TEXT.empty),
    ...(body.insurerId === 0 ? [RATING_IMPORT_TEXT.noInsurer] : input.targetInsurers.has(body.insurerId) ? [] : [RATING_IMPORT_TEXT.insurer(body.insurerId)]),
    // The risk group of another scheme is not checked here: the import map gives a risk group of the target scheme.
  ];
  if (reasons.length > 0) return { ok: false, reasons: [...new Set(reasons)] };
  const empty = emptyItemWarning(read.body);
  const warnings = [
    ...unknownItemNames(read.body).map((name) => RATING_IMPORT_TEXT.unknownName(name)),
    ...missingQuestions(body, input),
    ...(empty === undefined ? [] : [empty]),
    ...unmappedRiskGroupWarnings(record, input.sourceRiskGroupIds),
  ];
  return { ok: true, body, warnings: [...new Set(warnings)] };
}
