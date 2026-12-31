// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { SEARCH_SIZE } from "../client/schemes";
import { diffSets } from "../domain/change/diff";
import { App } from "./App";

// Compare two versions of the open scheme's question set. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 18.

vi.mock("../domain/change/diff", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../domain/change/diff")>();
  return { ...actual, diffSets: vi.fn(actual.diffSets) };
});

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const SAME = "The two versions are the same.";
const OLDER = "Published on 2026-11-02 16:40 (SchemeServe server time) by a.tester";
const SAME_CHOICE = "From and To are the same version. Choose two versions.";
const GONE = "The chosen version is no longer in the list of versions. Choose another version.";
const RATES = "IPT and the policy fee show the scheme's current rates in every version, so the compare cannot show a change to them.";
const ACT_URL = "/apps/assist/api/act";

// The Published set: Core sets questionSetId from the id of the published record
// (QSA/BLL/QuestionSetSerializerService.cs:129).
function validSet(): Record<string, unknown> {
  const set = JSON.parse(validRaw) as Record<string, unknown>;
  set.schemeId = SCHEME_ID;
  set.questionSetId = 2001;
  return set;
}

// The Saved set from the file has the id 0, which Core leaves out of the JSON (QSA/Models/QuestionSets/QuestionSet.cs:14-17).
function savedSame(): Record<string, unknown> {
  const set = validSet();
  delete set.questionSetId;
  return set;
}

type Page = { pageTitle: string; questions: { formName: string; text: string; options: { key: string; value: string }[] }[] };

// The Saved set differs from the Published set: a new question text, a new option, and one risk group less.
function savedSet(): Record<string, unknown> {
  const set = savedSame();
  const pages = set.questionPages as Page[];
  pages[0].questions[0].text = "Trading name";
  pages[0].questions[1].options.push({ key: "Online", value: "Online" });
  set.riskGroups = (set.riskGroups as { name: string }[]).filter((group) => group.name === "Main");
  return set;
}

// An older published version, for the same scheme, with another page title.
function olderSet(): Record<string, unknown> {
  const set = validSet();
  set.questionSetId = 305;
  (set.questionPages as Page[])[0].pageTitle = "Shop";
  return set;
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The version list in the shape that Core sends (QSA/Models/QuestionSetSummary.cs:11-30). Synthetic names.
const VERSION_LIST = [
  { schemeId: SCHEME_ID, quotationTemplateFilePath: "qbuilding.xml", createdByUsername: null, createdDate: "0001-01-01T00:00:00", masterAccountId: 7, hasBeenPublished: false },
  { schemeId: SCHEME_ID, questionSetId: 305, createdByUsername: "a.tester", createdDate: "2026-11-02T16:40:00", masterAccountId: 7, hasBeenPublished: true },
  { schemeId: SCHEME_ID, quotationTemplateFilePath: "qbuilding_2026-11-03 10-00_a.tester.xml", createdByUsername: "a.tester", createdDate: "2026-11-03T10:00:00", masterAccountId: 7, hasBeenPublished: false },
];

// A session in the group AdmSuperUsers, so the Debug switch is available.
function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, savedSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, validSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}`]: () => json(200, VERSION_LIST),
    [`${DEV}/questionsets/305`]: () => json(200, olderSet()),
    [`${DEV}/datalookups/`]: () => json(200, { ...page([]), size: 100 }),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await screen.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function reads(api: ReturnType<typeof routes>, path: string) {
  return api.calls.filter((call) => call.url.split("?")[0] === `${DEV}${path}`);
}

async function openCompare() {
  fireEvent.click(screen.getByRole("button", { name: "Compare versions" }));
  await proposalPanel().findByRole("heading", { name: `Compare versions of ${SCHEME_NAME}` });
}

function choose(label: "From" | "To", option: string) {
  const select = proposalPanel().getByRole("combobox", { name: label }) as HTMLSelectElement;
  const found = Array.from(select.options).find((item) => item.textContent === option);
  if (!found) throw new Error(`no option ${option}`);
  fireEvent.change(select, { target: { value: found.value } });
}

async function compare() {
  fireEvent.click(proposalPanel().getByRole("button", { name: "Compare" }));
  await waitFor(() => expect(proposalPanel().queryByText("Assist is reading the two versions.")).toBeNull());
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(diffSets).mockClear();
});

afterEach(() => {
  cleanup();
});

describe("Compare versions", () => {
  it("offers Saved, Published, and each older published version, with Published against Saved first", async () => {
    await start();
    await openCompare();
    const from = proposalPanel().getByRole("combobox", { name: "From" }) as HTMLSelectElement;
    const to = proposalPanel().getByRole("combobox", { name: "To" }) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(from.options).map((item) => item.textContent)).toEqual(["Saved", "Published", OLDER]));
    expect(Array.from(to.options).map((item) => item.textContent)).toEqual(["Saved", "Published", OLDER]);
    expect(from.selectedOptions[0].textContent).toBe("Published");
    expect(to.selectedOptions[0].textContent).toBe("Saved");
    // A save that was never published has no read route that Assist uses.
    expect(proposalPanel().getByText("Assist does not offer 1 save that was never published.")).toBeTruthy();
  });

  it("shows each change in plain words, grouped by page, with no paths while Debug is off", async () => {
    await start();
    await openCompare();
    await compare();
    const panel = proposalPanel();
    expect(panel.getByText("Changes from Published to Saved.")).toBeTruthy();
    const list = within(panel.getByRole("list", { name: "Changes in plain words" }));
    expect(list.getByRole("heading", { name: "Shop details" })).toBeTruthy();
    expect(list.getByRole("heading", { name: "Risk groups" })).toBeTruthy();
    const textCard = within(list.getByRole("listitem", { name: "Change question: Trading name (ShopName)" }));
    expect(within(textCard.getByRole("group", { name: "Before" })).getByText("Shop name")).toBeTruthy();
    expect(within(textCard.getByRole("group", { name: "After" })).getByText("Trading name")).toBeTruthy();
    expect(list.getByRole("listitem", { name: "Change question: Shop type (ShopType)" })).toBeTruthy();
    expect(list.getByRole("listitem", { name: "Remove risk group: Contents" })).toBeTruthy();
    expect(panel.queryByText(/Page1 \/ ShopName/)).toBeNull();
    expect(panel.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  it("shows the paths of the diff with Debug on", async () => {
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    await openCompare();
    await compare();
    expect(proposalPanel().getByText("Page1 / ShopName / text")).toBeTruthy();
  });

  it("says that two versions with the same content and different ids are the same", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, savedSame()) }));
    await openCompare();
    await compare();
    expect(proposalPanel().getByText(SAME)).toBeTruthy();
    expect(proposalPanel().queryByRole("list", { name: "Changes in plain words" })).toBeNull();
  });

  it("says that an older version with the same content as Published is the same", async () => {
    await start(routes({ [`${DEV}/questionsets/305`]: () => json(200, { ...validSet(), questionSetId: 305 }) }));
    await openCompare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    choose("From", OLDER);
    choose("To", "Published");
    await compare();
    expect(proposalPanel().getByText(SAME)).toBeTruthy();
  });

  it("says that From and To are the same version, and sends no read", async () => {
    const api = await start();
    await openCompare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    const before = api.calls.length;
    choose("From", "Saved");
    choose("To", "Saved");
    expect(proposalPanel().getByText(SAME_CHOICE)).toBeTruthy();
    const button = proposalPanel().getByRole("button", { name: "Compare" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    await act(async () => {});
    expect(api.calls.length).toBe(before);
  });

  it("says that the compare cannot show a change to IPT or the policy fee, and that it writes nothing", async () => {
    await start();
    await openCompare();
    expect(proposalPanel().getByText(RATES)).toBeTruthy();
    expect(proposalPanel().getByText(/Assist writes nothing\./)).toBeTruthy();
  });

  it("moves the focus to the compare heading when the view opens", async () => {
    await start();
    await openCompare();
    await waitFor(() => expect(document.activeElement).toBe(proposalPanel().getByRole("heading", { name: `Compare versions of ${SCHEME_NAME}` })));
  });

  it("announces the status line only, not the whole diff", async () => {
    await start();
    await openCompare();
    await compare();
    const live = proposalPanel().getByRole("status");
    expect(live.textContent).toBe("Changes from Published to Saved.");
    expect(within(live).queryByRole("list")).toBeNull();
    expect(proposalPanel().queryByRole("alert")).toBeNull();
  });

  it("says why Compare is off when the chosen older version leaves the list", async () => {
    let list: unknown[] = VERSION_LIST;
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}`]: () => json(200, list) }));
    await openCompare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    choose("From", OLDER);
    list = VERSION_LIST.filter((row) => row.questionSetId === undefined);
    fireEvent.click(screen.getByRole("button", { name: "Compare versions" }));
    await proposalPanel().findByText(GONE);
    expect((proposalPanel().getByRole("button", { name: "Compare" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("turns off Compare versions while a scheme open runs", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => held.promise }));
    fireEvent.click(within(screen.getByRole("group", { name: "Question set version" })).getByRole("button", { name: "Published" }));
    const button = screen.getByRole("button", { name: "Compare versions" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(proposalPanel().queryByRole("heading", { name: `Compare versions of ${SCHEME_NAME}` })).toBeNull();
    held.resolve(json(200, validSet()));
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("turns off Compare versions while a scheme edit runs", async () => {
    const held = deferred<Response>();
    await start(routes({ [ACT_URL]: () => held.promise }));
    fireEvent.change(screen.getByRole("textbox", { name: "Message to Assist" }), { target: { value: "Add a question" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const button = screen.getByRole("button", { name: "Compare versions" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(proposalPanel().queryByRole("heading", { name: `Compare versions of ${SCHEME_NAME}` })).toBeNull();
    held.resolve(json(500, {}));
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("reads an older published version by its id", async () => {
    const api = await start();
    await openCompare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    choose("From", OLDER);
    choose("To", "Published");
    await compare();
    expect(reads(api, "/questionsets/305")).toHaveLength(1);
    expect(proposalPanel().getByText(`Changes from ${OLDER} to Published.`)).toBeTruthy();
    // Slice 7 Task 19: each card of a set that the compare read has Show, also the set read by its id.
    const sources = within(screen.getByRole("list", { name: "Sources" }));
    expect(sources.getAllByRole("button", { name: /^Show Question set, / })).toHaveLength(2);
    expect(proposalPanel().getByRole("listitem", { name: "Change page: Shop details" })).toBeTruthy();
  });

  it("shows a plain message and no partial diff when a read fails", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(500, {}) }));
    // The open of the Saved version does not read the Published set.
    await openCompare();
    await compare();
    expect(proposalPanel().getByText("Assist could not read the Published version from SchemeServe. SchemeServe returned status 500.")).toBeTruthy();
    expect(proposalPanel().queryByRole("list", { name: "Changes in plain words" })).toBeNull();
    expect(proposalPanel().queryByText(SAME)).toBeNull();
  });

  it("refuses an older version of another scheme", async () => {
    await start(routes({ [`${DEV}/questionsets/305`]: () => json(200, { ...validSet(), schemeId: 101, questionSetId: 305 }) }));
    await openCompare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    choose("From", OLDER);
    await compare();
    expect(proposalPanel().getByText(`Assist could not read the ${OLDER} version from SchemeServe. It belongs to another scheme.`)).toBeTruthy();
    expect(proposalPanel().queryByRole("list", { name: "Changes in plain words" })).toBeNull();
  });

  it("still offers Saved and Published when the version list is not read", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}`]: () => json(500, {}) }));
    await openCompare();
    await proposalPanel().findByText("Assist could not read the list of older versions. Saved and Published are still available.");
    const from = proposalPanel().getByRole("combobox", { name: "From" }) as HTMLSelectElement;
    expect(Array.from(from.options).map((item) => item.textContent)).toEqual(["Saved", "Published"]);
  });

  it("sends only GET calls while it compares", async () => {
    const api = await start();
    const before = api.calls.length;
    await openCompare();
    await compare();
    await waitFor(() => expect(proposalPanel().getAllByRole("option", { name: OLDER })).toHaveLength(2));
    choose("From", OLDER);
    await compare();
    const sent = api.calls.slice(before);
    expect(sent.length).toBeGreaterThanOrEqual(4);
    for (const call of sent) expect(call.init.method).toBe("GET");
  });

  it("runs the diff once for each pair of loaded sets, not on each render", async () => {
    await start();
    vi.mocked(diffSets).mockClear();
    await openCompare();
    await compare();
    expect(diffSets).toHaveBeenCalledTimes(1);
    // A keystroke in the composer renders the workspace again.
    fireEvent.change(screen.getByRole("textbox", { name: /message/i }), { target: { value: "a" } });
    fireEvent.change(screen.getByRole("textbox", { name: /message/i }), { target: { value: "ab" } });
    await act(async () => {});
    expect(diffSets).toHaveBeenCalledTimes(1);
  });

  // Slice 19 Task 30: Published is the default, and only an open of Saved reads the two lists for a change.
  it.each(["Saved", "Published"])("names each lookup and each insurer, with %s open", async (version) => {
    const saved = savedSame();
    (saved.questionPages as { questions: Record<string, unknown>[] }[])[0].questions[1].fileLookup = "41";
    (saved.riskGroups as Record<string, unknown>[])[0].defaultInsurer = 12;
    const api = await start(
      routes({
        [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, saved),
        [`${DEV}/datalookups/`]: () => json(200, { ...page([{ dataLookupId: 41, displayName: "Synthetic trades" }]), size: 100 }),
        [`${DEV}/insurers/`]: () => json(200, { ...page([{ insurerId: 12, masterAccountId: 7, name: "Synthetic insurer A", prefix: "SA", fullname: "Synthetic A Limited" }]), size: 100 }),
      }),
    );
    if (version === "Published") {
      fireEvent.click(within(screen.getByRole("group", { name: "Question set version" })).getByRole("button", { name: "Published" }));
      await screen.findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    }
    await openCompare();
    await compare();
    const list = within(proposalPanel().getByRole("list", { name: "Changes in plain words" }));
    expect(list.getAllByText(/Synthetic trades/).length).toBeGreaterThan(0);
    expect(list.getAllByText(/Synthetic insurer A/).length).toBeGreaterThan(0);
    expect(api.calls.every((call) => call.url.startsWith("/") || (call.init.method ?? "GET") === "GET")).toBe(true);
  });

  it("does not change the open scheme or the base of a scheme edit", async () => {
    const api = await start();
    await openCompare();
    await compare();
    // No new open: the scheme and the lookups are read once, and the session has one proposal.
    expect(reads(api, `/schemes/${SCHEME_ID}`)).toHaveLength(1);
    // The other read of the route is the search for the notes of the scheme (slice 13 Task 28).
    expect(reads(api, "/datalookups/").filter(({ url }) => !url.includes("search="))).toHaveLength(1);
    const versions = within(screen.getByRole("group", { name: "Question set version" }));
    expect(versions.getByRole("button", { name: "Saved" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "History, 1 proposal" })).toBeTruthy();
    // The composer still sends a scheme edit from the Saved set.
    expect(screen.queryByText("Open the Saved version to make a change.")).toBeNull();
  });
});
