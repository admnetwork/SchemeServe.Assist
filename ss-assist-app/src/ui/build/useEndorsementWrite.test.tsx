// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { pacedReads } from "../../client/retry";
import type { LoadReview } from "../../domain/build/endorsements/load";
import type { useConfirm } from "../useConfirm";
import { ENDORSEMENT_RUN_TEXT, useEndorsementWrite } from "./useEndorsementWrite";

// The run of an endorsement load, slice 11 Task 4 review: an unexpected error does not unlock the load. Synthetic data.

function devSession() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

const REVIEW = {
  rows: [],
  coverage: { total: 1, counts: { built: 1, "not-built": 0, failed: 0, merged: 0 }, blocked: false },
  toCreate: [{ unitId: "section-1", identifier: "NEW01", title: "New one", type: "Conditions", insurerId: 0, body: "Wording." }],
  problems: [],
  ready: true,
} as unknown as LoadReview;

afterEach(() => {
  cleanup();
});

describe("useEndorsementWrite", () => {
  it("gives the error status, not a status that shows Confirm again, after an unexpected error", async () => {
    const api = fakeFetch(() => json(404, {}));
    const session = devSession();
    const queue = pacedReads(createApiClient(session, { fetch: api.fetch }), { pauseMs: 0 });
    const confirmer = {
      confirm: () => {
        throw new Error("boom");
      },
    } as unknown as ReturnType<typeof useConfirm>;
    const { result } = renderHook(() => useEndorsementWrite({ session, fetch: api.fetch, confirmer, queue, storage: null, pauseMs: 0 }));
    await act(async () => {
      await result.current.confirm({ schemeId: 55, schemeName: "Synthetic shop", environment: "dev", accountId: 7, loadId: 1, sources: [], review: REVIEW, insurers: [] });
    });
    expect(result.current.stateFor(55, 1)).toEqual({ status: "error", reason: ENDORSEMENT_RUN_TEXT.unexpected });
    expect(api.calls).toEqual([]);
  });
});
