import { describe, expect, it } from "vitest";
import type { AddQuestion } from "../../src/domain/change/one-change";
import { planSchema, type SpecPlan } from "../../src/domain/build/spec-plan";
import { pageReplySchema, specNameIndex } from "../../src/domain/build/spec-build";
import { buildPageMessages } from "../../src/worker/prompts/build-page";
import { buildPlanMessages } from "../../src/worker/prompts/build-plan";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { e4InputHash, e4PromptHash } from "../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo, type E1Line } from "../runner";
import worker from "../worker";
import { loadE4, type E4Summary } from "./build";

// E4 offline: the runner, the eval Worker, and the fake AI binding. No test calls a real model.

const MODEL = "@cf/zai-org/glm-5.3";
const BASE = "http://localhost:8790";
const OUT = "/out";
const input = loadE4();
const ids = input.sections.map((section) => section.id);

// The sections of the two pages of the fake plan: 5.1 Proposer and Broker Details, 5.2 Policy Details, and 7.1 Referral
// Rules. Each other section is not used.
const PROPOSER = "section-7";
const POLICY = "section-8";
const REFERRAL = "section-25";
const PLAN: SpecPlan = {
  pages: [
    { title: "Client Details", sectionIds: [PROPOSER] },
    { title: "Policy Details", sectionIds: [POLICY, REFERRAL] },
  ],
  notUsed: ids.filter((id) => ![PROPOSER, POLICY, REFERRAL].includes(id)).map((sectionId) => ({ sectionId, reason: "It asks no question." })),
};

const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

function addQuestion(sectionId: string, page: string, after: string | null, formName: string, controlType: string, text: string): { sectionId: string } & AddQuestion {
  return { sectionId, op: "add-question", page, after, question: { formName, controlType, text, required: true, options: [], ...FLAGS } };
}

const PAGE_1 = {
  operations: [
    addQuestion(PROPOSER, "Page1", null, "ProposerName", "Client.CompanyName", "Proposer name"),
    addQuestion(PROPOSER, "Page1", "ProposerName", "ContactEmail", "Text", "Contact email"),
  ],
  notBuilt: [],
};

const PAGE_2 = {
  operations: [
    { sectionId: POLICY, op: "add-page", page: { questionPageId: "PagePolicy", pageTitle: "Policy Details", stubTitle: "Policy", ...FLAGS }, after: "Page2" },
    addQuestion(POLICY, "PagePolicy", null, "StartDate", "InceptionDate", "Required policy start date"),
  ],
  notBuilt: [{ sectionId: REFERRAL, reason: "The section holds rules." }],
};

function step(value: unknown): FakeAiStep {
  return { reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) };
}

function harness(steps: FakeAiStep[], files: Map<string, string> = new Map(), processes = "") {
  const ai = new FakeAi(steps);
  let clock = 0;
  const progress: string[] = [];
  const io: CommandIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: ai, AI_MODEL: MODEL }),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    progress: (text) => progress.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => processes,
    ownPid: 1,
  };
  const run = (...argv: string[]) => runCommand(parseRunArgs(["--set", "e4", ...argv]), OUT, io);
  const lines = (): E1Line[] => readLines(files.get(`${OUT}/e4.jsonl`) ?? "");
  const summary = () => JSON.parse(files.get(`${OUT}/e4-summary.json`) ?? "null") as E4Summary;
  return { ai, files, progress, run, lines, summary };
}

function messagesOf(ai: FakeAi, call: number): unknown {
  return ai.calls[call]?.inputs.messages;
}

const pageSections = (sectionIds: string[]) => input.sections.filter((section) => sectionIds.includes(section.id)).map(({ id, title, text }) => ({ id, title, text }));

describe("loadE4", () => {
  it("splits the specification into 41 sections and gives the base set", () => {
    expect(input.sections).toHaveLength(41);
    expect(input.sections.find((section) => section.id === PROPOSER)?.title).toBe("5.1 Proposer and Broker Details");
    expect(input.base.questionPages.map((page) => page.pageTitle)).toEqual(["Client Details", "General Questions", "Cover Details", "Additional Notes", "Endorsements"]);
  });
});

describe("runCommand, the eval:e4 command offline", () => {
  it("sends the plan call, then one page call at a time in plan order, with the requests of the act route", async () => {
    const { ai, run, lines } = harness([step(PLAN), step(PAGE_1), step(PAGE_2)]);
    expect(await run()).toEqual({ resultsFile: "/out/e4.jsonl", summaryFile: "/out/e4-summary.json" });
    expect(ai.calls).toHaveLength(3);
    expect(lines().map((line) => line.caseId)).toEqual(["plan", "page-1", "page-2"]);

    // The titles of Core's own pages, Cover Details and Endorsements, are not in the request.
    const titles = ["Client Details", "General Questions", "Additional Notes"];
    expect(messagesOf(ai, 0)).toEqual(buildPlanMessages({ sections: input.sections.map(({ id, title }) => ({ id, title })), pageTitles: titles }));
    expect(messagesOf(ai, 1)).toEqual(buildPageMessages({ pageTitle: "Client Details", sections: pageSections([PROPOSER]), index: specNameIndex(input.base) }));
    // The second page sees the names that the first page built.
    const index = specNameIndex(input.base);
    const second = messagesOf(ai, 2) as { content: string }[];
    expect(second[1]!.content).toContain('"ProposerName","ContactEmail"');
    expect(second[1]!.content).toContain(JSON.stringify(index.pages));

    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "build_plan", schema: planSchema(ids), strict: true } });
    expect(ai.calls[2]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "build_page", schema: pageReplySchema([POLICY, REFERRAL]), strict: true } });
    for (const { inputs } of ai.calls) {
      for (const key of ["max_tokens", "max_completion_tokens", "reasoning_effort"]) expect(inputs).not.toHaveProperty(key);
    }
  });

  it("reports the score, the state of each section, and the time of each call", async () => {
    const { run, summary } = harness([step(PLAN), step(PAGE_1), step(PAGE_2)]);
    await run();
    const report = summary();
    expect(report.complete).toBe(true);
    expect(report.plan).toMatchObject({ state: "ok", pages: PLAN.pages, sections: 41 });
    expect(report.plan.schemaBytes).toBe(new TextEncoder().encode(JSON.stringify(planSchema(ids))).length);
    expect(report.sections.count).toBe(41);
    expect(report.sections.byState).toEqual({ built: 2, "not-built": 1, failed: 0, "not-used": 38, "not-run": 0 });
    expect(report.sections.items).toHaveLength(41);
    expect(report.sections.items.filter((item) => item.state === "not-built")).toEqual([
      { sectionId: REFERRAL, title: "7.1 Referral Rules", state: "not-built", page: "Policy Details", reason: "The section holds rules." },
    ]);
    expect(report.failedPages).toEqual([]);
    expect(report.calls.map(({ id, error }) => [id, error])).toEqual([["plan", null], ["page-1", null], ["page-2", null]]);
    for (const call of report.calls) expect(call).toMatchObject({ durationMs: expect.any(Number), attempts: 1, promptTokens: 1000, completionTokens: 50 });
    expect(report.score.questions).toMatchObject({ of: 76, found: 3, byFormName: 3, sameType: 2 });
    expect(report.score.riskGroups).toMatchObject({ of: 8, found: 1 });
    expect(report.score.triggers).toEqual({ of: 20, built: 0 });
    expect(report.score.textOnAnyPage).toMatchObject({ of: 76, found: 3 });
  });

  it("keeps the other pages when a page fails, and says why it failed", async () => {
    const missing = { operations: [], notBuilt: [] };
    const { run, summary } = harness([step(PLAN), step(missing), step(PAGE_2)]);
    await run();
    const report = summary();
    expect(report.failedPages).toEqual([
      { id: "page-1", title: "Client Details", sectionIds: [PROPOSER], failure: { kind: "reply-problems", problems: [{ kind: "missing", sectionId: PROPOSER }] } },
    ]);
    expect(report.sections.byState).toMatchObject({ built: 1, "not-built": 1, failed: 1 });
    expect(report.score.questions.found).toBe(1);
  });

  it("records a page reply that does not parse as an unreadable page", async () => {
    const { run, summary } = harness([step(PLAN), step({ operations: "none" }), step(PAGE_2)]);
    await run();
    expect(summary().failedPages.map(({ failure }) => failure)).toEqual([{ kind: "unreadable" }]);
  });

  it("records a time-out as a failed page, and a second run calls only that page again, after the other pages", async () => {
    const first = harness([step(PLAN), { error: platformError(504) }, step(PAGE_2)]);
    await first.run();
    const report = first.summary();
    expect(report.complete).toBe(false);
    expect(report.failedPages.map(({ id, failure }) => [id, failure])).toEqual([["page-1", { kind: "call-failed", error: "unavailable" }]]);
    expect(report.calls.map(({ id, error }) => [id, error])).toEqual([["plan", null], ["page-1", "unavailable"], ["page-2", null]]);

    const second = harness([step(PAGE_1)], first.files);
    await second.run();
    expect(second.ai.calls).toHaveLength(1);
    // The page sees the set so far, with the names of page 2, as "Run again" of the build does.
    expect((messagesOf(second.ai, 0) as { content: string }[])[1]!.content).toContain('"StartDate"');
    const resumed = second.summary();
    expect(resumed.complete).toBe(true);
    expect(resumed.failedPages).toEqual([]);
    expect(resumed.score.questions.found).toBe(3);
    // The time of each call stays, also of the call that failed.
    expect(resumed.calls.map(({ id }) => id)).toEqual(["plan", "page-1", "page-2", "page-1"]);
  });

  it("resumes a run that stopped, and calls no page again that has a result", async () => {
    const first = harness([step(PLAN), step(PAGE_1), { error: platformError(503) }]);
    await expect(first.run("--max-setup-errors", "1")).rejects.toThrow("run again to resume");
    expect(first.lines()).toHaveLength(3);
    const second = harness([step(PAGE_2)], first.files);
    await second.run();
    expect(second.ai.calls).toHaveLength(1);
    expect(second.summary().score.questions.found).toBe(3);
  });

  it("writes an incomplete report with the reason when platform errors stop the run", async () => {
    const timeOut: FakeAiStep = { error: platformError(504) };
    const plan = {
      pages: [PROPOSER, POLICY, REFERRAL].map((sectionId, index) => ({ title: `Page ${index}`, sectionIds: [sectionId] })),
      notUsed: PLAN.notUsed,
    };
    const { run, summary, progress } = harness([step(plan), timeOut, timeOut, timeOut]);
    await expect(run()).rejects.toThrow("The run stops after 3 errors in a row of kind unavailable.");
    const report = summary();
    expect(report.complete).toBe(false);
    expect(report.stopped).toContain("The run stops after 3 errors in a row of kind unavailable.");
    expect(report.failedPages.map(({ id }) => id)).toEqual(["page-1", "page-2", "page-3"]);
    expect(report.calls).toHaveLength(4);
    expect(progress.at(-1)).toBe("e4: wrote an incomplete /out/e4-summary.json");
  });

  it("gives no reason for a stop in the report of a run that reached its end", async () => {
    const { run, summary } = harness([step(PLAN), step(PAGE_1), step(PAGE_2)]);
    await run();
    expect(summary().stopped).toBeNull();
  });

  it("does not replace the report when the file holds lines of other inputs", async () => {
    const files = new Map([["/out/e4.jsonl", `${JSON.stringify({ caseId: "plan", promptHash: "other" })}\n`], ["/out/e4-summary.json", "kept"]]);
    await expect(harness([], files).run()).rejects.toThrow("another prompt hash");
    expect(files.get("/out/e4-summary.json")).toBe("kept");
  });

  it.each([
    ["is too long", "A".repeat(201)],
    ["has a line end in it", "Client\nDetails"],
  ])("records one failed page when the title of the page %s, and builds the other pages", async (_name, title) => {
    const plan = { ...PLAN, pages: [{ ...PLAN.pages[0]!, title }, PLAN.pages[1]!] };
    const first = harness([step(plan), step(PAGE_2)]);
    await first.run();
    expect(first.ai.calls).toHaveLength(2);
    const report = first.summary();
    expect(report.complete).toBe(true);
    expect(report.failedPages).toEqual([{ id: "page-1", title, sectionIds: [PROPOSER], failure: { kind: "call-failed", error: "bad_request" } }]);
    expect(report.calls[1]).toMatchObject({ id: "page-1", refusal: "pageTitle must be text of no more than 200 characters.", durationMs: null });
    expect(report.score.questions.found).toBe(1);
    // The same body gets the same refusal, so a second run makes no call.
    const second = harness([], first.files);
    await second.run();
    expect(second.lines()).toHaveLength(3);
  });

  it("makes no page call when the plan leaves out a section, and reports the problem", async () => {
    const plan = { ...PLAN, notUsed: PLAN.notUsed.slice(1) };
    const { ai, run, summary, progress } = harness([step(plan)]);
    await run();
    expect(ai.calls).toHaveLength(1);
    const report = summary();
    expect(report.complete).toBe(false);
    expect(report.plan).toMatchObject({ state: "failed", problems: [{ kind: "missing", sectionId: "section-1" }], pages: [] });
    expect(report.sections.byState).toEqual({ built: 0, "not-built": 0, failed: 0, "not-used": 0, "not-run": 41 });
    expect(report.score.questions.found).toBe(0);
    expect(progress.some((text) => text.includes("no usable plan"))).toBe(true);
  });

  it("gives no plan when the plan call fails, and a second run makes the call again", async () => {
    const first = harness([{ error: platformError(504) }]);
    await first.run();
    expect(first.summary().plan).toMatchObject({ state: "failed", error: "unavailable" });
    const second = harness([step(PLAN), step(PAGE_1), step(PAGE_2)], first.files);
    await second.run();
    expect(second.summary().complete).toBe(true);
  });

  it("stops when the file holds lines of other inputs", async () => {
    const first = harness([step(PLAN), step(PAGE_1), step(PAGE_2)]);
    await first.run();
    expect(new Set(first.lines().map((line) => line.promptHash))).toEqual(new Set([await e4InputHash(input)]));
    const changed = (first.files.get("/out/e4.jsonl") ?? "").replaceAll(await e4InputHash(input), "other");
    await expect(harness([], new Map([["/out/e4.jsonl", changed]])).run()).rejects.toThrow("another prompt hash");
  });

  it("refuses to start while another test run is active, before any call and any file", async () => {
    const { ai, files, run } = harness([step(PLAN)], new Map(), "  4242 node /repo/node_modules/vitest/vitest.mjs run\n");
    await expect(run()).rejects.toThrow("Another test run is active: vitest (process 4242).");
    expect(ai.calls).toHaveLength(0);
    expect(files.size).toBe(0);
  });
});

describe("parseRunArgs --set e4", () => {
  it("runs the method of the act route only", () => {
    expect(parseRunArgs(["--set", "e4"]).configurations.map((item) => item.key)).toEqual(["response_format:strict-on"]);
    expect(() => parseRunArgs(["--set", "e4", "--methods", "json"])).toThrow("--set e4 takes response_format:strict-on only.");
    expect(() => parseRunArgs(["--set", "e4", "--effort", "low"])).toThrow();
  });
});

describe("eval worker, POST /e4", () => {
  const env = (steps: FakeAiStep[]) => ({ AI: new FakeAi(steps), AI_MODEL: MODEL });
  const post = (body: unknown, method = "POST") =>
    new Request(`${BASE}/e4`, { method, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
  const plan = { caseId: "plan", method: "response_format", strict: true, sections: [{ id: "section-1", title: "Start" }], pageTitles: [] };
  const page = { caseId: "page-1", method: "response_format", strict: true, pageTitle: "A", sections: [{ id: "section-1", title: "Start", text: "x" }], index: { pages: [], formNames: [] } };

  it("returns the record of the call with the fixed prompt hash", async () => {
    const response = await worker.fetch(post(plan), env([step(PLAN)]));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ caseId: "plan", method: "response_format", strict: true, model: MODEL, promptHash: await e4PromptHash(), promptTokens: 1000, completionTokens: 50, value: PLAN });
  });

  it.each([[429, 429, "rate-limited"], [504, 502, "unavailable"]] as const)("answers a platform %i with %i and the error kind", async (platform, status, error) => {
    const response = await worker.fetch(post(page), env([{ error: platformError(platform) }]));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ caseId: "page-1", error });
  });

  it.each<[string, unknown]>([
    ["a body that is not JSON", "{"],
    ["another case id", { ...plan, caseId: "e1-add-01" }],
    ["page-0", { ...page, caseId: "page-0" }],
    ["another method", { ...plan, method: "json" }],
    ["strict off", { ...plan, strict: false }],
    ["an effort", { ...plan, effort: "low" }],
    ["the text of a section in the plan call", { ...plan, sections: page.sections }],
    ["a page call with no index", { ...page, index: undefined }],
  ])("refuses %s with 400 and makes no call", async (_name, body) => {
    const own = env([]);
    expect((await worker.fetch(post(body), own)).status).toBe(400);
    expect(own.AI.calls).toHaveLength(0);
  });

  it("answers 405 for a method other than POST", async () => {
    expect((await worker.fetch(post(null, "GET"), env([]))).status).toBe(405);
  });
});
