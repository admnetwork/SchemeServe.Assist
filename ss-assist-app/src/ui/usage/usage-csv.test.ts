import { describe, expect, it } from "vitest";
import { guid, makeCall, makeConversion, makeSummary } from "../../../test/usage-rows";
import type { CoreRecord } from "../../domain/usage/core-record";
import type { UsageEvent } from "../../domain/usage/event";
import { FIGURE_MARKS, usageReport, type FigureName, type UsageReport } from "../../domain/usage/report";
import { csvCell, usageCsv, usageCsvName } from "./usage-csv";
import { FIGURE_LABELS, markText } from "./usage-figures";
import { USAGE_TEXT } from "./usage-text";
import type { CoreCount, UsageReady } from "./useUsageReport";

// The CSV of the usage page (slice 14 Task 17). Synthetic rows only.

const JOB_A = guid(901);
const JOB_B = guid(902);
const JOB_C = guid(903);
const DATE = "2026-12-24";
const NOT_COUNTED: CoreCount = { run: { status: "idle" }, countedJobIds: [], records: [], unmatched: 0, gaps: [] };

// A reader of RFC 4180 text. Each cell of a row is text.
function parse(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') cell += text[(index += 1)];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      rows.at(-1)!.push(cell);
      cell = "";
    } else if (char === "\r" && text[index + 1] === "\n") {
      rows.at(-1)!.push(cell);
      cell = "";
      rows.push([]);
      index += 1;
    } else cell += char;
  }
  expect(quoted).toBe(false);
  // The last line has a line end too.
  expect(rows.pop()).toEqual([]);
  return rows;
}

type Row = Record<string, string>;

function make(events: readonly UsageEvent[], change: Partial<UsageReady> = {}) {
  const jobIds = [...new Set(events.flatMap((event) => event.jobId ?? []))];
  const ready: UsageReady = { status: "ready", query: { from: "2026-12-10", to: "2026-12-11" }, days: 2, events, unmatched: 0, gaps: [], jobIds, core: NOT_COUNTED, ...change };
  const report = usageReport({ events, core: ready.core });
  const text = usageCsv({ environment: "dev", ready, report });
  const [head, ...lines] = parse(text.slice(1));
  const labels = head!.map((cell) => cell.replace(/ \[.*\]$/, ""));
  const rows: Row[] = lines.map((line) => Object.fromEntries(line.map((cell, index) => [labels[index]!, cell])));
  const of = (table: string) => rows.filter((row) => row.Table === table);
  const about = (item: string) => of("About").find((row) => row.Item === item)?.Value;
  const warnings = of("Warning").map((row) => row.Value!);
  return { text, report, head: head!, labels, lines, rows, of, about, warnings };
}

const EVENTS: readonly UsageEvent[] = [
  makeCall(1, { neurons: 4643.6400000000003, submissionChars: 2000, browserInputPages: 4 }),
  makeCall(2, { model: "@cf/cloudflare/clef", task: "choose-option", neurons: 0.0000123 }),
  makeConversion(3, { completionTokens: 55 }),
  makeSummary(4, { browserEvents: 3, browserInputPages: 4, browserInputKind: "pdf" }),
  makeCall(5, { jobId: JOB_B, siteId: 200, neurons: 300000 }),
  makeSummary(6, { jobId: JOB_B, siteId: 200, browserInputChars: 500 }),
  makeCall(7, { jobId: JOB_C, neurons: undefined, promptTokens: undefined, completionTokens: undefined }),
  makeCall(8, { jobId: undefined, workflow: "rules", task: "rules-request" }),
  makeSummary(9, { jobId: guid(904), browserEvents: 0 }),
];

function coreRecord(n: number, change: Partial<CoreRecord> = {}): CoreRecord {
  return {
    messageId: guid(n),
    correlationId: JOB_A,
    siteId: 100,
    userId: 7,
    method: "POST",
    path: "/secret-path/55?q=secret",
    statusCode: 400,
    startedAt: "2026-12-10T10:01:00.000Z",
    endedAt: "2026-12-10T10:01:00.250Z",
    ...change,
  };
}

const COUNTED: CoreCount = { ...NOT_COUNTED, run: { status: "done" }, countedJobIds: [JOB_A, JOB_B, JOB_C, guid(904)], records: [coreRecord(21)] };

// The cell of a number or of a figure that is not known.
const cell = (value: number | null) => (value === null ? "not known" : String(value));

function modelCells(row: UsageReport["models"]["total"]): Row {
  return {
    "Model calls": cell(row.modelCalls),
    "Tokens in": cell(row.tokensIn),
    "Tokens out": cell(row.tokensOut),
    Neurons: cell(row.neurons),
    "USD estimate": cell(row.usdEstimate),
    "Model calls with no neurons": cell(row.modelCallsWithNoNeurons),
  };
}

describe("the form of the file", () => {
  it("starts with a UTF-8 BOM, ends each line with CRLF, and gives each line the same columns", () => {
    const { text, head, lines } = make(EVENTS);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    for (const line of lines) expect(line).toHaveLength(head.length);
    expect(new Set(head).size).toBe(head.length);
  });

  it("names the table and the environment at the start of each row, so that the files of several environments fit together", () => {
    const { labels, rows } = make(EVENTS);
    expect(labels.slice(0, 2)).toEqual(["Table", "Environment"]);
    for (const row of rows) {
      expect(row.Table).not.toBe("");
      expect(row.Environment).toBe("dev");
    }
    expect([...new Set(rows.map((row) => row.Table))]).toEqual([
      "About",
      "Warning",
      "Cost for each model",
      "Total of the models",
      "Cost for each site and workflow",
      "Complete jobs",
      "Jobs that are not complete",
      "Ingestion cost distributions",
      "Ingestion jobs",
      "Other counts",
      "Usage records",
    ]);
  });

  it("names the class and the source of each figure in the head of its column, from FIGURE_MARKS", () => {
    const { head } = make(EVENTS);
    for (const name of Object.keys(FIGURE_MARKS) as FigureName[]) {
      // A cell holds only the number, so the head gives the unit.
      const label = name === "coreResponseMs" ? "Core response time in ms" : FIGURE_LABELS[name];
      expect(head).toContain(`${label} [${markText(name, DATE)}]`);
    }
    expect(head.find((text) => text.startsWith("USD estimate"))).toMatch(/estimate, rate table of 2026-12-24/);
    // Only the columns that say what a row is, and the columns that give a source, have no mark.
    expect(head.filter((text) => !text.endsWith("]"))).toEqual(["Table", "Environment", "Item", "Value", "Source of the workflow", "Source of the cost figure", "Source of the input characters"]);
  });

  it("names the source of each column that is not a figure of the page", () => {
    const { head } = make(EVENTS);
    const figures = new Set((Object.keys(FIGURE_MARKS) as FigureName[]).map((name) => (name === "coreResponseMs" ? "Core response time in ms" : FIGURE_LABELS[name])));
    const others = head.filter((text) => text.endsWith("]") && !figures.has(text.replace(/ \[.*\]$/, "")));
    const cost = `[Cloudflare cost, source in each row, estimate, rate table of ${DATE}]`;
    expect(others).toEqual([
      "Site id [measured]",
      "User id [measured]",
      "Job id [reported by the browser]",
      `Median USD ${cost}`,
      `95th percentile USD ${cost}`,
      "Start (UTC) [measured]",
      "End (UTC) [measured]",
      "Reason that the job is not complete [reported by the browser]",
      "Usage record id [measured]",
      "Version of the usage record [measured]",
      "Kind [measured]",
      "Task [measured]",
      "Effort [measured]",
      "Outcome of the call [measured]",
      "Status of the reply [measured]",
      "Status of the platform [measured]",
      "Code of the platform [measured]",
      "Platform call in ms [measured]",
      "Whole call in ms [measured]",
      "Request bytes [measured]",
      "Response bytes [measured]",
      "Prompt bytes [measured]",
      "Cached tokens in [Cloudflare cost, measured]",
      "Reasoning tokens [Cloudflare cost, measured]",
      "Tokens of the converted text [measured]",
      "Characters of the converted text [measured]",
      "Rate table of the call [measured]",
      "Submission characters [measured]",
      "Input characters from the browser [reported by the browser]",
      "Audio length in ms [measured]",
      "File bytes [measured]",
      "File kind [measured]",
      "Pages of the mapping unit [measured]",
      "Facts of the mapping unit [measured]",
      "Job time in ms [reported by the browser]",
    ]);
  });

  it("gives the environment, the period, and the site in the file name", () => {
    expect(usageCsvName("beta", { from: "2026-12-10", to: "2026-12-11" })).toBe("assist-usage-beta-2026-12-10-to-2026-12-11.csv");
    expect(usageCsvName("dev", { from: "2026-12-10", to: "2026-12-10", siteId: 100 })).toBe("assist-usage-dev-2026-12-10-to-2026-12-10-site-100.csv");
  });
});

describe("a cell", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "\n=1"])("never starts a formula with the text %j", (text) => {
    expect(parse(`${csvCell(text)}\r\n`)).toEqual([[`'${text}`]]);
  });

  it("quotes a comma, a quote, and a line end", () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("plain")).toBe("plain");
  });

  it("keeps each digit of a real number, and leaves an absent value empty", () => {
    expect(csvCell(-1.5)).toBe("-1.5");
    expect(csvCell(4643.6400000000003)).toBe(String(4643.6400000000003));
    expect(csvCell(0.0000000123)).toBe("1.23e-8");
    expect(csvCell(0)).toBe("0");
    expect(csvCell(undefined)).toBe("");
  });

  it("does not let a model id start a formula", () => {
    const { of, lines } = make(EVENTS);
    expect(of("Cost for each model").map((row) => row.Model)).toEqual(["'@cf/zai-org/glm-5.3", "'@cf/cloudflare/clef"]);
    for (const text of lines.flat()) if (/^[=+\-@\t\r]/.test(text)) expect(Number.isNaN(Number(text))).toBe(false);
  });
});

describe("the figures", () => {
  it("gives the models, their total, and the sites from the report, with each digit", () => {
    const { report, of } = make(EVENTS);
    expect(of("Cost for each model")).toHaveLength(report.models.rows.length);
    report.models.rows.forEach((row, index) => expect(of("Cost for each model")[index]).toMatchObject(modelCells(row)));
    expect(of("Total of the models")).toHaveLength(1);
    expect(of("Total of the models")[0]).toMatchObject(modelCells(report.models.total));
    expect(of("Cost for each site and workflow")).toHaveLength(report.siteWorkflows.length);
    report.siteWorkflows.forEach((row, index) =>
      expect(of("Cost for each site and workflow")[index]).toMatchObject({
        ...modelCells(row),
        "Site id": String(row.siteId),
        Workflow: row.workflow,
        Jobs: String(row.jobs),
        "Jobs not complete": String(row.jobsNotComplete),
        Conversions: String(row.conversions),
        "Conversions with no neurons": String(row.conversionsWithNoNeurons),
      }),
    );
  });

  // Slice 11 Task 36: an act call streams too, so it can stop or break with the tokens of a part.
  it("counts an act call that stopped or broke, with its cost, and leaves its cached tokens empty", () => {
    const ended = makeCall(2, { outcome: "stopped", status: 499, neurons: 100 });
    const { report, of } = make([makeCall(1, { neurons: 1000 }), ended, { ...ended, eventId: makeCall(3).eventId, outcome: "unavailable", status: 502 }, makeSummary(4, { browserEvents: 3 })]);
    expect(report.jobs).toMatchObject([{ modelCalls: 3, modelCallsWithNoNeurons: 0, neurons: 1200 }]);
    expect(of("Usage records").filter((row) => row.Kind === "model-call").map((row) => [row["Outcome of the call"], row.Neurons, row["Cached tokens in"]])).toEqual([["ok", "1000", expect.any(String)], ["stopped", "100", ""], ["unavailable", "100", ""]]);
  });

  it("shows a chat in the report and in the CSV", () => {
    const { report, of } = make([
      makeCall(1, { route: "chat", task: "chat", workflow: "chat", effort: "max" }),
      makeCall(2, { route: "chat", task: "chat", workflow: "chat", effort: "high", outcome: "stopped", status: 499 }),
      makeSummary(3, { workflow: "chat", browserEvents: 2 }),
    ]);
    expect(report.siteWorkflows).toMatchObject([{ workflow: "chat", jobs: 1, jobsNotComplete: 0, modelCalls: 2 }]);
    expect(report.jobs).toMatchObject([{ workflow: "chat", workflowSource: "measured", modelCalls: 2 }]);
    expect(of("Cost for each site and workflow")).toMatchObject([{ Workflow: "chat", Jobs: "1" }]);
    expect(of("Complete jobs")).toMatchObject([{ "Job id": JOB_A, Workflow: "chat" }]);
    expect(of("Usage records").filter((row) => row.Kind === "model-call")).toMatchObject([
      { Workflow: "chat", Task: "chat", "Outcome of the call": "ok" },
      { Workflow: "chat", Task: "chat", "Outcome of the call": "stopped" },
    ]);
  });

  it("gives each complete job and each job that is not complete", () => {
    const { report, of } = make(EVENTS);
    expect(of("Complete jobs").map((row) => row["Job id"])).toEqual(report.jobs.map((job) => job.jobId));
    expect(of("Complete jobs").find((row) => row["Job id"] === JOB_A)).toMatchObject({
      ...modelCells(report.jobs.find((job) => job.jobId === JOB_A)!),
      "User id": "7",
      Workflow: "ingestion",
      "Source of the workflow": "measured",
      "Start (UTC)": "2026-12-10T10:00:00.000Z",
      Outcome: "confirmed",
      "Input kind": "pdf",
      "Input pages": "4",
      "Input bytes": "not known",
      "Input characters": "2000",
      "Source of the input characters": "measured",
    });
    expect(of("Complete jobs").find((row) => row["Job id"] === JOB_B)).toMatchObject({ "Input characters": "500", "Source of the input characters": "reported by the browser" });
    expect(of("Jobs that are not complete")).toHaveLength(1);
    expect(of("Jobs that are not complete")[0]).toMatchObject({
      "Job id": JOB_C,
      "Reason that the job is not complete": "no-summary",
      "Call records": "1",
      "Calls that the browser counted": "not known",
      Outcome: "not known",
      Neurons: "not known",
      "USD estimate": "not known",
      "Tokens in": "not known",
    });
  });

  it("gives the ingestion jobs, the distributions, and the counts beside the tables", () => {
    const { report, of } = make(EVENTS);
    const { ingestion } = report;
    expect(of("Ingestion jobs")).toHaveLength(ingestion.jobs.length);
    ingestion.jobs.forEach((job, index) =>
      expect(of("Ingestion jobs")[index]).toMatchObject({
        "Job id": job.jobId,
        "USD estimate": cell(job.usdEstimate),
        "Input pages": cell(job.pages),
        "Mapping units": String(job.mappingUnits),
        "Mapping calls": String(job.mappingCalls),
        "USD for each page": cell(job.usdPerPage),
        "USD for each 1,000 characters": cell(job.usdPer1000Chars),
        "USD for each mapping unit": cell(job.usdPerMappingUnit),
      }),
    );
    const parts = [ingestion.usdPerJob, ingestion.usdPerPage, ingestion.usdPer1000Chars, ingestion.usdPerMappingUnit];
    expect(of("Ingestion cost distributions").map((row) => row.Item)).toEqual(["USD for each job", "USD for each page", "USD for each 1,000 characters", "USD for each mapping unit"]);
    parts.forEach((part, index) =>
      expect(of("Ingestion cost distributions")[index]).toMatchObject({
        "Median USD": cell(part.median),
        "95th percentile USD": cell(part.p95),
        Jobs: String(part.jobs),
        "Jobs with a size from the browser": String(part.jobsWithBrowserSize),
        "Jobs with a model call of unknown cost": String(part.jobsWithUnpricedCalls),
      }),
    );
    expect(of("Ingestion cost distributions")[2]!["Source of the cost figure"]).toMatch(/measured and reported by the browser/);
    expect(of("Other counts")).toHaveLength(1);
    expect(of("Other counts")[0]).toMatchObject({ Conversions: "1", "Ingestion jobs with no model call": "1" });
  });

  it("gives one row for each usage record, and the rows add up to the total", () => {
    const { report, of } = make([...EVENTS, EVENTS[0]!]);
    const rows = of("Usage records");
    expect(rows).toHaveLength(EVENTS.length);
    const add = (label: string) => rows.reduce((total, row) => total + (Number(row[label]) || 0), 0);
    expect(add("Neurons")).toBe(report.models.total.neurons);
    expect(add("Tokens in")).toBe(report.models.total.tokensIn);
    expect(add("Tokens out")).toBe(report.models.total.tokensOut);
    const row = (n: number) => rows.find((item) => item["Usage record id"] === guid(n))!;
    expect(row(1)).toMatchObject({ Kind: "model-call", Task: "map-submission", "Outcome of the call": "ok", Outcome: "", "Submission characters": "2000", "Rate table of the call": "2026-12-04" });
    // The size of a converted text is not a token of a model.
    expect(row(3)).toMatchObject({ Kind: "conversion", Model: "toMarkdown", Neurons: "not known", "Tokens out": "", "Tokens of the converted text": "55" });
    expect(row(4)).toMatchObject({ Kind: "job-summary", Outcome: "confirmed", "Outcome of the call": "", Neurons: "", "Source of the workflow": "reported by the browser", "Calls that the browser counted": "3" });
    expect(row(7)).toMatchObject({ Neurons: "not known", "Tokens in": "not known", "Tokens out": "not known" });
    expect(row(8)["Job id"]).toBe("");
  });

  it("keeps a job that is not counted apart from a job with no Core record", () => {
    const core = (rows: Row[], jobId: string) => {
      const row = rows.find((item) => item["Job id"] === jobId)!;
      return [row["Core records"], row["Core records that are not a GET"], row["Core records with status 400 or more"], row["Core response time in ms"]];
    };
    expect(core(make(EVENTS).of("Complete jobs"), JOB_A)).toEqual(["not counted", "not counted", "not counted", "not counted"]);
    const counted = make(EVENTS, { core: COUNTED }).of("Complete jobs");
    expect(core(counted, JOB_A)).toEqual(["1", "1", "1", "250"]);
    expect(core(counted, JOB_B)).toEqual(["0", "0", "0", "0"]);
  });

  it("holds no Core path and no host", () => {
    const { text } = make(EVENTS, { core: COUNTED });
    expect(text).not.toMatch(/secret|example\.dev/);
  });
});

// A value in the wrong column must fail a test. So these tests compare each column of a row, the empty ones too, and no
// two numbers of a job row are the same.
describe("each column of a row", () => {
  // A whole row: a column that values does not name is empty.
  const whole = (labels: readonly string[], values: Row): Row => ({ ...Object.fromEntries(labels.map((label) => [label, ""])), Environment: "dev", ...values });

  function expectDistinct(row: Row) {
    const numbers = Object.values(row).filter((text) => text !== "" && !Number.isNaN(Number(text)));
    expect(new Set(numbers).size).toBe(numbers.length);
  }

  // A job with 6 model calls and 2 conversions. n keeps the ids of two jobs apart.
  function jobEvents(n: number, jobId: string, browserEvents: number): UsageEvent[] {
    const sizes = { browserInputKind: "pdf", browserInputBytes: 245000, browserInputPages: 10, browserInputFiles: 9 } as const;
    const noTokens = { neurons: undefined, promptTokens: undefined, completionTokens: undefined };
    return [
      makeCall(n + 1, { jobId, neurons: 1234.5, submissionChars: 18200 }),
      makeCall(n + 2, { jobId, neurons: 2345.5 }),
      makeCall(n + 3, { jobId, neurons: 3456.5 }),
      makeCall(n + 4, { jobId, ...noTokens }),
      makeCall(n + 5, { jobId, ...noTokens, outcome: "failed" }),
      makeCall(n + 6, { jobId, ...noTokens, task: "extract-facts" }),
      makeConversion(n + 7, { jobId, neurons: 10 }),
      makeConversion(n + 8, { jobId }),
      makeSummary(n + 9, { jobId, browserEvents, ...sizes }),
    ];
  }

  // 15 records: 14 are not a GET, 13 have a status of 400 or more, and each one takes 250 ms.
  const coreRecords = (n: number, correlationId: string) =>
    Array.from({ length: 15 }, (_, index) => coreRecord(n + index, { correlationId, method: index < 14 ? "POST" : "GET", statusCode: index < 13 ? 400 : 200 }));

  const JOBS = [...jobEvents(100, JOB_A, 8), ...jobEvents(200, JOB_B, 20), makeSummary(300, { jobId: JOB_C, browserEvents: 0 })];
  const CORE: CoreCount = { ...COUNTED, countedJobIds: [JOB_A, JOB_B, JOB_C], records: [...coreRecords(400, JOB_A), ...coreRecords(500, JOB_B)] };

  const jobFigures: Row = {
    "Site id": "100",
    "User id": "7",
    Workflow: "ingestion",
    "Source of the workflow": "measured",
    "Model calls": "6",
    Conversions: "2",
    "Tokens in": "3000",
    "Tokens out": "600",
    "Model calls with no neurons": "3",
    "Conversions with no neurons": "1",
    "Start (UTC)": "2026-12-10T10:00:00.000Z",
    Outcome: "confirmed",
    "Input kind": "pdf",
    "Input bytes": "245000",
    "Input pages": "10",
    "Input files": "9",
    "Input characters": "18200",
    "Source of the input characters": "measured",
    "Core records": "15",
    "Core records that are not a GET": "14",
    "Core records with status 400 or more": "13",
    "Core response time in ms": "3750",
  };

  it("is right in the tables of jobs", () => {
    const { report, labels, of } = make(JOBS, { core: CORE });
    const [complete] = of("Complete jobs");
    const job = report.jobs[0]!;
    expect(complete).toEqual(whole(labels, { Table: "Complete jobs", "Job id": JOB_A, ...jobFigures, Neurons: "7046.5", "USD estimate": cell(job.usdEstimate) }));
    expectDistinct(complete!);
    const [notComplete] = of("Jobs that are not complete");
    expect(notComplete).toEqual(
      whole(labels, {
        Table: "Jobs that are not complete",
        "Job id": JOB_B,
        ...jobFigures,
        Neurons: "7046.5",
        "USD estimate": cell(report.jobsNotComplete[0]!.usdEstimate),
        "Reason that the job is not complete": "missing-calls",
        "Call records": "8",
        "Calls that the browser counted": "20",
      }),
    );
    expectDistinct(notComplete!);
  });

  it("is right in the table of ingestion jobs", () => {
    const { report, labels, of } = make(JOBS, { core: CORE });
    const job = report.ingestion.jobs[0]!;
    const [row] = of("Ingestion jobs");
    expect(row).toEqual(
      whole(labels, {
        Table: "Ingestion jobs",
        "Site id": "100",
        "User id": "7",
        "Job id": JOB_A,
        "USD estimate": cell(job.usdEstimate),
        "Model calls with no neurons": "3",
        "Conversions with no neurons": "1",
        "Input pages": "10",
        "Input characters": "18200",
        "Source of the input characters": "measured",
        "Mapping units": "4",
        "Mapping calls": "5",
        "USD for each page": cell(job.usdPerPage),
        "USD for each 1,000 characters": cell(job.usdPer1000Chars),
        "USD for each mapping unit": cell(job.usdPerMappingUnit),
      }),
    );
    expectDistinct(row!);
  });

  it("is right in the tables of the models and the sites, and in the other counts", () => {
    const { report, labels, of } = make(JOBS, { core: CORE });
    const [model] = report.models.rows;
    const counts: Row = { "Model calls": "12", "Tokens in": "6000", "Tokens out": "1200", "Model calls with no neurons": "6" };
    const cost: Row = { Neurons: "14073", "USD estimate": cell(model!.usdEstimate) };
    expect(of("Cost for each model")).toEqual([whole(labels, { Table: "Cost for each model", Model: "'@cf/zai-org/glm-5.3", ...counts, ...cost })]);
    expect(of("Total of the models")).toEqual([whole(labels, { Table: "Total of the models", ...counts, ...cost })]);
    const sites = of("Cost for each site and workflow");
    expect(sites).toEqual([
      whole(labels, {
        Table: "Cost for each site and workflow",
        "Site id": "100",
        Workflow: "ingestion",
        "Source of the workflow": "measured for a call, reported by the browser for a job with no call",
        ...counts,
        Neurons: "14093",
        "USD estimate": cell(report.siteWorkflows[0]!.usdEstimate),
        Jobs: "3",
        "Jobs not complete": "1",
        Conversions: "4",
        "Conversions with no neurons": "2",
      }),
    ]);
    expectDistinct(sites[0]!);
    expect(of("Other counts")).toEqual([whole(labels, { Table: "Other counts", Conversions: "4", "Ingestion jobs with no model call": "1" })]);
  });

  it("is right in the distributions", () => {
    const events = [
      makeCall(1, { neurons: 1000, submissionChars: 2000 }),
      makeSummary(2, { browserInputPages: 2 }),
      makeCall(3, { jobId: JOB_B, neurons: 5000 }),
      makeSummary(4, { jobId: JOB_B, browserInputPages: 5, browserInputChars: 4000 }),
      makeCall(5, { jobId: JOB_C, neurons: 9000 }),
      makeCall(6, { jobId: JOB_C, neurons: undefined }),
      makeSummary(7, { jobId: JOB_C, browserEvents: 2, browserInputPages: 3, browserInputChars: 3000 }),
    ];
    const { report, labels, of } = make(events);
    const { usdPerJob, usdPerPage, usdPer1000Chars, usdPerMappingUnit } = report.ingestion;
    const row = (item: string, part: typeof usdPerJob, source: string, withBrowserSize: string) =>
      whole(labels, {
        Table: "Ingestion cost distributions",
        Item: item,
        "Median USD": cell(part.median),
        "95th percentile USD": cell(part.p95),
        "Source of the cost figure": `Cloudflare cost, ${source}, estimate, rate table of ${DATE}`,
        Jobs: "3",
        "Jobs with a size from the browser": withBrowserSize,
        "Jobs with a model call of unknown cost": "1",
      });
    const rows = of("Ingestion cost distributions");
    expect(rows).toEqual([
      row("USD for each job", usdPerJob, "measured", "0"),
      row("USD for each page", usdPerPage, "reported by the browser", "3"),
      row("USD for each 1,000 characters", usdPer1000Chars, "measured and reported by the browser", "2"),
      row("USD for each mapping unit", usdPerMappingUnit, "measured", "0"),
    ]);
    // This row has a different number in each column.
    expectDistinct(rows[2]!);
  });

  // The id has letters, so the test sees the case of the job id.
  const JOB_ID = "abcdef00-0000-4000-8000-000000000001";
  const browserFields = { jobId: JOB_ID.toUpperCase(), browserInputBytes: 21, browserInputPages: 22, browserInputChars: 23, browserInputFiles: 24 } as const;
  const callFields = {
    status: 201,
    platformStatus: 31,
    platformCode: 32,
    durationMs: 33,
    wallMs: 34,
    requestBytes: 35,
    responseBytes: 36,
    promptBytes: 37,
    completionTokens: 40,
    rates: "2026-12-09",
    submissionChars: 43,
    fileBytes: 44,
    unitPages: 45,
    facts: 46,
  } as const;
  const baseCells: Row = {
    Table: "Usage records",
    "Site id": "300",
    "User id": "8",
    "Job id": JOB_ID,
    "Start (UTC)": "2026-12-10T10:00:00.000Z",
    "End (UTC)": "2026-12-10T10:00:10.000Z",
    "Input bytes": "21",
    "Input pages": "22",
    "Input characters from the browser": "23",
    "Input files": "24",
    "Version of the usage record": "1",
  };
  const callCells: Row = {
    ...baseCells,
    "Source of the workflow": "measured",
    "Status of the reply": "201",
    "Status of the platform": "31",
    "Code of the platform": "32",
    "Platform call in ms": "33",
    "Whole call in ms": "34",
    "Request bytes": "35",
    "Response bytes": "36",
    "Prompt bytes": "37",
    "Rate table of the call": "2026-12-09",
    "Submission characters": "43",
    "File bytes": "44",
    "Pages of the mapping unit": "45",
    "Facts of the mapping unit": "46",
  };

  it.each<[string, UsageEvent, Row]>([
    [
      "a model call",
      makeCall(1, { ...browserFields, ...callFields, siteId: 300, userId: 8, workflow: "case", task: "read-page", browserInputKind: "pdf", effort: "low", outcome: "bad-reply", fileKind: "png", promptTokens: 38, cachedPromptTokens: 39, reasoningTokens: 41, neurons: 42.5, audioMs: 50 }),
      { ...callCells, "Usage record id": guid(1), Kind: "model-call", Workflow: "case", Task: "read-page", Model: "'@cf/zai-org/glm-5.3", "Input kind": "pdf", Effort: "low", "Outcome of the call": "bad-reply", "File kind": "png", "Tokens in": "38", "Cached tokens in": "39", "Tokens out": "40", "Reasoning tokens": "41", Neurons: "42.5", "Audio length in ms": "50" },
    ],
    [
      "a conversion",
      makeConversion(2, { ...browserFields, ...callFields, siteId: 300, userId: 8, browserInputKind: "docx", effort: "high", outcome: "too-long", fileKind: "jpeg", textChars: 47 }),
      { ...callCells, "Usage record id": guid(2), Kind: "conversion", Workflow: "ingestion", Task: "convert", Model: "toMarkdown", "Input kind": "docx", Effort: "high", "Outcome of the call": "too-long", "File kind": "jpeg", Neurons: "not known", "Tokens of the converted text": "40", "Characters of the converted text": "47" },
    ],
    [
      "a summary",
      makeSummary(3, { ...browserFields, siteId: 300, userId: 8, startedAt: "2026-12-10T10:00:00.000Z", endedAt: "2026-12-10T10:00:10.000Z", workflow: "export", browserInputKind: "bundle", outcome: "abandoned", browserMs: 48, browserEvents: 49 }),
      { ...baseCells, "Usage record id": guid(3), Kind: "job-summary", Workflow: "export", "Source of the workflow": "reported by the browser", "Input kind": "bundle", Outcome: "abandoned", "Job time in ms": "48", "Calls that the browser counted": "49" },
    ],
  ])("is right in the usage record of %s", (_name, event, expected) => {
    const { labels, of } = make([event]);
    const [row] = of("Usage records");
    expect(row).toEqual(whole(labels, expected));
    expectDistinct(row!);
  });

  it("is empty for a field that a usage record does not have", () => {
    const { labels, of } = make([makeCall(1, { jobId: undefined })]);
    expect(of("Usage records")).toEqual([
      whole(labels, {
        Table: "Usage records",
        "Site id": "100",
        "User id": "7",
        Workflow: "ingestion",
        "Source of the workflow": "measured",
        Model: "'@cf/zai-org/glm-5.3",
        Neurons: "100000",
        "Tokens in": "1000",
        "Tokens out": "200",
        "Start (UTC)": "2026-12-10T10:00:00.000Z",
        "End (UTC)": "2026-12-10T10:00:10.000Z",
        "Usage record id": guid(1),
        "Version of the usage record": "1",
        Kind: "model-call",
        Task: "map-submission",
        "Outcome of the call": "ok",
        "Status of the reply": "200",
        "Platform call in ms": "9000",
        "Whole call in ms": "9100",
        "Request bytes": "1000",
        "Response bytes": "500",
        "Prompt bytes": "900",
        "Rate table of the call": "2026-12-04",
      }),
    ]);
  });
});

describe("what the file says about itself", () => {
  it("says which figures a person must not add", () => {
    const text = make(EVENTS).about("Sums");
    expect(text).toMatch(/each record of a job repeats the size of the input/);
    expect(text).toMatch(/Add the sizes in the tables of jobs only/);
    expect(text).toMatch(/Do not add the rows of the distributions/);
  });

  it("says what the load on Core is", () => {
    expect(make(EVENTS).about("Load on Core")).toBe(USAGE_TEXT.coreNote);
  });

  it("gives the environment, the period in UTC, the site, the price, and the meaning of each empty form", () => {
    const { about, warnings } = make(EVENTS.filter((event) => event.jobId === JOB_A), { core: { ...COUNTED, countedJobIds: [JOB_A] } });
    expect(about("Environment")).toBe("dev");
    expect(about("First day (UTC)")).toBe("2026-12-10");
    expect(about("Last day (UTC)")).toBe("2026-12-11");
    expect(about("Site filter")).toBe("every site");
    expect(about("USD")).toMatch(/estimate.*\$0\.011.*2026-12-24/);
    expect(about("not known")).toMatch(/Do not read it as zero/);
    expect(about("not counted")).toMatch(/Do not read it as zero/);
    expect(about("Empty cell")).toBeTruthy();
    expect(about("Count of the Core calls")).toMatch(/1 of 1 job/);
    expect(warnings).toEqual([]);
    expect(make(EVENTS, { query: { from: "2026-12-10", to: "2026-12-10", siteId: 100 } }).about("Site filter")).toBe("100");
  });

  it("gives each warning of the read", () => {
    const { warnings } = make([...EVENTS, makeCall(10, { rates: "2026-12-09" })], {
      unmatched: 2,
      gaps: [{ from: "2026-12-10", to: "2026-12-10", reason: "empty-page", received: 2, total: 5 }],
    });
    const all = warnings.join("\n");
    expect(all).toMatch(/The read is not whole/);
    expect(all).toMatch(/2026-12-10: Arden gave 2 of 5 rows/);
    expect(all).toMatch(/2 usage rows do not have the form/);
    expect(all).toMatch(/More than 1 job in 100 is not complete/);
    expect(all).toMatch(/more than one rate table: 2026-12-04, 2026-12-09/);
  });

  it.each([
    ["is in progress", { run: { status: "reading", done: 1, total: 4 } }, /did not end/],
    ["failed", { run: { status: "failed", reason: "SchemeServe returned status 500." } }, /count stopped.*status 500.*1 of 4 jobs/],
    ["has a gap", { run: { status: "done" }, gaps: [{ from: "2026-12-09", to: "2026-12-12", reason: "empty-page", received: 1, total: 2, jobIds: [JOB_B] }] }, /count of 1 job is not whole/],
  ] as [string, Partial<CoreCount>, RegExp][])("gives a warning for a Core count that %s", (_name, change, text) => {
    const { warnings } = make(EVENTS, { core: { ...NOT_COUNTED, countedJobIds: [JOB_A], ...change } });
    expect(warnings.join("\n")).toMatch(text);
    // The page has a button, and the file has none.
    expect(warnings.join("\n")).not.toMatch(/\bselect\b/i);
  });

  it("says that the count did not start, and how many rows of the Core search it left out", () => {
    expect(make(EVENTS).about("Count of the Core calls")).toMatch(/did not count/);
    expect(make(EVENTS, { core: { ...COUNTED, unmatched: 3 } }).about("Rows of the Core search")).toMatch(/^3 rows/);
  });
});
