import type { RuleItem } from "../bundle/batch";
import type { BundleInsurer, BundleRecord, ManifestRating } from "../bundle/types";
import type { QuestionOption, QuestionSet } from "../question-set/types";
import type { BuildId } from "./built-bundle";
import type { HandOverBuild } from "./hand-over";

// The parts of a built bundle beside the question set and the lookups (slice 18 Task 9). withParts sends one build through each part, in
// one order, and each part adds to it. This is the one place for a new part, such as the documents. Do these steps for a new kind of record:
// 1. Add its records to BuiltParts and to NO_PARTS.
// 2. Give its kind and its records to planBatches in builtBundle (built-bundle.ts). partRecords gives the references of its slots.
// 3. Write an AddPart that gives the records, and pass it to withParts. The hand over, the import, the download, and the bundle id use it.
//
// A record has the scheme id 0. builtBundle gives it the id of the bundle, because the content decides that id.
// - endorsements: in the order of the library.
// - templates: the documents, with their files.
// - rules: in the order of the priority. Each one has the source ids of the endorsements and the templates that it names.
// - ratings: a function, because the record of a rating has the id and the time of the bundle (builtRatingRecord of slice 12). It must give
//   the same record for the same id, because the key of the content comes from it.
// - insurers: an insurer that a rating needs and that the scheme record does not have. The mapping review asks for its target.
export type RatingPart = (id: BuildId) => { record: BundleRecord; entry: ManifestRating };
export type BuiltParts = { endorsements: BundleRecord[]; templates: BundleRecord[]; rules: RuleItem[]; ratings: RatingPart[]; insurers: BundleInsurer[] };

export const NO_PARTS: BuiltParts = { endorsements: [], templates: [], rules: [], ratings: [], insurers: [] };

// The records of a rating before the bundle has an id.
export const NO_ID: BuildId = { bundleId: "", builtAt: "" };
export const partRecords = ({ endorsements, templates, rules, ratings }: BuiltParts): BundleRecord[] => [...endorsements, ...templates, ...rules.map(({ record }) => record), ...ratings.map((rating) => rating(NO_ID).record)];

// What the parts added. handOver() reads the reasons and the notes from the build, so a caller cannot give the records without them.
// reasons block the import and the download. withoutRules and withoutRatings: the person chose to import with none.
export type Added = { parts: BuiltParts; reasons: string[]; notes: string[]; withoutRules?: true; withoutRatings?: true };

// The order matters. A rule can test the question of a warning, and it names a column by its place. A rating adds charges and groups to that
// set, and a document prints the results.
export const PART_ORDER = ["warnings", "rules", "ratings", "documents"] as const;
type PartName = (typeof PART_ORDER)[number];

// A part gets the build with the parts before it, and gives only what it adds. set is the whole set with its additions. withoutRules is true
// when an earlier part said it, so the documents then add no rule.
export type AddPart = (build: { set: QuestionSet; parts: BuiltParts; withoutRules: boolean }) => { set?: QuestionSet; parts?: Partial<BuiltParts>; reasons?: readonly string[]; notes?: readonly string[]; withoutRules?: true; withoutRatings?: true };

export const PARTS_TEXT = {
  none: (kinds: readonly string[]) => `Assist built no ${kinds.join(", and no ")} from the specification.`,
} as const;

// What a later part must keep: each name, option, key column, trigger, and loading. A column has its place, because a rule names it by its
// place. withParts also keeps the order of the pages, because it is the order of the quote.
function namesOf({ questionPages, pageTriggers, riskGroups }: QuestionSet): string[] {
  const optionsOf = (name: string, options: readonly QuestionOption[] = []) => options.map(({ key, value }) => `option ${JSON.stringify([key, value])} of ${name}`);
  const questions = questionPages.flatMap((page) => page.questions);
  return [
    ...questions.flatMap(({ formName, options, columns, charges }) => [`question ${formName}`, ...columns.map((column, index) => `column ${index} of ${formName}: ${column.formName}${column.key === true ? ", key" : ""}`), ...optionsOf(`${formName}`, options), ...columns.flatMap((column) => optionsOf(`${formName}_${column.formName}`, column.options)), ...charges.map((charge) => `charge ${charge.formName} of ${formName}`)]),
    ...riskGroups.flatMap(({ name, modifiers }) => [`risk group ${name}`, ...modifiers.map((modifier) => `loading ${modifier.formName} of ${name}`)]),
    ...pageTriggers.map((trigger) => `trigger ${JSON.stringify(trigger)}`),
    ...questionPages.flatMap(({ questionTriggers }) => questionTriggers.map((trigger) => `trigger ${JSON.stringify(trigger)}`)),
  ];
}

export function withParts<T extends HandOverBuild>(build: T, given: Partial<Record<PartName, AddPart>>): T & { added: Added } {
  if (build.added !== undefined) throw new Error("The build has its parts already. Give all the parts in one call.");
  let { set } = build;
  let parts = NO_PARTS;
  const reasons: string[] = [];
  const notes: string[] = [];
  let withoutRules = false;
  let withoutRatings = false;
  for (const name of PART_ORDER) {
    const result: ReturnType<AddPart> | undefined = given[name]?.({ set, parts, withoutRules });
    if (result === undefined) continue;
    if (result.set !== undefined && result.set !== set) {
      const kept = new Set(namesOf(result.set));
      const lost = namesOf(set).filter((item) => !kept.has(item));
      const pageIds = set.questionPages.map(({ questionPageId }) => questionPageId);
      const order = result.set.questionPages.map(({ questionPageId }) => questionPageId).filter((id) => pageIds.includes(id));
      if (order.join("\n") !== pageIds.join("\n")) lost.push("the order of the pages");
      if (lost.length > 0) throw new Error(`The part "${name}" changes or takes these out of the question set: ${lost.join(", ")}.`);
      set = result.set;
    }
    const { endorsements = [], templates = [], rules = [], ratings = [], insurers = [] } = result.parts ?? {};
    parts = { endorsements: [...parts.endorsements, ...endorsements], templates: [...parts.templates, ...templates], rules: [...parts.rules, ...rules], ratings: [...parts.ratings, ...ratings], insurers: [...parts.insurers, ...insurers] };
    reasons.push(...(result.reasons ?? []));
    notes.push(...(result.notes ?? []));
    withoutRules ||= result.withoutRules === true;
    withoutRatings ||= result.withoutRatings === true;
  }
  const none = [...(given.ratings === undefined ? ["rating or risk group"] : []), ...(given.documents === undefined ? ["document"] : [])];
  if (none.length > 0) notes.push(PARTS_TEXT.none(none));
  return { ...build, set, added: { parts, reasons, notes, ...(withoutRules ? { withoutRules: true as const } : {}), ...(withoutRatings ? { withoutRatings: true as const } : {}) } };
}
