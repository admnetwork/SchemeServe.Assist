// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { pacedReads } from "../../client/retry";
import { useEndorsementLoad } from "./useEndorsementLoad";

// The reads of an endorsement load, slice 11 Task 3, review O5: a change of the open scheme drops the load.
// Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };

function devSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

function page(items: unknown[]) {
  return { skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

const FILE_TEXT = ["# Endorsements", "", "## NEW01: New one", "", "- Type: Conditions", "- Insurer: Any insurer", "", "Wording.", ""].join("\n");

afterEach(() => {
  cleanup();
});

describe("useEndorsementLoad", () => {
  it("drops the load of a scheme when the open scheme changes, so the scheme shows idle when it opens again", async () => {
    const api = fakeFetch((url) => {
      const path = new URL(url).pathname;
      if (path === "/endorsements/" || path === "/insurers/" || path === "/insurers") return json(200, page([]));
      return json(404, { error: "not_found" });
    });
    const session = devSession();
    const queue = pacedReads(createApiClient(session, { fetch: api.fetch }), { pauseMs: 0 });
    const onSessionEnded = vi.fn();
    const { result, rerender } = renderHook((props: { schemeId: number | undefined }) => useEndorsementLoad({ session, queue, onSessionEnded, schemeId: props.schemeId }), {
      initialProps: { schemeId: 55 },
    });
    await act(async () => {
      await result.current.load(new File([FILE_TEXT], "endorsements.md", { type: "text/markdown" }), 55, "dev");
    });
    expect(result.current.stateFor(55).status).toBe("ready");
    expect(api.calls.some((call) => call.url.startsWith(`${DEV}/endorsements/`))).toBe(true);

    rerender({ schemeId: 56 });
    rerender({ schemeId: 55 });
    expect(result.current.stateFor(55)).toEqual({ status: "idle" });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });
});
