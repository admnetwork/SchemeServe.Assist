// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { madeSet } from "../../../test/bulk-check";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { openSession, type Session, type SessionMode } from "../../client/session";
import { sessionLog } from "../../client/session-log";
import { bindToken } from "../../client/token-access";
import type { EnvironmentName } from "../../client/environments";
import { BULK_TEXT, useBulkCheck, withBulkCheck, type CheckTarget } from "./useBulkCheck";

// The run of the bulk check with a fake Core (slice 13 Task 40). All names, values, and ids are made up.

const SCHEME_ID = 40001;
const SET_ID = 2001;
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const VALID = { status: "Valid", questions: {}, pages: {} };

type Core = { validate?: (n: number) => Response | Promise<Response>; initialise?: (n: number) => Response | Promise<Response> };

function core({ validate, initialise }: Core = {}) {
  let started = 0;
  let checked = 0;
  const handler: FetchHandler = (url) => {
    if (url.includes(":initialise")) {
      started += 1;
      return initialise?.(started) ?? json(200, { requestId: idOf(started), schemeId: SCHEME_ID, questionSetId: SET_ID, quoteType: "First Premium", quoteStage: "Quote", answers: [{ questionName: "Notes", value: "" }] });
    }
    checked += 1;
    return validate?.(checked) ?? json(200, VALID);
  };
  const fake = fakeFetch(handler);
  return { ...fake, checks: () => fake.calls.filter(({ url }) => url.endsWith(":validate-all")) };
}

function sessionOf(mode: SessionMode = "cookie", environment: EnvironmentName = "dev", canRefresh = true) {
  const state = openSession({ mode, environment, accountId: 7, userId: 42 });
  const session: Session = { ...state, signOut: () => state.end(), ...(canRefresh ? { refresh: async () => true } : {}) };
  bindToken(session, () => "t-1");
  return { session, end: () => state.end() };
}

const targetOf = (count: number, over: Partial<CheckTarget> = {}): CheckTarget => ({ schemeId: SCHEME_ID, questionSetId: SET_ID, quoteType: "FirstPremium", sets: Array.from({ length: count }, (_, i) => madeSet(i + 1)), ...over });

function open(api: ReturnType<typeof core>, target: CheckTarget | undefined, { session } = sessionOf()) {
  const onSessionEnded = vi.fn();
  const view = renderHook(({ target }: { target: CheckTarget | undefined }) => useBulkCheck({ session, fetch: api.fetch, onSessionEnded, target }), { initialProps: { target } });
  const now = () => view.result.current;
  return { ...view, now, onSessionEnded, press: () => act(() => now().start()), ended: () => waitFor(() => expect(now().running).toBe(false)) };
}
const kinds = (run: { checks: readonly { kind: string }[] } | null) => run?.checks.map(({ kind }) => kind);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the bulk check", () => {
  it("sends nothing before the press, then one set at a time, each with its own request id and its own answers", async () => {
    let busy = 0;
    let most = 0;
    const api = core({
      validate: async () => {
        busy += 1;
        most = Math.max(most, busy);
        await new Promise((resolve) => setTimeout(resolve, 5));
        busy -= 1;
        return json(200, VALID);
      },
    });
    const { now, press, ended } = open(api, targetOf(3));
    expect(api.calls).toHaveLength(0);
    press();
    await ended();
    expect(most).toBe(1);
    expect(kinds(now().run)).toEqual(["checked", "checked", "checked"]);
    expect(api.checks().map(({ url }) => url.slice(-49, -13))).toEqual([1, 2, 3].map(idOf));
    expect(api.checks().map(({ init }) => JSON.parse(String(init.body)))).toEqual(
      [1, 2, 3].map((n) => ({ schemeId: SCHEME_ID, questionSetId: SET_ID, quoteType: "FirstPremium", quoteStage: "Quote", answers: [{ questionName: "BuildingSum", value: `${n}000` }] })),
    );
    // Only the two calls of the check go out, so no case can come from the run.
    expect(api.calls.map(({ init, url }) => `${init.method} ${new URL(url).host} ${new URL(url).pathname.replace(/[0-9a-f-]{36}/, "{id}")}`).slice(0, 2)).toEqual([
      expect.stringMatching(new RegExp(`^GET \\S+ /quote/schemes/${SCHEME_ID}:initialise$`)),
      expect.stringMatching(/^POST \S+ \/quote\/\{id\}:validate-all$/),
    ]);
    expect(api.calls).toHaveLength(6);
  });

  it("ignores a second press while it runs", async () => {
    const held = deferred<Response>();
    const api = core({ validate: () => held.promise });
    const { now, press, ended } = open(api, targetOf(1));
    press();
    press();
    await waitFor(() => expect(api.checks()).toHaveLength(1));
    act(() => now().start());
    await act(async () => held.resolve(json(200, VALID)));
    await ended();
    expect(api.checks()).toHaveLength(1);
  });

  it("stops after the current set, and keeps its result", async () => {
    const held = deferred<Response>();
    const api = core({ validate: (n) => (n === 2 ? held.promise : json(200, VALID)) });
    const { now, press, ended } = open(api, targetOf(4));
    press();
    await waitFor(() => expect(api.checks()).toHaveLength(2));
    act(() => now().stop());
    expect(now().running).toBe(true);
    expect(now().run).toMatchObject({ working: 2, stopping: true });
    await act(async () => held.resolve(json(200, VALID)));
    await ended();
    expect(kinds(now().run)).toEqual(["checked", "checked", "not-checked", "not-checked"]);
    expect(now().run).toMatchObject({ ended: BULK_TEXT.stopped, working: null });
    expect(api.checks()).toHaveLength(2);
  });

  it.each([
    ["500", () => json(500, {}), "status 500"],
    ["429", () => json(429, {}), "status 429"],
    ["a time-out", () => Promise.reject(new DOMException("late", "TimeoutError")), "in time"],
    ["a lost connection", () => Promise.reject(new TypeError("lost")), "connection"],
    ["an answer that Assist cannot read", () => json(200, { status: "Maybe" }), "could not read"],
  ])("shows %s as not checked, does not send the set again, and goes on", async (_name, reply, reason) => {
    const api = core({ validate: (n) => (n === 1 ? reply() : json(200, VALID)) });
    const { now, press, ended } = open(api, targetOf(2));
    press();
    await ended();
    expect(kinds(now().run)).toEqual(["not-checked", "checked"]);
    expect(now().run!.checks[0]).toMatchObject({ reason: expect.stringContaining(reason) });
    expect(now().run!.ended).toBeNull();
    expect(api.checks()).toHaveLength(2);
  });

  it("sends no check for a set when the start of the check fails", async () => {
    const api = core({ initialise: (n) => (n === 1 ? json(500, {}) : undefined!) });
    const { now, press, ended } = open(api, targetOf(2));
    press();
    await ended();
    expect(kinds(now().run)).toEqual(["not-checked", "checked"]);
    expect(api.checks()).toHaveLength(1);
  });

  it.each([
    ["a lost connection", new TypeError("lost"), BULK_TEXT.startNetwork],
    ["a time-out", new DOMException("late", "TimeoutError"), BULK_TEXT.startTimeout],
  ])("says that no check went out after %s at the start", async (_name, error, reason) => {
    const api = core({ initialise: () => Promise.reject(error) });
    const { now, press, ended } = open(api, targetOf(1));
    press();
    await ended();
    expect(now().run!.checks[0]).toMatchObject({ kind: "not-checked", reason });
    expect(reason).toContain("sent no check");
    expect(api.checks()).toHaveLength(0);
  });

  it("puts a time limit on the start of the check too", async () => {
    const api = core();
    const { press, ended } = open(api, targetOf(1));
    press();
    await ended();
    expect(api.calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("ends after a 401 on a check, with no second send", async () => {
    const api = core({ validate: (n) => (n === 2 ? json(401, {}) : json(200, VALID)) });
    const { now, press, ended, onSessionEnded } = open(api, targetOf(4));
    press();
    await ended();
    expect(kinds(now().run)).toEqual(["checked", "not-checked", "not-checked", "not-checked"]);
    expect(now().run!.ended).toBe(BULK_TEXT.unauthorized);
    expect(api.checks()).toHaveLength(2);
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("tells the page when a 401 ends the session", async () => {
    const api = core({ validate: () => json(401, {}) });
    const { press, ended, onSessionEnded } = open(api, targetOf(2), sessionOf("cookie", "dev", false));
    press();
    await ended();
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    expect(api.checks()).toHaveLength(1);
  });

  it("stops after three failures in a row, and a good set starts the count again", async () => {
    const api = core({ validate: (n) => ([1, 2, 4, 5, 6].includes(n) ? json(500, {}) : json(200, VALID)) });
    const { now, press, ended } = open(api, targetOf(8));
    press();
    await ended();
    expect(api.checks()).toHaveLength(6);
    expect(now().run!.ended).toBe(BULK_TEXT.failures);
    expect(now().run!.checks).toHaveLength(8);
  });

  it("sends nothing for a set with no answer", async () => {
    const api = core();
    const { now, press, ended } = open(api, targetOf(1, { sets: [madeSet(1, "valid", { answers: [] })] }));
    press();
    await ended();
    expect(api.calls).toHaveLength(0);
    expect(now().run!.checks[0]).toMatchObject({ kind: "not-checked", reason: BULK_TEXT.empty });
  });

  it("ends when SchemeServe now has another published set", async () => {
    const api = core({ initialise: () => json(200, { requestId: idOf(1), schemeId: SCHEME_ID, questionSetId: SET_ID + 1, quoteType: "First Premium", quoteStage: "Quote", answers: [] }) });
    const { now, press, ended } = open(api, targetOf(2));
    press();
    await ended();
    expect(api.checks()).toHaveLength(0);
    expect(now().run!.ended).toBe(BULK_TEXT.otherSet);
  });
});

describe("a change during a run", () => {
  it.each([
    ["the sets go, as with another scheme or version", undefined],
    ["other sets come", targetOf(1)],
  ])("stops and drops the result when %s", async (_name, next) => {
    const held = deferred<Response>();
    const api = core({ validate: () => held.promise });
    const { now, press, rerender, ended } = open(api, targetOf(3));
    press();
    await waitFor(() => expect(api.checks()).toHaveLength(1));
    rerender({ target: next });
    expect(now().run).toBeNull();
    // The call is still open, so no other write or check can start.
    expect(now().running).toBe(true);
    press();
    await act(async () => held.resolve(json(200, VALID)));
    await ended();
    expect(now().run).toBeNull();
    expect(api.checks()).toHaveLength(1);
  });

  it("sends nothing more after a sign-out", async () => {
    const held = deferred<Response>();
    const api = core({ initialise: (n) => (n === 2 ? held.promise : undefined!) });
    const own = sessionOf();
    const { press, unmount } = open(api, targetOf(3), own);
    press();
    await waitFor(() => expect(api.calls).toHaveLength(3));
    own.end();
    unmount();
    await act(async () => held.resolve(json(200, { requestId: idOf(2), schemeId: SCHEME_ID, questionSetId: SET_ID, quoteType: "First Premium", quoteStage: "Quote", answers: [] })));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(api.calls).toHaveLength(3);
  });
});

describe("where the check is off", () => {
  it("says why it is off on live, and names the check that is still there", () => {
    expect(BULK_TEXT.live).toMatch(/made-up data.*"Check now"/);
  });

  it.each([
    ["the own login on live", sessionOf("own", "live"), targetOf(1), BULK_TEXT.live],
    ["the session of SchemeServe on live", sessionOf("cookie", "live"), targetOf(1), BULK_TEXT.live],
    ["a question set that is not published", sessionOf(), targetOf(1, { questionSetId: 0 }), BULK_TEXT.notPublished],
    ["a question set with no id", sessionOf(), targetOf(1, { questionSetId: undefined }), BULK_TEXT.notPublished],
  ])("sends nothing for %s, and says why", async (_name, own, target, problem) => {
    const api = core();
    const { now, press } = open(api, target, own);
    expect(now().problem).toBe(problem);
    press();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(api.calls).toHaveLength(0);
  });

  it.each(["dev", "labs", "beta"] as const)("runs on %s", async (environment) => {
    const api = core();
    const { now, press, ended } = open(api, targetOf(1), sessionOf("cookie", environment));
    expect(now().problem).toBeNull();
    press();
    await ended();
    expect(kinds(now().run)).toEqual(["checked"]);
  });
});

it("starts no Confirm during a check, and shows the workspace as busy", async () => {
  const confirm = vi.fn(async () => undefined);
  const runner = { runs: new Map(), running: false, confirm };
  const during = withBulkCheck(runner, { running: true, isRunning: () => true });
  expect(during.running).toBe(true);
  expect(await during.confirm({} as never, [], () => true)).toBeUndefined();
  expect(confirm).not.toHaveBeenCalled();
  const after = withBulkCheck(runner, { running: false, isRunning: () => false });
  expect(after.running).toBe(false);
  await after.confirm({} as never, [], () => true);
  expect(confirm).toHaveBeenCalledTimes(1);
});

it("keeps no answer, name, or message in the session log or in storage", async () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const api = core({ validate: () => json(200, { status: "Invalid", questions: { BuildingSum: { isVisible: true, isValid: false, validationError: "Made-up message for BuildingSum" } }, pages: {} }) });
  const own = sessionOf();
  const { press, ended } = open(api, targetOf(2), own);
  press();
  await ended();
  const log = JSON.stringify(sessionLog(own.session));
  expect(sessionLog(own.session).lines).toHaveLength(4);
  expect(log).not.toMatch(/BuildingSum|1000|Made-up/);
  expect(setItem).not.toHaveBeenCalled();
});
