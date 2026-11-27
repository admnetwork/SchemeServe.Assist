// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { EXPORT_TEXT, useExport } from "./useExport";

// Slice 7 Task 2: the end states of an export. Synthetic data only.

const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" };

function liveSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

afterEach(cleanup);

describe("useExport", () => {
  it("ends in a failed state, with no file, when the session ends during the reads", async () => {
    const api = fakeFetch(() => json(401, { error: "synthetic" }));
    const onSessionEnded = vi.fn();
    const download = vi.fn();
    const { result } = renderHook(() => useExport({ session: liveSession(), fetch: api.fetch, onSessionEnded, download }));
    await act(async () => {
      await result.current.start(55, "saved");
    });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    expect(result.current.stateFor(55)).toEqual({ status: "failed", reason: EXPORT_TEXT.sessionEnded });
    expect(download).not.toHaveBeenCalled();
  });
});
