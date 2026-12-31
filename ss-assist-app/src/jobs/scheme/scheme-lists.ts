import type { ApiClient, ApiFailureKind } from "../../client/api";
import { listDataLookups } from "../../client/data-lookups";
import type { SchemeInsurersResult } from "../../client/insurers";
import { offeredLookups } from "../../domain/change/lookups";
import type { InsurersRead, LookupsRead } from "./scheme-edit-proposal";

// The reads of the lookups and of the insurers, for the open of a Saved set and for the compare of two versions.

export function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

// Read every page of the data lookups. A session that ended gives "session-ended". Any other failure, also an
// error, gives a result that is not ok, so a scheme edit never waits for ever.
// When isCurrent is false, the read sends no further page. The open is then not current, so nothing uses the result.
export async function readLookups(api: ApiClient, isCurrent: () => boolean): Promise<LookupsRead | "session-ended"> {
  try {
    const read = await listDataLookups(api, isCurrent);
    if (read.ok) return { ok: true, list: offeredLookups(read.data), readAt: new Date().toISOString() };
    if (read.kind !== "incomplete" && read.kind !== "stopped" && ended(read.kind)) return "session-ended";
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

// Read every insurer of the scheme, or of the account: read is the list read. A session that ended gives
// "session-ended". A list that is not whole gives "incomplete". Any other failure, also an error, gives "failed", so a
// later wait never lasts for ever. When the read is no longer current, it sends no further page and gives "failed".
export async function readInsurers(read: () => Promise<SchemeInsurersResult>): Promise<InsurersRead | "session-ended"> {
  try {
    const result = await read();
    if (result.ok) return { status: "loaded", list: result.data, readAt: new Date().toISOString() };
    if (result.kind === "incomplete") return { status: "incomplete" };
    if (result.kind !== "stopped" && ended(result.kind)) return "session-ended";
    return { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}
