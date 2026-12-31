// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../test/leave-work";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { lockUrls, lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";
import { startOnLive } from "../../test/live-sessions";
import { pickProposal } from "../../test/history";

// Changes in order. Spec: docs/specs/done/slice-2-scheme-edit.md, "Add a page, and changes in order".
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23. All names and values are synthetic.
// One request gives an ordered list of changes. Assist shows a proposal for the first change. After its Confirm and a
// save that passes its read-back, Assist applies the next change to the saved set and shows its proposal, with no new
// model call. Each proposal needs its own Confirm.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Add a Claims page with a question about recent claims.";
// The title of the proposal for change 2 of 2.
const LATER = `${REQUEST} (change 2 of 2)`;
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const { take: TAKE_URL, release: RELEASE_URL } = lockUrls(DEV);

const ADD_PAGE: OneChange = {
  op: "add-page",
  page: { questionPageId: "PageClaims", pageTitle: "Claims", stubTitle: "Claims", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
  after: "Page1",
};
const ADD_QUESTION: OneChange = {
  op: "add-question",
  page: "PageClaims",
  after: null,
  question: {
    formName: "ClaimsLastFiveYears",
    controlType: "Radio",
    text: "Has the client had a claim in the last five years?",
    required: true,
    options: [
      { key: "Yes", value: "Yes" },
      { key: "No", value: "No" },
    ],
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
  },
};
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };

const TEXT = {
  next: "Assist shows the next change after you confirm this one and the save passes.",
  last: "Assist made this change from the set that the save of change 1 of 2 returned. This is the last change of your request.",
  // The saved set has a template id, as after a publish. The save response leaves it out: a known change.
  matches: "SchemeServe saved the set. The read-back matches the new set. 1 difference is a known change that SchemeServe makes on a save.",
  failed: "The save of change 1 of 2 failed. Assist did not make a proposal for change 2 of 2.",
  publishFailed: "The publish of change 1 of 2 failed. Assist did not make a proposal for change 2 of 2.",
  publishUnknown: "Assist does not know if the publish of change 1 of 2 landed. Assist did not make a proposal for change 2 of 2.",
  unknown: "Assist does not know if the save of change 1 of 2 landed. Assist did not make a proposal for change 2 of 2.",
  notRun: "The save of change 1 of 2 did not run. Assist did not make a proposal for change 2 of 2.",
  otherOpen: "You opened the scheme again, or another scheme or version. Assist did not make a proposal for change 2 of 2.",
  otherSave: "Another change saved the question set first. Assist did not make a proposal for change 2 of 2.",
  retired: "Assist does not know if an earlier save landed. Assist did not make a proposal for change 2 of 2.",
  doesNotApply: "Change 2 of 3 does not apply to the question set. Assist did not make a proposal for change 3 of 3.",
  readOnly: "This session is read-only. Assist did not make a proposal for change 2 of 2.",
  noSave: "Change 1 of 2 needs no save, so Assist made a proposal for change 2 of 2 from the same question set.",
  sameSet: "Assist made this change from the same question set as change 1 of 2. This is the last change of your request.",
  skipNote: "This change needs no save, so Assist shows the next change now.",
  dropNote: "Assist does not make a proposal for the later changes. The conversation says why.",
  firstDoesNotApply: "Change 1 of 2 does not apply to the question set. Assist did not make a proposal for change 2 of 2.",
  saved: "Saved change 1 of 2 (proposal 2): added page Claims.",
  savedLast: "Saved change 2 of 2 (proposal 3): added question Has the client had a claim in the last five years? (ClaimsLastFiveYears) on Claims.",
} as const;

type QuestionSetJson = { questionPages: { questionPageId: string; questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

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

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(changes: OneChange[]) {
  return { changes, model: MODEL, durationMs: 1500, issues: [] };
}

// The act route gives each reply in turn, then the last one again.
function acts(...replies: OneChange[][]): FetchHandler {
  let index = 0;
  return () => json(200, editReply(replies[Math.min(index++, replies.length - 1)] ?? []));
}

// A small SchemeServe double. The saved set is state: a save replaces it, unless a test gives its own handler.
// Publish writes a new template row with a new id. After it, the saved read gives the published template, because
// its row is newer than the saved file (QSA/DAL/QuestionSetsData.cs:213-217).
function server(extra: Record<string, FetchHandler> = {}, base = DEV, initial: () => QuestionSetJson = validSet) {
  let saved: Record<string, unknown> = initial();
  let published: Record<string, unknown> = initial();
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
    [ACT_URL]: acts([ADD_PAGE, ADD_QUESTION]),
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
  await openScheme();
  return api;
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function request(text = REQUEST) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

async function proposal(n: number, title = REQUEST) {
  await proposalPanel().findByRole("heading", { name: new RegExp(`^Proposal ${n}: (?!Open )[^(]*${/ \(change \d of \d\)$/.exec(title)?.[0].replace(/[()]/g, "\\$&") ?? ""}$`) });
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

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
}

function messages() {
  return within(screen.getByRole("log", { name: "Messages" }));
}

// The saves. Publish is step 2 of each proposal, and publishes() counts it.
function posts(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === SAVE_URL);
}

function publishes(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === PUBLISH_URL);
}

function actCalls(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.url === ACT_URL);
}

function sentSet(call: FetchCall | undefined): QuestionSetJson {
  return JSON.parse(String(call?.init.body)) as QuestionSetJson;
}

function pageOf(set: QuestionSetJson, id: string) {
  return set.questionPages.find((item) => item.questionPageId === id);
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

describe("changes in order", () => {
  it("gives proposal 1 for the page, then after Confirm and the save, proposal 2 for the question on the new page, which saves after its own Confirm", async () => {
    const api = await start();
    request();
    await proposal(2);
    expect(part("Action").getByText("Change 1 of 2")).toBeTruthy();
    expect(part("Action").getByText(TEXT.next)).toBeTruthy();
    expect(confirmButton().disabled).toBe(false);

    fireEvent.click(confirmButton());
    // The first save holds the new page and no question on it.
    // Proposal 2 comes with no typing and no new model call. The panel shows it.
    await proposal(3, LATER);
    expect(posts(api)).toHaveLength(1);
    expect(pageOf(sentSet(posts(api)[0]), "PageClaims")?.questions).toEqual([]);
    expect(actCalls(api)).toHaveLength(1);
    expect(part("Action").getByText("Change 2 of 2")).toBeTruthy();
    expect(part("Action").getByText(TEXT.last)).toBeTruthy();
    expect(messages().getByText(TEXT.saved)).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 3 proposals" })).toBeTruthy();
    // Proposal 2 needs its own Confirm. Nothing saves before it.
    expect(posts(api)).toHaveLength(1);
    expect(confirmButton().disabled).toBe(false);

    // Proposal 1 keeps its result.
    pickProposal(2);
    await proposal(2);
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.matches)).toBeTruthy();
    pickProposal(3);
    await proposal(3, LATER);

    const before = api.calls.length;
    await confirmAndWait();
    // The saved set changed with the publish of proposal 2. The check of the saved set still passes, because the base
    // is the published set that Assist read back.
    await waitFor(() =>
      expect(api.calls.slice(before).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`)).toEqual([
        `POST ${TAKE_URL}`,
        `GET ${SAVED_URL}`,
        `POST ${SAVE_URL}`,
        `POST ${PUBLISH_URL}`,
        `GET ${PUBLISHED_URL}`,
        `POST ${RELEASE_URL}`,
        // After the last save of the request, Assist reads the saved set again (plan Task 8 of slice 2a).
        `GET ${SAVED_URL}`,
      ]),
    );
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    const second = sentSet(posts(api)[1]);
    expect(pageOf(second, "PageClaims")?.questions.map((question) => question.formName)).toEqual(["ClaimsLastFiveYears"]);
    expect(posts(api)).toHaveLength(2);
    expect(actCalls(api)).toHaveLength(1);
    // The save of the last change passed its read-back too, so it gets a saved line. The line of change 1 folds.
    expect(await messages().findByText(TEXT.savedLast)).toBeTruthy();
    expect(messages().queryByText(TEXT.saved)).toBeNull();
    expect(messages().getByRole("button", { name: "Show 1 earlier saved change" })).toBeTruthy();
  });

  it("gives no saved line for the last change when its save fails", async () => {
    // The first save and its publish pass. The second save fails.
    let saves = 0;
    let saved: Record<string, unknown> = validSet();
    const api = server({
      [SAVED_URL]: () => json(200, saved),
      [SAVE_URL]: (_url, init) => {
        saves += 1;
        if (saves > 1) return json(400, { title: "One or more validation errors occurred.", errors: { Page: ["Refused."] } });
        saved = savedReply(init.body);
        return json(200, saved);
      },
      [PUBLISH_URL]: () => {
        saved = { ...saved, questionSetId: 3002 };
        return json(200, saved);
      },
      [PUBLISHED_URL]: () => json(200, saved),
    });
    await start(api);
    request();
    await proposal(2);
    fireEvent.click(confirmButton());
    await proposal(3, LATER);
    await confirmAndWait();
    expect(stepResult(1).getByText("failed")).toBeTruthy();
    expect(messages().getByText(TEXT.saved)).toBeTruthy();
    expect(messages().queryByText(/^Saved change 2 of 2/)).toBeNull();
  });

  it("shows no order note for a reply with one change", async () => {
    await start(server({ [ACT_URL]: acts([UPDATE_REQUIRED]) }));
    request("Make the shop name optional.");
    await proposal(2, "Make the shop name optional.");
    expect(part("Action").queryByText(/^Change 1 of/)).toBeNull();
  });

  it("never saves the later change for a typed yes", async () => {
    const api = await start(server({ [ACT_URL]: acts([ADD_PAGE, ADD_QUESTION], [UPDATE_REQUIRED]) }));
    request();
    await proposal(2);
    fireEvent.click(confirmButton());
    await proposal(3, LATER);
    expect(posts(api)).toHaveLength(1);

    request("yes");
    await proposal(4, "yes");
    // The typed yes is a new request. It saves nothing.
    expect(posts(api)).toHaveLength(1);
  });

  it("drops the later change when the save of the first change fails, and says why", async () => {
    const api = await start(server({ [SAVE_URL]: () => json(400, { title: "One or more validation errors occurred.", errors: { Page: ["Refused."] } }) }));
    request();
    await proposal(2);
    await confirmAndWait();
    expect(stepResult(1).getByText("failed")).toBeTruthy();
    expect(await messages().findByText(TEXT.failed)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3: / })).toBeNull();
    expect(posts(api)).toHaveLength(1);
    expect(actCalls(api)).toHaveLength(1);
  });

  it("drops the later change when the read-back does not match", async () => {
    const api = await start(
      server({
        [SAVE_URL]: (_url, init) => {
          const back = savedReply(init.body);
          back.questionPages = back.questionPages.filter((item) => item.questionPageId !== "PageClaims");
          return json(200, back);
        },
      }),
    );
    request();
    await proposal(2);
    await confirmAndWait();
    expect(stepResult(1).getByText("failed")).toBeTruthy();
    expect(await messages().findByText(TEXT.failed)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3: / })).toBeNull();
    expect(posts(api)).toHaveLength(1);
  });

  it("drops the later change when the outcome of the first save is unknown", async () => {
    const api = await start(server({ [SAVE_URL]: () => json(500, {}) }));
    request();
    await proposal(2);
    await confirmAndWait();
    expect(stepResult(1).getByText("outcome unknown")).toBeTruthy();
    expect(await messages().findByText(TEXT.unknown)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3: / })).toBeNull();
    expect(posts(api)).toHaveLength(1);
  });

  it("drops the later change when the first save does not run because the saved set changed", async () => {
    let reads = 0;
    const api = await start(
      server({
        [SAVED_URL]: () => {
          reads += 1;
          const set = validSet();
          if (reads > 1) (set.questionPages[0]?.questions[0] ?? {}).text = "Trading name";
          return json(200, set);
        },
      }),
    );
    request();
    await proposal(2);
    await confirmAndWait();
    expect(stepResult(1).getByText("not run")).toBeTruthy();
    expect(await messages().findByText(TEXT.notRun)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Proposal 3: / })).toBeNull();
    expect(posts(api)).toEqual([]);
  });

  it("drops the later change when the person opens another version, and says why", async () => {
    const api = await start();
    request();
    await proposal(2);
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    leaveWork();
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` });
    expect(await messages().findByText(TEXT.otherOpen)).toBeTruthy();
    expect(posts(api)).toEqual([]);
  });

  it("drops the later change when another proposal saves the question set first", async () => {
    const other = "Make the shop name optional.";
    const api = await start(server({ [ACT_URL]: acts([ADD_PAGE, ADD_QUESTION], [UPDATE_REQUIRED]) }));
    request();
    await proposal(2);
    request(other);
    await proposal(3, other);
    await confirmAndWait();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(await messages().findByText(TEXT.otherSave)).toBeTruthy();
    expect(posts(api)).toHaveLength(1);
    // Proposal 2 starts from the earlier load, so its Confirm is blocked.
    pickProposal(2);
    await proposal(2);
    expect(confirmButton().disabled).toBe(true);
  });

  it("drops the later change when another save of the same load has an unknown outcome", async () => {
    const other = "Make the shop name optional.";
    const api = await start(server({ [ACT_URL]: acts([ADD_PAGE, ADD_QUESTION], [UPDATE_REQUIRED]), [SAVE_URL]: () => json(500, {}) }));
    request();
    await proposal(2);
    request(other);
    await proposal(3, other);
    await confirmAndWait();
    expect(stepResult(1).getByText("outcome unknown")).toBeTruthy();
    expect(await messages().findByText(TEXT.retired)).toBeTruthy();
    expect(posts(api)).toHaveLength(1);
  });

  it("shows a later change that no longer applies with the reason and no steps, and drops the rest", async () => {
    const onMissingPage: OneChange = { ...ADD_QUESTION, page: "PageMissing" } as OneChange;
    const third: OneChange = { op: "add-option", formName: "ClaimsLastFiveYears", option: { key: "Unsure", value: "Not sure" } };
    const api = await start(server({ [ACT_URL]: acts([ADD_PAGE, onMissingPage, third]) }));
    request();
    await proposal(2);
    expect(part("Action").getByText("Change 1 of 3")).toBeTruthy();
    fireEvent.click(confirmButton());
    await proposal(3, `${REQUEST} (change 2 of 3)`);
    expect(part("Action").getByText("Change 2 of 3")).toBeTruthy();
    expect(part("Action").getByText("Assist cannot apply the change")).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })?.hasAttribute("disabled") ?? true).toBe(true);
    expect(await messages().findByText(TEXT.doesNotApply)).toBeTruthy();
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: /^Proposal 4: / })).toBeNull();
    expect(posts(api)).toHaveLength(1);
    expect(actCalls(api)).toHaveLength(1);
  });

  it("drops the later changes when the first change does not apply", async () => {
    const onMissingPage: OneChange = { ...ADD_QUESTION, page: "PageMissing" } as OneChange;
    const api = await start(server({ [ACT_URL]: acts([onMissingPage, ADD_PAGE]) }));
    request();
    await proposal(2);
    expect(part("Action").getByText("Assist cannot apply the change")).toBeTruthy();
    expect(await messages().findByText(TEXT.firstDoesNotApply)).toBeTruthy();
    await waitFor(() => expect(posts(api)).toEqual([]));
  });
  // Review finding 1: the open base changes while the save of change 1 is still going.
  it("says that the save passed and that the person opened another version, when the open comes during the save", async () => {
    const held = deferred<Response>();
    let body = "";
    const api = await start(
      server({
        [SAVE_URL]: (_url, init) => {
          body = String(init.body);
          return held.promise;
        },
        // The publish of the saved set passes, so only the open changes what Assist does next.
        [PUBLISH_URL]: () => json(200, { ...savedReply(body), questionSetId: 3002 }),
        [PUBLISHED_URL]: () => json(200, { ...savedReply(body), questionSetId: 3002 }),
      }),
    );
    request();
    await proposal(2);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` });
    await act(async () => held.resolve(json(200, savedReply(body))));
    expect(await messages().findByText(TEXT.otherOpen)).toBeTruthy();
    expect(messages().getByText(TEXT.saved)).toBeTruthy();
    expect(messages().queryByText(TEXT.otherSave)).toBeNull();
    expect(posts(api)).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: /change 2 of 2/ })).toBeNull();
  });

  it("with a cookie session on live, shows change 2 after the save of change 1", async () => {
    const api = server();
    await startOnLive("cookie", api);
    await openScheme();
    request();
    await proposal(2);
    expect(part("Action").getByText(TEXT.next)).toBeTruthy();
    fireEvent.click(confirmButton());
    await proposal(3, LATER);
    expect(posts(api)).toHaveLength(1);
  });

  it("with an own session on live, drops the later change and says why", async () => {
    const api = server();
    await startOnLive("own", api);
    await openScheme();
    request();
    await proposal(2);
    expect(await messages().findByText(TEXT.readOnly)).toBeTruthy();
    // The note of change 1 matches the conversation: no proposal follows.
    expect(part("Action").getByText(TEXT.dropNote)).toBeTruthy();
    expect(part("Action").queryByText(TEXT.next)).toBeNull();
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/`)).every((call) => call.init.method === "GET")).toBe(true);
  });

  it("gives one save and one proposal for change 2 after a double click on Confirm", async () => {
    const api = await start();
    request();
    await proposal(2);
    const button = confirmButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await proposal(3, LATER);
    await act(async () => {});
    expect(posts(api)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "History, 3 proposals" })).toBeTruthy();
  });

  // Task 10: the next proposal waits for step 2 to end, whatever its result, so that two writes never overlap.
  it("shows the next change only after the publish of step 2 ends", async () => {
    const held = deferred<Response>();
    let published: unknown;
    const api = await start(
      server({
        [PUBLISH_URL]: () => held.promise,
        [PUBLISHED_URL]: () => json(200, published),
      }),
    );
    request();
    await proposal(2);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(publishes(api)).toHaveLength(1));
    await act(async () => {});

    // The save passed, but the publish has no answer yet. No later proposal shows.
    expect(posts(api)).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: /change 2 of 2/ })).toBeNull();
    expect(screen.getByRole("button", { name: "History, 2 proposals" })).toBeTruthy();
    expect(messages().queryByText(TEXT.saved)).toBeNull();

    published = { ...sentSet(posts(api)[0]), questionSetId: 3002 };
    await act(async () => held.resolve(json(200, published)));
    await proposal(3, LATER);
    expect(screen.getByRole("button", { name: "History, 3 proposals" })).toBeTruthy();
    expect(publishes(api)).toHaveLength(1);
    pickProposal(2);
    await proposal(2);
    expect(stepResult(2).getByText("done")).toBeTruthy();
  });

  // Review finding O4: after an included publish that is not "done", the next save would stop at the check of the saved
  // set, so the later changes do not run.
  it.each<[string, Record<string, FetchHandler>, string, string]>([
    ["an unknown outcome", { [PUBLISH_URL]: () => json(500, {}) }, "outcome unknown", TEXT.publishUnknown],
    [
      "a read-back that does not match",
      { [PUBLISHED_URL]: () => json(200, { ...validSet(), questionSetId: 3002 }) },
      "failed",
      TEXT.publishFailed,
    ],
  ])("says that the save passed, then drops the later change, after a publish with %s", async (_name, extra, state, reason) => {
    const api = await start(server(extra));
    request();
    await proposal(2);
    await confirmAndWait();
    expect(stepResult(2).getByText(state)).toBeTruthy();
    expect(await messages().findByText(reason)).toBeTruthy();
    expect(messages().getByText(TEXT.saved)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /change 2 of 2/ })).toBeNull();
    expect(screen.getByRole("button", { name: "History, 2 proposals" })).toBeTruthy();
    expect(publishes(api)).toHaveLength(1);
    expect(posts(api)).toHaveLength(1);
  });

  it("shows the next change when the person left out step 2", async () => {
    const api = await start();
    request();
    await proposal(2);
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 2" }));
    fireEvent.click(confirmButton());
    await proposal(3, LATER);
    expect(messages().getByText(TEXT.saved)).toBeTruthy();
    expect(publishes(api)).toEqual([]);
  });

  // Review finding 3: a change that needs no save leaves the saved set as the open base.
  it("after a change that needs no save, shows the next change at once on the same set, and says so", async () => {
    const duplicate: OneChange = { op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." };
    const api = await start(server({ [ACT_URL]: acts([duplicate, UPDATE_REQUIRED]) }));
    request();
    await proposal(3, LATER);
    expect(messages().getByText(TEXT.noSave)).toBeTruthy();
    expect(part("Action").getByText("Change 2 of 2")).toBeTruthy();
    expect(part("Action").getByText(TEXT.sameSet)).toBeTruthy();
    expect(posts(api)).toEqual([]);
    expect(actCalls(api)).toHaveLength(1);
    expect(confirmButton().disabled).toBe(false);
    await confirmAndWait();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(posts(api)).toHaveLength(1);

    // The note of change 1 says that the next change shows now, as it did.
    pickProposal(2);
    await proposal(2);
    expect(part("Action").getByText(TEXT.skipNote)).toBeTruthy();
    expect(part("Action").queryByText(TEXT.next)).toBeNull();
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 1. The coverage comes from the set that the request
// read, so each proposal of one request shows the same coverage, also after a save adds a page at the start.
describe("the coverage of a request kind, in changes in order", () => {
  const YES_NO_REQUEST = "Change all Yes/No to Text";
  const YES_NO = [
    { key: "Yes", value: "Yes" },
    { key: "No", value: "No" },
  ];
  const FIRST_PAGE: OneChange = { ...ADD_PAGE, after: null } as OneChange;
  const TO_TEXT: OneChange = { op: "update-question", formName: "HasAlarm", field: "controlType", value: "Text" };

  // The fixture with a Yes/No question on page 1 and a Yes/No column in the TableControl StockItems.
  function yesNoSet(): QuestionSetJson {
    const raw = validSet();
    const questions = raw.questionPages[0].questions;
    questions.splice(1, 0, { ...questions[0], formName: "HasAlarm", text: "Has alarm", controlType: "Radio", options: YES_NO });
    const stock = questions.find((item) => item.formName === "StockItems") as { columns: Record<string, unknown>[] };
    stock.columns[0] = { ...stock.columns[0], controlType: "Radio", options: YES_NO };
    return raw;
  }

  function coverageText(): string[] {
    const coverage = within(part("Action").getByRole("region", { name: "Coverage" }));
    return coverage.getAllByRole("listitem").map((item) => item.textContent ?? "");
  }

  it("shows the same coverage on proposal 3, after the save of a new first page, as on proposal 2", async () => {
    await start(server({ [ACT_URL]: acts([FIRST_PAGE, TO_TEXT]) }, DEV, yesNoSet));
    request(YES_NO_REQUEST);
    await proposal(2, YES_NO_REQUEST);
    const summary = "Yes/No: 1 question and 1 column match. The planned changes cover 1 of 2.";
    expect(within(part("Action").getByRole("region", { name: "Coverage" })).getByText(summary)).toBeTruthy();
    const first = coverageText();
    expect(first.join("\n")).toContain("Shop details");
    expect(first.join("\n")).not.toContain("Claims");

    fireEvent.click(confirmButton());
    await proposal(3, `${YES_NO_REQUEST} (change 2 of 2)`);
    expect(within(part("Action").getByRole("region", { name: "Coverage" })).getByText(summary)).toBeTruthy();
    expect(coverageText()).toEqual(first);
  });
});

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 6. A request with more than one change shows the
// list of all planned changes above the current change, grouped by page. The list is read-only. Confirm writes only
// the current change.
describe("the list of planned changes", () => {
  const THREE = [ADD_PAGE, UPDATE_REQUIRED, ADD_QUESTION];
  const PLAN_NOTE =
    "Assist calculated the values of each planned change from the set that your request read, with the changes before it applied. " +
    "The proposal of each change shows its values from its own set.";

  function planned() {
    return within(part("Change").getByRole("region", { name: "Planned changes" }));
  }

  // The rows of the list, by their names. A row name starts with "Change n of m:".
  function rowNames(scope = planned()): string[] {
    return scope
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("aria-label") ?? "")
      .filter((name) => /^Change \d+ of \d+:/.test(name));
  }

  function row(n: number, of = 3) {
    return within(planned().getByRole("listitem", { name: new RegExp(`^Change ${n} of ${of}:`) }));
  }

  function open(n: number, of = 3) {
    const summary = planned().getByRole("listitem", { name: new RegExp(`^Change ${n} of ${of}:`) }).querySelector("summary");
    if (!summary) throw new Error(`no summary for change ${n}`);
    fireEvent.click(summary);
  }

  it("is one closed line that opens the list, with the place of this change", async () => {
    await start(server({ [ACT_URL]: acts(THREE) }));
    request();
    await proposal(2);
    const list = part("Change").getByRole("region", { name: "Planned changes" }).querySelector("details");
    expect(list?.open).toBe(false);
    expect(list?.querySelector("summary")?.textContent).toBe("Planned changesthis is change 1 of 3.");
  });

  it("groups every change of the request by page, in the order of the pages in the set", async () => {
    await start(server({ [ACT_URL]: acts(THREE) }));
    request();
    await proposal(2);
    expect(planned().getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["Shop details", "Claims"]);
    expect(rowNames(within(planned().getByRole("list", { name: "Shop details" })))).toEqual(["Change 2 of 3: Change question Shop name (ShopName)"]);
    const claims = rowNames(within(planned().getByRole("list", { name: "Claims" })));
    expect(claims).toHaveLength(2);
    expect(claims[0]).toBe("Change 1 of 3: Add page Claims");
    expect(claims[1]).toMatch(/^Change 3 of 3: Add question .*ClaimsLastFiveYears/);
  });

  it("shows the before and after of a change before its turn, from the set that the request read", async () => {
    await start(server({ [ACT_URL]: acts(THREE) }));
    request();
    await proposal(2);
    expect(planned().getByText(PLAN_NOTE)).toBeTruthy();
    open(2);
    expect(within(row(2).getByRole("group", { name: "Before" })).getByText("yes")).toBeTruthy();
    expect(within(row(2).getByRole("group", { name: "After" })).getByText("no")).toBeTruthy();
  });

  it("marks the current change, and marks each saved change after its save", async () => {
    await start(server({ [ACT_URL]: acts(THREE) }));
    request();
    await proposal(2);
    expect(row(1).getByText("Current change")).toBeTruthy();
    expect(row(2).getByText("Planned")).toBeTruthy();
    expect(row(3).getByText("Planned")).toBeTruthy();

    fireEvent.click(confirmButton());
    await proposal(3, `${REQUEST} (change 2 of 3)`);
    expect(row(1).getByText("Saved")).toBeTruthy();
    expect(row(2).getByText("Current change")).toBeTruthy();
    expect(row(3).getByText("Planned")).toBeTruthy();

    fireEvent.click(confirmButton());
    await proposal(4, `${REQUEST} (change 3 of 3)`);
    expect(row(1).getByText("Saved")).toBeTruthy();
    expect(row(2).getByText("Saved")).toBeTruthy();
    expect(row(3).getByText("Current change")).toBeTruthy();

    // The last change shows as saved after its save passes the read-back.
    await confirmAndWait();
    expect(row(3).getByText("Saved")).toBeTruthy();
    // An earlier proposal shows its own change as saved too.
    pickProposal(2);
    await proposal(2);
    expect(row(1).getByText("Saved")).toBeTruthy();
    expect(row(2).getByText("Planned")).toBeTruthy();
  });

  it("marks a change that cannot apply", async () => {
    const missing: OneChange = { op: "update-question", formName: "NoSuchQuestion", field: "required", value: false };
    await start(server({ [ACT_URL]: acts([UPDATE_REQUIRED, missing]) }));
    request();
    await proposal(2);
    expect(row(2, 2).getByText("Cannot apply")).toBeTruthy();
    expect(planned().getByRole("listitem", { name: "Change 2 of 2: Change question NoSuchQuestion: Assist cannot apply this change" })).toBeTruthy();
  });

  it("marks a change that needs no save as such", async () => {
    const duplicate: OneChange = { op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." };
    await start(server({ [ACT_URL]: acts([duplicate, UPDATE_REQUIRED]) }));
    request();
    await proposal(3, LATER);
    expect(row(1, 2).getByText("No save needed")).toBeTruthy();
    expect(row(2, 2).getByText("Current change")).toBeTruthy();
  });

  it("has no Confirm or other write action, and opening each row writes nothing", async () => {
    const api = await start(server({ [ACT_URL]: acts(THREE) }));
    request();
    await proposal(2);
    expect(planned().queryAllByRole("button")).toEqual([]);
    expect(planned().queryAllByRole("checkbox")).toEqual([]);
    expect(planned().queryByText(/Confirm/)).toBeNull();
    for (const n of [1, 2, 3]) open(n);
    await act(async () => {});
    expect(posts(api)).toEqual([]);
    expect(part("Change").getAllByRole("button", { name: /^Confirm/ })).toHaveLength(1);
  });

  it("shows no list for a reply with one change", async () => {
    await start(server({ [ACT_URL]: acts([UPDATE_REQUIRED]) }));
    request("Make the shop name optional.");
    await proposal(2, "Make the shop name optional.");
    expect(part("Change").queryByRole("region", { name: "Planned changes" })).toBeNull();
  });
});

// Plan Task 8 (slice 2a): James's steps. A request gives a queue of changes, and the person confirms each one. Then the
// person sends a new request. After the last save of the queue, Assist reads the question set from Core again. The
// context pane and the next request use that read. Here the read holds a page that the saves did not write, as when
// another person changes the set in SchemeServe, so the test can tell the read from the set that the save returned.
describe("context after a save", () => {
  const ADD_PAGE_B = { ...ADD_PAGE, page: { ...ADD_PAGE.page, questionPageId: "PageLosses", pageTitle: "Losses", stubTitle: "Losses" }, after: "PageClaims" } as OneChange;
  const ADD_QUESTION_B = {
    ...ADD_QUESTION,
    page: "PageLosses",
    question: { ...(ADD_QUESTION as Extract<OneChange, { op: "add-question" }>).question, formName: "LossesLastFiveYears", text: "Has the client had a loss in the last five years?" },
  } as OneChange;
  const QUEUE = [ADD_PAGE, ADD_QUESTION, ADD_PAGE_B, ADD_QUESTION_B];
  const NEXT = "Make the shop name optional.";
  // The fixture shows 1 page and 4 questions. The queue adds 2 pages and 2 questions. The read adds 1 page and 1 question.
  const READ_COUNTS = "4 pages, 7 questions";
  const READ_AGAIN = "Question set, saved, read after the save";
  const TEXT_8 = {
    readFailed: "Assist could not read the question set again after the save. SchemeServe returned status 500. The context shows the set that the save returned.",
    otherOpen: "You opened the scheme again, or another scheme or version. Send the request again.",
    otherSave: "Another change saved the question set first. Send the request again.",
    loadFailed: "Assist could not read the question set again from SchemeServe. SchemeServe returned status 500. Assist did not send the request. Send it again.",
  } as const;

  // The set with one more page, as SchemeServe holds it after a change outside Assist.
  function withExtraPage(set: Record<string, unknown>): Record<string, unknown> {
    const copy = JSON.parse(JSON.stringify(set)) as QuestionSetJson;
    const first = copy.questionPages[0]!;
    const extra = { ...first, questionPageId: "PageExtra", pageTitle: "Extra", stubTitle: "Extra", validators: [], questionTriggers: [] };
    extra.questions = [{ ...first.questions[0], formName: "ExtraQuestion", text: "Extra question" }];
    copy.questionPages = [...copy.questionPages, extra];
    return copy;
  }

  // The server double of the describe above, with a read of the saved set that changes after the fourth save.
  // afterLast gives the reply to each read of the saved set after the fourth save.
  function queueServer(afterLast: (saved: Record<string, unknown>) => Response | Promise<Response>) {
    let saved: Record<string, unknown> = validSet();
    let saves = 0;
    return server({
      [ACT_URL]: acts(QUEUE, [UPDATE_REQUIRED]),
      [SAVED_URL]: () => (saves >= 4 ? afterLast(saved) : json(200, saved)),
      [SAVE_URL]: (_url, init) => {
        saves += 1;
        saved = savedReply(init.body);
        return json(200, saved);
      },
      [PUBLISH_URL]: () => {
        saved = { ...saved, questionSetId: 3000 + saves };
        return json(200, saved);
      },
      [PUBLISHED_URL]: () => json(200, saved),
    });
  }

  function counts(): string {
    return document.querySelector(".scheme-source__counts")?.textContent ?? "";
  }

  function savedReads(api: { calls: FetchCall[] }, from = 0): FetchCall[] {
    return api.calls.slice(from).filter((call) => (call.init.method ?? "GET") === "GET" && call.url === SAVED_URL);
  }

  async function runQueue(api: { calls: FetchCall[] }): Promise<number> {
    request();
    await proposal(2);
    let afterLastSave = 0;
    for (let n = 1; n <= 4; n += 1) {
      if (n === 4) afterLastSave = api.calls.length;
      await confirmAndWait();
      if (n < 4) await proposal(n + 2, `${REQUEST} (change ${n + 1} of 4)`);
    }
    await messages().findByText(/^Saved change 4 of 4/);
    return afterLastSave;
  }

  it("reads the set again after the last save of a queue, and the context pane shows the counts of that read", async () => {
    const api = await start(queueServer((saved) => json(200, withExtraPage(saved))));
    const from = await runQueue(api);
    expect(posts(api)).toHaveLength(4);
    await waitFor(() => expect(counts()).toBe(READ_COUNTS));
    // The read comes after the save and the publish of the last change.
    const calls = api.calls.slice(from).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
    expect(calls.lastIndexOf(`GET ${SAVED_URL}`)).toBeGreaterThan(calls.indexOf(`POST ${PUBLISH_URL}`));
  });

  it("starts a new request after a queue from the fresh read of the set", async () => {
    const api = await start(queueServer((saved) => json(200, withExtraPage(saved))));
    await runQueue(api);
    await waitFor(() => expect(counts()).toBe(READ_COUNTS));
    request(NEXT);
    await proposal(6, NEXT);
    expect(counts()).toBe(READ_COUNTS);
    const body = JSON.stringify((JSON.parse(String(actCalls(api)[1]?.init.body)) as { context: unknown }).context);
    expect(body).toContain("LossesLastFiveYears");
    expect(body).toContain("ExtraQuestion");
  });

  it("shows the read after the last save as a read, with its time and its counts", async () => {
    const api = await start(queueServer((saved) => json(200, withExtraPage(saved))));
    await runQueue(api);
    await waitFor(() => expect(counts()).toBe(READ_COUNTS));
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    const reads = within(await screen.findByRole("list", { name: "Reads" }));
    const row = reads.getByText(READ_AGAIN).closest("li")!;
    // The size of a read counts the two pages that SchemeServe makes too: the calculation page with 1 question and the
    // underwriting page. The count rules stay as they are (a decision for Nic).
    expect(row.textContent).toContain("6 pages, 8 questions");
    const time = row.querySelector("time")!.getAttribute("dateTime");
    expect(document.querySelector(".scheme-source__head time")?.getAttribute("dateTime")).toBe(time);
  });

  it("keeps a waiting queue when a new request mid-queue reads a set equal to the save response", async () => {
    const api = await start(queueServer((saved) => json(200, saved)));
    request();
    await proposal(2);
    await confirmAndWait();
    await proposal(3, `${REQUEST} (change 2 of 4)`);
    const before = savedReads(api).length;
    request(NEXT);
    await proposal(4, NEXT);
    // The base of proposal 3 came from a save, so the request read the set first. The read equals the save response.
    expect(savedReads(api).length).toBe(before + 1);
    expect(messages().queryByText(/Assist did not make a proposal for change 3 of 4/)).toBeNull();
    pickProposal(3);
    await proposal(3, `${REQUEST} (change 2 of 4)`);
    await confirmAndWait();
    await proposal(5, `${REQUEST} (change 3 of 4)`);
  });

  it("says that another change saved first when a save ends the read of a new request", async () => {
    let saved: Record<string, unknown> = validSet();
    let hold = false;
    const held = deferred<Response>();
    const api = await start(
      server({
        [ACT_URL]: acts(QUEUE, [UPDATE_REQUIRED]),
        [SAVED_URL]: () => {
          if (!hold) return json(200, saved);
          hold = false;
          return held.promise;
        },
        [SAVE_URL]: (_url, init) => {
          saved = savedReply(init.body);
          return json(200, saved);
        },
        [PUBLISH_URL]: () => {
          saved = { ...saved, questionSetId: 3100 };
          return json(200, saved);
        },
        [PUBLISHED_URL]: () => json(200, saved),
      }),
    );
    request();
    await proposal(2);
    await confirmAndWait();
    await proposal(3, `${REQUEST} (change 2 of 4)`);
    // The base of proposal 3 came from a save, so the new request reads the set first. That read waits.
    hold = true;
    request(NEXT);
    await waitFor(() => expect(hold).toBe(false));
    pickProposal(3);
    await proposal(3, `${REQUEST} (change 2 of 4)`);
    await confirmAndWait();
    expect(await messages().findByText(TEXT_8.otherSave)).toBeTruthy();
    held.resolve(json(200, saved));
    expect(actCalls(api)).toHaveLength(1);
  });

  it("ends a request that waits for a read that hangs when the person opens another version", async () => {
    const api = await start(queueServer(() => new Promise<Response>(() => {})));
    await runQueue(api);
    request(NEXT);
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    expect(await messages().findByText(TEXT_8.otherOpen)).toBeTruthy();
    expect(actCalls(api)).toHaveLength(1);
  });

  it("says so when the read after the last save fails, and sends no request from the old set", async () => {
    const api = await start(queueServer(() => json(500, {})));
    const from = await runQueue(api);
    expect(await messages().findByText(TEXT_8.readFailed)).toBeTruthy();
    expect(savedReads(api, from).length).toBeGreaterThan(1);
    request(NEXT);
    // The request reads the set again first. That read fails too, so no act request goes out.
    expect((await screen.findAllByText(TEXT_8.loadFailed)).length).toBeGreaterThan(0);
    expect(actCalls(api)).toHaveLength(1);
  });
});
