// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../test/leave-work";
import { openAct } from "../../test/act-stream";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { FakeAi, choicesReply } from "../../test/fake-ai";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { secret } from "../../test/jwt";
import { SEARCH_SIZE } from "../client/schemes";
import { modifierInsurerValues } from "../domain/checks/fail/modifier-insurer-values";
import type { OneChange } from "../domain/change/one-change";
import worker, { type Env } from "../worker/index";
import { actPhaseLine } from "../domain/act-stream";
import { PHASE_TEXT } from "../jobs/usage/model-progress";
import { App } from "./App";
import { startOnLive } from "../../test/live-sessions";
import { PANEL_SIZES_KEY } from "./Workspace";
import { pickProposal } from "../../test/history";
import { PREVIOUS_LIMITS } from "../domain/change/context";
import { previousSubject } from "../jobs/scheme/useSchemeEdit";

// The scheme-edit proposal in the UI. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop" and "Contracts".
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 8. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const LOOKUPS = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
  { dataLookupId: 43, displayName: "Vehicle Colours" },
];
// Values of the fixture that must never reach the Worker: risk group report names, modifier names, and validator text.
const NOT_IN_BODY = ["Claims free discount", "ClaimsFreeDiscount", "SecurityLoad", "Security load", "Contents cover", "Enter the shop name."];
// Words that name a part of the set that must never reach the Worker. Since plan Task 15, the risk group names and the
// insurer names go to the model (Nic's decision of 2026-11-26). No insurer id and no other risk group field goes.
const NOT_IN_BODY_WORDS = ["modifier", "trigger", "validator", "rate", "defaultinsurer", "insurerid", "reportname"];
// Values of the set and of the lookups that must never reach browser storage.
const NOT_IN_STORAGE = ["ShopName", "StockItems", "Shop name", "Vehicle Makes", "Occupations", SCHEME_NAME];
const PUBLISH_TEXT =
  "Publish creates a template row, writes the pages, and deletes each risk group, except Main, that the set does not hold. " +
  "Assist did not read the published set, so it shows no risk groups before.";

function validSet(): Record<string, unknown> {
  return JSON.parse(validRaw) as Record<string, unknown>;
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(change: OneChange | null, issues: unknown[] = []) {
  return { changes: change === null ? [] : [change], model: MODEL, durationMs: 1500, issues };
}

// The table key is the route without the query.
function routes(extra: Record<string, FetchHandler> = {}) {
  const base = DEV;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, validSet()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, validSet()),
    [`${base}/datalookups/`]: () => json(200, page(LOOKUPS, 100)),
    [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

// The act route of the real Worker in local dev mode, with the fake model. The page sends the call to Vite, and
// Vite sends it to wrangler, so the Worker sees a loopback URL and the Vite origin.
function workerAct(steps: ConstructorParameters<typeof FakeAi>[0]): { handler: FetchHandler; ai: FakeAi } {
  const ai = new FakeAi(steps);
  const env: Env = {
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret("null"),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret("null"),
    JWT_AUDIENCE_STORE: secret("null"),
  };
  const handler: FetchHandler = (_url, init) => {
    const headers = new Headers(init.headers);
    headers.set("Origin", "http://127.0.0.1:5173");
    return worker.fetch(new Request(`http://127.0.0.1:8787${ACT_URL}`, { method: init.method, headers, body: String(init.body) }), env);
  };
  return { handler, ai };
}

async function start(api = routes(), accessGroup = "Administrators") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ AccessGroup: accessGroup })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openScheme(version: "Saved" | "Published" = "Saved") {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  if (version === "Published") fireEvent.click(screen.getByRole("radio", { name: "Published" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function type(text: string) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
}

async function request(text = REQUEST) {
  type(text);
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

async function proposal2(title = REQUEST) {
  return proposalPanel().findByRole("heading", { name: `Proposal 2: ${title}` });
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

// A session in the group AdmSuperUsers, so the Debug switch is available.
const SUPER_USER: Record<string, FetchHandler> = {
  [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }),
};

// Debug shows the model reply, the raw diff with its paths, the targets, and the risk groups.
function debugOn() {
  fireEvent.click(screen.getByRole("button", { name: "Debug" }));
}

function actCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url === ACT_URL);
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

function storedValues(): string[] {
  return [localStorage, sessionStorage].flatMap((store) =>
    Array.from({ length: store.length }, (_, index) => `${store.key(index) ?? ""}=${store.getItem(store.key(index) ?? "") ?? ""}`),
  );
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// The reads of the lookup list of the account. The search for the notes of the scheme has the same route (slice 13 Task 28).
const lookupListCalls = (api: { calls: FetchCall[] }) => api.calls.filter((call) => call.url.startsWith(`${DEV}/datalookups/`) && !new URL(call.url).searchParams.has("search"));

describe("the scheme-edit proposal", () => {
  it("runs the whole path: open a Saved set, load lookups, send a request, get a change, see parts 1 to 3", async () => {
    const act = workerAct([{ reply: choicesReply(JSON.stringify({ changes: [UPDATE_REQUIRED] })) }]);
    const api = await start(routes({ ...SUPER_USER, [ACT_URL]: act.handler }));
    await openScheme();
    expect(lookupListCalls(api)).toHaveLength(1);

    await request();
    expect(await proposal2()).toBeTruthy();
    expect(act.ai.calls).toHaveLength(1);
    // The model reply, the diff rows, the targets, and the risk groups show with Debug on.
    debugOn();

    // Part 1: the scheme, the saved set, and the lookup shortlist count.
    const context = contextPanel();
    expect(context.getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` })).toBeTruthy();
    // "make" in the request matches "Vehicle Makes".
    expect(context.getByText("1 of 3 data lookups sent to the model, matched by words in the request")).toBeTruthy();

    // Part 2: the model, the change as evidence, and the checks.
    const action = part("Action");
    expect(action.getByText(MODEL).tagName).toBe("CODE");
    expect(action.getByText("scheme-edit")).toBeTruthy();
    expect(action.getByText(/^\d+(\.\d{3})? s$/)).toBeTruthy();
    expect(action.getByText("Model reply")).toBeTruthy();
    expect(action.getByText(/"op": "update-question"/)).toBeTruthy();
    expect(action.getByText(/14 checks: 14 passed\./)).toBeTruthy();

    // Part 3: step 1 with its diff row, and step 2 with its include control in the Confirm box.
    const change = part("Change");
    const steps = within(change.getByRole("list", { name: "Changes" })).getAllByRole("listitem", { name: /^Step/ });
    expect(steps).toHaveLength(1);
    const save = within(steps[0]);
    expect(save.getByText("Save the question set")).toBeTruthy();
    expect(save.getByText(`scheme ${SCHEME_ID}, saved question set`).tagName).toBe("CODE");
    const row = within(save.getByRole("row", { name: /Page1 \/ ShopName \/ required/ }));
    expect(row.getByText("Page1 / ShopName / required").tagName).toBe("CODE");
    expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Page1 / ShopName / required", "true", "false"]);
    expect(save.queryByRole("checkbox")).toBeNull();
    const publish = within(change.getByRole("group", { name: "Step 2: Publish the saved set" }));
    expect(publish.getByText("Step 2 of 2: publish")).toBeTruthy();
    expect(publish.getByText(`scheme ${SCHEME_ID}, published question set`).tagName).toBe("CODE");
    expect(publish.getByText("Depends on step 1")).toBeTruthy();
    expect(publish.getByText("Main, Contents")).toBeTruthy();
    expect(publish.getByText("Not read")).toBeTruthy();
    expect(publish.getByText(PUBLISH_TEXT)).toBeTruthy();
    const include = publish.getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
    expect(include.checked).toBe(true);
    expect(confirmButton().disabled).toBe(false);
    expect(confirmButton().textContent).toBe("Confirm 2 steps on dev");

    // The person can leave out step 2. Confirm stays enabled.
    fireEvent.click(include);
    expect(include.checked).toBe(false);
    expect(confirmButton().textContent).toBe("Confirm 1 step on dev");
    expect(confirmButton().disabled).toBe(false);

    // The proposal joins the session list of the open-scheme proposal.
    const strip = within(proposalPanel().getByRole("group", { name: "This session" }));
    // Each session chip holds its number and, hidden, its title.
    expect(strip.getAllByText(/^Proposal \d$/).map((chip) => chip.textContent)).toEqual([`Proposal 1Open ${SCHEME_NAME}`, `Proposal 2${REQUEST}`]);
    expect(screen.getByRole("button", { name: "History, 2 proposals" })).toBeTruthy();
  });

  it("sends the request and the curated context only, with no risk group, modifier, trigger, validator, or rate", async () => {
    const api = await start();
    await openScheme();
    await request("Add a question for the vehicle make.");
    await proposal2("Add a question for the vehicle make.");

    const calls = actCalls(api);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("POST");
    const raw = String(calls[0].init.body);
    const body = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["context", "request", "task"]);
    expect(body.task).toBe("scheme-edit");
    expect(body.request).toBe("Add a question for the vehicle make.");
    expect((body.context as { lookups: unknown }).lookups).toEqual({
      shortlist: [
        { id: "41", name: "Vehicle Makes" },
        { id: "43", name: "Vehicle Colours" },
      ],
      sent: 2,
      total: 3,
    });
    for (const value of NOT_IN_BODY) expect(raw).not.toContain(value);
    for (const word of NOT_IN_BODY_WORDS) expect(raw.toLowerCase()).not.toContain(word);
    expect(new Headers(calls[0].init.headers).get("authorization")).toBeNull();
    expect(contextPanel().getByText("2 of 3 data lookups sent to the model, matched by words in the request")).toBeTruthy();
  });

  it("keeps the set and the lookups out of browser storage", async () => {
    await start();
    await openScheme();
    await request();
    await proposal2();
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    for (const value of NOT_IN_STORAGE) expect(stored).not.toContain(value);
  });

  it("loads the lookups once for each open, not for each request", async () => {
    const api = await start();
    await openScheme();
    await request();
    await proposal2();
    await request("Make the shop name required.");
    await proposalPanel().findByRole("heading", { name: "Proposal 3: Make the shop name required." });
    expect(lookupListCalls(api)).toHaveLength(1);
    expect(lookupListCalls(api).every((call) => call.init.method === "GET")).toBe(true);
  });

  it("gives a not read line in part 1 and no lookups when the lookups cannot be read", async () => {
    const api = await start(routes({ [`${DEV}/datalookups/`]: () => json(500, { error: "x" }) }));
    await openScheme();
    const notRead = "Data lookups: Assist could not read the list, so no change can set a lookup";
    await request("Add a question for the vehicle make.");
    await proposal2("Add a question for the vehicle make.");
    expect(contextPanel().getByText(notRead)).toBeTruthy();
    expect(contextPanel().queryByText(/data lookups sent to the model/)).toBeNull();
    const body = JSON.parse(String(actCalls(api)[0].init.body)) as { context: { lookups: unknown } };
    expect(body.context.lookups).toEqual({ shortlist: [], sent: 0, total: 0 });
  });

  it("says Open the Saved version to make a change, and sends nothing, with the Published version open", async () => {
    const api = await start();
    await openScheme("Published");
    expect(screen.getByText("Open the Saved version to make a change.")).toBeTruthy();
    type(REQUEST);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByLabelText("Message to Assist").closest("form") as HTMLFormElement);
    expect(actCalls(api)).toEqual([]);
    expect(lookupListCalls(api)).toEqual([]);
    // One press opens the Saved version. The text of the person stays, and the edit starts from the Saved set.
    fireEvent.click(screen.getByRole("button", { name: "Open the Saved version" }));
    await waitFor(() => expect(lookupListCalls(api)).not.toEqual([]));
    expect(screen.queryByRole("button", { name: "Open the Saved version" })).toBeNull();
    expect((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value).toBe(REQUEST);
  });

  it("blocks step 1 when the risk groups were not read", async () => {
    await start(routes({ ...SUPER_USER, [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...validSet(), riskGroups: [] }) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const title = "Step 1 cannot save: Assist did not read the risk groups";
    expect(part("Action").getByText(title)).toBeTruthy();
    expect(part("Change").getAllByRole("listitem", { name: /^Step/ })).toHaveLength(1);
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText(title)).toBeTruthy();
    expect(screen.getByText("Proposal 2 has an issue that blocks sign-off.")).toBeTruthy();
    // An empty list of risk groups shows a word, not a blank cell.
    const groups = within(part("Change").getByRole("group", { name: "Step 2: Publish the saved set" }));
    expect(groups.getByText("Risk groups after").nextElementSibling?.textContent).toBe("None");
  });

  it("gives a proposal with no steps for a duplicate change, and names the question in part 2", async () => {
    const duplicate: OneChange = { op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." };
    await start(routes({ [ACT_URL]: () => json(200, editReply(duplicate)) }));
    await openScheme();
    await request("Add a question for the shop name.");
    await proposal2("Add a question for the shop name.");
    expect(part("Action").getByText("The question ShopName exists")).toBeTruthy();
    expect(part("Action").getByText(/The set asks for the shop name\./)).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
    expect(part("Change").getByText("Nothing to confirm")).toBeTruthy();
  });

  it("blocks Confirm with the check named when a fail check fails", async () => {
    const set = validSet() as { riskGroups: { modifiers: { insurerValues: unknown }[] }[] };
    set.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 5, value: 1 }];
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, set) }));
    await openScheme();
    await request();
    await proposal2();
    const reason = `A check found a problem: ${modifierInsurerValues.title}`;
    expect(part("Change").getByText(reason)).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
  });

  it.each<[string, OneChange, string, string, string]>([
    ["update-option", { op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" }, "Page1 / ShopType / options[Retail] / value", "Retail", "Retail shop"],
    [
      "add-option",
      { op: "add-option", formName: "ShopType", option: { key: "Online", value: "Online" } },
      "Page1 / ShopType / options[Online]",
      "Not set",
      JSON.stringify({ key: "Online", value: "Online" }, null, 2),
    ],
    [
      "update-question",
      { op: "update-question", formName: "ShopName", field: "text", value: "Trading name" },
      "Page1 / ShopName / text",
      "Shop name",
      "Trading name",
    ],
  ])("shows the diff row of %s in part 3 with Debug on", async (_name, change, path, before, after) => {
    await start(routes({ ...SUPER_USER, [ACT_URL]: () => json(200, editReply(change)) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const row = within(part("Change").getByRole("row", { name: new RegExp(path.replace(/[[\]/]/g, "\\$&")) }));
    expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([path, before, after]);
  });

  it("shows the diff row of add-question in part 3 with Debug on, with the whole new question after", async () => {
    const change: OneChange = {
      op: "add-question",
      page: "Page1",
      after: "ShopName",
      question: { formName: "WebsiteAddress", controlType: "Text", text: "Website address", required: false },
    };
    await start(routes({ ...SUPER_USER, [ACT_URL]: () => json(200, editReply(change)) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const cells = within(part("Change").getByRole("row", { name: /Page1 \/ WebsiteAddress/ })).getAllByRole("cell");
    expect(cells[0].textContent).toBe("Page1 / WebsiteAddress");
    expect(cells[1].textContent).toBe("Not set");
    expect(cells[2].textContent).toContain('"formName": "WebsiteAddress"');
    expect(cells[2].textContent).toContain('"text": "Website address"');
  });

  it("shows the diff row of remove-question in part 3 with Debug on, with the whole question before and the trigger that Core removes", async () => {
    await start(routes({ ...SUPER_USER, [ACT_URL]: () => json(200, editReply({ op: "remove-question", formName: "StockItems" })) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const cells = within(part("Change").getByRole("row", { name: /Page1 \/ StockItems/ })).getAllByRole("cell");
    expect(cells[0].textContent).toBe("Page1 / StockItems");
    expect(cells[1].textContent).toContain('"formName": "StockItems"');
    expect(cells[2].textContent).toBe("Not set");
    expect(
      part("Change").getByText(
        'Question trigger 1 on the page "Shop details" (Page1) shows or hides StockItems. SchemeServe removes the trigger when it next loads the scheme.',
      ),
    ).toBeTruthy();
    expect(part("Action").getByText("Each trigger points to a question or a page that exists")).toBeTruthy();
  });

  it("shows a blocking issue in plain words for a change that cannot apply", async () => {
    await start(routes({ [ACT_URL]: () => json(200, editReply({ op: "remove-question", formName: "BasicPremiumTotal" })) }));
    await openScheme();
    await request();
    await proposal2();
    expect(part("Action").getByText("Assist cannot apply the change")).toBeTruthy();
    expect(part("Action").getByText("The question BasicPremiumTotal is on the calculation page. Assist does not remove it.")).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
  });

  it("shows the unreadable-change issue as a proposal with no steps", async () => {
    const issue = { id: "act:unreadable-change", title: "x", reason: "y", blocking: true };
    await start(routes({ [ACT_URL]: () => json(200, editReply(null, [issue])) }));
    await openScheme();
    await request();
    await proposal2();
    expect(part("Action").getByText("The model did not give a change that Assist can read")).toBeTruthy();
    expect(part("Action").getByText("Nothing changes. Send the request again, or say it in other words.")).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
    expect(screen.getByText("Proposal 2 has an issue that blocks sign-off.")).toBeTruthy();
  });

  it.each<[string, FetchHandler, string]>([
    [
      "502 bad-reply",
      () => json(502, { error: "bad-reply", message: "The model gave a reply that Assist cannot read." }),
      "The model gave a reply that Assist cannot read. Send the request again, or say it in other words.",
    ],
    ["502 unavailable", () => json(502, { error: "unavailable", message: "x" }), "The model service did not answer. Send the request again later."],
    ["429", () => json(429, { error: "rate-limited", message: "x" }), "The model service is busy. Wait a minute, then send the request again."],
    [
      "413 too_large_for_model",
      () => json(413, { error: "too_large_for_model", message: "x" }),
      "This question set is too large for one model call. Assist did not call the model.",
    ],
    ["413 too_large", () => json(413, { error: "too_large", message: "x" }), "The request is too large for the Assist server. Assist did not call the model."],
    ["500", () => json(500, { error: "x", message: "x" }), "The Assist server did not return a change."],
    ["a body that is not JSON", () => new Response("not json", { status: 200 }), "The Assist server sent a reply that Assist cannot read."],
    ["a body of the wrong shape", () => json(200, { change: UPDATE_REQUIRED }), "The Assist server sent a reply that Assist cannot read."],
    ["a reply of one change with no list", () => json(200, { change: UPDATE_REQUIRED, model: MODEL, durationMs: 1, issues: [] }), "The Assist server sent a reply that Assist cannot read."],
    ["a list with a change that does not parse", () => json(200, { changes: [UPDATE_REQUIRED, { op: "rename-question" }], model: MODEL, durationMs: 1, issues: [] }), "The Assist server sent a reply that Assist cannot read."],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
      "Assist could not reach the Assist server.",
    ],
  ])("stops with a plain reason for %s and keeps the composer", async (_name, handler, reason) => {
    const api = await start(routes({ [ACT_URL]: handler }));
    await openScheme();
    await request();
    expect(await proposalPanel().findByRole("heading", { name: "The loop stopped" })).toBeTruthy();
    expect(proposalPanel().getByText(reason)).toBeTruthy();
    expect(screen.getAllByText(reason).length).toBe(2);
    // The model text and the Worker message never show.
    expect(screen.queryByText("x")).toBeNull();
    // The person can send the request again.
    type(REQUEST);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
    expect(actCalls(api)).toHaveLength(1);
  });

  // Slice 13 Task 2: a failed load or act does not call a session on live read-only when the session can write.
  it.each(["cookie", "own"] as const)("after a failed act on live, says read-only for the own session only: %s session", async (mode) => {
    const api = routes({ [ACT_URL]: () => json(502, { error: "model_failed", message: "x" }) });
    await startOnLive(mode, api);
    await openScheme();
    await request();
    await proposalPanel().findByRole("heading", { name: "The loop stopped" });
    expect(proposalPanel().queryAllByText(/read[- ]only|does not write to live/i).length > 0).toBe(mode === "own");
    expect(part("Change").queryByText("Nothing to confirm") !== null).toBe(mode === "cookie");
  });

  it("with an own session on live, shows the proposal with no steps, and Confirm says Live is read-only", async () => {
    const api = routes();
    await startOnLive("own", api);
    await openScheme();
    await request();
    await proposal2();
    expect(actCalls(api)).toHaveLength(1);
    expect(part("Change").getByText("No change can be signed off here")).toBeTruthy();
    expect(part("Change").getByText("Live is read-only")).toBeTruthy();
    expect(part("Change").queryByRole("listitem", { name: /^Step/ })).toBeNull();
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(part("Action").getByText(MODEL)).toBeTruthy();
    // Each SchemeServe call on live is a GET.
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/`)).every((call) => call.init.method === "GET")).toBe(true);
  });

  it("sends nothing with no scheme open, and says why", async () => {
    const api = await start();
    await request("Say hello");
    expect(await screen.findByText("Open a scheme or a case first.")).toBeTruthy();
    expect(actCalls(api)).toHaveLength(0);
  });

  // Slice 11 Task 38: the workspace gives the progress of the edit to the panel.
  it("shows what the model does while a scheme edit runs", async () => {
    const held = openAct(actPhaseLine("waiting"));
    await start(routes({ [ACT_URL]: () => held.response }));
    await openScheme();
    await request();
    const heading = (phase: string) => proposalPanel().findByRole("heading", { name: new RegExp(`${phase}$`) });
    expect(await heading(PHASE_TEXT.waiting)).toBeTruthy();
    held.send(actPhaseLine("writing"));
    expect(await heading(PHASE_TEXT.writing)).toBeTruthy();
    held.end(editReply(UPDATE_REQUIRED));
    expect(await proposal2()).toBeTruthy();
  });

  // The call of the edit stays open, and it does not belong to the next run.
  it("shows nothing of the edit while Assist opens another version or reads the rules", async () => {
    const held = openAct(actPhaseLine("thinking"));
    const read = deferred<Response>();
    await start(routes({ [ACT_URL]: () => held.response, [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => read.promise, [`${DEV}/rules/`]: () => new Promise<Response>(() => undefined) }));
    await openScheme();
    await request();
    expect(await proposalPanel().findByRole("heading", { name: new RegExp(`${PHASE_TEXT.thinking}$`) })).toBeTruthy();
    const isPlain = async (name: string) => {
      const heading = await proposalPanel().findByRole("heading", { level: 1, name });
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 150))));
      expect(heading.querySelector(".working-line__text")?.textContent).toBe(name);
      expect(heading.querySelector("[aria-live]")).toBeNull();
    };
    fireEvent.click(screen.getByRole("button", { name: "Published" }));
    await isPlain(`Opening ${SCHEME_NAME}`);
    read.resolve(json(200, validSet()));
    fireEvent.click(await within(screen.getByRole("region", { name: "Context" })).findByRole("button", { name: "Rules" }));
    await isPlain(`Reading the rules of ${SCHEME_NAME}`);
  });

  // Slice 14 Task 16. The usage page must not take the place of a run.
  it("keeps Usage off while a scheme edit runs", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ ...SUPER_USER, [ACT_URL]: () => held.promise }), "AdmSuperUsers");
    await openScheme();
    const usage = screen.getByRole<HTMLButtonElement>("button", { name: "Usage" });
    expect(usage.disabled).toBe(false);
    await request();
    await waitFor(() => expect(actCalls(api)).toHaveLength(1));
    expect(usage.disabled).toBe(true);
    expect(usage.title).toMatch(/busy/);
    held.resolve(json(500, {}));
    await waitFor(() => expect(usage.disabled).toBe(false));
  });
  // Review findings of Task 8.

  async function release(held: { resolve: (value: Response) => void }, response: Response) {
    held.resolve(response);
    await waitFor(() => expect(response.bodyUsed).toBe(true));
    await act(async () => {});
  }

  const OTHER_OPEN = "You opened another scheme or version. Send the request again.";

  it("drops a reply that arrives after the person opens the Published version", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ [ACT_URL]: () => held.promise }));
    await openScheme();
    await request();
    await waitFor(() => expect(actCalls(api)).toHaveLength(1));
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    await release(held, json(200, editReply(UPDATE_REQUIRED)));
    expect(await screen.findByText(OTHER_OPEN)).toBeTruthy();
    expect(proposalPanel().getByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3/ })).toBeNull();
    expect(screen.queryByText("Proposal 3 is ready.")).toBeNull();
  });

  it("drops a reply that arrives after the person opens the same scheme again", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ [ACT_URL]: () => held.promise }));
    await openScheme();
    await request();
    await waitFor(() => expect(actCalls(api)).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
    const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
    if (changeScheme) fireEvent.click(changeScheme);
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    await release(held, json(200, editReply(UPDATE_REQUIRED)));
    expect(await screen.findByText(OTHER_OPEN)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3/ })).toBeNull();
  });

  it("gives a note, no steps, and Nothing to confirm for a change that makes no difference", async () => {
    const same: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: true };
    await start(routes({ [ACT_URL]: () => json(200, editReply(same)) }));
    await openScheme();
    await request();
    await proposal2();
    expect(part("Action").getByText("The change makes no difference")).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
    expect(part("Change").getByText("Nothing to confirm")).toBeTruthy();
  });

  it("keeps the include choice of step 2 when the person selects another proposal and comes back", async () => {
    await start();
    await openScheme();
    await request();
    await proposal2();
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 2" }));
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    pickProposal(2);
    await proposal2();
    expect((part("Change").getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement).checked).toBe(false);
    expect(confirmButton().textContent).toBe("Confirm 1 step on dev");
  });

  it("shows the open before the lookups finish, and sends the request only after them", async () => {
    const held = deferred<Response>();
    const api = await start(routes({ [`${DEV}/datalookups/`]: () => held.promise }));
    await openScheme();
    await request();
    await act(async () => {});
    expect(actCalls(api)).toEqual([]);
    await release(held, json(200, page(LOOKUPS, 100)));
    await proposal2();
    const body = JSON.parse(String(actCalls(api)[0].init.body)) as { context: { lookups: { total: number } } };
    expect(body.context.lookups.total).toBe(3);
  });

  it("applies a lookup question with a lookup that is in the full list but not in the shortlist", async () => {
    const change: OneChange = {
      op: "add-question",
      page: "Page1",
      after: "ShopName",
      question: { formName: "Occupation", controlType: "FileLookup", text: "Occupation", required: true, fileLookup: "42" },
    };
    const api = await start(routes({ ...SUPER_USER, [ACT_URL]: () => json(200, editReply(change)) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const body = JSON.parse(String(actCalls(api)[0].init.body)) as { context: { lookups: { shortlist: { id: string }[] } } };
    expect(body.context.lookups.shortlist.map((lookup) => lookup.id)).toEqual(["41"]);
    const cells = within(part("Change").getByRole("row", { name: /Page1 \/ Occupation/ })).getAllByRole("cell");
    expect(cells[2].textContent).toContain('"fileLookup": "42"');
    expect(part("Action").queryByText("Assist cannot apply the change")).toBeNull();
  });

  it("puts the diff table in a named region that takes focus, and lets the JSON take focus, with Debug on", async () => {
    await start(routes({ ...SUPER_USER, [ACT_URL]: () => json(200, editReply({ op: "remove-question", formName: "StockItems" })) }));
    await openScheme();
    await request();
    await proposal2();
    debugOn();
    const region = part("Change").getByRole("region", { name: "Changes in step 1" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(within(region).getByRole("table")).toBeTruthy();
    expect(region.querySelector("pre")?.getAttribute("tabindex")).toBe("0");
  });

  it("keeps the composer status element in the page when its note changes", async () => {
    await start();
    const form = screen.getByLabelText("Message to Assist").closest("form") as HTMLFormElement;
    const status = within(form).getByRole("status");
    expect(status.textContent).toBe("Open a scheme or a case first.");
    await openScheme("Published");
    expect(within(form).getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Open the Saved version to make a change.");
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 1. Code finds the matches of the request kind in
// the set. The proposal lists the matches that the planned changes cover and each match that they do not cover.
describe("the coverage of a request kind", () => {
  const YES_NO_REQUEST = "Change all Yes/No to Text";
  const YES_NO = [
    { key: "Yes", value: "Yes" },
    { key: "No", value: "No" },
  ];

  // The fixture with two Yes/No questions on page 1, a Yes/No column in the TableControl StockItems, and a MultiPage
  // Premises with a Yes/No column Sprinklers.
  function yesNoSet(): Record<string, unknown> {
    const raw = validSet() as { questionPages: { questions: Record<string, unknown>[] }[] };
    const questions = raw.questionPages[0].questions;
    const shopName = questions[0];
    questions.splice(1, 0, { ...shopName, formName: "HasAlarm", text: "Has alarm", controlType: "Radio", options: YES_NO });
    questions.splice(2, 0, { ...shopName, formName: "HasSafe", text: "Has safe", controlType: "Radio", options: YES_NO });
    const stock = questions.find((item) => item.formName === "StockItems") as { columns: Record<string, unknown>[] };
    stock.columns[0] = { ...stock.columns[0], controlType: "Radio", options: YES_NO };
    questions.push({
      ...stock,
      formName: "Premises",
      text: "Premises",
      controlType: "MultiPage",
      columns: [{ ...stock.columns[0], formName: "Sprinklers", text: "Sprinklers", controlType: "YesNo", options: [] }],
    });
    return raw;
  }

  function toText(formName: string): OneChange {
    return { op: "update-question", formName, field: "controlType", value: "Text" };
  }

  function coverageRoutes(changes: OneChange[]) {
    return routes({
      [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, yesNoSet()),
      [ACT_URL]: () => json(200, { changes, model: MODEL, durationMs: 1500, issues: [] }),
    });
  }

  it("lists the covered questions and the columns that are not covered, by page, with the reason", async () => {
    await start(coverageRoutes([toText("HasAlarm"), toText("HasSafe")]));
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);

    const coverage = within(part("Action").getByRole("region", { name: "Coverage" }));
    expect(coverage.getByText("Yes/No: 2 questions and 2 columns match. The planned changes cover 2 of 4.")).toBeTruthy();
    const notCovered = within(coverage.getByRole("list", { name: "Not covered" }));
    expect(notCovered.getByText("Shop details")).toBeTruthy();
    expect(notCovered.getByText(/StockItems_Description/).textContent).toContain("The planned changes do not change this column.");
    // A column of a MultiPage is a match too.
    expect(notCovered.getByText(/Premises_Sprinklers/).textContent).toBe("Column Sprinklers of Premises (Premises_Sprinklers): The planned changes do not change this column.");
    const covered = within(coverage.getByRole("list", { name: "Covered" }));
    expect(covered.getByText(/HasAlarm/)).toBeTruthy();
    expect(covered.getByText(/HasSafe/)).toBeTruthy();
    expect(covered.queryByText(/StockItems_Description/)).toBeNull();
  });

  it("lists every match as not covered when the plan changes none of them", async () => {
    await start(coverageRoutes([{ op: "update-question", formName: "ShopName", field: "required", value: false }]));
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);

    const coverage = within(part("Action").getByRole("region", { name: "Coverage" }));
    expect(coverage.getByText("Yes/No: 2 questions and 2 columns match. The planned changes cover 0 of 4.")).toBeTruthy();
    const notCovered = within(coverage.getByRole("list", { name: "Not covered" }));
    expect(notCovered.getByText(/HasAlarm/).textContent).toContain("The planned changes do not change this question.");
    expect(coverage.queryByRole("list", { name: "Covered" })).toBeNull();
  });

  // Slice 2a Task 9: the next request on the same scheme carries the record of the previous proposal, names only. It
  // stays in memory: nothing goes to browser storage.
  it("sends the record of the previous proposal with the next request on the same scheme, names only", async () => {
    const api = await start(coverageRoutes([toText("HasAlarm"), toText("HasSafe")]));
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);
    const followUp = "You missed the ones on page Page1.";
    await request(followUp);
    await waitFor(() => expect(actCalls(api)).toHaveLength(2));

    const [one, two] = actCalls(api).map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
    expect(Object.keys(one!).sort()).toEqual(["context", "request", "task"]);
    expect(Object.keys(two!).sort()).toEqual(["context", "previous", "request", "task"]);
    expect(two!.request).toBe(followUp);
    expect(two!.previous).toEqual({
      request: YES_NO_REQUEST,
      changed: ["HasAlarm", "HasSafe"],
      coverage: [
        { level: "question", question: "HasAlarm", column: null, pageId: "Page1", covered: true },
        { level: "question", question: "HasSafe", column: null, pageId: "Page1", covered: true },
        { level: "column", question: "StockItems", column: "Description", pageId: "Page1", covered: false },
        { level: "column", question: "Premises", column: "Sprinklers", pageId: "Page1", covered: false },
      ],
    });
    expect(storedValues().join("\n")).not.toContain("HasAlarm");
    expect(setItem.mock.calls.flat().join("\n")).not.toContain(YES_NO_REQUEST);
  });

  // Review R1 of Task 9: the browser reads the record with the reader of the Worker, and keeps it only when it reads.
  // A record that the Worker would refuse must not block the later requests on the scheme. Nothing is cut.
  it("keeps no record when a changed name is longer than the limit, so the next request sends no previous", async () => {
    const long = `Q${"x".repeat(PREVIOUS_LIMITS.nameChars)}`;
    const api = await start(coverageRoutes([{ op: "update-question", formName: long, field: "required", value: false }]));
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);
    await request("Make the shop name optional.");
    await waitFor(() => expect(actCalls(api)).toHaveLength(2));
    const second = JSON.parse(String(actCalls(api)[1]!.init.body)) as Record<string, unknown>;
    expect(second).not.toHaveProperty("previous");
  });

  it("drops the record after a 400 from the act route", async () => {
    let n = 0;
    const api = await start(
      routes({
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, yesNoSet()),
        [ACT_URL]: () => {
          n += 1;
          if (n === 2) return json(400, { error: "bad_request", message: "previous could not be read." });
          return json(200, { changes: [toText("HasAlarm")], model: MODEL, durationMs: 1500, issues: [] });
        },
      }),
    );
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);
    await request("Do the same for HasSafe.");
    await waitFor(() => expect(actCalls(api)).toHaveLength(2));
    type("Make the shop name optional.");
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(actCalls(api)).toHaveLength(3));
    const [, second, third] = actCalls(api).map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
    expect(second).toHaveProperty("previous");
    expect(third).not.toHaveProperty("previous");
  });

  // Review R2 of Task 9: the record belongs to one scheme of one session.
  it("sends no previous proposal after the person opens another scheme", async () => {
    const OTHER_ID = 56;
    const OTHER_NAME = "Synthetic marine";
    const other = { ...scheme(), schemeId: OTHER_ID, name: OTHER_NAME };
    const api = await start(
      routes({
        [`${DEV}/schemes/`]: () => json(200, page([scheme(), other])),
        [`${DEV}/schemes/${OTHER_ID}`]: () => json(200, other),
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, yesNoSet()),
        [`${DEV}/questionsets/scheme/${OTHER_ID}/saved`]: () => json(200, { ...yesNoSet(), schemeId: OTHER_ID }),
        [ACT_URL]: () => json(200, { changes: [toText("HasAlarm")], model: MODEL, durationMs: 1500, issues: [] }),
      }),
    );
    await openScheme();
    await request(YES_NO_REQUEST);
    await proposal2(YES_NO_REQUEST);
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
    if (changeScheme) fireEvent.click(changeScheme);
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${OTHER_NAME}, id ${OTHER_ID}` }));
    leaveWork();
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${OTHER_NAME}` });
    await request(YES_NO_REQUEST);
    await waitFor(() => expect(actCalls(api)).toHaveLength(2));
    const second = JSON.parse(String(actCalls(api)[1]!.init.body)) as Record<string, unknown>;
    expect(second).not.toHaveProperty("previous");
  });

  it("keys the record by the environment, the session revision, and the scheme", () => {
    const key = previousSubject({ environment: "dev", revision: 1 }, 55);
    expect(previousSubject({ environment: "dev", revision: 1 }, 55)).toBe(key);
    expect(previousSubject({ environment: "dev", revision: 2 }, 55)).not.toBe(key);
    expect(previousSubject({ environment: "labs", revision: 1 }, 55)).not.toBe(key);
    expect(previousSubject({ environment: "dev", revision: 1 }, 56)).not.toBe(key);
  });

  it("sends no previous proposal with the first request on a scheme", async () => {
    const api = await start(coverageRoutes([toText("HasAlarm")]));
    await openScheme();
    await request();
    await proposal2();
    expect(Object.keys(JSON.parse(String(actCalls(api)[0]!.init.body)) as object).sort()).toEqual(["context", "request", "task"]);
  });

  it("gives no coverage section for a request with no kind", async () => {
    await start(coverageRoutes([toText("HasAlarm")]));
    await openScheme();
    await request();
    await proposal2();
    expect(part("Action").queryByRole("region", { name: "Coverage" })).toBeNull();
  });
});
