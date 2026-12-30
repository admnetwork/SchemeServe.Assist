import { describe, expect, it } from "vitest";
import type { CoreRecord } from "./core-record";
import { checkUsageEvent, type ConversionEvent, type JobSummaryEvent, type ModelCallEvent, type UsageEvent } from "./event";
import { FIGURE_MARKS, percentile, usageReport } from "./report";

// Synthetic values only.
const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const JOB_A = guid(901);
const JOB_B = guid(902);

const common = {
  v: 1,
  startedAt: "2026-12-10T10:00:00.000Z",
  endedAt: "2026-12-10T10:00:10.000Z",
  environment: "dev",
  siteId: 100,
  userId: 7,
  host: "example.dev.schemeserve.com",
  workflow: "ingestion",
} as const;

const callFields = {
  status: 200,
  durationMs: 9000,
  wallMs: 9100,
  requestBytes: 1000,
  responseBytes: 500,
  promptBytes: 900,
  rates: "2026-12-04",
} as const;

function makeCall(n: number, overrides: Partial<ModelCallEvent> = {}): ModelCallEvent {
  return {
    ...common,
    ...callFields,
    eventId: guid(n),
    kind: "model-call",
    jobId: JOB_A,
    route: "act",
    task: "map-submission",
    model: "@cf/zai-org/glm-5.3",
    outcome: "ok",
    promptTokens: 1000,
    completionTokens: 200,
    neurons: 1000,
    ...overrides,
  };
}

function makeConversion(n: number, overrides: Partial<ConversionEvent> = {}): ConversionEvent {
  return {
    ...common,
    ...callFields,
    eventId: guid(n),
    kind: "conversion",
    jobId: JOB_A,
    route: "convert",
    task: "convert",
    model: "toMarkdown",
    outcome: "ok",
    completionTokens: 5000,
    ...overrides,
  };
}

function makeSummary(n: number, overrides: Partial<JobSummaryEvent> = {}): JobSummaryEvent {
  return {
    ...common,
    eventId: guid(n),
    kind: "job-summary",
    jobId: JOB_A,
    startedAt: "2026-12-10T10:05:00.000Z",
    endedAt: "2026-12-10T10:05:00.000Z",
    outcome: "confirmed",
    browserMs: 60000,
    browserEvents: 1,
    ...overrides,
  };
}

function withoutField<E extends UsageEvent>(event: E, field: string): E {
  return Object.fromEntries(Object.entries(event).filter(([key]) => key !== field)) as E;
}

function makeCore(n: number, overrides: Partial<CoreRecord> = {}): CoreRecord {
  return {
    messageId: guid(n),
    correlationId: JOB_A,
    siteId: 100,
    userId: 7,
    method: "GET",
    path: "/schemes/1",
    statusCode: 200,
    startedAt: "2026-12-10T10:01:00.000Z",
    endedAt: "2026-12-10T10:01:00.250Z",
    ...overrides,
  };
}

// One complete ingestion of 3 model calls and a conversion, one scheme edit with no summary, and one call with no job.
function fixedEvents(): UsageEvent[] {
  return [
    makeConversion(1, { fileKind: "docx" }),
    makeCall(2, { task: "extract-facts", submissionChars: 4000 }),
    makeCall(3, { submissionChars: 4000, unitPages: 2, facts: 5 }),
    makeCall(4, { submissionChars: 4000, unitPages: 1, facts: 5 }),
    makeSummary(5, { browserEvents: 4, browserInputKind: "docx", browserInputBytes: 20000, browserInputPages: 4, browserInputChars: 9999, browserInputFiles: 1 }),
    makeCall(6, { jobId: JOB_B, task: "scheme-edit", workflow: "scheme-edit", siteId: 200, neurons: 500, startedAt: "2026-12-10T11:00:00.000Z" }),
    withoutField(makeCall(7, { siteId: 100, neurons: 250 }), "jobId"),
  ];
}

describe("usageReport: the fixed tables", () => {
  it("uses events that the schema accepts", () => {
    for (const event of fixedEvents()) expect(checkUsageEvent(event)).toEqual({ ok: true, event });
  });

  it("gives the table of each site and workflow", () => {
    const { siteWorkflows } = usageReport({ events: fixedEvents() });
    expect(siteWorkflows).toEqual([
      {
        siteId: 100,
        workflow: "ingestion",
        jobs: 1,
        jobsNotComplete: 0,
        modelCalls: 4,
        conversions: 1,
        tokensIn: 4000,
        tokensOut: 800,
        neurons: 3250,
        usdEstimate: expect.closeTo(0.03575, 10),
        modelCallsWithNoNeurons: 0,
        conversionsWithNoNeurons: 1,
      },
      {
        siteId: 200,
        workflow: "scheme-edit",
        jobs: 1,
        jobsNotComplete: 1,
        modelCalls: 1,
        conversions: 0,
        tokensIn: 1000,
        tokensOut: 200,
        neurons: 500,
        usdEstimate: expect.closeTo(0.0055, 10),
        modelCallsWithNoNeurons: 0,
        conversionsWithNoNeurons: 0,
      },
    ]);
  });

  it("gives the table of each complete job, and lists the job that is not complete", () => {
    const { jobs, jobsNotComplete } = usageReport({ events: fixedEvents() });
    expect(jobs).toEqual([
      {
        jobId: JOB_A,
        siteId: 100,
        userId: 7,
        workflow: "ingestion",
        workflowSource: "measured",
        startedAt: "2026-12-10T10:00:00.000Z",
        outcome: "confirmed",
        input: { kind: "docx", bytes: 20000, pages: 4, files: 1, chars: { value: 4000, source: "measured" } },
        modelCalls: 3,
        conversions: 1,
        tokensIn: 3000,
        tokensOut: 600,
        neurons: 3000,
        usdEstimate: expect.closeTo(0.033, 10),
        modelCallsWithNoNeurons: 0,
        conversionsWithNoNeurons: 1,
        core: null,
      },
    ]);
    expect(jobsNotComplete).toMatchObject([
      { jobId: JOB_B, siteId: 200, workflow: "scheme-edit", outcome: null, reason: "no-summary", callRows: 1, browserEvents: null, neurons: 500 },
    ]);
  });

  it("gives the cost of an ingestion job against its pages, characters, and mapping units", () => {
    const { ingestion } = usageReport({ events: fixedEvents() });
    expect(ingestion.jobs).toEqual([
      {
        jobId: JOB_A,
        siteId: 100,
        userId: 7,
        usdEstimate: expect.closeTo(0.033, 10),
        pages: 4,
        chars: { value: 4000, source: "measured" },
        mappingUnits: 2,
        mappingCalls: 2,
        usdPerPage: expect.closeTo(0.00825, 10),
        usdPer1000Chars: expect.closeTo(0.00825, 10),
        usdPerMappingUnit: expect.closeTo(0.0165, 10),
        modelCalls: 3,
        modelCallsWithNoNeurons: 0,
        conversionsWithNoNeurons: 1,
      },
    ]);
  });

  it("gives empty tables for no rows", () => {
    const report = usageReport({ events: [] });
    expect(report.siteWorkflows).toEqual([]);
    expect(report.jobs).toEqual([]);
    expect(report.jobsNotComplete).toEqual([]);
    expect(report.ingestion.jobs).toEqual([]);
    expect(report.ingestion.usdPerJob).toEqual({ jobs: 0, jobsWithBrowserSize: 0, jobsWithUnpricedCalls: 0, median: null, p95: null });
    expect(report.rates).toEqual({ usdPer1000Neurons: 0.011, priceDate: "2026-12-24", eventRateDates: [], mixedRateDates: false });
  });
});

describe("usageReport: order and repeated rows", () => {
  it("gives the same report for each row order", () => {
    const events = [...fixedEvents(), makeCall(8, { neurons: 0.1, siteId: 300 }), makeCall(9, { neurons: 0.2, siteId: 300 }), makeCall(10, { neurons: 0.3, siteId: 300 })];
    const records = [makeCore(50), makeCore(51, { method: "POST" })];
    const forward = usageReport({ events, core: { countedJobIds: [JOB_A], records } });
    const backward = usageReport({ events: [...events].reverse(), core: { countedJobIds: [JOB_A], records: [...records].reverse() } });
    expect(backward).toEqual(forward);
    expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
  });

  it("sorts the sites as numbers and the jobs by their start", () => {
    const events = [
      makeSummary(1, { siteId: 1000, jobId: guid(903), browserEvents: 0, startedAt: "2026-12-10T09:00:00.000Z" }),
      makeSummary(2, { siteId: 90, jobId: guid(904), browserEvents: 0 }),
    ];
    const report = usageReport({ events });
    expect(report.siteWorkflows.map((row) => row.siteId)).toEqual([90, 1000]);
    expect(report.jobs.map((row) => row.jobId)).toEqual([guid(903), guid(904)]);
  });

  it("counts a repeated event id once, in either case", () => {
    const id = "abcdef00-0000-4000-8000-000000000001";
    const once = makeCall(1, { eventId: id });
    const { siteWorkflows } = usageReport({ events: [once, { ...once }, { ...once, eventId: id.toUpperCase() }, makeSummary(2)] });
    expect(siteWorkflows[0]).toMatchObject({ jobs: 1, modelCalls: 1, neurons: 1000 });
  });

  it("gives the events that the tables use, each one time and from the oldest", () => {
    const late = makeCall(1, { startedAt: "2026-12-10T10:02:00.000Z" });
    const early = makeCall(2);
    expect(usageReport({ events: [late, early, { ...late }] }).events).toEqual([early, late]);
  });

  it("does not let a repeated row complete a job", () => {
    const { jobs, jobsNotComplete } = usageReport({ events: [makeCall(1), makeCall(1), makeSummary(2, { browserEvents: 2 })] });
    expect(jobs).toEqual([]);
    expect(jobsNotComplete).toMatchObject([{ reason: "missing-calls", callRows: 1, browserEvents: 2 }]);
  });
});

describe("usageReport: the sort of the rows", () => {
  it("puts the start before the id", () => {
    // The first call has the larger id.
    const first = makeCall(9, { browserInputPages: 3, workflow: "case", task: "case-request" });
    const second = makeCall(1, { browserInputPages: 8, startedAt: "2026-12-10T10:02:00.000Z" });
    const { jobs } = usageReport({ events: [second, first, makeSummary(10, { browserEvents: 2, workflow: "export" })] });
    // The first call gives the start and the workflow. The last call gives the size.
    expect(jobs).toMatchObject([{ startedAt: "2026-12-10T10:00:00.000Z", workflow: "case", input: { pages: 8 } }]);
  });

  it("keeps the same row for each order when two different rows have one id and one start", () => {
    const a = makeCall(1, { neurons: 1000 });
    const b = makeCall(1, { neurons: 2000 });
    expect(usageReport({ events: [a, b] })).toEqual(usageReport({ events: [b, a] }));
  });

  it("joins the rows of a job when the case of its id differs", () => {
    const jobId = "abcdef00-0000-4000-8000-000000000009";
    const { jobs, jobsNotComplete } = usageReport({ events: [makeCall(1, { jobId: jobId.toUpperCase() }), makeSummary(2, { jobId })] });
    expect(jobs).toMatchObject([{ jobId, modelCalls: 1 }]);
    expect(jobsNotComplete).toEqual([]);
  });
});

describe("usageReport: jobs that are not complete", () => {
  it("leaves the job out of the cost for each job, and keeps its calls in the totals", () => {
    const report = usageReport({ events: [makeCall(1), makeSummary(2, { browserEvents: 2 })] });
    expect(report.jobs).toEqual([]);
    expect(report.ingestion.jobs).toEqual([]);
    expect(report.ingestion.usdPerJob.jobs).toBe(0);
    expect(report.siteWorkflows).toMatchObject([{ jobs: 1, jobsNotComplete: 1, modelCalls: 1, neurons: 1000 }]);
  });

  it("takes a job with more call rows than browserEvents as complete", () => {
    expect(usageReport({ events: [makeCall(1), makeCall(2), makeSummary(3)] }).jobs).toHaveLength(1);
  });

  it("takes a summary with no calls and no browser events as a complete job of zero calls", () => {
    const { jobs } = usageReport({ events: [makeSummary(1, { workflow: "export", browserEvents: 0 })] });
    expect(jobs).toMatchObject([{ workflow: "export", workflowSource: "browser", modelCalls: 0, neurons: 0, modelCallsWithNoNeurons: 0 }]);
  });

  it("keeps the rows of another site or user with the same job id apart", () => {
    const { jobs, jobsNotComplete } = usageReport({ events: [makeCall(1), makeSummary(2), makeCall(3, { userId: 8 }), makeCall(4, { siteId: 101 })] });
    expect(jobs).toMatchObject([{ siteId: 100, userId: 7, modelCalls: 1 }]);
    expect(jobsNotComplete.map(({ siteId, userId }) => [siteId, userId])).toEqual([[100, 8], [101, 7]]);
  });

  it("compares the call rows with the largest browserEvents when a job has two summaries", () => {
    const events = [makeCall(1), makeSummary(2, { browserEvents: 2 }), makeSummary(3, { browserEvents: 1, outcome: "abandoned", endedAt: "2026-12-10T10:06:00.000Z" })];
    const { jobs, jobsNotComplete } = usageReport({ events });
    expect(jobs).toEqual([]);
    expect(jobsNotComplete).toMatchObject([{ reason: "missing-calls", outcome: "abandoned", callRows: 1, browserEvents: 2 }]);
  });

  it("uses the last summary when a job has two", () => {
    const events = [makeCall(1), makeSummary(3, { outcome: "failed" }), makeSummary(2, { outcome: "confirmed", endedAt: "2026-12-10T10:06:00.000Z" })];
    expect(usageReport({ events }).jobs).toMatchObject([{ outcome: "confirmed" }]);
  });
});

describe("usageReport: the workflow of a job", () => {
  it("uses the measured workflow of the calls when the summary names another", () => {
    const { jobs, siteWorkflows } = usageReport({ events: [makeCall(1), makeSummary(2, { workflow: "export" })] });
    expect(jobs).toMatchObject([{ workflow: "ingestion", workflowSource: "measured" }]);
    expect(siteWorkflows.map((row) => row.workflow)).toEqual(["ingestion"]);
  });

  it("counts a call under its own workflow and the job under the workflow of its summary", () => {
    const events = [makeCall(1, { workflow: "case", task: "case-request" }), makeCall(2), makeSummary(3, { browserEvents: 2 })];
    const { jobs, siteWorkflows } = usageReport({ events });
    expect(jobs).toMatchObject([{ workflow: "ingestion", modelCalls: 2 }]);
    expect(siteWorkflows).toMatchObject([
      { workflow: "ingestion", jobs: 1, modelCalls: 1 },
      { workflow: "case", jobs: 0, modelCalls: 1 },
    ]);
  });
});

describe("usageReport: calls with no neurons", () => {
  it("counts them apart, and does not add the text tokens of a conversion to the model tokens", () => {
    const failed = withoutField(withoutField(withoutField(makeCall(1, { outcome: "failed", status: 502 }), "neurons"), "promptTokens"), "completionTokens");
    const { jobs } = usageReport({ events: [failed, makeCall(2), makeConversion(3), makeSummary(4, { browserEvents: 3 })] });
    expect(jobs).toMatchObject([{ modelCalls: 2, conversions: 1, tokensIn: 1000, tokensOut: 200, neurons: 1000, modelCallsWithNoNeurons: 1, conversionsWithNoNeurons: 1 }]);
  });

  it("gives no cost for a job and a site with only conversions", () => {
    const { jobs, siteWorkflows, ingestion } = usageReport({ events: [makeConversion(1), makeSummary(2)] });
    const unknown = { modelCalls: 0, conversions: 1, neurons: null, usdEstimate: null, conversionsWithNoNeurons: 1 };
    expect(jobs).toMatchObject([unknown]);
    expect(siteWorkflows).toMatchObject([unknown]);
    expect(ingestion.jobs).toMatchObject([{ usdEstimate: null, modelCalls: 0, conversionsWithNoNeurons: 1 }]);
  });

  it("gives no token count when no model call has one, and keeps a measured zero", () => {
    const noTokens = (n: number) => withoutField(withoutField(makeCall(n), "promptTokens"), "completionTokens");
    expect(usageReport({ events: [noTokens(1), makeSummary(2)] }).jobs).toMatchObject([{ tokensIn: null, tokensOut: null }]);
    expect(usageReport({ events: [noTokens(1), makeSummary(2)] }).siteWorkflows).toMatchObject([{ tokensIn: null, tokensOut: null }]);
    expect(usageReport({ events: [withoutField(makeCall(1), "completionTokens"), makeSummary(2)] }).jobs).toMatchObject([{ tokensIn: 1000, tokensOut: null }]);
    expect(usageReport({ events: [noTokens(1), makeCall(3, { completionTokens: 0 }), makeSummary(2)] }).jobs).toMatchObject([{ tokensIn: 1000, tokensOut: 0 }]);
    expect(usageReport({ events: [makeSummary(2, { browserEvents: 0 })] }).jobs).toMatchObject([{ tokensIn: 0, tokensOut: 0, neurons: 0 }]);
  });

  it("leaves a job out of the median when none of its model calls has neurons", () => {
    const { ingestion } = usageReport({
      events: [withoutField(makeCall(1), "neurons"), makeSummary(2), makeCall(3, { jobId: JOB_B }), withoutField(makeCall(4, { jobId: JOB_B }), "neurons"), makeSummary(5, { jobId: JOB_B })],
    });
    expect(ingestion.jobs).toMatchObject([
      { jobId: JOB_A, usdEstimate: null, usdPerMappingUnit: null, modelCallsWithNoNeurons: 1 },
      { jobId: JOB_B, modelCallsWithNoNeurons: 1 },
    ]);
    expect(ingestion.usdPerJob).toEqual({ jobs: 1, jobsWithBrowserSize: 0, jobsWithUnpricedCalls: 1, median: expect.closeTo(0.011, 10), p95: expect.closeTo(0.011, 10) });
  });
});

describe("usageReport: the input size", () => {
  it("uses the browser count of characters, with its source, when no call measured them", () => {
    const { jobs } = usageReport({ events: [makeCall(1), makeSummary(2, { browserInputChars: 300 })] });
    expect(jobs[0].input).toEqual({ kind: null, bytes: null, pages: null, files: null, chars: { value: 300, source: "browser" } });
  });

  it("keeps a measured zero", () => {
    const { jobs, ingestion } = usageReport({ events: [makeCall(1, { submissionChars: 0 }), makeSummary(2, { browserInputChars: 300, browserInputPages: 0 })] });
    expect(jobs[0].input.chars).toEqual({ value: 0, source: "measured" });
    expect(ingestion.jobs).toMatchObject([{ usdPer1000Chars: null, usdPerPage: null }]);
    expect(ingestion.usdPerPage.jobs).toBe(0);
  });

  it("uses the largest measured count of characters", () => {
    const events = [makeCall(1, { submissionChars: 10 }), makeCall(2, { submissionChars: 30 }), makeCall(3, { submissionChars: 20 }), makeSummary(4)];
    expect(usageReport({ events }).jobs[0].input.chars).toEqual({ value: 30, source: "measured" });
  });

  it("uses the size of the job header when the summary has none", () => {
    const events = [makeCall(1, { browserInputKind: "pdf", browserInputPages: 8 }), makeSummary(2)];
    expect(usageReport({ events }).jobs[0].input).toMatchObject({ kind: "pdf", pages: 8, chars: null });
  });
});

describe("usageReport: the ingestion figures", () => {
  it("counts a mapping unit for each map-submission call that succeeded", () => {
    const events = [makeCall(1, { outcome: "unavailable" }), makeCall(2), makeCall(3), makeSummary(4, { browserEvents: 3 })];
    expect(usageReport({ events }).ingestion.jobs).toMatchObject([{ mappingUnits: 2, mappingCalls: 3 }]);
  });

  it("divides the cost by each size apart", () => {
    const events = [makeCall(1, { submissionChars: 5000 }), makeCall(2), makeSummary(3, { browserEvents: 2, browserInputPages: 11 })];
    const { ingestion } = usageReport({ events });
    const expected = { usdPerPage: expect.closeTo(0.002, 10), usdPer1000Chars: expect.closeTo(0.0044, 10), usdPerMappingUnit: expect.closeTo(0.011, 10) };
    expect(ingestion.jobs).toMatchObject([expected]);
    expect(ingestion.usdPerPage.median).toEqual(expected.usdPerPage);
    expect(ingestion.usdPer1000Chars.median).toEqual(expected.usdPer1000Chars);
    expect(ingestion.usdPerMappingUnit.median).toEqual(expected.usdPerMappingUnit);
  });

  it("leaves a job with no model call out of the cost figures, counts it, and keeps it in the tables", () => {
    const sizes = { browserInputPages: 2, browserInputChars: 1000 };
    const events = [
      makeCall(1),
      makeSummary(2, sizes),
      makeSummary(3, { ...sizes, jobId: JOB_B, browserEvents: 0 }),
      makeConversion(4, { jobId: guid(903), neurons: 5 }),
      makeSummary(5, { ...sizes, jobId: guid(903) }),
    ];
    const { jobs, ingestion } = usageReport({ events });
    expect(jobs).toHaveLength(3);
    expect(ingestion.jobs).toHaveLength(3);
    expect(ingestion.jobsWithNoModelCall).toBe(2);
    expect(ingestion.usdPerJob).toMatchObject({ jobs: 1, median: expect.closeTo(0.011, 10) });
    expect(ingestion.usdPerPage).toMatchObject({ jobs: 1, median: expect.closeTo(0.0055, 10) });
    expect(ingestion.usdPer1000Chars).toMatchObject({ jobs: 1 });
  });

  it("gives the median and the 95th percentile over the complete ingestion jobs", () => {
    const events = [1000, 2000, 3000, 6000].flatMap((neurons, index) => {
      const jobId = guid(910 + index);
      return [
        makeCall(index * 2 + 1, { jobId, neurons, ...(index === 0 ? { submissionChars: 1000 } : {}) }),
        makeSummary(index * 2 + 2, { jobId, browserInputPages: 2, browserInputChars: 2000 }),
      ];
    });
    const { ingestion } = usageReport({ events });
    expect(ingestion.usdPerJob).toMatchObject({ jobs: 4, jobsWithBrowserSize: 0, median: expect.closeTo(0.0275, 10), p95: expect.closeTo(0.06105, 10) });
    expect(ingestion.usdPerPage).toMatchObject({ jobs: 4, jobsWithBrowserSize: 4, median: expect.closeTo(0.01375, 10) });
    expect(ingestion.usdPer1000Chars).toMatchObject({ jobs: 4, jobsWithBrowserSize: 3 });
    expect(ingestion.usdPerMappingUnit).toMatchObject({ jobs: 4, jobsWithBrowserSize: 0 });
  });

  it("leaves out the jobs of other workflows", () => {
    const events = [makeCall(1, { workflow: "rules", task: "rules-request" }), makeSummary(2, { workflow: "rules" })];
    expect(usageReport({ events }).ingestion.jobs).toEqual([]);
  });
});

describe("percentile", () => {
  it("interpolates between the two nearest values", () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([5], 0.95)).toBe(5);
    expect(percentile([10, 1, 2], 0.5)).toBe(2);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([0, 100], 0.95)).toBeCloseTo(95, 10);
  });
});

describe("usageReport: the load on Core", () => {
  const events = [makeCall(1), makeSummary(2)];
  const coreOf = (records: CoreRecord[], countedJobIds = [JOB_A]) => usageReport({ events, core: { countedJobIds, records } }).jobs[0].core;

  it("gives the four figures", () => {
    const records = [makeCore(50), makeCore(51, { method: "POST", statusCode: 400 }), makeCore(52, { method: "put", statusCode: 503 }), makeCore(53, { method: "get", statusCode: 399 })];
    expect(coreOf(records)).toEqual({ records: 4, notGet: 2, status400OrMore: 2, responseMs: 1000 });
  });

  it("keeps not counted yet apart from zero", () => {
    expect(usageReport({ events }).jobs[0].core).toBeNull();
    expect(coreOf([makeCore(50)], [])).toBeNull();
    expect(coreOf([])).toEqual({ records: 0, notGet: 0, status400OrMore: 0, responseMs: 0 });
  });

  it("counts only a record with the job id, the site, and the user of the job", () => {
    expect(coreOf([makeCore(50, { siteId: 101 }), makeCore(51, { userId: 8 }), makeCore(52, { correlationId: JOB_B })])).toMatchObject({ records: 0 });
  });

  it("does not count a usage row", () => {
    expect(coreOf([makeCore(50, { path: "/apps/assist/usage/ingestion", method: "POST" })])).toMatchObject({ records: 0 });
  });

  it("counts a repeated message id once, also when a record of another user has the same id", () => {
    expect(coreOf([makeCore(50, { userId: 6 }), makeCore(50), makeCore(50)])).toMatchObject({ records: 1, responseMs: 250 });
  });

  it("matches an id in either case", () => {
    const jobId = "abcdef00-0000-4000-8000-000000000009";
    const report = usageReport({
      events: [makeCall(1, { jobId }), makeSummary(2, { jobId })],
      core: { countedJobIds: [jobId.toUpperCase()], records: [makeCore(50, { correlationId: jobId.toUpperCase() })] },
    });
    expect(report.jobs[0].core).toMatchObject({ records: 1 });
  });

  it("gives the figures of a job that is not complete too", () => {
    const report = usageReport({ events: [makeCall(1)], core: { countedJobIds: [JOB_A], records: [makeCore(50)] } });
    expect(report.jobsNotComplete[0].core).toMatchObject({ records: 1 });
  });
});

describe("usageReport: the rate dates", () => {
  it("says when the period has events with different rate dates", () => {
    const report = usageReport({ events: [makeCall(1, { rates: "2027-01-02" }), makeCall(2), makeSummary(3)] });
    expect(report.rates).toEqual({ usdPer1000Neurons: 0.011, priceDate: "2026-12-24", eventRateDates: ["2026-12-04", "2027-01-02"], mixedRateDates: true });
  });

  it("gives one date when the events agree", () => {
    expect(usageReport({ events: fixedEvents() }).rates).toMatchObject({ eventRateDates: ["2026-12-04"], mixedRateDates: false });
  });
});

describe("usageReport: the cost for each model", () => {
  const CLEF = "@cf/cloudflare/clef" as const;
  const GLM = "@cf/zai-org/glm-5.3" as const;

  it("gives the figures of each model in the order of the rate table, and one total over all sites", () => {
    const { models } = usageReport({
      events: [
        makeCall(1, { model: CLEF, siteId: 200, jobId: undefined, promptTokens: 10, completionTokens: undefined, neurons: 5 }),
        makeCall(2),
        makeCall(3, { neurons: undefined }),
        makeConversion(4),
      ],
    });
    expect(models.rows).toEqual([
      { model: GLM, modelCalls: 2, tokensIn: 2000, tokensOut: 400, neurons: 1000, usdEstimate: 0.011, modelCallsWithNoNeurons: 1 },
      { model: CLEF, modelCalls: 1, tokensIn: 10, tokensOut: null, neurons: 5, usdEstimate: (5 / 1000) * 0.011, modelCallsWithNoNeurons: 0 },
    ]);
    expect(models.total).toEqual({ modelCalls: 3, tokensIn: 2010, tokensOut: 400, neurons: 1005, usdEstimate: (1005 / 1000) * 0.011, modelCallsWithNoNeurons: 1 });
    expect(models.conversions).toBe(1);
  });

  it("gives an unknown cost for a model when none of its calls has neurons", () => {
    const { models } = usageReport({ events: [makeCall(1, { neurons: undefined })] });
    expect(models.rows).toMatchObject([{ neurons: null, usdEstimate: null, modelCallsWithNoNeurons: 1 }]);
    expect(models.total).toMatchObject({ neurons: null, usdEstimate: null });
  });

  it("gives no model row for conversions only", () => {
    const { models } = usageReport({ events: [makeConversion(1), makeConversion(2)] });
    expect(models.rows).toEqual([]);
    expect(models.total).toMatchObject({ modelCalls: 0, neurons: 0 });
    expect(models.conversions).toBe(2);
  });

  it("counts a repeated event id once", () => {
    expect(usageReport({ events: [makeCall(1), makeCall(1)] }).models.total.modelCalls).toBe(1);
  });
});

describe("usageReport: transcriptions", () => {
  const voice = (n: number, over: Partial<ModelCallEvent> = {}) =>
    makeCall(n, { route: "transcribe", task: "transcribe", workflow: "voice", model: "@cf/openai/whisper-large-v3-turbo", promptTokens: undefined, completionTokens: undefined, neurons: undefined, ...over });

  it("adds the cost of the known calls, and counts a call with no known cost apart", () => {
    const { models, siteWorkflows } = usageReport({ events: [voice(1, { audioMs: 60_000, neurons: 46.63 }), voice(2)] });
    expect(siteWorkflows).toMatchObject([{ workflow: "voice", modelCalls: 2, neurons: 46.63, tokensIn: null, modelCallsWithNoNeurons: 1 }]);
    expect(models.rows).toMatchObject([{ model: "@cf/openai/whisper-large-v3-turbo", usdEstimate: 46.63 * 0.011 / 1000 }]);
  });

  it("gives an unknown cost, and never zero, when no transcription has a length", () => {
    const { siteWorkflows, models } = usageReport({ events: [voice(1), voice(2)] });
    expect(siteWorkflows).toMatchObject([{ usdEstimate: null, neurons: null, modelCallsWithNoNeurons: 2 }]);
    expect(models.rows).toMatchObject([{ usdEstimate: null }]);
  });
});

describe("FIGURE_MARKS", () => {
  it("gives the class and the source of a figure", () => {
    expect(FIGURE_MARKS.neurons).toEqual({ class: "cloudflare-ai", source: "measured", value: "computed" });
    expect(FIGURE_MARKS.usdEstimate).toEqual({ class: "cloudflare-ai", source: "measured", value: "estimate" });
    expect(FIGURE_MARKS.coreRecords).toEqual({ class: "core-load", source: "measured" });
    expect(FIGURE_MARKS.inputPages).toEqual({ class: null, source: "browser" });
    expect(FIGURE_MARKS.outcome).toEqual({ class: null, source: "browser" });
    // The result of each job says which source it used.
    expect(FIGURE_MARKS.inputChars).toEqual({ class: null, source: "in-result" });
  });
});
