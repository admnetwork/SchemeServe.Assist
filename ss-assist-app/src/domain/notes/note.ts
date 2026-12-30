import { fitsVarChar } from "../varchar";

// A note of an author on one item of a scheme, and the key of the item. Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Where the notes live". Pure functions only.
// The text, the name, and the author come from a person. They are source text: before one goes to the model, the caller
// puts it through sourceText (src/domain/chat/source-text.ts).

export const NOTE_KINDS = ["scheme", "page", "question", "rule", "endorsement"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

// The id is the schemeId, the questionPageId, the formName (the system id), the ruleId, or the endorsementLibId.
export type NoteItem = { readonly kind: NoteKind; readonly id: string };

// name is the name of the item at the last save. savedAt is the time of the last save, as savedAtText gives it.
export type Note = { readonly item: NoteItem; readonly name: string; readonly text: string; readonly author: string; readonly savedAt: string };

// The most characters of one note, as JavaScript counts them. NVARCHAR counts in the same way.
export const NOTE_LIMIT = 16000;

// The key is the first column of the lookup, VARCHAR(900) (../SchemeServe.Core at 8274e3ec7,
// SchemeServe.DataLookupsApi/DAL/DataLookupDb.cs:478-482, :508).
const KEY_LIMIT = 900;

const NUMBER_KINDS: readonly NoteKind[] = ["scheme", "rule", "endorsement"];

export function itemKey({ kind, id }: NoteItem): string {
  return `${kind}:${id}`;
}

// The item in words. The id stays, because two items can have the same name.
export function itemText({ kind, id }: NoteItem): string {
  return kind === "scheme" ? "the scheme" : `the ${kind} ${id}`;
}

// Why a text is not a key.
// - bad-key: the kind is not known, the id is not valid, or the key is too long.
// - bad-letter: the VARCHAR column cannot hold the letter (varchar.ts), or it is a control character.
export type KeyProblem = { kind: "bad-key" } | { kind: "bad-letter"; letter: string };

function readKey(key: string): { item: NoteItem } | { problem: KeyProblem } {
  const colon = key.indexOf(":");
  const kind = NOTE_KINDS.find((known) => known === key.slice(0, colon));
  const id = key.slice(colon + 1);
  const badKey = { problem: { kind: "bad-key" } } as const;
  if (colon < 0 || kind === undefined || id.trim() === "" || key.length > KEY_LIMIT) return badKey;
  if (NUMBER_KINDS.includes(kind) && !/^[1-9]\d{0,9}$/.test(id)) return badKey;
  const letter = [...id].find((character) => !fitsVarChar(character) || /[\x00-\x1f\x7f]/.test(character));
  return letter === undefined ? { item: { kind, id } } : { problem: { kind: "bad-letter", letter } };
}

export function keyProblem(key: string): KeyProblem | undefined {
  const read = readKey(key);
  return "problem" in read ? read.problem : undefined;
}

// The item of a key, or undefined when the key has a problem.
export function parseItemKey(key: string): NoteItem | undefined {
  const read = readKey(key);
  return "item" in read ? read.item : undefined;
}

// The fixed text for a letter that a key cannot hold.
export function letterText(letter: string): string {
  const code = (letter.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
  return `A lookup of SchemeServe cannot hold the character "${letter}" (U+${code}) in the key of a note.`;
}

// Core sees two keys that differ only in case, or in spaces at the end, as one key. The database ignores case
// (SchemeServe.SitesApi/DAL/SiteSettingsDb.cs:70), and SQL Server ignores spaces at the end in a comparison.
export function foldKey(key: string): string {
  return key.toLowerCase().replace(/ +$/, "");
}

// The time of a save in ISO form, in UTC, such as "2026-12-24T10:15Z". It has no seconds for a reason. Core reads the
// cell as an untyped JSON value (SchemeServe.DataLookupsApi/Models/Row.cs:13). Newtonsoft changes an ISO text of 19 to
// 40 characters to a date there. So "2026-12-24T10:15:30Z" comes back as "24/12/2026 10:15:30".
export function savedAtText(time: Date): string {
  return `${time.toISOString().slice(0, 16)}Z`;
}

export function validSavedAt(text: string): boolean {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(text)) return false;
  const time = new Date(text);
  return !Number.isNaN(time.getTime()) && savedAtText(time) === text;
}
