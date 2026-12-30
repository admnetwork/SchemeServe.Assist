// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { cookieLiveSession, ownLiveSession } from "../../../test/live-sessions";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { pacedReads } from "../../client/retry";
import type { Session } from "../../client/session";
import type { LoadReview } from "../../domain/build/endorsements/load";
import type { useConfirm } from "../../jobs/useConfirm";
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

  // Slice 13 Task 4: the session decides, not the environment.
  async function confirmOnLive(session: Session) {
    const api = fakeFetch(() => json(404, {}));
    const queue = pacedReads(createApiClient(session, { fetch: api.fetch }), { pauseMs: 0 });
    const confirm = vi.fn(async () => undefined);
    const confirmer = { confirm } as unknown as ReturnType<typeof useConfirm>;
    const { result } = renderHook(() => useEndorsementWrite({ session, fetch: api.fetch, confirmer, queue, storage: null, pauseMs: 0 }));
    await act(async () => {
      await result.current.confirm({ schemeId: 55, schemeName: "Synthetic shop", environment: "live", accountId: 7, loadId: 1, sources: [], review: REVIEW, insurers: [] });
    });
    return confirm;
  }

  it("gives the load to the runner in a cookie session on live", async () => {
    expect(await confirmOnLive(cookieLiveSession())).toHaveBeenCalledTimes(1);
  });

  it("refuses a load for live in a session on dev, and sends nothing", async () => {
    const api = fakeFetch(() => json(404, {}));
    const session = devSession();
    const queue = pacedReads(createApiClient(session, { fetch: api.fetch }), { pauseMs: 0 });
    const confirm = vi.fn(async () => undefined);
    const { result } = renderHook(() => useEndorsementWrite({ session, fetch: api.fetch, confirmer: { confirm } as unknown as ReturnType<typeof useConfirm>, queue, storage: null, pauseMs: 0 }));
    await act(async () => {
      await result.current.confirm({ schemeId: 55, schemeName: "Synthetic shop", environment: "live", accountId: 7, loadId: 1, sources: [], review: REVIEW, insurers: [] });
    });
    expect(result.current.stateFor(55, 1)).toEqual({ status: "refused", reason: ENDORSEMENT_RUN_TEXT.otherEnvironment("live", "dev") });
    expect(ENDORSEMENT_RUN_TEXT.otherEnvironment("live", "dev")).toBe("This load is for live, and you are signed in to dev. Assist did not start, and it wrote nothing. Sign in to live, or load the file again.");
    expect(confirm).not.toHaveBeenCalled();
    expect(api.calls).toEqual([]);
  });

  it("does not start in an own session on live", async () => {
    expect(await confirmOnLive(await ownLiveSession())).not.toHaveBeenCalled();
  });
});
