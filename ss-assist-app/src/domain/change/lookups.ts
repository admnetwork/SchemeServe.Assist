import { isNotesLookupName } from "../notes/table";
import { parseControlType, type ControlType } from "../question-set/control-types";

// The data lookups that a lookup question can use. Spec: docs/specs/done/slice-2-scheme-edit.md,
// "Lookup questions (decided)". Source: ../SchemeServe.Core at 247c7db46.

// One data lookup: its id and its name, with the field names of
// SchemeServe.DataLookupsApi/Models/DataLookupListItem.cs:13-14. Assist keeps no rows and no columns.
export type DataLookup = { dataLookupId: number; displayName: string };

// The lookups that Assist offers to a person or to the model for a question. The notes of a scheme are in a lookup too, and
// they are not an answer list (slice 13 Task 28).
export function offeredLookups<T extends DataLookup>(lookups: readonly T[]): T[] {
  return lookups.filter(({ displayName }) => !isNotesLookupName(displayName));
}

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

// The shortest word that a final "s" or "es" is folded on.
const MIN_FOLD_LENGTH = 4;

// The tokens of a text, in order: split camelCase, fold the case, and split on each character that is not a letter or
// a digit, in any script. "VehicleMakes" gives "vehicle" and "makes". "UKPostcodes" gives "uk" and "postcodes".
function tokens(text: string): string[] {
  const split = text.replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");
  return split.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((token) => token !== "");
}

function isWord(token: string): boolean {
  return token.length >= MIN_WORD_LENGTH && !COMMON_WORDS.has(token);
}

// The words of a text: its tokens, less each token of 1 or 2 characters and each token in COMMON_WORDS.
export function lookupWords(text: string): Set<string> {
  return new Set(tokens(text).filter(isWord));
}

// The forms of a word that a match compares. A word of 4 or more characters that ends in "s" also counts without the
// "s", and a word that ends in "es" also counts without the "es". So "postcodes" matches "postcode", "classes"
// matches "class", and "makes" matches "make". A form of 1 or 2 characters is dropped.
function forms(word: string): string[] {
  const all = [word];
  if (word.length >= MIN_FOLD_LENGTH && word.endsWith("s")) all.push(word.slice(0, -1));
  // An "es" ending is removed only when 4 or more characters remain, so "rates" does not also give "rat".
  if (word.endsWith("es") && word.length - 2 >= MIN_FOLD_LENGTH) all.push(word.slice(0, -2));
  return all.filter((form) => form.length >= MIN_WORD_LENGTH);
}

// The forms of the request words, and of each pair of adjacent request tokens joined as one more word. So
// "post code" also gives "postcode", and "e mail" also gives "email".
function requestForms(request: string): Set<string> {
  const list = tokens(request);
  const pairs = list.slice(1).map((token, index) => `${list[index]}${token}`);
  return new Set([...list, ...pairs].filter(isWord).flatMap(forms));
}

// The lookups for the curated context. sent and total give part 1 its count, for example "12 of 2,340".
export type LookupShortlist = { lookups: DataLookup[]; sent: number; total: number };

// The lookups whose names share a word with the request, in the order of the loaded list. Two words match when they
// share a form. There is no limit on the count, so no match is dropped. The function is linear in the length of the
// names.
export function shortlistLookups(lookups: readonly DataLookup[], request: string): LookupShortlist {
  const wanted = requestForms(request);
  const shortlist =
    wanted.size === 0 ? [] : lookups.filter((lookup) => [...lookupWords(lookup.displayName)].some((word) => forms(word).some((form) => wanted.has(form))));
  return { lookups: shortlist, sent: shortlist.length, total: lookups.length };
}
