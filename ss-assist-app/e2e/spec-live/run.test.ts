// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen as page } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../test/fake-fetch";
import { PATH_SPEC, pathModel } from "../../test/rules-path";
import { App } from "../../src/ui/App";
import { CREDENTIALS, specCore } from "./core";
import { readPage } from "./page-state";
import { nextMove } from "./policy";
import { reportText, runSteps, type RunnerDeps } from "./runner";
import { STEPS, type Screen, type Step } from "./steps";

// The steps of the start-to-end run on the real app in jsdom, with a fake model and the fake SchemeServe of the run. It finds a change of the
// words or the form of the page before a person starts the real run. Synthetic values only.

vi.mock("../../src/client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

beforeEach(() => configure({ asyncUtilTimeout: 10_000, reactStrictMode: true }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const FILE = "/synthetic/Kennel scheme.md";

function appScreen(core: ReturnType<typeof specCore>): Screen {
  const api = fakeFetch(async (url, init) => {
    if (url.endsWith("/api/session")) return json(200, { mode: "local" });
    if (url.endsWith("/api/usage")) return new Response(null, { status: 204 });
    if (url.endsWith("/api/act")) return pathModel(url, init);
    if (!url.startsWith("http")) return json(404, {});
    const answer = await core.answer({ method: init.method ?? "GET", url, body: init.body as string | undefined, headers: Object.fromEntries(new Headers(init.headers)) });
    if (answer === undefined) throw new TypeError("The router stopped the request.");
    return answer;
  });
  const at = <T extends Element>(selector: string, index: number) => document.querySelectorAll<T & HTMLElement>(selector)[index]!;
  return {
    open: async () => {
      render(createElement<{ fetch: typeof api.fetch }>(App, { fetch: api.fetch }));
      await page.findByRole("heading", { name: "Sign in" });
    },
    read: async () => readPage(),
    press: async ({ index }) => void fireEvent.click(at("button", index)),
    choose: async (index, value) => void fireEvent.change(at("select", index), { target: { value } }),
    fillAt: async (index, value) => void fireEvent.change(at("input", index), { target: { value } }),
    fill: async (label, value) => void fireEvent.change(page.getAllByLabelText(label)[0]!, { target: { value } }),
    has: async (label) => page.queryAllByLabelText(label).length > 0,
    attach: async (label) => void fireEvent.change(await page.findByLabelText(label), { target: { files: [new File([PATH_SPEC], "Kennel scheme.md")] } }),
  };
}

function deps(core: ReturnType<typeof specCore>, screen: Screen, more: Partial<RunnerDeps> = {}) {
  const saved = new Map<string, string>();
  const pictures: string[] = [];
  const own: RunnerDeps = {
    screen,
    file: FILE,
    core,
    credentials: CREDENTIALS,
    signs: () => 0,
    check: () => {
      if (core.refused.length > 0) throw new Error(`The run refused a request: ${core.refused.join(", ")}`);
    },
    now: Date.now,
    pause: () => new Promise((resolve) => setTimeout(resolve, 20)),
    quietMs: 5000,
    calls: [],
    consoleErrors: [],
    failedRequests: [],
    picture: async (name) => void pictures.push(name),
    save: (name, text) => void saved.set(name, text),
    log: () => {},
    ...more,
  };
  return { own, saved, pictures };
}

it("goes from the sign-in to the records of the import, and saves each step", async () => {
  const core = specCore();
  const { own, saved, pictures } = deps(core, appScreen(core));
  const report = await runSteps(STEPS, own);
  expect(report.steps.find(({ ok }) => !ok)).toBeUndefined();
  expect(report).toMatchObject({ ok: true, failedStep: null, refusedRequests: [] });
  const notes = Object.assign({}, ...report.steps.map((one) => one.notes)) as Record<string, unknown>;
  // The two referrals with no level are one choice. The policy builds the thatch roof without the talk, and leaves out the warning with no place.
  expect((notes.choices as { choice: string }[]).map(({ choice }) => choice.split(":")[0])).toEqual(["Authority level 1", "Build it without that part", "Leave out"]);
  expect(notes["warnings with a question on a page"]).toBe(1);
  // The page of the build has its four questions and the one of the warning. The other pages come with each new set.
  expect(notes.records).toMatchObject({ schemes: 1, questionsByPage: { Kennel: 5 }, rules: 5, rulesByAction: { Refer: 3, "Include Endorsement": 1, "Remove Endorsement": 1 }, endorsements: 1, templates: 0, ratings: 0 });
  expect(pictures).toHaveLength(STEPS.length);
  expect(pictures[0]).toBe("01-sign-in.png");
  expect(saved.get("06-make-the-choices.txt")).toContain("No decision is open");
  expect(JSON.parse(saved.get("run.json")!)).toEqual(report);
  expect(JSON.parse(saved.get("posts.json")!)).toHaveLength(core.posts.length);
}, 60_000);

const step = (name: string, run: Step["run"]): Step => ({ name, run });
const quiet = { read: async () => ({ ...readPage(), text: `Working 0:0${Date.now() % 10}` }) } as Screen;

it("saves the page of the step that fails, names it, and stops", async () => {
  const core = specCore();
  const { own, saved, pictures } = deps(core, quiet);
  const steps = [step("good", async () => {}), step("bad one", async () => { throw new Error("No button."); }), step("never", async () => {})];
  const report = await runSteps(steps, own);
  expect(report).toMatchObject({ ok: false, failedStep: "bad one", steps: [{ ok: true }, { ok: false, error: "No button." }] });
  expect(pictures).toEqual(["01-good.png", "02-bad-one.png"]);
  expect(saved.has("02-bad-one.txt")).toBe(true);
  expect(reportText(report)).toContain('The run stopped at the step "bad one": No button.');
});

it("keeps the reason of the failure when the picture fails too", async () => {
  const { own } = deps(specCore(), quiet, { picture: async () => { throw new Error("The page closed."); } });
  expect((await runSteps([step("bad", async () => { throw new Error("No button."); })], own)).steps[0]).toMatchObject({ error: "No button.", notes: { "not saved": "The page closed." } });
});

it("waits while the model gives a sign, and fails when nothing changes but the clock", async () => {
  let time = 0;
  const reads = (signs: () => number) => deps(specCore(), { ...quiet, read: async () => ({ ...(await quiet.read()), buttons: [{ index: 0, name: "Make the page plan", isOff: false }] }), press: async () => {} } as Screen, { signs, now: () => time, pause: async () => void (time += 1000), quietMs: 60_000 }).own;
  // The page offers no plan and no second try, so the wait for the plan goes on.
  const plan = [step("wait", async (context) => STEPS[2]!.run({ ...context, screen: { ...context.screen, read: async () => ({ ...(await context.screen.read()), buttons: time < 1 ? [{ index: 0, name: "Make the page plan", isOff: false }] : [{ index: 0, name: "Stop", isOff: false }] }), press: async () => void (time = 1) } }))];
  const silent = await runSteps(plan, reads(() => 0));
  expect(silent.steps[0]!.error).toMatch(/Nothing changed for 60 seconds/);
  expect(time).toBeLessThan(70_000);
  time = 0;
  await runSteps(plan, reads(() => Math.min(Math.floor(time / 30_000), 10)));
  expect(time).toBeGreaterThan(300_000);
});

it("refuses each request that the fake SchemeServe does not know, and each other place", async () => {
  const { answer, refused, posts } = specCore();
  const dev = "https://api.dev.schemeserve.com";
  expect((await answer({ method: "GET", url: `${dev}/insurers/` }))?.status).toBe(200);
  expect((await answer({ method: "GET", url: `${dev}/schemes/9` }))?.status).toBe(404);
  expect(refused).toEqual([]);
  for (const [method, url] of [["GET", `${dev}/cases/1`], ["POST", `${dev}/logs/sink`], ["PUT", `${dev}/schemes/1`], ["DELETE", `${dev}/schemes/1`], ["GET", "https://api.schemeserve.com/schemes/"], ["GET", "https://api.labs.schemeserve.com/schemes/"], ["GET", "https://example.com/"]] as const) {
    expect(await answer({ method, url, body: method === "POST" ? "{}" : undefined })).toBeUndefined();
    expect(refused.at(-1)).toBe(`${method} ${url}`);
  }
  expect(posts.filter(({ path }) => path !== "/logs/sink")).toEqual([]);
});

it("gives each kind of decision the choice of the policy", () => {
  const button = (name: string, index = 0, isOff = false) => ({ name, index, isOff });
  const one = (kind: "group" | "pair" | "item", names: string[], levelAt: number | null = null) => nextMove([{ kind, key: "k", text: "t", levelAt, buttons: names.map((name, index) => button(name, index)) }]);
  expect(one("group", ["Build all without the exception: rules", "Leave all out: rules"])?.press?.index).toBe(0);
  expect(one("group", ["Leave all out: rules that depend on the underwriter", "Build all: rules"])?.words).toMatch(/^Build all/);
  expect(one("group", ["Leave all out: rules"])?.words).toBe("Leave all out: rules");
  expect(one("group", ["Set the level of all"], 3)).toMatchObject({ levelAt: 3, press: { index: 0 } });
  expect(one("pair", ["Keep: A", "Keep: B", "Keep the two rules: A, and B"])?.press?.name).toBe("Keep: A");
  expect(one("item", ["Open details: A", "Leave out: A", "Continue without this rule: A"])?.words).toBe("Continue without this rule: A");
  expect(one("item", ["Leave out: A"], 2)).toMatchObject({ levelAt: 2 });
  expect(one("item", ["Open details: A"])).toBeUndefined();
});

