// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { PLAN, REPLIES, SPEC, planReply, questionsReply, sectionReply, type ActBody } from "../../../test/spec-build";
import { addDoneBatch, addEntry, emptyImportMap, saveImportMap, withTotal, type ImportMap } from "../../domain/bundle/import-map";
import { mappingKey } from "../../domain/bundle/mapping";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { App } from "../App";
import { MAP_FILE_TEXT } from "../../jobs/import/useImportRun";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The controls that close the build view (slice 11 Task 22, review S1 and S2). None of them drops a build of several
// minutes with no word to the person. Synthetic values only.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  importHold.wait = undefined;
  localStorage.clear();
  sessionStorage.clear();
});

const PROPERTY_OWNERS = new Uint8Array(readFileSync(resolve("test/fixtures/acturis/Property Owners.xlsx")));
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const CONTROL_NAMES = ["Start", "Open or find", "History, 1 proposal"];
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
// The workspace learns the state of the build in an effect. So a control can come on after the view shows the end of a run.
const pressWhenOn = async (name: string) => {
  await waitFor(() => expect(button(name).disabled).toBe(false));
  press(name);
};
const asked = () => screen.queryByRole("alertdialog", { name: /^You have (an import .+ and )?a build with \d+ sections?\. Leave (it|them)\?$/ });
const isBuildThere = () => panel().queryByRole("button", { name: /^Client Details / }) !== null;

// Holds each request of an import run while it has a value.
const importHold: { wait?: Promise<Response> } = {};

type Hold = { plan?: Promise<Response>; section?: Promise<Response>; rules?: Promise<Response> };

function send(text: string) {
  const message = screen.getByLabelText("Message to Assist");
  fireEvent.change(message, { target: { value: text } });
  fireEvent.keyDown(message, { key: "Enter" });
}

// A scheme whose open gives a proposal in History.
const SCHEME_ROUTES: Record<string, () => Response> = {
  "/schemes/": () => json(200, { skip: 0, size: 100, totalItemCount: 1, items: [{ schemeId: 71616, masterAccountId: 7, name: "Hello" }] }),
  "/schemes/71616": () => json(200, { schemeId: 71616, masterAccountId: 7, name: "Hello" }),
  "/questionsets/scheme/71616/saved": () => json(200, JSON.parse(validRaw)),
};

async function openBuild({ hold = {}, first, accessGroup = "Administrators" }: { hold?: Hold; first?: boolean; accessGroup?: string } = {}) {
  const api = fakeFetch((url, init) => {
    if (importHold.wait !== undefined) return importHold.wait.then((reply) => reply.clone());
    const { pathname } = new URL(url, "https://assist.test");
    if (pathname === "/insurers/" || pathname === "/datalookups/") return json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] });
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup, userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (first && SCHEME_ROUTES[pathname]) return SCHEME_ROUTES[pathname]();
    if (!url.endsWith("/api/act")) return json(404, { error: "not_found" });
    const body = JSON.parse(String(init.body)) as ActBody;
    if (body.task === "build-plan") return hold.plan ?? planReply(PLAN);
    if (body.task === "build-page") return hold.section ?? sectionReply(REPLIES[body.section.title]);
    if (hold.rules !== undefined) {
      if (body.task === "build-rules") return hold.rules;
      if (body.task === "build-correct") return sectionReply({ questions: [], remove: [], operations: [], conditions: [], reasons: [] });
      if (body.task === "build-checklist") return questionsReply([]);
      if (body.task === "build-suggest") return sectionReply({ suggestions: [], notes: [] });
    }
    return json(400, { error: "bad_request" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ AccessGroup: accessGroup })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  if (first) {
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Hello, id 71616" }));
    await screen.findByRole("button", { name: "History, 1 proposal" });
    await pressWhenOn("Start");
  }
  fireEvent.click(await screen.findByRole("button", { name: /^Build from a source/ }));
  await panel().findByRole("heading", { name: BUILD_TEXT.title });
  return api;
}

async function toPlan(options?: Parameters<typeof openBuild>[0]) {
  const api = await openBuild(options);
  fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([SPEC], "synth.txt")] } });
  fireEvent.click(await panel().findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  return api;
}

async function toBuild(options?: Parameters<typeof openBuild>[0]) {
  const api = await toPlan(options);
  fireEvent.click(await panel().findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  importWithNoRules();
  return api;
}

const finished = () => waitFor(() => expect(panel().getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));

async function toImport(name: string) {
  fireEvent.click(panel().getByRole("button", { name: STEP_TEXT.import }));
  await panel().findByRole("heading", { name: `Bundle of ${name}` }, { timeout: 10000 });
}

describe("a typed message in the import view of a build", () => {
  it("does not close a specification build", async () => {
    const api = await toBuild();
    await finished();
    await toImport("synth");
    const calls = api.calls.length;
    send("yes");
    expect(await screen.findByText(/^A typed message does not confirm/)).toBeTruthy();
    expect(api.calls).toHaveLength(calls);
    fireEvent.click(panel().getByRole("button", { name: BUILD_TEXT.back }));
    expect(isBuildThere()).toBe(true);
  }, 30000);

  it("does not close an Acturis build", async () => {
    const api = await openBuild();
    fireEvent.change(panel().getByLabelText("Source workbook"), { target: { files: [new File([PROPERTY_OWNERS], "Property Owners.xlsx")] } });
    await panel().findByRole("heading", { name: STEP_TEXT.title }, { timeout: 15000 });
    await toImport("Property Owners");
    const calls = api.calls.length;
    send("change the name");
    expect(await screen.findByText(/^A typed message does not confirm/)).toBeTruthy();
    expect(api.calls).toHaveLength(calls);
    fireEvent.click(panel().getByRole("button", { name: BUILD_TEXT.back }));
    expect(panel().getByRole("heading", { name: STEP_TEXT.title })).toBeTruthy();
  }, 30000);
});

describe("the controls that close the build view", () => {
  it.each(["plan", "section"] as const)("are off during the %s call, and come back after it", async (step) => {
    const wait = deferred<Response>();
    const options = { hold: { [step]: wait.promise }, first: true };
    await (step === "plan" ? toPlan(options) : toBuild(options));
    await waitFor(() => expect(CONTROL_NAMES.map((name) => button(name).disabled)).toEqual([true, true, true]));
    expect(button("Open or find").title).toMatch(/busy/);
    await act(async () => wait.resolve(step === "plan" ? planReply(PLAN) : sectionReply({ operations: [], notBuilt: "None." })));
    // The top bar gets its state in an effect, so each control can come back in its own render.
    await waitFor(() => expect(CONTROL_NAMES.map((name) => button(name).disabled)).toEqual([false, false, false]));
  });

  // The review: the question must not close the import panel while the import writes.
  it.each(["Start"])("%s: a run of the import closes the question, and the control stays off until the run ends", async (name) => {
    await toBuild();
    await finished();
    await toImport("synth");
    fireEvent.click(panel().getByRole("button", { name: "Map to dev" }));
    await panel().findByRole("heading", { name: /^Mapping review/ }, { timeout: 10000 });
    fireEvent.change(panel().getByLabelText("Category id on dev"), { target: { value: "4" } });
    fireEvent.click(panel().getByRole("button", { name: "Build the proposal" }));
    press(name);
    expect(asked()).toBeTruthy();
    const wait = deferred<Response>();
    importHold.wait = wait.promise;
    const [confirm] = panel().getAllByRole<HTMLButtonElement>("button", { name: /^Confirm/ });
    expect(confirm!.disabled).toBe(false);
    fireEvent.click(confirm!);
    await waitFor(() => expect(asked()).toBeNull());
    expect(button(name).disabled).toBe(true);
    fireEvent.click(button(name));
    expect(asked()).toBeNull();
    expect(panel().getByRole("heading", { name: "Bundle of synth" })).toBeTruthy();
    // Each held request gets a failure. The import did not finish, so the control asks again.
    await act(async () => wait.resolve(json(400, { error: "failed" })));
    await waitFor(() => expect(button(name).disabled).toBe(false), { timeout: 10000 });
    press(name);
    expect(asked()).toBeTruthy();
  }, 30000);

  const CONTROLS: [string, () => void, () => Promise<unknown>][] = [
    ["Start", () => press("Start"), () => screen.findByRole("heading", { name: "What must happen?" })],
    [
      "a pick in History",
      () => {
        press("History, 1 proposal");
        press(/^Proposal 1/);
      },
      () => panel().findByRole("heading", { name: /Hello/ }),
    ],
  ];

  it.each(CONTROLS)("%s asks before it drops a build with results", async (_name, use, shown) => {
    await toBuild({ first: true });
    await finished();
    await waitFor(() => expect(CONTROL_NAMES.map((name) => button(name).disabled)).toEqual([false, false, false]));
    use();
    const group = within(asked()!);
    expect(isBuildThere()).toBe(true);
    expect(document.activeElement).toBe(group.getByRole("button", { name: "Stay here" }));
    fireEvent.click(group.getByRole("button", { name: "Stay here" }));
    expect(asked()).toBeNull();
    expect(isBuildThere()).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    use();
    fireEvent.click(within(asked()!).getByRole("button", { name: "Yes, leave it" }));
    expect(await shown()).toBeTruthy();
    expect(asked()).toBeNull();
    expect(isBuildThere()).toBe(false);
  });

  // Slice 19 Task 30: the search opens over the build, so only a pick asks.
  it("Open or find keeps a build with results, and asks before a pick drops it", async () => {
    await toBuild({ first: true });
    await finished();
    await pressWhenOn("Open or find");
    expect(asked()).toBeNull();
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    press("Find");
    fireEvent.click(await screen.findByRole("button", { name: "Open Hello, id 71616" }));
    expect(asked()).toBeTruthy();
    expect(isBuildThere()).toBe(true);
    press("Yes, leave it");
    await waitFor(() => expect(isBuildThere()).toBe(false));
  });

  // Slice 14 Task 16: the Usage entry of an AdmSuperUser follows the same guard.
  it("Usage is off during a call of the build, then asks before it drops a build with results", async () => {
    const wait = deferred<Response>();
    await toBuild({ hold: { section: wait.promise }, accessGroup: "AdmSuperUsers" });
    await waitFor(() => expect(button("Usage").disabled).toBe(true));
    await act(async () => wait.resolve(sectionReply({ operations: [], notBuilt: "None." })));
    await finished();
    await waitFor(() => expect(button("Usage").disabled).toBe(false));
    button("Usage").focus();
    press("Usage");
    fireEvent.click(within(asked()!).getByRole("button", { name: "Stay here" }));
    expect(isBuildThere()).toBe(true);
    expect(document.activeElement).toBe(button("Usage"));
    press("Usage");
    fireEvent.click(within(asked()!).getByRole("button", { name: "Yes, leave it" }));
    const heading = await panel().findByRole("heading", { level: 1, name: "Usage" });
    expect(document.activeElement).toBe(heading);
    expect(isBuildThere()).toBe(false);
  });

  it("asks before a control drops a page plan with no build", async () => {
    await toPlan({ first: true });
    await panel().findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    await waitFor(() => expect(button("Start").disabled).toBe(false));
    press("Start");
    const box = screen.getByRole("alertdialog", { name: "You have a page plan that you did not build. Leave it?" });
    fireEvent.click(within(box).getByRole("button", { name: "Stay here" }));
    expect(panel().getByRole("button", { name: SPEC_PLAN_TEXT.confirm })).toBeTruthy();
  });

  // Slice 18 Task 8b: the reading of the rules holds no control, and the question protects it, as for the calls that suggest questions.
  it("stay on while Assist reads the rules, and ask before the reading goes", async () => {
    const wait = deferred<Response>();
    await toBuild({ hold: { rules: wait.promise }, first: true, accessGroup: "AdmSuperUsers" });
    await finished();
    await waitFor(() => expect(panel().getByRole<HTMLButtonElement>("button", { name: RULES_TEXT.start }).disabled).toBe(false));
    fireEvent.click(panel().getByRole("button", { name: RULES_TEXT.start }));
    await panel().findByRole("button", { name: RULES_TEXT.stop });
    expect([...CONTROL_NAMES, "Usage"].map((name) => button(name).disabled)).toEqual([false, false, false, false]);
    press("Start");
    const box = screen.getByRole("alertdialog");
    expect(box.textContent).toMatch(/^You have a build with \d+ sections and rules that Assist reads now\. Leave them\?/);
    fireEvent.click(within(box).getByRole("button", { name: "Stay here" }));
    expect(isBuildThere()).toBe(true);
    press("Usage");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, leave them" }));
    await panel().findByRole("heading", { level: 1, name: "Usage" });
    expect(isBuildThere()).toBe(false);
  });

  it.each(["in browser storage", "in memory only, because browser storage refuses it"])("ask in the import view too, until its import map %s has each batch done", async (place) => {
    await toBuild();
    await finished();
    await toImport("synth");
    if (place !== "in browser storage") vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    const id = panel().getByText("Bundle id").nextElementSibling?.textContent ?? "";
    const entry = { key: mappingKey("scheme", id), idKind: "scheme", sourceId: id, name: "synth", targetId: 77, how: "created" } as const;
    const load = async (map: ImportMap) => {
      if (place === "in browser storage") return void saveImportMap(localStorage, map);
      fireEvent.change(panel().getByLabelText("Import map file"), { target: { files: [new File([JSON.stringify(map)], "import-map.json")] } });
      await waitFor(() => expect(panel().getByText(MAP_FILE_TEXT.notSaved)).toBeTruthy());
      // The note is the same for each load, so wait for the end of this one.
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    };
    const started = addEntry(emptyImportMap(id, "dev"), entry);
    const one = addDoneBatch(withTotal(started, 2), { file: "a.json", sha256: "a".repeat(64) });
    for (const map of [started, withTotal(started, 2), one]) {
      await load(map);
      await pressWhenOn("Start");
      expect(asked()).toBeTruthy();
      press("Stay here");
    }
    await load(addDoneBatch(one, { file: "b.json", sha256: "b".repeat(64) }));
    press("Start");
    expect(asked()).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  }, 30000);

  it("do not ask after a download of the same build, before a plan, or for an Acturis build with no change", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await toBuild();
    await finished();
    fireEvent.click(panel().getByRole("button", { name: STEP_TEXT.download }));
    await panel().findByText(STEP_TEXT.downloaded("assist-build-synth.zip"), {}, { timeout: 10000 });
    await pressWhenOn("Start");
    expect(asked()).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /^Build from a source/ }));
    await pressWhenOn("Start");
    expect(asked()).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /^Build from a source/ }));
    fireEvent.change(panel().getByLabelText("Source workbook"), { target: { files: [new File([PROPERTY_OWNERS], "Property Owners.xlsx")] } });
    await panel().findByRole("heading", { name: STEP_TEXT.title }, { timeout: 15000 });
    await pressWhenOn("Start");
    expect(asked()).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  }, 30000);
});

// Slice 19 Task 24: a new file in the panel replaces the build.
describe("a second source file", () => {
  const question = (name: string) => screen.queryByRole("alertdialog", { name });
  const second = () => fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([SPEC], "other.txt")] } });

  it("asks before it replaces a finished build, and keeps the build when the person stays", async () => {
    await toBuild();
    await finished();
    second();
    expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toBe("You have a build with 3 sections. Replace it?");
    press("Stay here");
    await act(async () => {});
    expect(isBuildThere()).toBe(true);
    second();
    press("Yes, replace it");
    await waitFor(() => expect(isBuildThere()).toBe(false));
    expect(await panel().findByRole("button", { name: SPEC_PLAN_TEXT.make })).toBeTruthy();
  });

  it("asks while a step of the build runs, and not for a file with no build", async () => {
    const wait = deferred<Response>();
    await openBuild({ hold: { plan: wait.promise } });
    second();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    second();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(await panel().findByRole("button", { name: SPEC_PLAN_TEXT.make }));
    second();
    expect(question("You have a build that runs now. Replace it?")).toBeTruthy();
    await act(async () => wait.resolve(planReply(PLAN)));
    // The question was about the run, so the end of the run closes it.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await panel().findByRole("button", { name: SPEC_PLAN_TEXT.confirm })).toBeTruthy();
  });
});
