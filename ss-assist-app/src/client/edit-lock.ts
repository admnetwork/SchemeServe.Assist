import type { ApiClient, ApiFailureKind } from "./api";
import { isId } from "./schemes";

// The edit lock of the question set editor. Each call is an entry in WRITE_ROUTES in allowlist.ts.
// Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 21. Contract: docs/core-contract-questions.md, question 47.
// The lock tells the Mono editor that another user edits the scheme. Core's save and publish do not check it.

// The interface name that the Mono editor sends (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/App/index.tsx:297-301).
export const EDIT_LOCK_INTERFACE = "question-set-editor";

// The lock that Core gave. The expiry is Core's text, as it sent it.
export type EditLock = { accessId: string; expiry?: string };

export type TakeLockResult =
  // Core gave the lock to this user: a new lock, or the lock of this user with a new expiry. The reply is the same
  // for both (InterfaceAccessService.cs:63-75), so Assist cannot tell them apart.
  | { kind: "taken"; lock: EditLock }
  // 200 with no body: no lock applies. Core gives it when no lock is set up for the interface name
  // (InterfaceAccessService.cs:28-32, InterfaceAccessController.cs:30-33). It also gives it when it finds an expired
  // lock and cannot delete it, for example when another request deleted it first (InterfaceAccessService.cs:46-57).
  // Assist cannot tell the two causes apart.
  | { kind: "none" }
  // 423: another user holds the lock (InterfaceAccessController.cs:35-38). The body gives only the user id of that
  // user, and the client reads no error body other than a 400 (api.ts), so it is not read.
  | { kind: "held" }
  // "bad-reply" is a 200 with a body that holds no access id.
  | { kind: "failed"; failure: ApiFailureKind | "bad-reply"; status?: number };

export type ReleaseLockResult = { ok: true } | { ok: false; kind: ApiFailureKind | "bad-id"; status?: number };

// Base64 with no "/", so that the id is one path segment. Core makes the id with Convert.ToBase64String
// (InterfaceAccessRequestHelper.cs:36-41). An id with "/" cannot go in the route, and Assist does not send it.
const ACCESS_ID = /^[A-Za-z0-9+]{1,256}={0,2}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Take the lock, or extend the lock of this user (InterfaceAccessService.cs:26-76). The body names the interface and
// the scheme id (InterfaceAccessRequest.cs:5-11). A write: the client never sends it twice, and it has the write time
// limit.
export async function takeEditLock(api: ApiClient, schemeId: number): Promise<TakeLockResult> {
  if (!isId(schemeId)) return { kind: "failed", failure: "bad-path" };
  const result = await api.post("/interfaceaccess/access", { interfaceName: EDIT_LOCK_INTERFACE, objectId: schemeId });
  if (!result.ok) {
    if (result.kind === "http" && result.status === 423) return { kind: "held" };
    return result.status === undefined ? { kind: "failed", failure: result.kind } : { kind: "failed", failure: result.kind, status: result.status };
  }
  if (result.data === undefined) return { kind: "none" };
  const body = result.data;
  if (!isObject(body) || typeof body.accessId !== "string" || body.accessId === "") {
    return { kind: "failed", failure: "bad-reply", status: result.status };
  }
  const expiry = body.interfaceAccessExpiry;
  return { kind: "taken", lock: typeof expiry === "string" ? { accessId: body.accessId, expiry } : { accessId: body.accessId } };
}

// The scheme and the user of one Confirm run.
export type LockOwner = { schemeId: number; userId: number };

// True when the id decodes to the id that Core makes for this interface, scheme, and user:
// "question-set-editor_{schemeId}_{userId}" (InterfaceAccessService.cs:157-158, InterfaceAccessRequestHelper.cs:36-41).
function isIdOf(accessId: string, owner: LockOwner): boolean {
  let decoded: string;
  try {
    decoded = atob(accessId);
  } catch {
    return false;
  }
  return decoded === `${EDIT_LOCK_INTERFACE}_${owner.schemeId}_${owner.userId}`;
}

// Release the lock. Core answers 202, or 404 when the id is bad or another user holds the lock now
// (InterfaceAccessController.cs:63-76, InterfaceAccessService.cs:118-150). No body. Core releases the lock that the id
// names (InterfaceAccessService.cs:120-147), so Assist sends only the id of the scheme and the user of this run.
export async function releaseEditLock(api: ApiClient, accessId: string, owner: LockOwner): Promise<ReleaseLockResult> {
  if (!ACCESS_ID.test(accessId) || !isIdOf(accessId, owner)) return { ok: false, kind: "bad-id" };
  const result = await api.post(`/interfaceaccess/access/${accessId}:release`);
  if (result.ok) return { ok: true };
  return result.status === undefined ? { ok: false, kind: result.kind } : { ok: false, kind: result.kind, status: result.status };
}
