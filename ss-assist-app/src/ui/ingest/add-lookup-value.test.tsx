// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../test/dialog";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups, type FakeLookups } from "../../../test/fake-lookups";
import { question, setWithPages } from "../../../test/question-set-builder";
import { App } from "../App";
import { LOOKUP_ROW_TEXT } from "../../jobs/submission/add-lookup-row";

// "Add a value to this list" in the whole app (docs/specs/idea/add-lookup-row.md). The fake Core of the lookups is in
// test/fake-lookups.ts. All data is made up, and no call goes to a model.
vi.setConfig({ testTimeout: 30_000 });

const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const SCHEME = { schemeId: 40055, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] };
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SET = { ...setWithPages([{ ...question("Trade", "FileLookup"), text: "What is the trade?", fileLookup: "71" }]), schemeId: 40055, questionSetId: 9 };
const base = { model: "synthetic", durationMs: 5, issues: [] };
const lookups = (options?: Parameters<typeof fakeLookups>[1]) => fakeLookups([{ id: 71, displayName: "Made-up trades", organiseDirectory: null, columns: [{ position: 1, name: "Trade", dataType: "NVarChar" }], rows: [["Bakery"], ["Florist"]] }], options);

function server(core: FakeLookups, start = "") {
  return fakeFetch((url, init) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/40055") return json(200, SCHEME);
    if (path === "/datalookups/71") {
      // The read of the options has no Size, and Core then gives each row.
      const full = new URL(url);
      if (!full.searchParams.has("Size")) full.search = "?Skip=0&Size=250000";
      return core.handler(full.href, init);
    }
    if (path === "/datalookups/" || path === "/clients/") return json(200, page([]));
    if (/^\/questionsets\/(?:9|scheme\/40055\/(?:saved|published))$/.test(path)) return json(200, SET);
    if (path === "/quote/schemes/40055:initialise")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, answers: [{ questionName: "Trade", value: start }], quoteType: "First Premium", quoteStage: "Quote" });
    if (path.endsWith(":validate-all") && start !== "")
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: "Invalid", pages: {}, questions: { Trade: { isVisible: true, isValid: false, message: "Value not found in DataLookup 71 for Trade" } } });
    if (path.endsWith(":validate-all"))
      return json(200, { requestId: REQUEST_ID, schemeId: 40055, questionSetId: 9, status: "Valid", pages: {}, questions: { Trade: { isVisible: true, isValid: true } } });
    if (path === "/apps/assist/api/act") {
      const body = JSON.parse(String(init.body)) as { task: string };
      if (body.task === "extract-facts") return json(200, { ...base, facts: [{ id: "fact-1", topic: "risk", label: "Trade", value: "tea shop", source: "submission", quote: "Trade: tea shop" }], dropped: [] });
      if (start !== "" && body.task === "map-submission") return json(200, { ...base, dispositions: [], dropped: [], pageIds: ["Page1"] });
      if (body.task === "map-submission") return json(200, { ...base, dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Trade" }, value: "tea shop" }], dropped: [], pageIds: ["Page1"] });
    }
    return json(404, { error: "not_found" });
  });
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const writes = (core: FakeLookups) => core.sent.filter((line) => !line.startsWith("GET"));
const checks = (api: ReturnType<typeof server>) => api.calls.filter(({ url }) => url.includes(":validate-all")).map(({ init }) => String(init.body));

async function open(core: FakeLookups, start = "") {
  const api = server(core, start);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 40055" }));
  await panel().findByRole("heading", { name: /Open Synthetic cargo/ });
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  fireEvent.change(await panel().findByLabelText("Submission file"), { target: { files: [new File(["Trade: tea shop"], "made-up.md", { type: "text/markdown" })] } });
  await panel().findByRole("group", { name: "Summary" }, { timeout: 10_000 });
  fireEvent.click(await panel().findByRole("button", { name: LOOKUP_ROW_TEXT.open }));
  return api;
}
const box = () => panel().findByLabelText<HTMLInputElement>(/^New value for/);
// The box of the quote has a Confirm too.
const confirm = async () => {
  const row = (await box()).closest<HTMLElement>(".add-lookup")!;
  return within(row).findByRole<HTMLButtonElement>("button", { name: /^Confirm 1 change on/ });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("add a value to a data lookup", () => {
  it.each(["tea shop", "Cafe or tea shop"])("writes after Confirm only, then %s is an option and the answer, and the check runs again", async (value) => {
    const core = lookups();
    const api = await open(core);
    expect((await box()).value).toBe("tea shop");
    fireEvent.change(await box(), { target: { value } });
    expect(await panel().findByText(LOOKUP_ROW_TEXT.now("Made-up trades", 71, 2, value))).toBeTruthy();
    expect(writes(core)).toEqual([]);
    const before = checks(api).length;
    fireEvent.click(await confirm());
    await waitFor(() => expect(writes(core)).toEqual(["PUT /datalookups/71"]));
    expect(core.lookups[0].rows.map(([item]) => item).sort()).toEqual(["Bakery", "Florist", value].sort());
    await waitFor(() => expect(checks(api).length).toBeGreaterThan(before));
    expect(checks(api).at(-1)).toContain(value);
    // A closed decision keeps its note, as each other one does. Its status and its options are new.
    const row = within(panel().getByRole("group", { name: "D1 Trade" }));
    expect(row.getByText("Answered by you")).toBeTruthy();
    expect(row.getByRole("button", { name: value }).getAttribute("aria-pressed")).toBe("true");
    expect(row.getByText(LOOKUP_ROW_TEXT.added(value))).toBeTruthy();
    expect(writes(core)).toHaveLength(1);
  });

  it("puts the value that SchemeServe did not find in the box, and writes nothing before Confirm", async () => {
    const core = lookups();
    await open(core, "Made-up default");
    expect((await box()).value).toBe("Made-up default");
    expect(writes(core)).toEqual([]);
  });

  it("blocks Confirm for a value that the list has, and Cancel sends nothing", async () => {
    const core = lookups();
    await open(core);
    fireEvent.change(await box(), { target: { value: "bakery" } });
    expect(await panel().findByText("The list has this value already. Choose it in the list.")).toBeTruthy();
    expect((await confirm()).disabled).toBe(true);
    fireEvent.click(panel().getByRole("button", { name: LOOKUP_ROW_TEXT.cancel }));
    expect(panel().queryByLabelText(/^New value for/)).toBeNull();
    expect(writes(core)).toEqual([]);
  });

  // Slice 19 Task 26.
  it("shows the copy of the rows in the viewer after a write that lost rows", async () => {
    await open(
      lookups({
        onWrite: (_, all) => {
          all[0]!.rows = [];
          return json(500, {});
        },
      }),
    );
    fireEvent.click(await confirm());
    await panel().findByRole("button", { name: LOOKUP_ROW_TEXT.download }, { timeout: 10_000 });
    fireEvent.click(panel().getByRole("button", { name: "View" }));
    const viewer = within(await screen.findByRole("dialog", { name: /\.csv$/ }));
    expect(viewer.getByDisplayValue("Florist")).toBeTruthy();
  });

  it("warns that the platform refuses a value with a slash", async () => {
    await open(lookups());
    fireEvent.change(await box(), { target: { value: "Cafe / tea shop" } });
    expect(await panel().findByText(LOOKUP_ROW_TEXT.slash)).toBeTruthy();
  });
});
