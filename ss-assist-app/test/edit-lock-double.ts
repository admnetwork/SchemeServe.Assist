import { json, type FetchHandler } from "./fake-fetch";

// The edit lock routes of a SchemeServe double, for the tests of the Confirm run. Core gives the lock to the caller
// and answers 202 to its release. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 21.
// Contract: docs/core-contract-questions.md, question 47. All values are synthetic.

// Base64 of "question-set-editor_55_42", as Core makes it (InterfaceAccessService.cs:157-158).
export const LOCK_ACCESS_ID = "cXVlc3Rpb24tc2V0LWVkaXRvcl81NV80Mg==";

export function lockUrls(base: string): { take: string; release: string } {
  return { take: `${base}/interfaceaccess/access`, release: `${base}/interfaceaccess/access/${LOCK_ACCESS_ID}:release` };
}

export function lockRoutes(base: string, schemeId = 55): Record<string, FetchHandler> {
  const { take, release } = lockUrls(base);
  return {
    [take]: (_url, init) =>
      init.method === "POST"
        ? json(200, { accessId: LOCK_ACCESS_ID, interfaceName: "question-set-editor", objectId: schemeId, ownerId: 42, interfaceAccessExpiry: null })
        : json(405, {}),
    [release]: (_url, init) => (init.method === "POST" ? new Response(null, { status: 202 }) : json(405, {})),
  };
}
