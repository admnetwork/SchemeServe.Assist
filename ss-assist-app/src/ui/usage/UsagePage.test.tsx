// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { coreRow, fakeArden, guid, isCoreSearch, makeCall, makeConversion, makeSummary, searchBody, searchPage, SEARCH_URL, usageRow, usageSession } from "../../../test/usage-rows";
import { viewWords } from "../../../test/file-viewer";
import type { Session } from "../../client/session";
import { JOB_GROUP_SIZE } from "../../client/logs";
import type { UsageEvent } from "../../domain/usage/event";
import { UsagePage } from "./UsagePage";
import { USAGE_TEXT } from "./usage-text";

// The usage page (slice 14 Task 16). Synthetic rows only.

// A fixed day, because the page refuses a To date after today.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T12:00:00.000Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
const isCountOff = () => countButton().getAttribute("aria-disabled") === "true";
const table = (name: string) => within(screen.getByRole("table", { name }));
const readStatus = () => screen.getByRole("status", { name: "Read of the usage records" }).textContent ?? "";
const coreStatus = () => screen.getByRole("status", { name: "Count of the Core calls" }).textContent ?? "";

// The text of the cells of a row and of its details, by the label of each figure. It opens the details.
function cells(tableName: string, rowText: string): Record<string, string> {
  const root = screen.getByRole("table", { name: tableName });
  const labels = [...root.querySelectorAll("thead th")].map((head) => head.querySelector("[data-label]")?.textContent ?? "");
  const row = [...root.querySelectorAll("tbody tr")].find((item) => item.textContent?.includes(rowText) || item.querySelector(`[title="${rowText}"]`));
  if (!row) throw new Error(`No row with ${rowText}`);
  const more = row.querySelector("button");
  if (more?.getAttribute("aria-expanded") === "false") fireEvent.click(more);
  const details = more ? [...(row.nextElementSibling?.querySelectorAll("dl > div") ?? [])].map((item) => [item.querySelector("dt")?.textContent, item.querySelector("dd")?.textContent ?? ""]) : [];
  return Object.fromEntries([...labels.map((label, index) => [label, row.children[index]?.textContent ?? ""]), ...details]);
}

// The class and the source of a figure, from "About this table" of the table.
function markOf(tableName: string, label: string): string {
  const part = screen.getByRole("table", { name: tableName }).closest("section");
  return [...(part?.querySelectorAll("details li") ?? [])].find((item) => item.querySelector("strong")?.textContent === label)?.textContent ?? "";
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
  it("shows the cost for each model first, with a total row, and the count of conversions", async () => {
    await show([makeCall(1), makeCall(2, { model: "@cf/cloudflare/clef", siteId: 200, neurons: 0.04 }), makeConversion(3)]);
    expect(screen.getAllByRole("table")[0]).toBe(screen.getByRole("table", { name: "Cost for each model" }));
    expect(cells("Cost for each model", "glm-5.3")).toMatchObject({ "Model calls": "1", "Tokens in": "1,000", "Tokens out": "200", Neurons: "100,000", "USD estimate": "$1.10", "Model calls with no neurons": "0" });
    expect(cells("Cost for each model", "clef").Neurons).toBe("0.04");
    expect(cells("Cost for each model", "Total")).toMatchObject({ "Model calls": "2", "Tokens in": "2,000" });
    expect(markOf("Cost for each model", "USD estimate")).toMatch(/Cloudflare cost, measured, estimate/);
    expect(screen.getByText(/^1 conversion/).textContent).toMatch(/cost is not known/);
  });

  it("gives the marks of each count of jobs", async () => {
    await show([makeCall(1), makeSummary(2), makeSummary(3, { jobId: JOB_B, browserEvents: 0 })]);
    for (const label of ["Jobs with a size from the browser", "Jobs with a model call of unknown cost"]) {
      expect(markOf("Ingestion cost distributions", label)).toMatch(/reported by the browser$/);
    }
    expect(screen.getByText(/made no model call/).textContent).toContain("reported by the browser");
  });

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

  it("gives the class and the source of each figure in the part about the table", async () => {
    await show([makeCall(1, { submissionChars: 2000 }), makeSummary(2, { browserInputPages: 4 })]);
    const head = markOf;
    expect(head("Complete jobs", "Neurons")).toMatch(/Cloudflare cost, measured, computed/);
    expect(head("Complete jobs", "USD estimate")).toMatch(/Cloudflare cost, measured, estimate, rate table of 2026-12-24/);
    expect(head("Complete jobs", "Input pages")).toMatch(/reported by the browser/);
    expect(head("Complete jobs", "Core records")).toMatch(/load on Core, measured/);
    expect(head("Cost for each site and workflow", "Jobs")).toMatch(/reported by the browser/);
    expect(cells("Complete jobs", JOB_A)["Input characters"]).toBe("2,000 measured");
    expect(cells("Complete jobs", JOB_A).Workflow).toBe("Ingestion");
    expect(screen.getByText(/USD is an estimate/).textContent).toContain("2026-12-24");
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
      // The job started before midnight of the first day.
      coreRow(15, JOB_A, { startDate: "2026-12-09T23:50:00.000Z", endDate: "2026-12-09T23:50:00.500Z" }),
      coreRow(14, JOB_A, { userId: 8 }),
    ];
    const { api } = await show(events, core);
    expect(cells("Complete jobs", JOB_A)["Core records"]).toBe("not counted");
    fireEvent.click(countButton());
    await waitFor(() => expect(cells("Complete jobs", JOB_A)).toMatchObject({ "Core records": "4", "Core records that are not a GET": "1", "Core records with status 400 or more": "1", "Core response time": "1,500 ms" }));
    expect(cells("Complete jobs", JOB_B)).toMatchObject({ "Core records": "0", "Core response time": "0 ms" });
    const body = searchBody(api.calls.at(-1)!.init);
    expect([body.StartDate, body.EndDate]).toEqual(["2026-12-09T00:00:00.000Z", "2026-12-11T23:59:59.999999Z"]);
    expect(coreStatus()).toMatch(/2 of 2 jobs/);
    expect(isCountOff()).toBe(true);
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

  it.each(["ends", "fails"])("changes only the progress for each group, and shows the figures when the count %s", async (end) => {
    const many = Array.from({ length: JOB_GROUP_SIZE + 1 }, (_, index) => makeCall(100 + index, { jobId: guid(1000 + index) }));
    const arden = fakeArden(many.map(usageRow));
    const holds = [deferred<Response>(), deferred<Response>()];
    let next = 0;
    const { api } = open((url, init) => (isCoreSearch(searchBody(init)) ? holds[next++]!.promise : arden(url, init)));
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
    countButton().focus();
    fireEvent.click(countButton());
    const progress = () => screen.getByRole<HTMLProgressElement>("progressbar", { name: "Jobs read" }).value;
    expect(progress()).toBe(0);
    // The button keeps the focus, and a second press sends nothing.
    expect(isCountOff()).toBe(true);
    expect(countButton().disabled).toBe(false);
    expect(document.activeElement).toBe(countButton());
    const calls = api.calls.length;
    fireEvent.click(countButton());
    expect(api.calls).toHaveLength(calls);
    // The tables give each number to toLocaleString, so no call means that they did not render again.
    const format = vi.spyOn(Number.prototype, "toLocaleString");
    await act(async () => holds[0]!.resolve(searchPage([])));
    await waitFor(() => expect(progress()).toBe(JOB_GROUP_SIZE));
    expect(format).not.toHaveBeenCalled();
    const figure = (n: number) => cells("Jobs that are not complete", guid(1000 + n))["Core records"];
    expect(figure(0)).toBe("not counted");
    await act(async () => holds[1]!.resolve(end === "ends" ? searchPage([]) : json(500, {})));
    await waitFor(() => expect(figure(0)).toBe("0"));
    expect(figure(JOB_GROUP_SIZE)).toBe(end === "ends" ? "0" : "not counted");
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
    expect(isCountOff()).toBe(false);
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
    expect(readStatus()).toMatch(/^Assist read 1 usage record.*not whole/);
  });

  it.each([
    ["an unmatched row", [{ ...usageRow(makeCall(1)), requestParameters: {} }], 1],
    ["a gap", [{ ...usageRow(makeCall(1)), requestParameters: {} }], 3],
  ])("does not say that there are no records when the read has only %s", async (_name, items, total) => {
    open((_url, init) => (searchBody(init).Skip === 0 ? searchPage(items, total) : searchPage([], 0)));
    choose();
    fireEvent.click(showButton());
    expect(await screen.findByText(/could read no usage record/)).toBeTruthy();
    expect(screen.queryByText(/There are no usage records/)).toBeNull();
    expect(readStatus()).toMatch(/not whole/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("offers one site after a time limit of the usage search only", async () => {
    const late = () => Promise.reject(new DOMException("late", "TimeoutError"));
    const arden = fakeArden([usageRow(makeCall(1))]);
    let usageLate = true;
    open((url, init) => (isCoreSearch(searchBody(init)) || usageLate ? late() : arden(url, init)));
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/choose one site/));
    usageLate = false;
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read 1 usage record of 1 day\.$/));
    fireEvent.click(countButton());
    await waitFor(() => expect(coreStatus()).toMatch(/did not answer/));
    expect(coreStatus()).not.toMatch(/one site/);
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

describe("a day that SchemeServe cannot read", () => {
  const showPeriod = (handler: FetchHandler, from: string, to: string) => {
    const opened = open(handler);
    choose(from, to);
    fireEvent.click(showButton());
    return opened;
  };

  it("shows the other days, and names the day with no figures", async () => {
    const arden = fakeArden([usageRow(makeCall(1))]);
    showPeriod((url, init) => (searchBody(init).StartDate.startsWith("2026-12-08") ? json(500, {}) : arden(url, init)), "2026-12-07", DAY);
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read 1 usage record.*not whole/));
    expect(screen.getByText(/^2026-12-08: SchemeServe could not complete the search/)).toBeTruthy();
    expect(cells("Cost for each model", "glm-5.3")["USD estimate"]).toBe("$1.10");
  });

  it("stops after 3 such days in sequence, with few calls", async () => {
    const { api } = showPeriod(() => json(500, {}), "2026-12-01", DAY);
    await waitFor(() => expect(readStatus()).toMatch(/status 500.*one site/));
    expect(readStatus()).toContain("2026-12-03");
    expect(api.calls.length).toBeLessThanOrEqual(12);
  });

  it("fails when no day of a short period passes", async () => {
    showPeriod(() => json(500, {}), "2026-12-09", DAY);
    await waitFor(() => expect(readStatus()).toMatch(/status 500/));
    expect(screen.queryByRole("table")).toBeNull();
  });
});

it("searches the Core records of the days of the jobs only, also in a long period", async () => {
  const { api } = await show([makeCall(1), makeSummary(2)], [], ["2026-11-24", "2026-12-24"]);
  fireEvent.click(countButton());
  await waitFor(() => expect(coreStatus()).toMatch(/1 of 1 job/));
  const body = searchBody(api.calls.at(-1)!.init);
  expect([body.StartDate.slice(0, 10), body.EndDate.slice(0, 10)]).toEqual(["2026-12-09", "2026-12-11"]);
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

describe("Export CSV", () => {
  const events = [makeCall(1), makeSummary(2), makeCall(3, { jobId: JOB_B }), makeSummary(4, { jobId: JOB_B })];
  const exportButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Export CSV" });

  // Opens the page with a double of the download. The text of each file is in files.
  async function openExport(handler: FetchHandler) {
    const files: { name: string; text: string; type?: string }[] = [];
    const api = fakeFetch(handler);
    // The option keeps the BOM in the text.
    const download = (name: string, bytes: Uint8Array | Blob, type?: string) => void files.push({ name, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes as Uint8Array), type });
    render(<UsagePage session={usageSession()} fetch={api.fetch} onSessionEnded={() => {}} download={download} />);
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    choose();
    fireEvent.click(showButton());
    await waitFor(() => expect(readStatus()).toMatch(/^Assist read /));
    return { api, files };
  }

  it("makes one file of the report, and sends and stores nothing", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { api, files } = await openExport(fakeArden(events.map(usageRow)));
    const calls = api.calls.length;
    fireEvent.click(exportButton());
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ name: "assist-usage-dev-2026-12-10-to-2026-12-10.csv", type: "text/csv;charset=utf-8" });
    expect(files[0]!.text).toMatch(/^\uFEFFTable,Environment,/);
    expect(files[0]!.text).toContain(JOB_A);
    // Slice 19 Task 26: the viewer shows the same file.
    expect((await viewWords("View")).name).toBe(files[0]!.name);
    expect(files).toHaveLength(1);
    expect(api.calls).toHaveLength(calls);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("works during the Core count and after it, with the figures that the page shows", async () => {
    const hold = deferred<Response>();
    const arden = fakeArden(events.map(usageRow));
    const { files } = await openExport((url, init) => (isCoreSearch(searchBody(init)) ? hold.promise : arden(url, init)));
    fireEvent.click(countButton());
    fireEvent.click(exportButton());
    expect(files[0]!.text).toMatch(/not counted,not counted/);
    expect(files[0]!.text).toMatch(/\r\nWarning,.*did not end/);
    await act(async () => hold.resolve(searchPage([])));
    await waitFor(() => expect(coreStatus()).toMatch(/2 of 2 jobs/));
    fireEvent.click(exportButton());
    expect(files[1]!.text).not.toMatch(/not counted,not counted/);
    expect(files[1]!.text).not.toMatch(/\r\nWarning,/);
  });

  it("shows no button when the page has no figures", async () => {
    await openExport(fakeArden([]));
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
  });
});

it("works with the keyboard and a screen reader", async () => {
  await show([makeCall(1), makeSummary(2), makeCall(3, { jobId: JOB_B })]);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Usage" }));
  const tables = screen.getAllByRole("table");
  expect(tables).toHaveLength(6);
  for (const item of tables) {
    const area = item.closest<HTMLElement>("[role='region']");
    expect(area?.tabIndex).toBe(0);
    expect(area?.getAttribute("aria-label")).toBeTruthy();
    for (const head of item.querySelectorAll("thead th")) expect(head.getAttribute("scope")).toBe("col");
    for (const row of item.querySelectorAll("tbody tr")) expect(row.querySelector("th")?.getAttribute("scope")).toBe("row");
  }
});
