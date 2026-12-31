// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { MANIFEST, plan as importPlan, RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { jobIdOf, jobIdsOf, summariesOf } from "../../../test/usage-jobs";
import { cookieLiveSession, ownLiveSession } from "../../../test/live-sessions";
import { openCookieSession } from "../../client/cookie-session";
import type { Session } from "../../client/session";
import { importProposal } from "../../domain/bundle/import-plan";
import { USAGE_ROUTE } from "../usage/job";
import { runSteps, useConfirm } from "../useConfirm";
import { STEP_TEXT } from "./import-steps";
import { RUN_TEXT, useImportRun, type ImportStart } from "./useImportRun";

// Slice 14 Task 13: each run of an import is one usage job. Every value here is synthetic.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function start(environment: "dev" | "live" = "dev"): ImportStart {
  const review = reviewOf([...RESOLVING]);
  const plan = { ...importPlan([...RESOLVING]), environment };
  return { plan, proposal: importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), manifest: MANIFEST, records: RECORDS, review, target: TARGET };
}

type Confirm = ReturnType<typeof useConfirm>["confirm"];
// The runner of the page, with no check of the proposal. The run stops at the first step that fails.
const confirmAll: Confirm = (proposal, runs, isIncluded) => runSteps(proposal.change.steps, runs, isIncluded);

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// The insurer list is empty. The create of an insurer gives the answer of the test. Each other route answers 404.
function setup(insurer: FetchHandler, confirm: Confirm = confirmAll, session: Session = devSession()) {
  const fake = fakeFetch((url, init) => {
    if (url === USAGE_ROUTE) return new Response(null, { status: 204 });
    const { pathname } = new URL(url);
    if (pathname === "/insurers/" && init.method === "POST") return insurer(url, init);
    if (pathname === "/insurers/") return json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] });
    if (pathname === "/schemes/70002") return json(200, { schemeId: 70002, name: "Synth Home", insurers: [] });
    return json(404, {});
  });
  const confirmer = { confirm, running: false, runs: new Map(), signOffs: new Map() } as ReturnType<typeof useConfirm>;
  const { result } = renderHook(() => useImportRun({ session, fetch: fake.fetch, confirmer, storage: localStorage, pauseMs: 0, locks: undefined }));
  const writes = () => fake.calls.filter((call) => call.init.method === "POST" && call.url !== USAGE_ROUTE);
  return { result, fake, writes };
}

const made: FetchHandler = (_url, init) => json(201, { ...(JSON.parse(String(init.body)) as object), insurerId: 70001 });

describe("the job of an import run", () => {
  it("has one id on each read and write of the run, and ends as confirmed after a write", async () => {
    const { result, fake, writes } = setup(made);
    await act(() => result.current.readLater(70002));
    const before = fake.calls.length;
    await act(async () => void (await result.current.start(start())));
    expect(result.current.state.status).toBe("finished");
    expect(writes().length).toBeGreaterThan(0);
    const [summary] = summariesOf(fake);
    expect(summariesOf(fake)).toHaveLength(1);
    expect(summary).toMatchObject({ workflow: "import", outcome: "confirmed", browserEvents: 0 });
    expect(jobIdsOf(fake.calls.slice(0, before)).every((id) => id === undefined)).toBe(true);
    expect(new Set(jobIdsOf(fake.calls.slice(before)))).toEqual(new Set([summary!.jobId]));
  });

  it("ends as failed when no write was made, and the next run is a new job", async () => {
    const { result, fake, writes } = setup(() => json(400, { title: "Synthetic refusal" }));
    await act(async () => void (await result.current.start(start())));
    const first = fake.calls.length;
    await act(async () => void (await result.current.start(start())));
    const [one, two] = summariesOf(fake);
    expect(summariesOf(fake).map(({ outcome }) => outcome)).toEqual(["failed", "failed"]);
    expect(one!.jobId).not.toBe(two!.jobId);
    expect(new Set(jobIdsOf(fake.calls.slice(first)))).toEqual(new Set([two!.jobId]));
    expect(new Set(writes().map(jobIdOf))).toEqual(new Set([one!.jobId, two!.jobId]));
  });

  it("sends no summary for a run that the runner refused before a call", async () => {
    const { result, fake } = setup(made, () => Promise.resolve(undefined));
    await act(async () => void (await result.current.start(start())));
    expect(result.current.state.status).toBe("refused");
    expect(fake.calls).toEqual([]);
  });

  it("goes out as confirmed when the page closes during the run, after a write", async () => {
    const held = deferred<Response>();
    const { result, fake, writes } = setup(made, async (proposal, runs, isIncluded) => {
      const run = await runSteps(proposal.change.steps, runs, isIncluded);
      await held.promise;
      return run;
    });
    let run: Promise<unknown> = Promise.resolve();
    await act(async () => {
      run = result.current.start(start());
      await vi.waitFor(() => expect(writes().length).toBeGreaterThan(0));
    });
    window.dispatchEvent(new Event("pagehide"));
    held.resolve(json(200, {}));
    await act(async () => void (await run));
    expect(summariesOf(fake).map(({ outcome }) => outcome)).toEqual(["confirmed"]);
  });
});

// Slice 13 Task 4: the run reads the session itself. It does not depend on the import entry alone.
describe("an import run on live", () => {
  it("writes to live in a cookie session", async () => {
    const { result, writes } = setup(made, confirmAll, cookieLiveSession());
    await act(async () => void (await result.current.start(start("live"))));
    expect(result.current.state.status).toBe("finished");
    expect(writes().length).toBeGreaterThan(0);
    expect(writes().every(({ url }) => url.startsWith("https://api.schemeserve.com/"))).toBe(true);
  });

  it("refuses in an own session, gives nothing to the runner, sends nothing, and keeps no import map", async () => {
    const confirm = vi.fn(confirmAll);
    const { result, fake } = setup(made, confirm, await ownLiveSession());
    await act(async () => void (await result.current.start(start("live"))));
    expect(result.current.state).toEqual({ status: "refused", reason: STEP_TEXT.readOnly });
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
    expect(Object.keys(localStorage).filter((key) => key.includes("import-map"))).toEqual([]);
  });

  // The last check before the writes: the base of each write comes from the session, not from the plan.
  it.each([
    ["dev", "live"],
    ["live", "dev"],
  ] as const)("refuses a proposal for %s in a session on %s, sends nothing, and keeps no import map", async (planned, signedIn) => {
    const confirm = vi.fn(confirmAll);
    const { result, fake } = setup(made, confirm, signedIn === "live" ? cookieLiveSession() : devSession());
    await act(async () => void (await result.current.start(start(planned))));
    expect(result.current.state).toEqual({ status: "refused", reason: RUN_TEXT.otherEnvironment(planned, signedIn) });
    expect(RUN_TEXT.otherEnvironment(planned, signedIn)).toBe(
      `This proposal is for ${planned}, and you are signed in to ${signedIn}. Assist did not start the import, and it wrote nothing. Sign in to ${planned}, or build the proposal again.`,
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
    expect(localStorage.length).toBe(0);
    expect(result.current.map).toBeUndefined();
    expect(result.current.running).toBe(false);
  });
});
