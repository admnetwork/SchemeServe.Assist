import { describe, expect, it } from "vitest";
import { guid, makeCall, makeConversion, makeSummary } from "../../../test/usage-rows";
import type { CoreRecord } from "../../domain/usage/core-record";
import type { UsageEvent } from "../../domain/usage/event";
import { FIGURE_MARKS, usageReport, type FigureName, type UsageReport } from "../../domain/usage/report";
import { csvCell, usageCsv, usageCsvName } from "./usage-csv";
import { FIGURE_LABELS, markText } from "./usage-figures";
import type { CoreCount, UsageReady } from "./useUsageReport";

// The CSV of the usage page (slice 14 Task 17). Synthetic rows only.

const JOB_A = guid(901);
const JOB_B = guid(902);
const JOB_C = guid(903);
const DATE = "2026-12-04";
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
    expect(head.find((text) => text.startsWith("USD estimate"))).toMatch(/estimate, rate table of 2026-12-04/);
    // Only the columns that say what a row is, and the columns that give a source, have no mark.
    expect(head.filter((text) => !text.endsWith("]"))).toEqual(["Table", "Environment", "Item", "Value", "Source of the workflow", "Source of the cost figure", "Source of the input characters"]);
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
    expect(row(1)).toMatchObject({ Kind: "model-call", Task: "map-submission", "Outcome of the call": "ok", Outcome: "", "Submission characters": "2000", "Rate table of the call": DATE });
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

describe("what the file says about itself", () => {
  it("gives the environment, the period in UTC, the site, the price, and the meaning of each empty form", () => {
    const { about, warnings } = make(EVENTS.filter((event) => event.jobId === JOB_A), { core: { ...COUNTED, countedJobIds: [JOB_A] } });
    expect(about("Environment")).toBe("dev");
    expect(about("First day (UTC)")).toBe("2026-12-10");
    expect(about("Last day (UTC)")).toBe("2026-12-11");
    expect(about("Site filter")).toBe("every site");
    expect(about("USD")).toMatch(/estimate.*\$0\.011.*2026-12-04/);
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
  });

  it("says that the count did not start, and how many rows of the Core search it left out", () => {
    expect(make(EVENTS).about("Count of the Core calls")).toMatch(/did not count/);
    expect(make(EVENTS, { core: { ...COUNTED, unmatched: 3 } }).about("Rows of the Core search")).toMatch(/^3 rows/);
  });
});
