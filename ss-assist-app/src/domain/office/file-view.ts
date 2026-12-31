import { formatCsv, parseCsv, type Grid } from "./csv-grid";
import { isEditedKind } from "./file-access";
import { firstPart, isPageKind, type FileDocument } from "./file-document";

// The state of a file in the viewer (slice 19 Task 26). It is a port of public/doc.js of ss-intent-assistant. It is pure. An edit
// lives here and in no other place. viewedFile gives the file for the download and for "Use edits".

export type ViewState = Readonly<{
  file: FileDocument;
  // The text now, and the part of it that shows.
  text: string;
  shown: string;
  // Only for a CSV that reads as a grid. baseline is the text of the grid at the open.
  grid?: Grid;
  baseline: string;
  canEdit: boolean;
  // Why the size or the form of the file makes it read only.
  readOnly?: string;
}>;

export const NOT_UTF8 = "This file is not UTF-8 text. An edit can change its characters, so nobody can edit it here.";

// The text of a template that is not UTF-8, to look at only. Such a file is most often from Windows.
const oldText = (bytes: Uint8Array): string => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "windows-1252").decode(bytes);

// canEdit: the person can edit files in this place (file-access.ts).
export function openView(file: FileDocument, canEdit: boolean): ViewState {
  const text = typeof file.content === "string" ? file.content : "";
  const state = { file, text, shown: text, baseline: "", canEdit: canEdit && isEditedKind(file) && typeof file.content === "string" };
  if (typeof file.content !== "string") {
    if (!isPageKind(file.kind)) return state;
    const old = oldText(file.content);
    return { ...state, text: old, shown: firstPart(old), readOnly: NOT_UTF8 };
  }
  if (file.kind === "json") return state;
  if (file.kind === "csv") {
    const { header, rows, readOnly, isBroken } = parseCsv(text);
    const grid = { header, rows };
    if (readOnly === undefined) return { ...state, grid, baseline: formatCsv(grid) };
    return isBroken ? { ...state, shown: firstPart(text), canEdit: false, readOnly } : { ...state, grid, canEdit: false, readOnly };
  }
  const shown = firstPart(text);
  return shown.length < text.length ? { ...state, shown, canEdit: false } : state;
}

// A text box changes each line end to LF. A file with only CRLF keeps it.
const hasOnlyCrlf = (text: string): boolean => text.includes("\r\n") && !/(?:^|[^\r])\n/.test(text) && !/\r(?!\n)/.test(text);
const boxText = (text: string): string => text.replace(/\r\n?/g, "\n");

export function withText(state: ViewState, typed: string): ViewState {
  if (!state.canEdit || state.file.kind === "csv") return state;
  const before = state.file.content as string;
  // The first text comes back when the person removes each edit, also with mixed line ends.
  const text = boxText(typed) === boxText(before) ? before : hasOnlyCrlf(before) ? boxText(typed).replace(/\n/g, "\r\n") : typed;
  return { ...state, text, shown: text };
}

export const withGrid = (state: ViewState, change: (grid: Grid) => Grid): ViewState => (state.canEdit && state.grid ? { ...state, grid: change(state.grid) } : state);

export function isEdited(state: ViewState): boolean {
  if (!state.canEdit) return false;
  return state.grid ? formatCsv(state.grid) !== state.baseline : state.text !== state.file.content;
}

// The file as it is on the screen. With no edit, it is the file that opened, so its bytes do not change. An edited CSV keeps its
// byte order mark, because Excel needs it.
export function viewedFile(state: ViewState): FileDocument {
  if (!isEdited(state)) return state.file;
  return { ...state.file, content: state.grid ? `${state.text.startsWith("\ufeff") ? "\ufeff" : ""}${formatCsv(state.grid)}` : state.text };
}

// JSON, with a part for each entry of the top level. A part makes its text only when it opens, because a file can be large.
export type JsonEntry = Readonly<{ key: string; value: unknown }>;
// isLarge: the text is above JSON_PARSE_CAP, so the viewer does not parse it.
export type JsonView = Readonly<{ ok: true; shape: "array" | "object" | "value"; value: unknown; entries: readonly JsonEntry[] }> | Readonly<{ ok: false; isLarge?: true }>;

// A parse of a longer text can use up the memory of the page.
export const JSON_PARSE_CAP = 50_000_000;

// The most entries that the viewer shows.
export const JSON_ENTRY_CAP = 1_000;

export function jsonView(text: string): JsonView {
  if (text.length > JSON_PARSE_CAP) return { ok: false, isLarge: true };
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    return { ok: false };
  }
  if (value === null || typeof value !== "object") return { ok: true, shape: "value", value, entries: [] };
  return { ok: true, shape: Array.isArray(value) ? "array" : "object", value, entries: Object.entries(value).map(([key, entry]) => ({ key, value: entry })) };
}

export const jsonText = (value: unknown): string => JSON.stringify(value, null, 2);

// A reader of PDF accepts the header in the first kilobyte.
const PDF_HEADER_REACH = 1024;
const PDF_HEADER = "%PDF-";

export const isPdf = (bytes: Uint8Array): boolean => String.fromCharCode(...bytes.subarray(0, PDF_HEADER_REACH)).includes(PDF_HEADER);
