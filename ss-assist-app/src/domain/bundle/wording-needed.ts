import type { BundleRecord } from "./types";

// The mark on the text of an endorsement with no full wording (slice 18 Task 9). The mark is at the start of the text, so a person sees it in
// the library of SchemeServe, and a zip that is loaded later still has it. A document prints it too, until a person writes the wording.

export const WORDING_NEEDED = "Wording needed";
const MARK = `${WORDING_NEEDED}. `;

type Json = Record<string, unknown>;
const bodyOf = ({ body }: BundleRecord): unknown => (typeof body === "object" && body !== null ? (body as Json).body : undefined);

export function withWordingMark(record: BundleRecord): BundleRecord {
  return { ...record, body: { ...(record.body as Json), body: `${MARK}${String(bodyOf(record) ?? "")}` } };
}

export function needsWordingMark(record: BundleRecord): boolean {
  const body = bodyOf(record);
  return record.unit.kind === "endorsement" && typeof body === "string" && body.startsWith(MARK);
}
