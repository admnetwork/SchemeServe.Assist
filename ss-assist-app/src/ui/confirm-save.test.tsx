// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { lockUrls, lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { leaveWork } from "../../test/leave-work";
import { App } from "./App";
import { PANEL_SIZES_KEY } from "./Workspace";
import { pickProposal } from "../../test/history";
import { startOnLive } from "../../test/live-sessions";

// Confirm and save. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop", Apply.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 9. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const { take: TAKE_URL, release: RELEASE_URL } = lockUrls(DEV);
// Step 1 and step 2 after a Confirm with step 2 included.
const FULL_RUN = [`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `POST ${RELEASE_URL}`];
// After the last save of a request, Assist reads the saved set again (plan Task 8 of slice 2a).
const RUN_AND_READ = [...FULL_RUN, `GET ${SAVED_URL}`];

const TEXT = {
  changed: "The saved set changed after the load.",
  unknown: "Assist did not get a clear answer from SchemeServe. SchemeServe may have saved the set. Load the scheme again to see the saved set.",
  refused: "SchemeServe refused the save. Nothing was saved.",
  // The saved set has a template id, as after a publish. The save response leaves it out: a known change.
  matchesAllowed: "SchemeServe saved the set. The read-back matches the new set. 1 difference is a known change that SchemeServe makes on a save.",
  matchesTwo: "SchemeServe saved the set. The read-back matches the new set. 2 differences are known changes that SchemeServe makes on a save.",
  differs: "SchemeServe saved the set, but the read-back does not match the new set. Each difference is in the table below.",
  leftOut: "You left out this step.",
  otherOpen: "You opened another scheme or version. Send the request again.",
  wait: "Assist is applying another change. Wait for it to finish.",
  reload: "Load the scheme again before a new save.",
  olderBase: "This proposal starts from an earlier load of the scheme. Send the request again.",
} as const;

// The live text of ConfirmBox.
const LIVE_NOTE = "This is live. The change affects real customers.";

type QuestionSetJson = { questionPages: { questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

// Core's save response: a saved read just after the file write. It reads the file, so it gives the template id 0,
// which JSON leaves out (QSA/DAL/QuestionSetsData.cs:126-130, :221, QSA/Models/QuestionSets/QuestionSet.cs:16-17).
function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function validSet(): QuestionSetJson {
  return JSON.parse(validRaw) as QuestionSetJson;
}

function questionIn(set: QuestionSetJson, formName: string): Record<string, unknown> {
  for (const page of set.questionPages) {
    const found = page.questions.find((question) => question.formName === formName);
    if (found) return found;
  }
  throw new Error(`No question ${formName}`);
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(change: OneChange) {
  return { changes: [change], model: MODEL, durationMs: 1500, issues: [] };
}

// A small SchemeServe double. The saved set is state: a save replaces it, unless a test gives its own handler.
// Publish writes a new template row with a new id. After it, the saved read gives the published template, because
// its row is newer than the saved file (QSA/DAL/QuestionSetsData.cs:213-217).
function server(extra: Record<string, FetchHandler> = {}, base = DEV) {
  let saved: Record<string, unknown> = validSet();
  let published: Record<string, unknown> = validSet();
  let nextId = 3002;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, published),
    [`${base}/questionsets/scheme/${SCHEME_ID}/`]: (_url, init) => {
      saved = savedReply(init.body);
      return json(200, saved);
    },
    [`${base}/questionsets/scheme/${SCHEME_ID}:publish`]: () => {
      published = { ...saved, questionSetId: nextId++ };
      saved = published;
      return json(200, published);
    },
    [`${base}/datalookups/`]: () => json(200, page([], 100)),
    ...lockRoutes(base),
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

async function start(api = server(), hostname = "acme.dev.schemeserve.com") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openScheme(version: "Saved" | "Published" = "Saved") {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  if (version === "Published") fireEvent.click(screen.getByRole("radio", { name: "Published" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function request(text = REQUEST) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

// The SchemeServe calls after a given count, as method and URL.
function callsAfter(api: { calls: FetchCall[] }, count: number): string[] {
  return api.calls.slice(count).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
}

// The saves. Publish is step 2, and src/ui/publish.test.tsx tests it.
function posts(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === SAVE_URL);
}

async function proposalReady() {
  request();
  await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
}

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Confirm and save", () => {
  it("reads the saved set again, then saves, then publishes, and sends nothing else", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();
    expect(confirmButton().disabled).toBe(false);
    const before = api.calls.length;

    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual(RUN_AND_READ));
    const sent = JSON.parse(String(posts(api)[0].init.body)) as QuestionSetJson;
    const expected = validSet();
    questionIn(expected, "ShopName").required = false;
    expect(questionIn(sent, "ShopName").required).toBe(false);
    expect(sent.questionPages.map((p) => p.questions.map((q) => q.formName))).toEqual(
      expected.questionPages.map((p) => p.questions.map((q) => q.formName)),
    );
    expect(new Headers(posts(api)[0].init.headers).get("authorization")).toMatch(/^Bearer /);
  });

  it("marks step 1 done with the read-back result, then runs step 2", async () => {
    await start();
    await openScheme();
    await proposalReady();
    await confirmAndWait();

    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.matchesAllowed)).toBeTruthy();
    expect(stepResult(1).getByText("Read-back: matches")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(part("Result").queryByRole("button", { name: "Load again" })).toBeNull();
    // Confirm is gone. The box says Confirmed.
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(part("Change").getByText("Confirmed")).toBeTruthy();
  });

  it("gives the count of the differences that SchemeServe makes on a save", async () => {
    const api = await start(
      server({
        [SAVE_URL]: (_url, init) => {
          const back = savedReply(init.body);
          // Core does not return the question id (read-back allowance).
          delete questionIn(back, "BasicPremiumTotal").questionId;
          return json(200, back);
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.matchesTwo)).toBeTruthy();
    expect(posts(api)).toHaveLength(1);
  });

  it("sends no POST when the saved set changed after the load, and offers Load again", async () => {
    let reads = 0;
    const api = await start(
      server({
        [SAVED_URL]: () => {
          reads += 1;
          const set = validSet();
          if (reads > 1) questionIn(set, "ShopName").text = "Trading name";
          return json(200, set);
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();

    expect(posts(api)).toEqual([]);
    expect(stepResult(1).getByText("not run")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.changed)).toBeTruthy();
    expect(stepResult(2).getByText("not run")).toBeTruthy();

    // Load again opens the scheme again.
    fireEvent.click(part("Result").getByRole("button", { name: "Load again" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` });
    expect(reads).toBe(3);
    expect(posts(api)).toEqual([]);

    // After the person used it, Load again does not show on that proposal.
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(part("Result").queryByRole("button", { name: "Load again" })).toBeNull();
  });

  it("shows Core's errors as failed for a 400, and sends the save once", async () => {
    const api = await start(
      server({
        [SAVE_URL]: () => json(400, { title: "One or more validation errors occurred.", errors: { ShopName: ["The form name is not valid."] } }),
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();

    expect(posts(api)).toHaveLength(1);
    expect(stepResult(1).getByText("failed")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.refused)).toBeTruthy();
    expect(stepResult(1).getByText("ShopName: The form name is not valid.")).toBeTruthy();
    expect(stepResult(2).getByText("not run")).toBeTruthy();
  });

  it.each<[string, FetchHandler]>([
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    ],
    ["a 500", () => json(500, {})],
  ])("after %s, blocks Confirm on every proposal from the same load and sends no call", async (_name, handler) => {
    const api = await start(server({ [SAVE_URL]: handler }));
    await openScheme();
    await proposalReady();
    const next = "Make the shop name optional again.";
    request(next);
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${next}` });
    await confirmAndWait();
    expect(stepResult(1).getByText("outcome unknown")).toBeTruthy();

    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText(TEXT.reload)).toBeTruthy();
    const before = api.calls.length;
    act(() => confirmButton().click());
    await act(async () => {});
    expect(api.calls.slice(before)).toEqual([]);
    expect(posts(api)).toHaveLength(1);
    // A new request needs a new load too.
    expect(screen.getByText(TEXT.reload, { selector: "[role=status]" })).toBeTruthy();

    // Load again gives a new base.
    pickProposal(3);
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${next}` });
    fireEvent.click(part("Result").getByRole("button", { name: "Load again" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 4: Open ${SCHEME_NAME}` });
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 5: ${REQUEST}` });
    expect(confirmButton().disabled).toBe(false);
  });

  it.each<[string, FetchHandler]>([
    ["500", () => json(500, {})],
    ["503", () => json(503, {})],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
    ["a reply that is not JSON", () => new Response("not json", { status: 200 })],
  ])("marks step 1 outcome unknown for %s, offers Load again, and never sends the save again", async (_name, handler) => {
    const api = await start(server({ [SAVE_URL]: handler }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;
    await confirmAndWait();

    expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${RELEASE_URL}`]);
    expect(stepResult(1).getByText("outcome unknown")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.unknown)).toBeTruthy();
    expect(stepResult(2).getByText("not run")).toBeTruthy();
    expect(part("Result").getByRole("button", { name: "Load again" })).toBeTruthy();
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    await act(async () => {});
    expect(posts(api)).toHaveLength(1);
  });

  it("marks step 1 failed with each read-back row when the returned set does not match", async () => {
    await start(
      server({
        [SAVE_URL]: (_url, init) => {
          const back = savedReply(init.body);
          questionIn(back, "ShopName").text = "Business name";
          questionIn(back, "ShopType").text = "Kind of shop";
          return json(200, back);
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();

    expect(stepResult(1).getByText("failed")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.differs)).toBeTruthy();
    expect(stepResult(1).getByText("Read-back: differs")).toBeTruthy();
    const table = within(part("Result").getByRole("table", { name: "Read-back differences" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Shop details / Shop name (ShopName) / Question text", "Shop name", "Business name"],
      ["Shop details / Shop type (ShopType) / Question text", "Shop type", "Kind of shop"],
    ]);
    expect(stepResult(2).getByText("not run")).toBeTruthy();
  });

  it("runs once for a double click", async () => {
    const held = deferred<Response>();
    const api = await start(server({ [SAVE_URL]: () => held.promise }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;
    const button = confirmButton();

    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    await act(async () => {
      held.resolve(json(200, savedReply(posts(api)[0].init.body)));
    });
    await part("Result").findByRole("list", { name: "Results" });

    await waitFor(() => expect(callsAfter(api, before)).toEqual(RUN_AND_READ));
  });

  it("keeps the proposal in the proposal column when Open or find is pressed during a Confirm", async () => {
    const held = deferred<Response>();
    const api = await start(server({ [SAVE_URL]: () => held.promise }));
    await openScheme();
    await proposalReady();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    expect(proposalPanel().queryByRole("heading", { name: `Find a case on ${SCHEME_NAME}: no proposal open` })).toBeNull();
    expect(proposalPanel().getByRole("heading", { name: `Proposal 2: ${REQUEST}` })).toBeTruthy();
    await act(async () => {
      held.resolve(json(200, savedReply(posts(api)[0].init.body)));
    });
    await part("Result").findByRole("list", { name: "Results" });
  });

  it("allows one Confirm run at a time, and blocks a proposal from an older base after the save", async () => {
    const held = deferred<Response>();
    const api = await start(server({ [SAVE_URL]: () => held.promise }));
    await openScheme();
    await proposalReady();
    const next = "Make the shop name optional again.";
    request(next);
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${next}` });

    // Confirm proposal 3. Its save waits.
    fireEvent.click(confirmButton());
    await waitFor(() => expect(posts(api)).toHaveLength(1));

    // Proposal 2 cannot run while the save of proposal 3 runs.
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText(TEXT.wait)).toBeTruthy();
    act(() => confirmButton().click());

    await act(async () => {
      held.resolve(json(200, savedReply(posts(api)[0].init.body)));
    });
    // After the save, proposal 2 starts from an older base. It is blocked before any call.
    await waitFor(() => expect(part("Change").getByText(TEXT.olderBase)).toBeTruthy());
    expect(confirmButton().disabled).toBe(true);
    expect(posts(api)).toHaveLength(1);
  });

  it("blocks Confirm when the saved set holds a field that Assist does not know", async () => {
    const set = validSet();
    questionIn(set, "ShopName").futureField = "kept by Core";
    const api = await start(server({ [SAVED_URL]: () => json(200, set) }));
    await openScheme();
    await proposalReady();
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText("Step 1 cannot save: SchemeServe sent a field that Assist does not know")).toBeTruthy();
    expect(screen.queryByText(/futureField/)).toBeNull();
    expect(posts(api)).toEqual([]);
  });

  it("does not run again when the person selects another proposal and comes back", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    pickProposal(2);
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(posts(api)).toHaveLength(1);
  });

  it("gives step 2 not run when the person left it out", async () => {
    await start();
    await openScheme();
    await proposalReady();
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 2" }));
    expect(confirmButton().textContent).toBe("Confirm 1 step on dev");
    await confirmAndWait();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.leftOut)).toBeTruthy();
  });

  it("starts the next request from the saved set, so a second save passes the check of the saved set", async () => {
    const makeRequired: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: true };
    let acts = 0;
    const api = await start(
      server({
        [ACT_URL]: () => {
          acts += 1;
          return json(200, editReply(acts === 1 ? UPDATE_REQUIRED : makeRequired));
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();

    const next = "Make the shop name required.";
    request(next);
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${next}` });
    // The value before comes from the saved set, not from the set of the first open.
    const changes = within(part("Change").getByRole("list", { name: "Changes in plain words" }));
    expect(changes.getByRole("group", { name: "Before" }).textContent).toBe("Required: no");
    expect(changes.getByRole("group", { name: "After" }).textContent).toBe("Required: yes");

    const before = api.calls.length;
    await confirmAndWait();
    await waitFor(() => expect(callsAfter(api, before)).toEqual(RUN_AND_READ));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/datalookups/?Skip=`))).toHaveLength(1);
  });

  it("keeps the sets out of browser storage after a save", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await start();
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    expect(setItem.mock.calls.map(([key]) => key).filter((key) => key !== PANEL_SIZES_KEY)).toEqual([]);
  });

  it("stops the wait for the lookups when the person opens another version, so the composer is free", async () => {
    const held = deferred<Response>();
    const api = await start(server({ [`${DEV}/datalookups/`]: () => held.promise }));
    await openScheme();
    request();
    await act(async () => {});
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    expect(await screen.findByText(TEXT.otherOpen)).toBeTruthy();
    expect(api.calls.filter((call) => call.url === ACT_URL)).toEqual([]);
    // The composer is free. With the Published version open, it says why it sends nothing.
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Saved" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` });
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("with a cookie session on live, saves and publishes as on dev, after the live text", async () => {
    const api = server();
    await startOnLive("cookie", api);
    await openScheme();
    await proposalReady();
    expect(part("Change").getByText(LIVE_NOTE)).toBeTruthy();
    expect(confirmButton().textContent).toBe("Confirm 2 steps on live");
    expect(confirmButton().disabled).toBe(false);
    expect(proposalPanel().queryByText(/read[- ]only/i)).toBeNull();
    const before = api.calls.length;
    await confirmAndWait();
    await waitFor(() => expect(callsAfter(api, before)).toEqual(RUN_AND_READ));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
  });

  it("with an own session on live, gives no Confirm button and sends no write", async () => {
    const api = server();
    await startOnLive("own", api);
    await openScheme();
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.queryAllByRole("button").filter((button) => /confirm/i.test(button.textContent ?? ""))).toEqual([]);
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/`)).every((call) => call.init.method === "GET")).toBe(true);
  });
});

// Slice 19 Task 24: the answer sets go when the scheme opens again.
async function makeAnswerSet() {
  fireEvent.click(screen.getByRole("button", { name: "Make answer sets" }));
  await proposalPanel().findByLabelText("Outcome");
  fireEvent.click(screen.getByRole("button", { name: "Make" }));
  await proposalPanel().findByRole("article", { name: /^Answer set 1/ }, { timeout: 15_000 });
  await waitFor(() => expect(proposalPanel().queryByRole("button", { name: "Stop" })).toBeNull());
  pickProposal(2);
  await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
}
const LISTS: Record<string, FetchHandler> = {
  [`${DEV}/rules/`]: () => json(200, []),
  [`${DEV}/insurers/`]: () => json(200, page([], 100)),
  [`${DEV}/endorsements/`]: () => json(200, page([], 100)),
  [`${DEV}/documenttemplates/`]: () => json(200, page([], 100)),
};

it("asks before Load again drops the answer sets", async () => {
  let reads = 0;
  const changed = () => {
    const set = validSet();
    if (++reads > 1) questionIn(set, "ShopName").text = "Trading name";
    return json(200, set);
  };
  await start(server({ ...LISTS, [SAVED_URL]: changed }));
  await openScheme();
  await proposalReady();
  await confirmAndWait();
  await makeAnswerSet();
  const again = () => fireEvent.click(part("Result").getByRole("button", { name: "Load again" }));
  again();
  expect(screen.getByRole("alertdialog", { name: "You have 1 answer set. Leave it?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
  expect(proposalPanel().getByRole("heading", { name: `Proposal 2: ${REQUEST}` })).toBeTruthy();
  again();
  leaveWork();
  expect(await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` })).toBeTruthy();
}, 30_000);
