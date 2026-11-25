import type { NameEntry, NameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";

// The name collisions that make Core refuse a save. Each one repeats Core's pass over the names in Core's order.
// Source: ../SchemeServe.Core at 247c7db46. QSS is SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs.
// SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
// Each match is case-sensitive, as Core's HashSet<string> and List<string> with the default comparer are.

// An entry whose name Core already holds, and the first entry with that name.
// addedByCore is true when the entry is a question of the calculation page that the serializer adds.
export type Collision = { entry: NameEntry; first: NameEntry; addedByCore: boolean };

function collisions(entries: readonly NameEntry[], added: ReadonlySet<NameEntry> = new Set()): Collision[] {
  const seen = new Map<string, NameEntry>();
  const found: Collision[] = [];
  for (const entry of entries) {
    const first = seen.get(entry.name);
    if (first) found.push({ entry, first, addedByCore: added.has(entry) });
    else seen.set(entry.name, entry);
  }
  return found;
}

// The id of the calculation page. The match is case-sensitive. QSA/Models/QuestionSets/QuestionPage.cs:42.
export const CALCULATION_PAGE_ID = "PageCalculation";

// The question names of the calculation page that the serializer adds, in Core's order.
// QSA/Models/QuestionSets/QuestionPage.cs:46-166.
export const CALCULATION_PAGE_NAMES: readonly string[] = [
  "BasicPremiumTotal",
  "PackageDiscount",
  "TotalPremiumNet",
  "IPT",
  "PolicyFee",
  "TotalPremium",
  "CommissionFromInsurer",
  "Commission",
  "DueFromBroker",
];

// The entries of the calculation page that the serializer adds after the last page when the set has no page with
// the id PageCalculation (SER:924-936). The page has no columns and no composite questions.
function addedCalculationEntries(set: QuestionSet): NameEntry[] {
  if (set.questionPages.some((page) => page.questionPageId === CALCULATION_PAGE_ID)) return [];
  const pageIndex = set.questionPages.length;
  return CALCULATION_PAGE_NAMES.map((name, questionIndex) => ({
    name,
    kind: "question",
    pageId: CALCULATION_PAGE_ID,
    pageIndex,
    questionIndex,
    columnIndex: null,
    owner: null,
    suffix: null,
    multiRow: false,
  }));
}

// The collisions of the save check, ValidateQuestionSet. One HashSet holds each question name, each generated name,
// and the column names of a multi-row question only. A failed Add on a question or a column name is a uniqueness
// error (QSS:383-395, :427-437). A failed Add on a generated name is a composite conflict (QSS:403-413, :446-456).
export function saveCheckCollisions(index: NameIndex): Collision[] {
  return collisions(index.entries.filter((entry) => entry.kind !== "column" || entry.multiRow));
}

// The duplicates that the serializer finds when it writes the template. One List holds each question name and the
// column names of every question with columns, of any type. Generated names are not in it. SER:954-957, :1094-1105.
// The list also holds the names of the calculation page that the serializer adds, after the names of the set.
// SER:917-936. Pass the set that the index comes from.
export function serializerCollisions(index: NameIndex, set: QuestionSet): Collision[] {
  const added = addedCalculationEntries(set);
  return collisions([...index.entries.filter((entry) => entry.kind !== "composite"), ...added], new Set(added));
}

// The place of an entry for a finding message. The numbers start at 1.
export function place(entry: NameEntry): string {
  const column = entry.columnIndex === null ? "" : `, column ${entry.columnIndex + 1}`;
  return `page ${entry.pageIndex + 1}, question ${entry.questionIndex + 1}${column}`;
}

// The entry for a finding message: its kind and its place.
export function describeEntry(entry: NameEntry): string {
  if (entry.kind === "composite") return `the name that Core generates for "${entry.owner ?? ""}" at ${place(entry)}`;
  return `the ${entry.kind} at ${place(entry)}`;
}

// The text with its first letter in upper case, for the start of a sentence.
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
