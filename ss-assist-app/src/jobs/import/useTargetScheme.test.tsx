// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { RULE_REREAD_TEXT } from "./rule-reread";
import { useTargetScheme } from "./useTargetScheme";

// Slice 10 Task 7: the read by id of the target rules that the rule match names. Each read goes through the paced read
// queue of the hook. Every value is synthetic.

const paced = vi.hoisted(() => ({ queues: 0 }));
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return {
    ...actual,
    pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => {
      paced.queues += 1;
      return actual.pacedReads(api, { pauseMs: 0 });
    },
  };
});

afterEach(() => {
  cleanup();
});

function setup() {
  const paths: string[] = [];
  const rules: Record<number, unknown> = { 90001: { ruleId: 90001, schemeId: 1501 }, 90002: { ruleId: 90002, schemeId: 1501 } };
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    paths.push(`${init.method ?? "GET"} ${pathname}`);
    const match = /^\/rules\/(\d+)$/.exec(pathname);
    return match && rules[Number(match[1])] !== undefined ? json(200, rules[Number(match[1])]) : json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const session = opened.session;
  return { paths, ...renderHook(() => useTargetScheme({ session, fetch: fake.fetch })) };
}

describe("useTargetScheme: the rule reads by id", () => {
  it("reads each named rule once, through the paced queue, and keeps a failed id until the person reads it again", async () => {
    const before = paced.queues;
    const { result, paths } = setup();
    expect(paced.queues).toBe(before + 1);
    await act(() => result.current.readRules(1501, [90001, 90009]));
    expect(paths).toEqual(["GET /rules/90001", "GET /rules/90009"]);
    expect([...(result.current.ruleReads?.read.keys() ?? [])]).toEqual([90001]);
    expect(result.current.ruleReads?.failed).toEqual([{ id: 90009, reason: RULE_REREAD_TEXT.gone(90009, 1501) }]);
    // A second call reads only the new id. The failed id waits for "again".
    await act(() => result.current.readRules(1501, [90001, 90002, 90009]));
    expect(paths.slice(2)).toEqual(["GET /rules/90002"]);
    await act(() => result.current.readRules(1501, [90009], true));
    expect(paths.slice(3)).toEqual(["GET /rules/90009"]);
    expect(result.current.ruleReads?.reading).toEqual([]);
  });

  it("drops the rule reads when Assist reads the scheme again", async () => {
    const { result } = setup();
    await act(() => result.current.readRules(1501, [90001]));
    expect(result.current.ruleReads?.read.size).toBe(1);
    await act(() => result.current.readScheme(1501));
    await waitFor(() => expect(result.current.read?.status).toBe("failed"));
    expect(result.current.ruleReads).toBeUndefined();
  });
});
