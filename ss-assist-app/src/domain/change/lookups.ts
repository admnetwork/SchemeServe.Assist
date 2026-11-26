import { parseControlType, type ControlType } from "../question-set/control-types";

// The data lookups that a lookup question can use. Spec: docs/specs/doing/slice-2-scheme-edit.md,
// "Lookup questions (decided)". Source: ../SchemeServe.Core at 247c7db46.

// One data lookup: its id and its name, with the field names of
// SchemeServe.DataLookupsApi/Models/DataLookupListItem.cs:13-14. Assist keeps no rows and no columns.
export type DataLookup = { dataLookupId: number; displayName: string };

// The types that keep a lookup id. Core clears fileLookup for every other type at save and at read
// (QSA/BLL/QuestionSetSerializerService.cs:108-113, :1043-1046, :676-679).
export const LOOKUP_TYPES: readonly ControlType[] = ["FileLookup", "DataLookupCascade", "TextValidationFromLookup"];

// True for a lookup type. The match ignores case, as parseControlType does.
export function isLookupType(controlType: string | null): boolean {
  const type = parseControlType(controlType);
  return type !== null && LOOKUP_TYPES.includes(type);
}

// The ids of the loaded lookups, as the text that fileLookup holds in Core's read form. The read removes the prefix
// DATALOOKUP_ID_ (QSA/BLL/QuestionSetSerializerService.cs:694-698), so the text is the plain id.
export function lookupIds(lookups: readonly DataLookup[]): ReadonlySet<string> {
  return new Set(lookups.map((lookup) => String(lookup.dataLookupId)));
}

// Common words of a request that name no lookup. A request for a lookup question says them often.
const COMMON_WORDS: ReadonlySet<string> = new Set([
  "add",
  "and",
  "data",
  "for",
  "from",
  "into",
  "list",
  "lookup",
  "lookups",
  "new",
  "question",
  "questions",
  "that",
  "the",
  "this",
  "use",
  "using",
  "with",
]);

// The shortest word that counts.
const MIN_WORD_LENGTH = 3;

// The words of a text. A word is a run of letters and digits, in any script. Each other character, such as a space,
// a mark, "-", or "_", ends a word. The case is folded. A word of 1 or 2 characters and a word in COMMON_WORDS are
// dropped. The rule does not change a word to its stem, so "postcode" and "postcodes" are two words.
export function lookupWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= MIN_WORD_LENGTH && !COMMON_WORDS.has(word)) words.add(word);
  }
  return words;
}

// The lookups for the curated context. sent and total give part 1 its count, for example "12 of 2,340".
export type LookupShortlist = { lookups: DataLookup[]; sent: number; total: number };

// The lookups whose names share a word with the request, in the order of the loaded list. There is no limit on the
// count, so no match is dropped. The function is linear in the length of the names.
export function shortlistLookups(lookups: readonly DataLookup[], request: string): LookupShortlist {
  const requestWords = lookupWords(request);
  const shortlist =
    requestWords.size === 0 ? [] : lookups.filter((lookup) => [...lookupWords(lookup.displayName)].some((word) => requestWords.has(word)));
  return { lookups: shortlist, sent: shortlist.length, total: lookups.length };
}
