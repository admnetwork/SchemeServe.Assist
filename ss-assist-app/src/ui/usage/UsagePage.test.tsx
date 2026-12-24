// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { coreRow, fakeArden, guid, isCoreSearch, makeCall, makeConversion, makeSummary, searchBody, searchPage, SEARCH_URL, usageRow, usageSession } from "../../../test/usage-rows";
import type { Session } from "../../client/session";
import { JOB_GROUP_SIZE } from "../../client/logs";
import type { UsageEvent } from "../../domain/usage/event";
import { UsagePage, USAGE_TEXT } from "./UsagePage";

// The usage page (slice 14 Task 16). Synthetic rows only.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const JOB_A = guid(901);
const JOB_B = guid(902);
const DAY = "2026-12-10";

function open(handler: FetchHandler, session: Session = usageSession()) {
  const api = fakeFetch(handler);
  const onSessionEnded = vi.fn();
  const view = render(<UsagePage session={session} fetch={api.fetch} onSessionEnded={onSessionEnded} />);
  return { api, view, onSessionEnded };
}

function choose(from = DAY, to = from, site = "") {
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
  fireEvent.change(screen.getByLabelText("Site id (optional)"), { target: { value: site } });
}

const showButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Show usage" });
const countButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Count Core calls" });
const table = (name: string) => within(screen.getByRole("table", { name }));
const readStatus = () => screen.getByRole("status", { name: "Read of the usage records" }).textContent ?? "";
const coreStatus = () => screen.getByRole("status", { name: "Count of the Core calls" }).textContent ?? "";

// The text of the cells of a row, by the label of each column.
function cells(tableName: string, rowText: string): Record<string, string> {
  const root = screen.getByRole("table", { name: tableName });
  const labels = [...root.querySelectorAll("thead th")].map((head) => head.querySelector("[data-label]")?.textContent ?? "");
  const row = [...root.querySelectorAll("tbody tr")].find((item) => item.textContent?.includes(rowText));
  if (!row) throw new Error(`No row with ${rowText}`);
  return Object.fromEntries([...row.children].map((cell, index) => [labels[index], cell.textContent ?? ""]));
}

async function show(events: readonly UsageEvent[], core: Parameters<typeof fakeArden>[1] = [], days?: [string, string]) {
  const opened = open(fakeArden(events.map(usageRow), core));
  choose(...(days ?? [DAY, DAY]));
  fireEvent.click(showButton());
  await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
  return opened;
}

describe("access", () => {
  it.each(["Administrators", "Brokers"])("tells a person in %s that the page needs an AdmSuperUser, and sends no search", (accessGroup) => {
    const { api } = open(() => json(500, {}), usageSession({ accessGroup }));
    expect(screen.getByText(USAGE_TEXT.needsSuperUser)).toBeTruthy();
    expect(USAGE_TEXT.needsSuperUser).toContain("AdmSuperUser");
    expect(screen.queryByRole("button")).toBeNull();
    expect(api.calls).toHaveLength(0);
  });
});

describe("the report", () => {
  it("shows the cost for each site and workflow, for each job, and the ingestion distributions", async () => {
    await show([
      makeCall(1),
      makeSummary(2, { browserInputKind: "pdf", browserInputPages: 4, browserInputBytes: 2000 }),
      makeCall(3, { jobId: JOB_B, siteId: 200, neurons: 300000 }),
      makeSummary(4, { jobId: JOB_B, siteId: 200, browserInputPages: 4 }),
      makeCall(5, { jobId: undefined, workflow: "rules", task: "rules-request" }),
    ]);
    expect(cells("Cost for each site and workflow", "$3.30")).toMatchObject({ "Site id": "200", Workflow: "Ingestion", Jobs: "1", "Model calls": "1", "Tokens in": "1,000", Neurons: "300,000", "USD estimate": "$3.30" });
    expect(cells("Cost for each site and workflow", "Rules")).toMatchObject({ "Site id": "100", Jobs: "0", "USD estimate": "$1.10" });
    expect(cells("Complete jobs", JOB_A)).toMatchObject({ "Site id": "100", "User id": "7", Outcome: "Confirmed", "Input kind": "pdf", "Input pages": "4", "USD estimate": "$1.10" });
    const perJob = cells("Ingestion cost distributions", "USD for each job");
    expect(perJob).toMatchObject({ Median: "$2.20", "95th percentile": "$3.19", Jobs: "2" });
    expect(cells("Ingestion cost distributions", "USD for each page")).toMatchObject({ Median: "$0.55" });
    expect(cells("Ingestion jobs", JOB_B)).toMatchObject({ "Mapping units": "1", "USD for each mapping unit": "$3.30" });
    expect(screen.getByText(/count of mapping units is approximate/)).toBeTruthy();
  });

  it("shows the class and the source of each figure in the head of its column", async () => {
    await show([makeCall(1, { submissionChars: 2000 }), makeSummary(2, { browserInputPages: 4 })]);
    const head = (name: string, label: string) =>
      table(name).getAllByRole("columnheader").find((item) => item.querySelector("[data-label]")?.textContent === label)?.textContent ?? "";
    expect(head("Complete jobs", "Neurons")).toMatch(/Cloudflare cost, measured, computed/);
    expect(head("Complete jobs", "USD estimate")).toMatch(/Cloudflare cost, measured, estimate, rate table of 2026-12-04/);
    expect(head("Complete jobs", "Input pages")).toMatch(/reported by the browser/);
    expect(head("Complete jobs", "Core records")).toMatch(/load on Core, measured/);
    expect(head("Cost for each site and workflow", "Jobs")).toMatch(/reported by the browser/);
    expect(cells("Complete jobs", JOB_A)["Input characters"]).toBe("2,000 measured");
    expect(cells("Complete jobs", JOB_A).Workflow).toBe("Ingestion measured");
    expect(screen.getByText(/USD is an estimate/).textContent).toContain("2026-12-04");
  });

  it("shows an unknown figure as not known, with the counts of the calls with no neurons beside the cost", async () => {
    await show([makeCall(1, { neurons: undefined, promptTokens: undefined, completionTokens: undefined }), makeConversion(2), makeSummary(3, { browserEvents: 2 })]);
    const expected = { Neurons: "not known", "USD estimate": "not known", "Tokens in": "not known", "Model calls with no neurons": "1", "Conversions with no neurons": "1" };
    expect(cells("Cost for each site and workflow", "100")).toMatchObject(expected);
    expect(cells("Complete jobs", JOB_A)).toMatchObject({ ...expected, "Input pages": "not known" });
  });

  it("counts the ingestion jobs with no model call beside the distributions", async () => {
    await show([makeCall(1), makeSummary(2), makeSummary(3, { jobId: JOB_B, browserEvents: 0 })]);
    expect(screen.getByText(/^1 ingestion job made no model call/)).toBeTruthy();
    expect(cells("Ingestion cost distributions", "USD for each job").Jobs).toBe("1");
  });

  it("lists the jobs that are not complete with the reason, and marks the period", async () => {
    await show([makeCall(1), makeCall(2, { jobId: JOB_B }), makeSummary(3, { jobId: JOB_B, browserEvents: 3 })]);
    expect(cells("Jobs that are not complete", JOB_A).Reason).toMatch(/no summary/);
    expect(cells("Jobs that are not complete", JOB_B).Reason).toMatch(/1 call record.*3/);
    expect(screen.queryByRole("table", { name: "Complete jobs" })).toBeNull();
    expect(screen.getByText(/More than 1 job in 100 is not complete/)).toBeTruthy();
  });

  it("says when the period has rate tables of more than one date", async () => {
    await show([makeCall(1), makeCall(2, { rates: "2026-12-09" }), makeSummary(3, { browserEvents: 2 })]);
    const note = screen.getByText(/more than one rate table/).textContent ?? "";
    expect(note).toContain("2026-12-04");
    expect(note).toContain("2026-12-09");
  });

  it("says when the period has no usage records", async () => {
    await show([]);
    expect(screen.getByText(/no usage records/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("Count Core calls", () => {
  const events = [makeCall(1), makeSummary(2), makeCall(3, { jobId: JOB_B }), makeSummary(4, { jobId: JOB_B })];

  it("shows a job that is not counted yet, then its figures, and a zero for a job with no record", async () => {
    const core = [
      coreRow(11, JOB_A),
      coreRow(12, JOB_A, { requestMethod: "POST", responseStatusCode: 400 }),
      // The job crosses midnight.
      coreRow(13, JOB_A, { startDate: "2026-12-11T00:10:00.000Z", endDate: "2026-12-11T00:10:00.500Z" }),
      coreRow(14, JOB_A, { userId: 8 }),
    ];
    const { api } = await show(events, core);
    expect(cells("Complete jobs", JOB_A)["Core records"]).toBe("not counted");
    fireEvent.click(countButton());
    await waitFor(() => expect(cells("Complete jobs", JOB_A)).toMatchObject({ "Core records": "3", "Core records that are not a GET": "1", "Core records with status 400 or more": "1", "Core response time": "1,000 ms" }));
    expect(cells("Complete jobs", JOB_B)).toMatchObject({ "Core records": "0", "Core response time": "0 ms" });
    const body = searchBody(api.calls.at(-1)!.init);
    expect([body.StartDate, body.EndDate]).toEqual(["2026-12-10T00:00:00.000Z", "2026-12-11T23:59:59.999999Z"]);
    expect(coreStatus()).toMatch(/2 of 2 jobs/);
    expect(countButton().disabled).toBe(true);
  });

  it("does not call an unmatched row a fault", async () => {
    await show(events, [coreRow(11, JOB_A), coreRow(12, JOB_A, { requestMethod: null })]);
    fireEvent.click(countButton());
    const note = (await screen.findByText(/background task/)).textContent ?? "";
    expect(note).toMatch(/^1 row/);
    expect(note).not.toMatch(/fault|error|fail/i);
    expect(cells("Complete jobs", JOB_A)["Core records"]).toBe("1");
  });

  it("counts only the jobs of a complete group, and reads the other group again", async () => {
    const many = Array.from({ length: JOB_GROUP_SIZE + 1 }, (_, index) => makeCall(100 + index, { jobId: guid(1000 + index) }));
    const arden = fakeArden(many.map(usageRow), []);
    let broken = true;
    const { api } = open((url, init) => {
      const body = searchBody(init);
      const last = isCoreSearch(body) && body.Filters.some((filter) => filter.Value === guid(1000 + JOB_GROUP_SIZE));
      // The page after the first one has no rows, but the total says 2.
      if (last && broken) return body.Skip === 0 ? searchPage([coreRow(11, guid(1000 + JOB_GROUP_SIZE))], 2) : searchPage([], 0);
      return arden(url, init);
    });
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
    fireEvent.click(countButton());
    expect(await screen.findByText(/count of 1 job is not whole/)).toBeTruthy();
    expect(cells("Jobs that are not complete", guid(1000))["Core records"]).toBe("0");
    expect(cells("Jobs that are not complete", guid(1000 + JOB_GROUP_SIZE))["Core records"]).toBe("not counted");
    broken = false;
    const before = api.calls.length;
    fireEvent.click(countButton());
    await waitFor(() => expect(cells("Jobs that are not complete", guid(1000 + JOB_GROUP_SIZE))["Core records"]).toBe("0"));
    expect(api.calls).toHaveLength(before + 1);
    expect(screen.queryByText(/is not whole/)).toBeNull();
  });

  it("keeps the report when the count fails", async () => {
    const arden = fakeArden(events.map(usageRow));
    open((url, init) => (isCoreSearch(searchBody(init)) ? json(500, {}) : arden(url, init)));
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
    fireEvent.click(countButton());
    await waitFor(() => expect(coreStatus()).toMatch(/status 500/));
    expect(cells("Complete jobs", JOB_A)["Core records"]).toBe("not counted");
    expect(countButton().disabled).toBe(false);
  });
});

describe("a read that is not whole", () => {
  it("says so for a gap and for an unmatched row", async () => {
    const good = usageRow(makeCall(1));
    open((_url, init) => (searchBody(init).Skip === 0 ? searchPage([good, { ...good, messageId: guid(2), requestParameters: {} }], 5) : searchPage([], 0)));
    choose();
    fireEvent.click(showButton());
    const gap = (await screen.findByText(/^2026-12-10:/)).textContent ?? "";
    expect(gap).toContain("2 of 5");
    expect(screen.getByText(/^1 usage row/).textContent).toMatch(/not in the figures/);
  });

  it.each([
    ["403", () => json(403, {}), /AdmSuperUser/],
    ["500", () => json(500, {}), /status 500/],
    ["a reply with another form", () => json(200, { rows: [] }), /cannot read/],
    ["no connection", () => Promise.reject(new TypeError("offline")), /could not connect/],
    ["a time limit", () => Promise.reject(new DOMException("late", "TimeoutError")), /did not answer/],
  ] as [string, FetchHandler, RegExp][])("gives a clear message for %s, with the day and no tables", async (_name, handler, text) => {
    open(handler);
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(text));
    expect(readStatus()).toContain("2026-12-10");
    expect(screen.queryByRole("table")).toBeNull();
    expect(showButton().disabled).toBe(false);
  });

  it("ends the session for a session that ended", async () => {
    const { onSessionEnded } = open(() => json(401, {}));
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
  });
});

describe("the search", () => {
  it("reads one day for each call in sequence, and shows the progress", async () => {
    const holds = [deferred<Response>(), deferred<Response>()];
    let next = 0;
    const { api } = open(() => holds[next++]!.promise);
    choose("2026-12-09", "2026-12-10", "100");
    fireEvent.click(showButton());
    const progress = () => screen.getByRole<HTMLProgressElement>("progressbar", { name: "Days read" });
    expect([progress().value, progress().max]).toEqual([0, 2]);
    await waitFor(() => expect(api.calls).toHaveLength(1));
    await act(async () => holds[0]!.resolve(searchPage([])));
    await waitFor(() => expect(progress().value).toBe(1));
    expect(api.calls).toHaveLength(2);
    expect(api.calls.map(({ init }) => searchBody(init).StartDate.slice(0, 10))).toEqual(["2026-12-09", "2026-12-10"]);
    expect(searchBody(api.calls[0]!.init).Filters).toContainEqual({ Key: "SiteId", Operator: "Equals", Value: 100 });
    await act(async () => holds[1]!.resolve(searchPage([])));
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("refuses a period of more than 31 days and a bad site id, with the reason", () => {
    const { api } = open(() => searchPage([]));
    choose("2026-11-01", "2026-12-10");
    expect(showButton().disabled).toBe(true);
    const reason = document.getElementById(showButton().getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toContain("31");
    choose(DAY, DAY, "abc");
    expect(showButton().disabled).toBe(true);
    expect(screen.getByLabelText("Site id (optional)").getAttribute("aria-invalid")).toBe("true");
    fireEvent.submit(showButton().closest("form")!);
    expect(api.calls).toHaveLength(0);
  });

  it("stops the old search when a new one starts", async () => {
    const old = deferred<Response>();
    const { api } = open((_url, init) => (searchBody(init).StartDate.startsWith("2026-12-01") ? old.promise : searchPage([usageRow(makeCall(1))])));
    choose("2026-12-01", "2026-12-05");
    fireEvent.click(showButton());
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read 1 usage record/));
    await act(async () => old.resolve(searchPage([])));
    expect(api.calls).toHaveLength(2);
    expect(readStatus()).toMatch(/^Assist read 1 usage record/);
  });

  it("stops at an unmount", async () => {
    const hold = deferred<Response>();
    const { api, view } = open(() => hold.promise);
    choose("2026-12-01", "2026-12-05");
    fireEvent.click(showButton());
    view.unmount();
    await act(async () => hold.resolve(searchPage([])));
    expect(api.calls).toHaveLength(1);
  });

  it("stops at a change of environment, and drops the rows of the old one", async () => {
    const hold = deferred<Response>();
    let first = true;
    const { api, view } = open(() => {
      if (!first) return hold.promise;
      first = false;
      return searchPage([usageRow(makeCall(1))]);
    });
    choose();
    fireEvent.click(showButton());
    await screen.findByRole("table", { name: "Cost for each site and workflow" });
    fireEvent.click(countButton());
    await waitFor(() => expect(api.calls).toHaveLength(2));
    view.rerender(<UsagePage session={usageSession({ environment: "labs" })} fetch={api.fetch} onSessionEnded={() => {}} />);
    expect(screen.queryByRole("table")).toBeNull();
    await act(async () => hold.resolve(searchPage([])));
    expect(screen.queryByRole("table")).toBeNull();
    expect(api.calls).toHaveLength(2);
  });
});

it("sends only the Arden search, and writes nothing to browser storage", async () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const { api } = await show([makeCall(1), makeSummary(2)]);
  fireEvent.click(countButton());
  await waitFor(() => expect(coreStatus()).toMatch(/1 of 1 job/));
  expect(new Set(api.calls.map(({ url, init }) => `${init.method} ${url}`))).toEqual(new Set([`POST ${SEARCH_URL}`]));
  expect(setItem).not.toHaveBeenCalled();
});

it("works with the keyboard and a screen reader", async () => {
  await show([makeCall(1), makeSummary(2), makeCall(3, { jobId: JOB_B })]);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Usage" }));
  const tables = screen.getAllByRole("table");
  expect(tables).toHaveLength(5);
  for (const item of tables) {
    const area = item.closest<HTMLElement>("[role='region']");
    expect(area?.tabIndex).toBe(0);
    expect(area?.getAttribute("aria-label")).toBeTruthy();
    for (const head of item.querySelectorAll("thead th")) expect(head.getAttribute("scope")).toBe("col");
    for (const row of item.querySelectorAll("tbody tr")) expect(row.querySelector("th")?.getAttribute("scope")).toBe("row");
  }
});
