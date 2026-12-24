// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { PLAN, REPLIES, SPEC, planReply, sectionReply, type ActBody } from "../../../test/spec-build";
import { addEntry, emptyImportMap, saveImportMap } from "../../domain/bundle/import-map";
import { mappingKey } from "../../domain/bundle/mapping";
import type { Source } from "../../domain/proposal";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { LEAVE_TEXT } from "./LeaveBuild";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The controls that close the build view (slice 11 Task 22, review S1 and S2). None of them drops a build of several
// minutes with no word to the person. Synthetic values only.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const PROPERTY_OWNERS = new Uint8Array(readFileSync(resolve("test/fixtures/acturis/Property Owners.xlsx")));
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const asked = () => screen.queryByRole("group", { name: LEAVE_TEXT.ask });
const isBuildThere = () => panel().queryByRole("listitem", { name: "1. Proposer" }) !== null;

type Hold = { plan?: Promise<Response>; section?: Promise<Response> };

function send(text: string) {
  const message = screen.getByLabelText("Message to Assist");
  fireEvent.change(message, { target: { value: text } });
  fireEvent.keyDown(message, { key: "Enter" });
}

// The reply of the echo task, for a proposal in History.
function echo({ message, sources }: { message: string; sources: Omit<Source, "id">[] }): Response {
  return json(200, {
    id: `p-${message}`,
    title: message,
    environment: "dev",
    accountId: "7",
    context: { sources: sources.map((source, index) => ({ id: `source-${index + 1}`, ...source })), notRead: [] },
    action: { method: { kind: "model", model: "synth-model", task: "echo", durationMs: 1 }, coverage: [], evidence: [{ kind: "model-reply", quote: `Echo: ${message}` }], questions: [], issues: [] },
    change: { steps: [] },
    result: null,
  });
}

async function openBuild({ hold = {}, first }: { hold?: Hold; first?: string } = {}) {
  const api = fakeFetch((url, init) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (!url.endsWith("/api/act")) return json(404, { error: "not_found" });
    const body = JSON.parse(String(init.body)) as ActBody & { message: string; sources: Omit<Source, "id">[] };
    if (body.task === "build-plan") return hold.plan ?? planReply(PLAN);
    if (body.task === "build-page") return hold.section ?? sectionReply(REPLIES[body.section.title]);
    return echo(body);
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  if (first !== undefined) {
    send(first);
    await screen.findByRole("button", { name: "History, 1 proposal" });
    press("Start");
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
  return api;
}

const finished = () => waitFor(() => expect(panel().getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));

async function toImport(name: string) {
  fireEvent.click(panel().getByRole("button", { name: STEP_TEXT.import }));
  await panel().findByRole("heading", { name: `Bundle of ${name}` });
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
  });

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
    const options = { hold: { [step]: wait.promise }, first: "Hello" };
    await (step === "plan" ? toPlan(options) : toBuild(options));
    await waitFor(() => expect(button("Start").disabled).toBe(true));
    expect(button("Open or find").disabled).toBe(true);
    expect(button("Open or find").title).toMatch(/busy/);
    expect(button("History, 1 proposal").disabled).toBe(true);
    await act(async () => wait.resolve(step === "plan" ? planReply(PLAN) : sectionReply({ operations: [], notBuilt: "None." })));
    await waitFor(() => expect(button("Start").disabled).toBe(false));
    expect(button("Open or find").disabled).toBe(false);
    expect(button("History, 1 proposal").disabled).toBe(false);
  });

  const CONTROLS: [string, () => void, () => Promise<unknown>][] = [
    ["Start", () => press("Start"), () => screen.findByRole("heading", { name: "What must happen?" })],
    ["Open or find", () => press("Open or find"), () => screen.findByLabelText("Scheme name or id")],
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
    await toBuild({ first: "Hello" });
    await finished();
    use();
    const group = within(asked()!);
    expect(isBuildThere()).toBe(true);
    expect(document.activeElement).toBe(group.getByRole("button", { name: LEAVE_TEXT.cancel }));
    fireEvent.click(group.getByRole("button", { name: LEAVE_TEXT.cancel }));
    expect(asked()).toBeNull();
    expect(isBuildThere()).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    use();
    fireEvent.click(within(asked()!).getByRole("button", { name: LEAVE_TEXT.confirm }));
    expect(await shown()).toBeTruthy();
    expect(asked()).toBeNull();
    expect(isBuildThere()).toBe(false);
  });

  it("ask in the import view too, until the import made the whole scheme", async () => {
    await toBuild();
    await finished();
    await toImport("synth");
    press("Start");
    expect(asked()).toBeTruthy();
    press(LEAVE_TEXT.cancel);
    const id = panel().getByText("Bundle id").nextElementSibling?.textContent ?? "";
    const entry = { key: mappingKey("scheme", id), idKind: "scheme", sourceId: id, name: "synth", targetId: 77, how: "created" } as const;
    saveImportMap(localStorage, { ...addEntry(emptyImportMap(id, "dev"), entry), total: 2 });
    press("Start");
    expect(asked()).toBeTruthy();
    press(LEAVE_TEXT.cancel);
    saveImportMap(localStorage, addEntry(emptyImportMap(id, "dev"), entry));
    press("Start");
    expect(asked()).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  });

  it("do not ask after a download of the same build, before a plan, or for an Acturis build", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await toBuild();
    await finished();
    fireEvent.click(panel().getByRole("button", { name: STEP_TEXT.download }));
    await panel().findByText(STEP_TEXT.downloaded("assist-build-synth.zip"));
    press("Start");
    expect(asked()).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /^Build from a source/ }));
    press("Start");
    expect(asked()).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /^Build from a source/ }));
    fireEvent.change(panel().getByLabelText("Source workbook"), { target: { files: [new File([PROPERTY_OWNERS], "Property Owners.xlsx")] } });
    await panel().findByRole("heading", { name: STEP_TEXT.title }, { timeout: 15000 });
    press("Start");
    expect(asked()).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  }, 30000);
});
