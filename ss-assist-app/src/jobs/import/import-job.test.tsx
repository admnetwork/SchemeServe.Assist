// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeCore } from "../../../test/fake-core";
import { fakeAccessToken } from "../../../test/fake-fetch";
import { keyOf, planFiles } from "../../../test/import-plan";
import { openCookieSession } from "../../client/cookie-session";
import { importChoicesStorageKey } from "../../domain/bundle/import-choices";
import { planUnitKey } from "../../domain/bundle/import-plan";
import type { LoadedFile } from "../../domain/bundle/read";
import { useConfirm } from "../useConfirm";
import { withStep, withUnitsBack, withUnitsLeftOut } from "./edits";
import { useImportChoices } from "./useImportChoices";
import { useImportJob } from "./useImportJob";

// Slice 19 Task 7: a second UI does a full import with the hooks of the job only. No view of V1 renders here.
// Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function devSession() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken({ AccessGroup: "AdmSuperUsers" })}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

async function bundle(): Promise<LoadedFile[]> {
  return [...(await planFiles())].map(([name, bytes]) => ({ name, arrayBuffer: async () => bytes.slice().buffer }));
}

// The page holds the runner of steps and the job. The panel holds the choices.
function open(core = fakeCore()) {
  const session = devSession();
  const said: string[] = [];
  const say = (text: string) => void said.push(text);
  const page = renderHook(
    ({ shown }) => {
      const confirmer = useConfirm(session.identity, session);
      const job = useImportJob({ session, fetch: core.fake.fetch, confirmer, storage: localStorage, onSessionEnded: () => {}, shown, say });
      const panel = useImportChoices({ ...job, closeOff: confirmer.running });
      return { job, panel };
    },
    { initialProps: { shown: true } },
  );
  return { ...page, core, said, now: () => page.result.current };
}

async function loadAndMap(page: ReturnType<typeof open>) {
  const files = await bundle();
  act(() => page.now().job.onLoad(files));
  await waitFor(() => expect(page.now().panel.manifest?.bundleId).toBe("b-plan-1"));
  act(() => page.now().job.onMap());
  await waitFor(() => expect(page.now().panel.review).toBeDefined());
}

async function finished(page: ReturnType<typeof open>) {
  await waitFor(() => expect(page.now().job.runner.state.status).toBe("finished"), { timeout: 15000 });
  const { state } = page.now().job.runner;
  return state.status === "finished" ? state.run.result.steps.map((step) => step.state) : [];
}

const RULE_45 = planUnitKey({ kind: "rule", sourceId: 45 });
const RULE_46 = planUnitKey({ kind: "rule", sourceId: 46 });

describe("an import with the hooks of the job only", () => {
  it("loads, maps, takes the choices, builds, stops in the middle, continues with a second Confirm, and gives the result", async () => {
    let stop = true;
    const page = open(fakeCore((method, path) => (stop && method === "POST" && path === "/endorsements/" ? json500() : undefined)));
    const { core, said, now } = page;
    await loadAndMap(page);
    expect(said).toEqual([expect.stringMatching(/^The bundle is whole/), expect.stringMatching(/^I mapped 22 mappings to dev/)]);

    act(() => now().job.onChoose(keyOf("insurer", 9), { kind: "create" }));
    act(() => now().job.onChoose(keyOf("lookup", 14), { kind: "create" }));
    expect(now().panel.plan).toBeUndefined();
    act(() => now().panel.build());
    expect(said).toHaveLength(3);
    // Rule 45 needs an insurer with no mapping, so Confirm is off and does nothing.
    expect(now().panel.plan?.blocked.map(({ key }) => key)).toEqual([RULE_45]);
    expect([now().panel.ready, now().panel.confirmOff]).toEqual([false, true]);
    act(() => now().panel.confirm());
    expect(core.posts).toEqual([]);

    act(() => now().job.onChoose(keyOf("insurer", 12), { kind: "use", target: { id: 1007, name: "Synth Insurer" } }));
    act(() => now().panel.setEdits({ ...now().panel.edits, schemeName: "Synth Second" }));
    act(() => now().panel.setEdits(withUnitsLeftOut(now().panel.edits, [RULE_46])));
    expect(now().panel.plan?.leftOut.map(({ key }) => key)).toContain(RULE_46);
    act(() => now().panel.setEdits(withUnitsBack(now().panel.edits, [RULE_46])));
    expect(now().panel.plan?.leftOut.map(({ key }) => key)).not.toContain(RULE_46);
    const rules = now().panel.plan!.steps.find(({ kind }) => kind === "rules")!;
    act(() => now().panel.setEdits(withStep(now().panel.edits, rules, false)));
    expect(now().panel.plan?.steps.find(({ key }) => key === rules.key)?.included).toBe(false);
    act(() => now().panel.setEdits(withStep(now().panel.edits, rules, true)));
    expect([now().panel.ready, now().panel.confirmOff]).toEqual([true, false]);
    // Only Confirm starts a run.
    expect(core.posts).toEqual([]);

    act(() => now().panel.confirm());
    // A status 500 on a create does not say if SchemeServe made the item.
    expect(await finished(page)).toContain("outcome unknown");
    const first = core.posts.map(({ path }) => path);
    expect(first.slice(0, 2)).toEqual(["/insurers/", "/schemes/"]);
    expect(core.posts[1]?.body.name).toBe("Synth Second");
    expect(localStorage.getItem(importChoicesStorageKey("b-plan-1", "dev"))).not.toBeNull();

    stop = false;
    act(() => now().panel.confirm());
    await waitFor(() => expect(now().job.runner.state.status).toBe("running"));
    expect(new Set(await finished(page))).toEqual(new Set(["done", "not run"]));
    const paths = core.posts.map(({ path }) => path);
    expect(paths.filter((path) => path === "/insurers/" || path === "/schemes/")).toEqual(["/insurers/", "/schemes/"]);
    // One create for each kept rule, and the refused endorsement one more time.
    expect(paths.filter((path) => path === "/rules/")).toHaveLength(5);
    expect(paths.filter((path) => path === "/endorsements/")).toHaveLength(3);
    // The import is complete, so its kept choices are gone.
    await waitFor(() => expect(localStorage.getItem(importChoicesStorageKey("b-plan-1", "dev"))).toBeNull());
  }, 60000);

  it("gives the units of an earlier session, and puts them back", async () => {
    const before = open();
    await loadAndMap(before);
    act(() => before.now().panel.build());
    act(() => before.now().panel.setEdits(withUnitsLeftOut(before.now().panel.edits, [RULE_45, RULE_46])));
    expect(before.now().panel.earlier).toBeUndefined();
    before.unmount();

    const page = open();
    await loadAndMap(page);
    expect(page.now().panel.earlier?.count).toBe(2);
    act(() => page.now().panel.earlier?.onPutBack());
    expect(page.now().panel.earlier).toBeUndefined();
    expect(page.now().panel.edits.leftOutUnits).toEqual([]);
  });

  it("drops the bundle and the review when the page leaves the import, and keeps the choices in browser storage", async () => {
    const page = open();
    await loadAndMap(page);
    act(() => page.now().job.onChoose(keyOf("insurer", 9), { kind: "create" }));
    page.rerender({ shown: false });
    expect([page.now().job.state.status, page.now().job.mapping.status, page.now().job.choices.size]).toEqual(["empty", "idle", 0]);
    page.rerender({ shown: true });
    await loadAndMap(page);
    expect(page.now().job.choices.get(keyOf("insurer", 9))).toEqual({ kind: "create" });
  });

  it("closes the import, and forgets the kept choices", async () => {
    const page = open();
    await loadAndMap(page);
    expect([page.now().panel.canClose, page.now().panel.work]).toEqual([true, { choices: 0, notKept: [] }]);
    expect(page.now().job.areChoicesKept()).toBe(false);
    act(() => page.now().job.onChoose(keyOf("insurer", 9), { kind: "create" }));
    expect(page.now().panel.work.choices).toBe(1);
    expect(page.now().job.areChoicesKept()).toBe(true);
    act(() => page.now().panel.close());
    expect(page.now().job.state.status).toBe("empty");
    expect(localStorage.getItem(importChoicesStorageKey("b-plan-1", "dev"))).toBeNull();
    expect(page.now().panel.canClose).toBe(false);
  });

  it("says why Build is off, and builds nothing then", async () => {
    const page = open();
    const files = (await bundle()).filter(({ name }) => name !== "rules-2.json");
    act(() => page.now().job.onLoad(files));
    await waitFor(() => expect(page.now().panel.manifest).toBeDefined());
    act(() => page.now().job.onMap());
    await waitFor(() => expect(page.now().panel.review).toBeDefined());
    expect(page.now().panel.buildOff).toMatch(/1 batch file is not loaded: rules-2\.json/);
    act(() => page.now().panel.build());
    expect(page.now().panel.plan).toBeUndefined();
    act(() => page.now().panel.chooseOnlyLoaded(true));
    expect(page.now().panel.buildOff).toBeUndefined();
    act(() => page.now().panel.chooseTarget("existing"));
    expect(page.now().panel.buildOff).toMatch(/until you choose the target scheme/);
  });
});

// Slice 19 Task 9, R1 and R3.
describe("a complete run", () => {
  async function readyToRun(core = fakeCore()) {
    const page = open(core);
    await loadAndMap(page);
    act(() => page.now().job.onChoose(keyOf("insurer", 9), { kind: "create" }));
    act(() => page.now().job.onChoose(keyOf("lookup", 14), { kind: "create" }));
    act(() => page.now().job.onChoose(keyOf("insurer", 12), { kind: "use", target: { id: 1007, name: "Synth Insurer" } }));
    act(() => page.now().panel.build());
    expect(page.now().panel.confirmOff).toBe(false);
    return page;
  }

  it("takes Confirm off, sends nothing more, and gives Confirm back after an edit", async () => {
    const page = await readyToRun();
    const { core, now } = page;
    act(() => now().panel.confirm());
    expect(new Set(await finished(page))).toEqual(new Set(["done", "not run"]));
    expect([now().panel.confirmOff, now().panel.run?.isComplete, now().panel.run?.isPlanOfRun]).toEqual([true, true, true]);
    const sent = core.posts.length;
    act(() => now().panel.confirm());
    expect(now().job.runner.state.status).toBe("finished");
    expect(core.posts).toHaveLength(sent);

    const edits = now().panel.edits;
    act(() => now().panel.setEdits({ ...edits, schemeName: "Synth Other" }));
    expect([now().panel.confirmOff, now().panel.run?.isComplete, now().panel.run?.isPlanOfRun]).toEqual([false, false, false]);
    act(() => now().panel.setEdits({ ...edits }));
    expect([now().panel.confirmOff, now().panel.run?.isPlanOfRun]).toEqual([true, true]);
    const rules = now().panel.plan!.steps.find(({ kind }) => kind === "rules")!;
    act(() => now().panel.setEdits(withStep(edits, rules, false)));
    expect(now().panel.confirmOff).toBe(false);
  }, 60000);

  it("keeps Confirm after a run with a step that is not clear", async () => {
    const page = await readyToRun(fakeCore((method, path) => (method === "POST" && path === "/endorsements/" ? json500() : undefined)));
    act(() => page.now().panel.confirm());
    expect(await finished(page)).toContain("outcome unknown");
    expect([page.now().panel.confirmOff, page.now().panel.run?.isComplete, page.now().panel.run?.isPlanOfRun]).toEqual([false, false, true]);
  }, 60000);
});

function json500(): Response {
  return new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
}
