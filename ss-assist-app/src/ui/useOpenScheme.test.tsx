// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import type { Issue } from "../domain/proposal";
import { validateProposal } from "../domain/validate-proposal";
import { buildSchemeProposal, useOpenScheme } from "./useOpenScheme";

const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const CHOICE = { schemeId: 55, name: "Synthetic cargo", version: "saved" as const };
const NOT_READ = "Risk groups: Core returns them only to a user of the owning account";

function devSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

function validSet(): Record<string, unknown> {
  return JSON.parse(validRaw) as Record<string, unknown>;
}

function build(questionSet: unknown, masterAccountId = 7) {
  return buildSchemeProposal({
    id: "open-1",
    identity: devSession().identity,
    choice: CHOICE,
    scheme: { schemeId: 55, name: "Synthetic cargo", masterAccountId },
    questionSet,
    readAt: new Date("2026-11-25T10:00:00Z"),
  });
}

afterEach(cleanup);

describe("buildSchemeProposal, risk groups", () => {
  it("marks the risk groups as read when the list is not empty", () => {
    const opened = build(validSet());
    expect(opened.riskGroupsRead).toBe(true);
    expect(opened.proposal.context.notRead).toEqual([]);
    expect(validateProposal(opened.proposal)).toEqual([]);
  });

  it.each([
    ["the session account", 7],
    ["another account", 99],
  ])("marks an empty list as not read for a scheme of %s", (_label, owner) => {
    const opened = build({ ...validSet(), riskGroups: [] }, owner);
    expect(opened.riskGroupsRead).toBe(false);
    expect(opened.proposal.context.notRead).toEqual([NOT_READ]);
  });

  it("marks the risk groups as not read when the set does not parse", () => {
    const opened = build({ ...validSet(), questionPages: "x" });
    expect(opened.riskGroupsRead).toBe(false);
    expect(opened.questionSet).toBeUndefined();
  });
});

describe("useOpenScheme, repeated id", () => {
  it("stops with a blocking issue when the session list refuses the id", async () => {
    const api = fakeFetch((url) => {
      if (url === `${DEV}/schemes/55`) return json(200, { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7 });
      if (url === `${DEV}/questionsets/scheme/55/saved`) return json(200, validSet());
      return json(404, {});
    });
    const begin = vi.fn();
    const stop = vi.fn<(stage: "Load" | "Act", issue: Issue, sources: unknown[]) => void>();
    const add = vi.fn(() => false);
    const session = devSession();
    const { result } = renderHook(() =>
      useOpenScheme({ session, fetch: api.fetch, onSessionEnded: () => {}, loop: { begin, stop, add } }),
    );
    await act(async () => {
      await result.current.open(CHOICE);
    });
    expect(add).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    const [stage, issue] = stop.mock.calls[0];
    expect(stage).toBe("Act");
    expect(issue.blocking).toBe(true);
    expect(issue.reason).toBe("The proposal has the id of an earlier proposal in this session.");
  });
});
