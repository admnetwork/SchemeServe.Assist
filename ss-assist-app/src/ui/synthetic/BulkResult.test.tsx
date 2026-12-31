// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { rawRule } from "../../../test/chat-reads";
import { smallSet } from "../../../test/outcome-scheme";
import { writeReach } from "../../../test/write-reach";
import { SEARCH_SIZE } from "../../client/schemes";
import { CHAT_TOOLS } from "../../domain/chat/registry";
import { App } from "../App";

// The bulk check in the page (slice 13 Task 40). All names, values, and ids are made up.
vi.setConfig({ testTimeout: 20_000 });

const SCHEME_ID = 40001;
const NAME = "Synthetic homes";
const SCHEME = { schemeId: SCHEME_ID, name: NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FAILED = { status: "Invalid", pages: {}, questions: { BuildingSum: { isVisible: true, isValid: false, validationError: "Made-up limit for BuildingSum" } } };

function server(validate: (n: number) => Response | Promise<Response>, questionSetId = 2001) {
  let started = 0;
  let checked = 0;
  return fakeFetch((url) => {
    const { pathname, search } = new URL(url, "http://localhost");
    if (pathname === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname.endsWith(":initialise")) return json(200, { requestId: idOf(++started), schemeId: SCHEME_ID, questionSetId, quoteType: "First Premium", quoteStage: "Quote", answers: [] });
    if (pathname.endsWith(":validate-all")) return validate(++checked);
    if (pathname.startsWith("/questionsets/scheme/")) return json(200, { ...smallSet(), schemeId: SCHEME_ID, questionSetId });
    if (pathname.startsWith("/rules")) return json(200, [rawRule(3, [{ type: "Always Run" }], [{ type: "Refer" }])]);
    if (pathname === "/schemes/" && search !== "") return json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [SCHEME] });
    if (pathname.startsWith("/schemes/")) return json(200, SCHEME);
    return json(200, { totalItemCount: 0, items: [] });
  });
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string | RegExp) => fireEvent.click(button(name));
const choose = (label: string, value: string) => fireEvent.change(panel().getByLabelText(label), { target: { value } });
const posts = (api: ReturnType<typeof server>) => api.calls.filter(({ url, init }) => init.method === "POST" && !url.startsWith("/apps/"));

async function makeSets(api: ReturnType<typeof server>, count: number) {
  render(<App page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} fetch={api.fetch} />);
  fireEvent.click(await screen.findByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: `Open ${NAME}, id ${SCHEME_ID}` }));
  await waitFor(() => expect(button("Make answer sets").disabled).toBe(false));
  press("Make answer sets");
  await panel().findByLabelText("Outcome");
  choose("Outcome", "refer");
  choose("Count", String(count));
  press("Make");
  await waitFor(() => expect(panel().getAllByRole("article", { name: /^Answer set \d+/ })).toHaveLength(count), { timeout: 15_000 });
  await panel().findByRole("region", { name: "Check with SchemeServe" });
}
const region = () => within(panel().getByRole("region", { name: "Check with SchemeServe" }));

const status = () => region().getByRole("status").textContent;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the press", () => {
  it("says the copy, the environment, and the count, and sends nothing before the press", async () => {
    const api = server(() => json(200, { status: "Valid", questions: {}, pages: {} }));
    await makeSets(api, 3);
    expect(region().getByText(/It keeps a copy of each check/).textContent).toMatch(/3 answer sets.*dev/);
    expect(region().getByText(/This includes the answers that you typed\. Do not use real data\./)).toBeTruthy();
    expect(posts(api)).toHaveLength(0);
    press("Check 3 sets");
    expect(await region().findByText("3 of 3 valid.")).toBeTruthy();
    expect(region().getByText(/agree on each of the 3 sets/)).toBeTruthy();
    expect(posts(api).every(({ url }) => url.endsWith(":validate-all"))).toBe(true);
    expect(posts(api)).toHaveLength(3);
  });

  it("is not there for a saved version that is not published, and names the version that SchemeServe checks", async () => {
    const api = server(() => json(500, {}), 0);
    await makeSets(api, 1);
    expect(region().getByText(/checks the published version of a question set only/).textContent).toContain("Open the published version");
    expect(region().queryByRole("button")).toBeNull();
    expect(region().queryByRole("table")).toBeNull();
    expect(posts(api)).toHaveLength(0);
  });
});

describe("the result", () => {
  it("shows the disagreements, the failures by question, and the sets that were not checked", async () => {
    const api = server((n) => (n === 1 ? json(200, { status: "Valid", questions: {}, pages: {} }) : n === 4 ? json(500, {}) : json(200, FAILED)));
    await makeSets(api, 4);
    press("Check 4 sets");
    expect(await region().findByText("1 of 3 valid, 1 not checked.")).toBeTruthy();
    const differ = within(region().getByRole("list", { name: "Assist and SchemeServe disagree" }));
    expect(differ.getByText(/Answer set 2: Assist says Valid\. SchemeServe says Not valid\./)).toBeTruthy();
    expect(differ.getByText(/Answer set 3:/)).toBeTruthy();
    const failures = within(region().getByRole("table", { name: "Failures by question" }));
    const row = within(failures.getAllByRole("row")[1]!);
    expect(row.getByText("BuildingSum")).toBeTruthy();
    expect(row.getByText("Made-up limit")).toBeTruthy();
    expect(row.getByText("2 sets: 2, 3")).toBeTruthy();
    expect(within(region().getByRole("list", { name: "Not checked" })).getByText(/Answer set 4: .*status 500/)).toBeTruthy();
  });
});

describe("the page during a run", () => {
  it("holds the other work until the current set ends, and the result goes with new sets", async () => {
    const held = deferred<Response>();
    const api = server(() => held.promise);
    await makeSets(api, 2);
    press("Check 2 sets");
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(status()).toMatch(/checking answer set 1 of 2/);
    // Another scheme, another version, another panel, and new sets wait, as during a Confirm.
    expect(button("Make").disabled).toBe(true);
    expect(document.getElementById(button("Make").getAttribute("aria-describedby")!)!.textContent).toBe("Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.");
    expect(panel().queryByRole("button", { name: "Read again" })).toBeNull();
    for (const name of ["Open or find", "Saved", "Published", "Start", "Export"]) expect(button(name).disabled, name).toBe(true);
    expect(button("Published").title).toMatch(/until the check ends/);
    press("Published");
    press("Stop the check");
    expect(status()).toMatch(/stops after this set/);
    await act(async () => held.resolve(json(200, { status: "Valid", questions: {}, pages: {} })));
    await waitFor(() => expect(status()).toBe("1 of 1 valid, 1 not checked. You stopped the check."));
    expect(button("Make").disabled).toBe(false);
    expect(button("Make").getAttribute("aria-describedby")).toBeNull();
    for (const name of ["Open or find", "Saved", "Published"]) expect(button(name).disabled, name).toBe(false);
    expect(posts(api)).toHaveLength(1);
    // The result stays with its sets, and goes when the person makes new sets.
    choose("Count", "1");
    press("Make");
    leaveWork();
    await waitFor(() => expect(button("Check 1 set")).toBeTruthy(), { timeout: 15_000 });
    expect(region().queryByText(/1 of 1 valid/)).toBeNull();
  });
});

describe("the focus and the screen reader", () => {
  const valid = () => json(200, { status: "Valid", questions: {}, pages: {} });

  it("keeps the focus on the press, and says the progress and the end in one live line", async () => {
    const held = deferred<Response>();
    await makeSets(server(() => held.promise), 1);
    const line = region().getByRole("status");
    button("Check 1 set").focus();
    press("Check 1 set");
    expect(document.activeElement).toBe(button("Check 1 set"));
    expect(line.textContent).toMatch(/checking answer set 1 of 1/);
    // A second press during the run does nothing.
    expect(button("Check 1 set").getAttribute("aria-disabled")).toBe("true");
    press("Check 1 set");
    await act(async () => held.resolve(valid()));
    await waitFor(() => expect(line.textContent).toBe("1 of 1 valid."));
    expect(document.activeElement).toBe(button("Check 1 set"));
    expect(region().getByRole("status")).toBe(line);
  });

  it("moves the focus to the result when the stop button goes", async () => {
    const held = deferred<Response>();
    await makeSets(server(() => held.promise), 2);
    press("Check 2 sets");
    button("Stop the check").focus();
    press("Stop the check");
    expect(document.activeElement).toBe(button("Stop the check"));
    await act(async () => held.resolve(valid()));
    await waitFor(() => expect(region().queryByRole("button", { name: "Stop the check" })).toBeNull());
    expect(document.activeElement).toBe(region().getByRole("status"));
  });
});

describe("the chat", () => {
  const texts = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });
  // Vite gives a path from this file: "./x", "../x", or "../../x". The keys here start at src.
  const files = Object.fromEntries(Object.entries(texts).map(([path, text]) => [path.startsWith("../../") ? path.slice(6) : path.startsWith("../") ? `ui/${path.slice(3)}` : `ui/synthetic/${path.slice(2)}`, text]));

  it("has no tool that reaches the check", () => {
    expect(files["ui/synthetic/useBulkCheck.ts"]).toContain("validateAll");
    expect(writeReach(files, ["domain/chat/registry.ts", "ui/chat/chat-ports.ts", "ui/chat/tool-handlers.ts"])).toEqual([]);
    for (const [path, text] of Object.entries(files)) if (/^(domain|ui)\/chat\//.test(path) && !path.includes(".test.")) expect(text, path).not.toMatch(/useBulkCheck|bulk-check|BulkResult|bulkCheck/);
    for (const tool of CHAT_TOOLS) expect(JSON.stringify([tool.name, tool.schema]), tool.name).not.toMatch(/validate|bulk/i);
  });
});
