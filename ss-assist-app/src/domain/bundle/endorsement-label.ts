import type { BundleRecord } from "./types";

// The label of an endorsement in the mapping review and the proposal: "<identifier>: <title>", for example
// "LEI001A: Flood exclusion" (slice 10, James's feedback, 2026-12-03). An identifier is a code, so the title tells the
// person which endorsement it is. The title comes from the record: the bundle record for a source endorsement, the
// target read for a target endorsement. It never comes from model text. With no title, the label is the identifier.

// The title of a record, with no spaces around it, or undefined when the record has no title text.
export function titleOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const title = value.trim();
  return title === "" ? undefined : title;
}

export function endorsementLabel(identifier: string, title: unknown): string {
  const text = titleOf(title);
  return text === undefined ? identifier : `${identifier}: ${text}`;
}

// The title of a held endorsement record, or undefined.
export function endorsementRecordTitle(record: BundleRecord): string | undefined {
  const { body } = record;
  if (record.unit.kind !== "endorsement" || typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  return titleOf((body as Record<string, unknown>).title);
}
