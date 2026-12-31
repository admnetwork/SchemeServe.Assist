// @vitest-environment jsdom
import { listCases } from "../../../test/find";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { rawRule } from "../../../test/chat-reads";
import { smallSet } from "../../../test/outcome-scheme";
import { page, q, setOf } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import type { QuestionSet } from "../../domain/question-set/types";
import { App } from "../App";

// The generator panel in the page (slice 13 Task 37). All names, values, and ids are made up.

const SCHEME_ID = 40001;
const NAME = "Synthetic homes";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME = { schemeId: SCHEME_ID, name: NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };

const SUM = rawRule(3, [{ type: "Formula", values: { FormulaOne: "[BuildingSum_Value] > 98765432" }, testValue: "true" }], [{ type: "Refer", values: { Reason: "Made-up reason" } }]);
const MATRIX = rawRule(8, [{ type: "Formula", values: { FormulaOne: "[BuildingSum_Cover] > 10" }, testValue: "true" }], [{ type: "Set Fee", values: { QuestionName: "BuildingSum" } }]);

function server({ set = smallSet(), rules = [SUM, MATRIX] as unknown[], over }: { set?: QuestionSet; rules?: unknown[]; over?: (path: string) => Response | undefined } = {}) {
  const handler: FetchHandler = (url) => {
    const { pathname, search } = new URL(url, "http://localhost");
    const own = over?.(pathname);
    if (own) return own;
    if (pathname === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname.startsWith("/questionsets/scheme/")) return json(200, { ...set, schemeId: SCHEME_ID });
    if (pathname.startsWith("/rules")) return json(200, rules);
    if (pathname === "/schemes/" && search !== "") return json(200, { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [SCHEME] });
    if (pathname.startsWith("/schemes/")) return json(200, SCHEME);
    return json(200, { totalItemCount: 0, items: [] });
  };
  return fakeFetch(handler);
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (label: string, value: string) => fireEvent.change(panel().getByLabelText(label), { target: { value } });

async function openScheme() {
  fireEvent.click(await screen.findByRole("button", { name: "Open or find" }));
  await findScheme();
}

async function findScheme() {
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${NAME}, id ${SCHEME_ID}` }));
}

async function openPanel(api = server()) {
  render(<App page={PAGE} fetch={api.fetch} />);
  await openScheme();
  await waitFor(() => expect(screen.getByRole("button", { name: "Make answer sets" })).toHaveProperty("disabled", false));
  press("Make answer sets");
  await panel().findByLabelText("Outcome");
  return api;
}

const sets = () => panel().getAllByRole("article", { name: /^Answer set \d+/ });
const done = () => waitFor(() => expect(panel().queryByRole("button", { name: "Stop" })).toBeNull(), { timeout: 15_000 });

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the generator panel", () => {
  it("makes ten answer sets that refer, and writes and stores nothing", { timeout: 30_000 }, async () => {
    const api = await openPanel();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const before = api.calls.length;
    choose("Outcome", "refer");
    choose("Count", "10");
    press("Make");
    await waitFor(() => expect(sets()).toHaveLength(10), { timeout: 15_000 });
    await done();
    expect(panel().getByText(/^10 answer sets: 10 reached the outcome/)).toBeTruthy();
    for (const set of sets()) {
      expect(within(set).getByText("Made up")).toBeTruthy();
      expect(within(set).getByText("Valid")).toBeTruthy();
      expect(within(set).getByText(/Rule 3/)).toBeTruthy();
    }
    expect(api.calls).toHaveLength(before);
    expect(api.calls.every(({ url, init }) => (init.method ?? "GET") === "GET" || url.startsWith("/apps/assist/"))).toBe(true);
    expect(JSON.stringify(setItem.mock.calls)).not.toMatch(/BuildingSum|98765/);
  });

  it("shows the answers, the rules that fire, and the rules that are not evaluated", async () => {
    await openPanel();
    choose("Outcome", "refer");
    press("Make");
    await done();
    const [set] = sets();
    const answers = within(set!).getByRole("table", { name: "Answers of answer set 1, made up" });
    expect(within(answers).getByText("BuildingSum")).toBeTruthy();
    expect(within(within(set!).getByRole("list", { name: "Rules that fire" })).getByText(/Rule 3/)).toBeTruthy();
    expect(within(within(set!).getByRole("region", { name: "Rules that Assist could not evaluate" })).getByText(/rule 8/i)).toBeTruthy();
  });

  it("reaches a clean set, and says why a search stopped", async () => {
    await openPanel(server({ rules: [rawRule(4, [{ type: "Always Run" }], [{ type: "Refer" }])] }));
    choose("Outcome", "clean");
    press("Make");
    await done();
    const [set] = sets();
    expect(within(set!).getByText("Outcome not reached")).toBeTruthy();
    expect(within(set!).getByText(/^Assist stopped/)).toBeTruthy();
    const stopped = within(set!).getByRole("region", { name: "What stopped it" });
    expect(within(stopped).getByText(/\(rule 4\)/)).toBeTruthy();
  });

  it("groups what stopped it by reason, folded, with a count and the reason of the scheme", async () => {
    const site = (ruleId: number) => rawRule(ruleId, [{ type: "Site Url", testValue: "made-up" }], [{ type: "Decline", values: { Reason: `Made-up reason ${ruleId}` } }]);
    await openPanel(server({ rules: [site(4), site(5)] }));
    choose("Outcome", "clean");
    press("Make");
    await done();
    const [set] = sets();
    expect(within(set!).getByText("Outcome not sure")).toBeTruthy();
    const stopped = within(set!).getByRole("region", { name: "What stopped it" });
    expect(within(stopped).getByText("Read these 2 rules yourself. Assist cannot tell if they fire with these answers.")).toBeTruthy();
    const groups = [...stopped.querySelectorAll("details")];
    expect(groups.map(({ open }) => open)).toEqual([false]);
    expect(groups[0]!.querySelector("summary")!.textContent).toBe("Assist cannot evaluate the condition type Site Url 2 rules");
    expect(within(stopped).getByText("Reason of the scheme: Made-up reason 5")).toBeTruthy();
    // The rules are not in a second list.
    expect(within(set!).queryByRole("region", { name: /could not evaluate/ })).toBeNull();
  });

  it("shows unknown apart from valid, with each reason one time", async () => {
    const [first] = smallSet().questionPages;
    const set = setOf([{ ...first!, questions: [...first!.questions, q("Roof", "FileLookup", { fileLookup: "71", defaultValue: "Slate" })] }]);
    await openPanel(server({ set, rules: [], over: (path) => (path === "/datalookups/71" ? json(500, {}) : undefined) }));
    expect(panel().getByText("Assist did not read data lookup 71.")).toBeTruthy();
    press("Make");
    await done();
    const [made] = sets();
    expect(within(made!).getByText("Unknown")).toBeTruthy();
    expect(within(made!).queryByText("Valid")).toBeNull();
    expect(within(made!).queryByText("Not valid")).toBeNull();
    expect(within(within(made!).getByRole("list", { name: "Reasons" })).getAllByText("Roof")).toHaveLength(1);
  });

  it("does not show a password, and says that it is made up", async () => {
    const set = setOf([page("Page1", [q("Contact", "Client.EmailAndPassword", { required: true })])]);
    await openPanel(server({ set, rules: [] }));
    press("Make");
    await done();
    const rows = within(within(sets()[0]!).getByRole("table")).getAllByRole("row").map((row) => row.textContent);
    expect(rows).toContain("Contact_PasswordMade up, hidden");
    expect(rows).toContain("Contact_ConfirmPasswordMade up, hidden");
    expect(rows.find((row) => row!.startsWith("Contact_Email"))).toMatch(/@example\.com$/);
  });

  it("shows the note on a fixed phone number that can be real", async () => {
    const set = setOf([page("Page1", [q("Start_Date", "InceptionDate", { defaultValue: "Today" }), q("ContactPhone", "Text", { required: true, text: "Phone number" })])]);
    await openPanel(server({ set, rules: [] }));
    choose("Answers to keep", "ContactPhone = 01632 960123");
    press("Make");
    await done();
    expect(within(sets()[0]!).queryByText(/can belong to a real person/)).toBeNull();
    choose("Answers to keep", "ContactPhone = 01539 432101");
    press("Make");
    leaveWork();
    await done();
    expect(within(sets()[0]!).getByText(/can belong to a real person/)).toBeTruthy();
    choose("Answers to keep", "ContactPhone 01539");
    press("Make");
    expect(panel().getByRole("alert").textContent).toContain('Write each answer as "Name = value"');
  });

  it("asks for an Agent value, and makes the sets again with it", async () => {
    await openPanel(server({ rules: [rawRule(12, [{ type: "Formula", values: { FormulaOne: '[Agent.Branch] = "North"' }, testValue: "true" }], [{ type: "Refer" }])] }));
    press("Make");
    await done();
    expect(within(sets()[0]!).getByText("The rules need a value")).toBeTruthy();
    choose("Value of Agent.Branch", "South");
    press("Make");
    leaveWork();
    await done();
    expect(within(sets()[0]!).getByText("Outcome reached")).toBeTruthy();
    // The value comes back with the panel.
    press("Open or find");
    press("Make answer sets");
    expect(((await panel().findByLabelText("Value of Agent.Branch")) as HTMLInputElement).value).toBe("South");
  });

  // Slice 19 Task 24.
  it("asks before a new Make and before Read again drop the sets", async () => {
    await openPanel();
    press("Make");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await done();
    for (const name of ["Make", "Read again"]) {
      press(name);
      expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toBe("You have 1 answer set. Replace it?");
      press("Stay here");
      expect(sets()).toHaveLength(1);
    }
    choose("Count", "2");
    choose("Answers to keep", "ContactPhone 01539");
    press("Make");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    choose("Answers to keep", "");
    press("Make");
    leaveWork();
    await done();
    expect(sets()).toHaveLength(2);
    press("Make");
    expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toBe("You have 2 answer sets. Replace them?");
    press("Yes, replace them");
    await done();
  });

  it("asks before a leave for a typed answer, and not for a changed choice", async () => {
    await openPanel();
    choose("Count", "2");
    listCases();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    press("Make answer sets");
    await panel().findByLabelText("Outcome");
    choose("Answers to keep", "ContactPhone = 01632 960123");
    listCases();
    expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toBe("You have typed answers that you did not use. Leave them?");
    press("Stay here");
  });

  it("lets the person name a rule, and stop the work", async () => {
    await openPanel();
    choose("Outcome", "rule");
    press("Make");
    expect(panel().getByRole("alert").textContent).toContain("Choose the rule");
    choose("Rule", "3");
    choose("Count", "10");
    press("Make");
    expect(panel().getByText(/making answer set 1 of 10/)).toBeTruthy();
    press("Stop");
    await done();
    expect(panel().getByText(/You stopped the work/)).toBeTruthy();
  });

  it("drops the sets when a scheme opens again", async () => {
    await openPanel();
    press("Make");
    await done();
    expect(sets()).toHaveLength(1);
    const reopen = async () => {
      await waitFor(() => expect(screen.getByRole("button", { name: "Make answer sets" })).toHaveProperty("disabled", false));
      press("Make answer sets");
      await panel().findByLabelText("Outcome");
    };
    // The find panel takes the column. The sets are there when the panel comes back with the same open scheme.
    listCases();
    expect(panel().queryAllByRole("article", { name: /^Answer set/ })).toHaveLength(0);
    await reopen();
    expect(sets()).toHaveLength(1);
    press("Open or find");
    await findScheme();
    leaveWork();
    await reopen();
    expect(panel().queryAllByRole("article", { name: /^Answer set \d+/ })).toHaveLength(0);
  });

  it("shows a failed read, and reads again", async () => {
    let fails = false;
    const api = server({ over: (path) => (fails && path.startsWith("/rules") ? json(500, {}) : undefined) });
    fails = true;
    render(<App page={PAGE} fetch={api.fetch} />);
    await openScheme();
    await waitFor(() => expect(screen.getByRole("button", { name: "Make answer sets" })).toHaveProperty("disabled", false));
    press("Make answer sets");
    expect((await panel().findByRole("alert")).textContent).toContain("Assist could not read the rules");
    fails = false;
    await act(async () => press("Read again"));
    expect(await panel().findByLabelText("Outcome")).toBeTruthy();
  });
});

it("has no box for instructions, because nothing reads them yet (Task 38)", async () => {
  await openPanel();
  expect(panel().queryByLabelText("Instructions")).toBeNull();
});
