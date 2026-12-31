import { describe, expect, it, vi } from "vitest";
import { planSchema, type SpecPlan } from "../../src/domain/build/spec-plan";
import { sectionReplySchema, specNameIndex, type BuildChange } from "../../src/domain/build/spec-build";
import { correctionReplySchema } from "../../src/domain/build/spec-correct";
import { correctionInputOf } from "../../src/domain/build/spec-correct-loop";
import { buildCorrectMessages } from "../../src/worker/prompts/build-correct";
import { buildPageMessages } from "../../src/worker/prompts/build-page";
import { buildPlanMessages } from "../../src/worker/prompts/build-plan";
import { buildSuggestMessages } from "../../src/worker/prompts/build-suggest";
import { suggestInput } from "../../src/domain/build/spec-suggest";
import { CALLS_IN_FLIGHT } from "../../src/domain/build/spec-schedule";
import { specParts } from "../../src/domain/build/spec-suggest-parts";
import { specSections } from "../../src/domain/build/spec-sections";
import { correction, rows, version } from "../../test/spec-kennel";
import { FakeAi, choicesReply, fakeStream, firstPart, platformError, sse, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { ACT_SILENCE_LIMIT_MS, ACT_STREAM_TYPE, ACT_WORKING_LINE } from "../../src/domain/act-stream";
import { MODEL_SILENCE_LIMIT_MS } from "../../src/worker/model";
import { e4BuildWorkerHash, e4InputHash, e4SuggestWorkerHash, PRODUCT_EFFORTS } from "../prompt";
import { isDone, parseRunArgs, readLines, runCommand, type CommandIo, type E1Line } from "../runner";
import worker from "../worker";
import { buildOf, correctionsOf, loadE4, nextCorrection, sectionBody, type E4Summary } from "./build";
import { PASS_MARKS } from "./pass-marks";
import { KEY_APPROVAL } from "./answer-key";
import { savedScoreText, scoreSavedRun } from "./saved";
import { SUGGESTED } from "./suggested-reply";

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

function addQuestion(page: string, formName: string, controlType: string, text: string): BuildChange {
  return { op: "add-question", page, question: { formName, controlType, text, required: true, options: [], ...FLAGS } };
}

// The case id and the reply of each section call, in the order of the plan.
const PROPOSER_CALL = "page-1~section-7";
const POLICY_CALL = "page-2~section-8";
const REFERRAL_CALL = "page-2~section-25";
const PROPOSER_REPLY = {
  operations: [addQuestion("Page1", "ProposerName", "Client.CompanyName", "Proposer name"), addQuestion("Page1", "ContactEmail", "Text", "Contact email")],
  notBuilt: null,
};
const POLICY_REPLY = {
  operations: [
    { op: "add-page", page: { questionPageId: "PagePolicy", pageTitle: "Policy Details", stubTitle: "Policy", ...FLAGS } },
    addQuestion("PagePolicy", "StartDate", "InceptionDate", "Required policy start date"),
  ],
  notBuilt: null,
};
const REFERRAL_REPLY = { operations: [], notBuilt: "The section holds rules." };

function step(value: unknown): FakeAiStep {
  return { reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) };
}

// The steps are for the plan and the sections. fixes are for the correction calls. With no fix left, a correction call gets
// a reply that changes nothing, and with an empty round the correction ends.
// suggestSteps are for the suggestion call. With none, it gets a reply with no suggestion.
// suggestStep gives the reply for one suggestion call by its case id, or undefined for a reply with no suggestion. These calls run at the same time,
// and each one waits for its hash first. So their order at the model can change, and it has no meaning: the report joins the replies by part.
function harness(steps: FakeAiStep[], files: Map<string, string> = new Map(), processes = "", fixSteps: FakeAiStep[] = [], suggestStep: (caseId: string) => FakeAiStep | undefined = () => undefined) {
  const ai = new FakeAi(steps);
  const fixes = new FakeAi(fixSteps);
  let left = fixSteps.length;
  const suggests: { caseId: string; messages: unknown }[] = [];
  const bindingOf = (caseId: string) => ({
    run: (model: string, inputs: Record<string, unknown>) => {
      const { name } = (inputs.response_format as { json_schema: { name: string } }).json_schema;
      if (name === "build_suggest") {
        suggests.push({ caseId, messages: structuredClone(inputs.messages) });
        return new FakeAi([suggestStep(caseId) ?? { reply: withUsage(choicesReply(JSON.stringify({ suggestions: [], notes: [] })), 500, 20) }]).run(model, inputs);
      }
      // The plan of these tests has the referral rules on a page, so their text gets a call for its questions (Task 35).
      if (name === "build_checklist") return Promise.resolve(withUsage(choicesReply(JSON.stringify({ questions: [] })), 500, 20));
      if (name !== "build_correct") return ai.run(model, inputs);
      return left-- > 0 ? fixes.run(model, inputs) : Promise.resolve(withUsage(choicesReply(JSON.stringify(correction({}))), 500, 20));
    },
  });
  let clock = 0;
  const progress: string[] = [];
  const io: CommandIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: bindingOf((JSON.parse(String(init.body)) as { caseId: string }).caseId), AI_MODEL: MODEL }),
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
  const all = (): E1Line[] => readLines(files.get(`${OUT}/e4.jsonl`) ?? "");
  // The lines of the plan and the sections.
  const lines = (): E1Line[] => all().filter(({ caseId }) => !/^(fix-|list~)/.test(caseId));
  const summary = () => JSON.parse(files.get(`${OUT}/e4-summary.json`) ?? "null") as E4Summary;
  return { ai, fixes, suggests, io, files, progress, run, all, lines, summary };
}

function messagesOf(ai: FakeAi, call: number): unknown {
  return ai.calls[call]?.inputs.messages;
}

function sectionOf(sectionId: string) {
  const { title, text } = input.sections.find((section) => section.id === sectionId)!;
  return { title, text };
}

const ALL = () => [step(PLAN), step(PROPOSER_REPLY), step(POLICY_REPLY), step(REFERRAL_REPLY)];

describe("loadE4", () => {
  it("splits the specification into 41 sections and gives the base set", () => {
    expect(input.sections).toHaveLength(41);
    expect(input.sections.find((section) => section.id === PROPOSER)?.title).toBe("5.1 Proposer and Broker Details");
    expect(input.base.questionPages.map((page) => page.pageTitle)).toEqual(["Client Details", "General Questions", "Cover Details", "Additional Notes", "Endorsements"]);
  });
});

describe("runCommand, the eval:e4 command offline", { timeout: 30_000 }, () => {
  it("sends the plan call, then one call for each section of each page in plan order, with the requests of the act route", async () => {
    const { ai, run, lines } = harness(ALL());
    expect(await run()).toEqual({ resultsFile: "/out/e4.jsonl", summaryFile: "/out/e4-summary.json" });
    expect(ai.calls).toHaveLength(4);
    expect(lines().map((line) => line.caseId)).toEqual(["plan", PROPOSER_CALL, POLICY_CALL, REFERRAL_CALL]);

    // The titles of Core's own pages, Cover Details and Endorsements, are not in the request.
    const titles = ["Client Details", "General Questions", "Additional Notes"];
    expect(messagesOf(ai, 0)).toEqual(buildPlanMessages({ sections: input.sections.map(({ id, title }) => ({ id, title })), pageTitles: titles }));
    expect(messagesOf(ai, 1)).toEqual(buildPageMessages({ pageTitle: "Client Details", pageId: "Page1", section: sectionOf(PROPOSER), index: specNameIndex(input.base) }));
    // The second section sees the names that the first one built, and that its own page does not exist.
    const user = (call: number) => (messagesOf(ai, call) as { content: string }[])[1]!.content;
    expect(user(2)).toContain('"questions":["ProposerName","ContactEmail"]');
    expect(user(2)).toContain(JSON.stringify({ title: "Policy Details", id: null }));
    // The third section is on the page that the second one made.
    expect(user(3)).toContain(JSON.stringify({ title: "Policy Details", id: "PagePolicy" }));
    expect(user(3)).toContain('"questions":["StartDate"]');
    expect(user(3)).not.toContain(sectionOf(POLICY).title);

    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "build_plan", schema: planSchema(ids), strict: true } });
    for (const [call, pageId] of [[2, null], [3, "PagePolicy"]] as const) {
      expect(ai.calls[call]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "build_page", schema: sectionReplySchema(pageId), strict: true } });
    }
    for (const { inputs } of ai.calls) {
      for (const key of ["max_tokens", "max_completion_tokens"]) expect(inputs).not.toHaveProperty(key);
    }
    for (const { inputs } of ai.calls.slice(0, 4)) expect(inputs).not.toHaveProperty("reasoning_effort");
  });

  it("reports the score, the state of each section, and the time of each call", async () => {
    const { run, summary } = harness(ALL());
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
    expect(report.failedSections).toEqual([]);
    const calls = report.calls.filter(({ id }) => !/^(fix-|list~)/.test(id));
    expect(calls.map(({ id, error }) => [id, error])).toEqual([["plan", null], [PROPOSER_CALL, null], [POLICY_CALL, null], [REFERRAL_CALL, null]]);
    for (const call of calls) expect(call).toMatchObject({ durationMs: expect.any(Number), attempts: 1, promptTokens: 1000, completionTokens: 50 });
    expect(report.score.questions).toMatchObject({ of: 76, found: 3, byFormName: 3, sameType: 2 });
    expect(report.score.riskGroups).toMatchObject({ of: 8, found: 1 });
    expect(report.score.triggers).toEqual({ of: 20, built: 0 });
    expect(report.score.textOnAnyPage).toMatchObject({ of: 76, found: 3 });
  });

  it("reports the score against the answer key, and gives the same score for the saved file with no call", async () => {
    const { ai, files, run, summary } = harness(ALL());
    await run();
    const { keyScore } = summary();
    expect(keyScore.approved).toEqual(KEY_APPROVAL);
    expect(keyScore.matches.map(({ ref }) => ref)).toEqual(["Q1", "Q6", "Q10"]);
    expect(keyScore.built).toEqual({ of: 63, passed: 3 });
    // The plan leaves out each other section with a reason, but the two sections that it builds give none.
    expect(keyScore.missingWithReason).toHaveLength(48);
    expect(keyScore.type).toMatchObject({ of: 63, passed: 2 });
    expect(keyScore.missingWithoutReason.map(({ ref }) => ref)).toEqual(["Q2", "Q3", "Q4", "Q5", "Q7", "Q8", "Q9", "Q11", "Q12", "Q13", "Q14", "Q15"]);

    const saved = await scoreSavedRun(files.get("/out/e4.jsonl")!);
    expect(ai.calls).toHaveLength(4);
    expect(JSON.parse(JSON.stringify(saved))).toEqual({ sameInputs: true, efforts: { list: "high" }, complete: true, failedSections: [], durationMs: expect.any(Number), keyScore, passMarks: expect.any(Array), firstKeyScore: summary().firstKeyScore, correction: summary().correction });
    expect(saved.passMarks.map(({ id }) => id)).toEqual(PASS_MARKS.map(({ id }) => id));
    expect(savedScoreText(saved)).toContain("\n  - PASS. Failed sections: 0. The mark is 0.\n  - FAIL. Missing questions with no reason: 12. The mark is 0. Q2, Q3, Q4,");
    expect(savedScoreText(saved)).toContain("Built: 3 of 63 (first replies: 3)\nTo check: 0\nMissing, and the build says why: 48\n");
    await expect(scoreSavedRun("")).rejects.toThrow("The file has no line of a run.");
  });

  it("keeps the other sections of a page when a section fails, and says why it failed", async () => {
    const { run, summary } = harness([step(PLAN), step(PROPOSER_REPLY), step({ operations: [], notBuilt: null }), step(POLICY_REPLY)]);
    await run();
    const report = summary();
    expect(report.complete).toBe(true);
    expect(report.failedSections).toEqual([{ id: POLICY_CALL, page: "Policy Details", sectionId: POLICY, failure: { kind: "empty-reply" } }]);
    // The next section of the page could still make the page.
    expect(report.sections.byState).toMatchObject({ built: 2, "not-built": 0, failed: 1 });
    expect(report.score.questions.found).toBe(3);
  });

  it("records a reply that does not parse as an unreadable section", async () => {
    const { run, summary } = harness([step(PLAN), step({ operations: "none" }), step(POLICY_REPLY), step(REFERRAL_REPLY)]);
    await run();
    expect(summary().failedSections.map(({ failure }) => failure)).toEqual([{ kind: "unreadable" }]);
  });

  it("reports the part that a built section does not build", async () => {
    const { run, summary } = harness([step(PLAN), step({ ...PROPOSER_REPLY, notBuilt: "A trigger." }), step(POLICY_REPLY), step(REFERRAL_REPLY)]);
    await run();
    expect(summary().sections.items.find((item) => item.sectionId === PROPOSER)).toMatchObject({ state: "built", reason: "A trigger." });
  });

  describe("with a call that gives no sign", () => {
    // Only the timers of the model are fake. The clock of the runner is a double.
    const quiet = () => ({ reply: fakeStream([sse(firstPart())], "wait").stream });
    const steps = (...policy: FakeAiStep[]) => [step(PLAN), step(PROPOSER_REPLY), ...policy, step(REFERRAL_REPLY)];
    const silentRun = async (...policy: FakeAiStep[]) => {
      const pause = setTimeout;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
      try {
        const test = harness(steps(...policy));
        let isRunning = true;
        const done = test.run().finally(() => (isRunning = false));
        // A good call ends in the pause. Only a call with no sign still has its timer after it.
        while (isRunning) {
          await new Promise((resolve) => pause(resolve, 50));
          if (vi.getTimerCount() > 0) await vi.advanceTimersByTimeAsync(MODEL_SILENCE_LIMIT_MS);
        }
        await done;
        return test;
      } finally {
        vi.useRealTimers();
      }
    };

    it("makes the call one more time, as the browser does, and records the times of both tries", async () => {
      const { lines, summary, progress } = await silentRun(quiet(), step(POLICY_REPLY));
      const line = lines().find(({ caseId }) => caseId === POLICY_CALL)!;
      expect(line).toMatchObject({ attempts: 2, attemptDurationsMs: [MODEL_SILENCE_LIMIT_MS, expect.any(Number)], firstChunkMs: 0, longestGapMs: 0, silentTries: [{ firstChunkMs: 0, longestGapMs: MODEL_SILENCE_LIMIT_MS }] });
      expect(line).not.toHaveProperty("silent");
      expect(summary().complete).toBe(true);
      expect(summary().calls.find(({ id }) => id === POLICY_CALL)).toMatchObject({ firstChunkMs: 0, longestGapMs: 0 });
      expect(progress.join()).toContain("no sign");
    });

    it("fails the section after the second try, and makes no third one", async () => {
      const { ai, lines, summary } = await silentRun(quiet(), quiet());
      expect(ai.calls).toHaveLength(5);
      expect(lines().find(({ caseId }) => caseId === POLICY_CALL)).toMatchObject({ error: "unavailable", silent: true, attempts: 2, longestGapMs: MODEL_SILENCE_LIMIT_MS });
      expect(summary().failedSections.map(({ id }) => id)).toEqual([POLICY_CALL]);
    });

    // With a first line, the headers and that line come, and then nothing.
    const hanging = (firstLine: string | null) =>
      firstLine === null
        ? new Promise<Response>(() => undefined)
        : Promise.resolve(new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode(firstLine)) }), { headers: { "Content-Type": ACT_STREAM_TYPE } }));

    // The connection to the eval Worker is dead. hangs has the numbers of the section calls that hang.
    const deadRun = async (hangs: readonly number[], firstLine: string | null, ...policy: FakeAiStep[]) => {
      const pause = setTimeout;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
      try {
        const test = harness(steps(...policy));
        const { fetch } = test.io;
        let calls = 0;
        test.io.fetch = (url, init) => (String(init.body).includes(`"${POLICY_CALL}"`) && hangs.includes((calls += 1)) ? hanging(firstLine) : fetch(url, init));
        let isRunning = true;
        const done = test.run().finally(() => (isRunning = false));
        while (isRunning) {
          await new Promise((resolve) => pause(resolve, 50));
          if (vi.getTimerCount() > 0) await vi.advanceTimersByTimeAsync(ACT_SILENCE_LIMIT_MS + 5_000);
        }
        await done;
        return { ...test, calls: () => calls };
      } finally {
        vi.useRealTimers();
      }
    };

    it.each([["nothing", null], ["its first line and then nothing", ACT_WORKING_LINE]])("makes a call one more time when the eval Worker gives %s, and records it apart from a silent model", async (_name, firstLine) => {
      const { lines, summary, progress } = await deadRun([1], firstLine, step(POLICY_REPLY));
      const line = lines().find(({ caseId }) => caseId === POLICY_CALL)!;
      expect(line).toMatchObject({ attempts: 2, noAnswerTries: [expect.any(Number)], attemptDurationsMs: [expect.any(Number), expect.any(Number)] });
      expect(line.noAnswerTries![0]).toBeGreaterThanOrEqual(ACT_SILENCE_LIMIT_MS);
      expect(line.attemptDurationsMs[0]).toBe(line.noAnswerTries![0]);
      expect(line).not.toHaveProperty("silentTries");
      expect(summary().calls.find(({ id }) => id === POLICY_CALL)).toMatchObject({ noAnswerTries: line.noAnswerTries });
      expect(summary().complete).toBe(true);
      expect(progress.join()).toContain("the eval Worker gave no answer");
    });

    it("fails the section after the second try with no answer, and the run goes on", async () => {
      const { calls, lines, summary } = await deadRun([1, 2], ACT_WORKING_LINE);
      expect(calls()).toBe(2);
      const line = lines().find(({ caseId }) => caseId === POLICY_CALL)!;
      expect(line).toMatchObject({ error: "unavailable", attempts: 2, noAnswerTries: [expect.any(Number), expect.any(Number)] });
      expect(line).not.toHaveProperty("silent");
      expect(summary().failedSections.map(({ id }) => id)).toEqual([POLICY_CALL]);
      expect(lines().map(({ caseId }) => caseId)).toContain(REFERRAL_CALL);
    });

    it("makes one second try in total, also when the two causes come together", async () => {
      const { calls, lines } = await deadRun([1], null, quiet());
      expect(calls()).toBe(2);
      expect(lines().find(({ caseId }) => caseId === POLICY_CALL)).toMatchObject({ error: "unavailable", silent: true, attempts: 2, noAnswerTries: [expect.any(Number)] });
    });

    it("records the times of a call that fails", async () => {
      const { lines } = await silentRun({ error: platformError(504) });
      expect(lines().find(({ caseId }) => caseId === POLICY_CALL)).toMatchObject({ error: "unavailable", attempts: 1, firstChunkMs: null, longestGapMs: null });
    });
  });

  it("records a time-out as a failed section, and a second run calls only that section again, after the others", async () => {
    const first = harness([step(PLAN), step(PROPOSER_REPLY), { error: platformError(504) }, step(REFERRAL_REPLY)]);
    await first.run();
    const report = first.summary();
    expect(report.complete).toBe(false);
    expect(report.failedSections.map(({ id, failure }) => [id, failure])).toEqual([[POLICY_CALL, { kind: "call-failed", error: "unavailable" }]]);

    const second = harness([step(POLICY_REPLY)], first.files);
    await second.run();
    expect(second.ai.calls).toHaveLength(1);
    // The section sees the set so far, as "Run again" of the build does.
    expect((messagesOf(second.ai, 0) as { content: string }[])[1]!.content).toContain('"ContactEmail"');
    const resumed = second.summary();
    expect(resumed.complete).toBe(true);
    expect(resumed.failedSections).toEqual([]);
    expect(resumed.score.questions.found).toBe(3);
    // The time of each call stays, also of the call that failed.
    expect(resumed.calls.map(({ id }) => id).filter((id) => !/^(fix-|list~)/.test(id))).toEqual(["plan", PROPOSER_CALL, POLICY_CALL, REFERRAL_CALL, POLICY_CALL]);
  });

  it("reads the build in the order of the lines, because a section that ran again saw the later sections", async () => {
    const first = harness([step(PLAN), step(PROPOSER_REPLY), { error: platformError(504) }, step(POLICY_REPLY)]);
    await first.run();
    // The later section made the page, so the section that runs again only adds a question to it.
    const again = { operations: [addQuestion("PagePolicy", "PolicyTerm", "Text", "Policy term")], notBuilt: null };
    const second = harness([step(again)], first.files);
    await second.run();
    expect(second.summary().failedSections).toEqual([]);
    expect(second.summary().sections.byState).toMatchObject({ built: 3, failed: 0 });
    const page = buildOf(PLAN, second.lines(), input).set.questionPages.find((item) => item.questionPageId === "PagePolicy");
    expect(page?.questions.map((question) => question.formName)).toEqual(["PolicyTerm", "StartDate"]);
  });

  it("resumes a run that stopped, and calls no section again that has a result", async () => {
    const first = harness([step(PLAN), step(PROPOSER_REPLY), { error: platformError(503) }]);
    await expect(first.run("--max-setup-errors", "1")).rejects.toThrow("run again to resume");
    expect(first.lines()).toHaveLength(3);
    const second = harness([step(POLICY_REPLY), step(REFERRAL_REPLY)], first.files);
    await second.run();
    expect(second.ai.calls).toHaveLength(2);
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
    expect(report.failedSections.map(({ id }) => id)).toEqual([PROPOSER_CALL, POLICY_CALL, "page-3~section-25"]);
    expect(report.calls.filter(({ id }) => !id.startsWith("list~"))).toHaveLength(4);
    expect(progress.at(-1)).toBe("e4: wrote an incomplete /out/e4-summary.json");
  });

  it("gives no reason for a stop in the report of a run that reached its end", async () => {
    const { run, summary } = harness(ALL());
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
  ])("fails each section of a page when the title of the page %s, and builds the other pages", async (_name, title) => {
    const plan = { ...PLAN, pages: [{ ...PLAN.pages[0]!, title }, PLAN.pages[1]!] };
    const first = harness([step(plan), step(POLICY_REPLY), step(REFERRAL_REPLY)]);
    await first.run();
    expect(first.ai.calls).toHaveLength(3);
    const report = first.summary();
    expect(report.complete).toBe(true);
    expect(report.failedSections).toEqual([{ id: PROPOSER_CALL, page: title, sectionId: PROPOSER, failure: { kind: "call-failed", error: "bad_request" } }]);
    expect(report.calls[1]).toMatchObject({ id: PROPOSER_CALL, refusal: "pageTitle must be text of no more than 200 characters.", durationMs: null });
    expect(report.score.questions.found).toBe(1);
    // The same body gets the same refusal, so a second run makes no call.
    const second = harness([], first.files);
    await second.run();
    expect(second.lines()).toHaveLength(4);
  });

  it("makes no section call when the plan leaves out a section, and reports the problem", async () => {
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
    const second = harness(ALL(), first.files);
    await second.run();
    expect(second.summary().complete).toBe(true);
  });

  it("stops when the file holds lines of other inputs", async () => {
    const first = harness(ALL());
    await first.run();
    expect(new Set(first.lines().map((line) => line.promptHash))).toEqual(new Set([await e4InputHash(input, PRODUCT_EFFORTS)]));
    const changed = (first.files.get("/out/e4.jsonl") ?? "").replaceAll(await e4InputHash(input, PRODUCT_EFFORTS), "other");
    await expect(harness([], new Map([["/out/e4.jsonl", changed]])).run()).rejects.toThrow("another prompt hash");
  });

  it("does not read a results folder of one call for each page as a new run", async () => {
    const line = { caseId: "page-1", configuration: "response_format:strict-on", promptHash: "9c5bf21424565b99d64f664e22c7171b6c91c0cb3fa6c92e57f2424d43f4336e", value: { operations: [], notBuilt: [] } };
    const old = harness([], new Map([["/out/e4.jsonl", `${JSON.stringify({ ...line, caseId: "plan", value: PLAN })}\n${JSON.stringify(line)}\n`]]));
    await expect(old.run()).rejects.toThrow("another prompt hash");
    expect(old.ai.calls).toHaveLength(0);
    expect(old.files.has("/out/e4-summary.json")).toBe(false);
  });

  it("refuses to start while another test run is active, before any call and any file", async () => {
    const { ai, files, run } = harness([step(PLAN)], new Map(), "  4242 node /repo/node_modules/vitest/vitest.mjs run\n");
    await expect(run()).rejects.toThrow("Another test run is active: vitest (process 4242).");
    expect(ai.calls).toHaveLength(0);
    expect(files.size).toBe(0);
  });
});

// Each run scores two builds, and the score of one build takes about a second.
describe("the correction of the faults", { timeout: 30_000 }, () => {
  // Section 5.1 has the wrong type for one question, and it leaves out others.
  const EMAIL = "Contact email";
  const wrong = { ...PROPOSER_REPLY, operations: [PROPOSER_REPLY.operations[0]!, addQuestion("Page1", "ContactEmail", "Number", EMAIL)] };
  const STEPS = () => [step(PLAN), step(wrong), step(POLICY_REPLY), step(REFERRAL_REPLY)];
  const FIX = correction({ questions: [version("ContactEmail", EMAIL, "Client.Email")], reasons: [{ fault: "missing:section-7/item:2", reason: "The proposer type is on the case." }] });

  it("sends the faults of each section with the request of the product, and never the answer key", async () => {
    const { fixes, run, all } = harness(STEPS(), new Map(), "", [step(FIX)]);
    await run();
    const ids = all().map(({ caseId }) => caseId).filter((id) => id.startsWith("fix-"));
    expect(ids.slice(0, 3)).toEqual(["fix-1~round-1~section-7", "fix-2~round-1~section-8", "fix-3~round-2~section-7"]);
    const start = correctionsOf(PLAN, all().filter(({ caseId }) => !caseId.startsWith("fix-")), input);
    const sent = correctionInputOf(start, input.sections)!;
    expect(fixes.calls[0]!.inputs.messages).toEqual(buildCorrectMessages(sent));
    expect(fixes.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "build_correct", schema: correctionReplySchema("Page1"), strict: true } });
    expect(sent.faults.map(({ id }) => id)).toContain("type:section-7/item:6");
    expect(JSON.stringify(sent)).not.toMatch(/KEY_APPROVAL|RULINGS|"accepted"/);
  });

  it("reports the score of the first replies, the final score, and the calls of the correction", async () => {
    const { files, run, summary } = harness(STEPS(), new Map(), "", [step(FIX)]);
    await run();
    const { firstKeyScore, keyScore, correction: report, complete, calls } = summary();
    expect(complete).toBe(true);
    expect(firstKeyScore.type.passed).toBe(2);
    expect(keyScore.type.passed).toBe(3);
    expect(report).toMatchObject({ state: "ended", rounds: 2, calls: calls.length - 5, promptTokens: 1000 + 500 * (calls.length - 6), completionTokens: 50 + 20 * (calls.length - 6), corrected: [expect.stringContaining(EMAIL)] });
    expect(report.open.find(({ id }) => id === "missing:section-7/item:2")).toMatchObject({ reason: "The proposer type is on the case." });
    // The reason of the model counts as a reason for the missing question.
    expect(keyScore.missingWithReason.length).toBe(firstKeyScore.missingWithReason.length + 1);
    const text = savedScoreText(await scoreSavedRun(files.get("/out/e4.jsonl")!));
    expect(text).toMatch(/Correction: \d+ calls in 2 rounds/);
    expect(text).toContain("Built: 3 of 63 (first replies: 3)");
    expect(text).toMatch(/Type: 3 of 63 \(first replies: 2\)/);
  });

  it("uses a saved reply again when a section before it now has a fault, and gives the new call its own id", async () => {
    const { run, all } = harness(STEPS(), new Map(), "", [step(FIX)]);
    await run();
    // The line of section 8 is then the first correction line, but the next call is for section 7.
    const saved = all().filter(({ caseId }) => !caseId.startsWith("fix-") || caseId === "fix-2~round-1~section-8");
    const next = nextCorrection(PLAN, saved, input, isDone)!;
    expect(next.id).toBe("fix-3~round-1~section-7");
    const more = [...saved, { ...all().find(({ caseId }) => caseId === "fix-1~round-1~section-7")!, caseId: next.id }];
    expect(correctionsOf(PLAN, more, input).calls.map(({ round, sectionId }) => [round, sectionId])).toEqual([[1, "section-7"], [1, "section-8"]]);
    expect(nextCorrection(PLAN, more, input, isDone)!.id).toBe("fix-4~round-2~section-7");
  });

  it("sends a list with no options, with the words of the specification", async () => {
    const term = { ...POLICY_REPLY, operations: [...POLICY_REPLY.operations, addQuestion("PagePolicy", "PolicyTerm", "DropDown", "Policy term")] };
    const { run, all } = harness([step(PLAN), step(PROPOSER_REPLY), step(term), step(REFERRAL_REPLY)], new Map());
    await run();
    expect(all().map(({ caseId }) => caseId)).toContain("fix-2~round-1~section-8");
    const sent = correctionInputOf(correctionsOf(PLAN, all().filter(({ caseId }) => !/^fix-[^1]/.test(caseId)), input), input.sections)!;
    expect(sent.faults).toContainEqual({ id: "no-options:PolicyTerm", question: "PolicyTerm", text: expect.stringContaining("12 months as standard") });
  });

  it("goes on with the next correction call after a stop", async () => {
    const first = harness(STEPS(), new Map(), "", [step(FIX), { error: platformError(504) }]);
    await expect(first.run("--max-setup-errors", "1")).rejects.toThrow("run again to resume");
    expect(first.summary()).toMatchObject({ complete: false, correction: { state: "stopped" } });
    const count = first.all().length;
    const second = harness([], first.files);
    await second.run();
    expect(second.all()[count]!.caseId).toBe("fix-3~round-2~section-7");
    expect(second.summary()).toMatchObject({ complete: true, correction: { state: "ended" } });
  });

  it("stops after 3 failed correction calls in a row, as the product, and a second run goes on", async () => {
    // Three sections have faults. The first call corrects one, so a second round is due.
    const failed: FakeAiStep = { error: platformError(504) };
    const plan = { pages: [...PLAN.pages, { title: "Property", sectionIds: ["section-9"] }], notUsed: PLAN.notUsed.filter(({ sectionId }) => sectionId !== "section-9") };
    const steps = [step(plan), ...STEPS().slice(1), step({ operations: [], notBuilt: "Not now." })];
    const first = harness(steps, new Map(), "", [step(FIX), failed, failed, failed]);
    await expect(first.run()).rejects.toThrow("3 failed correction calls in a row");
    expect(first.fixes.calls).toHaveLength(4);
    expect(first.summary()).toMatchObject({ complete: false, stopped: expect.stringContaining("3 failed correction calls in a row"), correction: { state: "stopped", calls: 4 } });
    const second = harness([], first.files);
    await second.run();
    expect(second.summary()).toMatchObject({ complete: true, correction: { state: "ended" } });
  });

  it("makes no correction call while a section has no result", async () => {
    const { all, run } = harness([step(PLAN), step(wrong), { error: platformError(504) }, step(REFERRAL_REPLY)]);
    await run();
    expect(all().some(({ caseId }) => caseId.startsWith("fix-"))).toBe(false);
  });

  it("scores an old run that has no correction call, and says so", async () => {
    const { files, run } = harness(STEPS());
    await run();
    const old = files.get("/out/e4.jsonl")!.split("\n").filter((line) => !line.includes("fix-")).join("\n");
    const saved = await scoreSavedRun(old);
    expect(saved).toMatchObject({ complete: true, correction: { state: "not-run", calls: 0 } });
    expect(savedScoreText(saved)).toContain("The run has no correction call. The final score has the changes of code only.");
  });
});

describe("the suggestions after the build", { timeout: 60_000 }, () => {
  const FILE = "/out/e4-suggest.jsonl";
  const PARTS = specParts(input.sections);
  const idOf = ({ id }: { id: string }) => `suggest~${id}`;
  const EMPLOYEES = { ...SUGGESTED[1]!, page: "PagePolicy" };
  // The reply for the part that has the rule about the employees.
  const VAN = { ...EMPLOYEES, question: "Does the insured have a van?" };
  const RULE_PART = PARTS.findIndex(({ pieces }) => pieces.some(({ text }) => text.includes(EMPLOYEES.quotes[0]!)));
  const good = () => step({ suggestions: [EMPLOYEES, VAN], notes: [] });
  const empty = () => step({ suggestions: [], notes: [] });
  const steps = (change: (index: number) => FakeAiStep | undefined = () => undefined) => (caseId: string) => {
    const index = PARTS.findIndex((part) => idOf(part) === caseId);
    return change(index) ?? (index === RULE_PART ? good() : empty());
  };
  const suggestLines = (files: Map<string, string>) => readLines(files.get(FILE) ?? "");

  it("makes one call for each part with the request of the product, and reports the six cases", async () => {
    const { suggests, files, run, summary, all } = harness(ALL(), new Map(), "", [], steps());
    await run();
    const { set } = correctionsOf(PLAN, all(), input).build;
    expect(suggests).toHaveLength(PARTS.length);
    expect(new Map(suggests.map(({ caseId, messages }) => [caseId, messages]))).toEqual(new Map(PARTS.map((part) => [idOf(part), buildSuggestMessages(suggestInput(set, input.sections, part))])));
    expect(suggestLines(files).map(({ caseId }) => caseId).sort()).toEqual(PARTS.map(idOf).sort());
    expect(all().some(({ caseId }) => caseId.startsWith("suggest"))).toBe(false);
    const { suggestions, keyScore, complete } = summary();
    expect(complete).toBe(true);
    expect(suggestions).toMatchObject({ state: "ok", score: { found: [{ question: EMPLOYEES.question }], others: [{ text: VAN.question }] } });
    expect(suggestions?.score?.missed).toHaveLength(5);
    expect(suggestions?.parts.map(({ id, state }) => [id, state])).toEqual(PARTS.map(({ id }) => [id, "ok"]));
    // A suggestion is not in the build, so it is not an invented question.
    expect(JSON.stringify([keyScore.invented, keyScore.supported])).not.toContain("insured have");
  });

  it("has at most 3 calls in flight, and measures the time that the person waits", async () => {
    const files = new Map<string, string>();
    let now = 0;
    let most = 0;
    let clock = 0;
    const { run, io } = harness(ALL(), files, "", [], steps());
    io.now = () => clock;
    const send = io.fetch;
    io.fetch = async (url, init) => {
      if (!String(init.body).includes('"caseId":"suggest~')) return send(url, init);
      most = Math.max(most, (now += 1));
      const response = await send(url, init);
      await new Promise((resolve) => setTimeout(resolve, 5));
      clock += 1000;
      now -= 1;
      return response;
    };
    await run();
    expect(most).toBe(CALLS_IN_FLIGHT);
    const saved = await scoreSavedRun(files.get("/out/e4.jsonl")!, files.get(FILE)!);
    expect(saved.suggestions!.durationMs).toBe(PARTS.length * 1000);
    // The report never uses the sum of the calls for the mark.
    const old = await scoreSavedRun(files.get("/out/e4.jsonl")!);
    expect(saved.durationMs).toBe(old.durationMs! + PARTS.length * 1000);
  });

  it("says incomplete when one part fails, counts what arrived, and a second run makes only that call", async () => {
    const lost = (RULE_PART + 1) % PARTS.length;
    const first = harness(ALL(), new Map(), "", [], steps((index) => (index === lost ? { reply: choicesReply("no JSON") } : undefined)));
    await first.run();
    const { suggestions } = first.summary();
    expect(first.summary()).toMatchObject({ complete: true, stopped: null, suggestions: { state: "incomplete", score: { found: [{ question: EMPLOYEES.question }] } } });
    expect(suggestions!.parts[lost]).toMatchObject({ state: "failed", error: "bad-reply" });
    const text = savedScoreText(await scoreSavedRun(first.files.get("/out/e4.jsonl")!, first.files.get(FILE)!));
    expect(text).toContain("The suggestions are incomplete");
    expect(text).toMatch(/TO CHECK\. Minutes/);
    const count = first.all().length;
    const second = harness([], first.files);
    await second.run();
    expect(second.suggests.map(({ caseId }) => caseId)).toEqual([idOf(PARTS[lost]!)]);
    expect(second.all()).toHaveLength(count);
    expect(second.summary()).toMatchObject({ complete: true, suggestions: { state: "ok" } });
  });

  it("makes no automatic new try, as the product", async () => {
    const { suggests, run, summary } = harness(ALL(), new Map(), "", [], steps((index) => (index === 0 ? { error: platformError(504) } : undefined)));
    await run();
    expect(suggests).toHaveLength(PARTS.length);
    expect(summary().suggestions).toMatchObject({ state: "incomplete", error: "unavailable" });
  });

  // With 5 calls at one time, all parts of this specification start before the third failure. The tests of runPool prove the stop.
  it("makes no second call for a part that failed", async () => {
    const { suggests, run, summary } = harness(ALL(), new Map(), "", [], steps(() => ({ error: platformError(504) })));
    await run();
    expect(suggests.length).toBeLessThanOrEqual(PARTS.length);
    expect(summary().suggestions).toMatchObject({ state: "failed", error: "unavailable" });
  });

  it("keeps the report of the build when each part fails, and says so in the score", async () => {
    const first = harness(ALL(), new Map(), "", [], steps(() => ({ reply: choicesReply("no JSON") })));
    await first.run();
    expect(first.summary()).toMatchObject({ complete: true, stopped: null, suggestions: { state: "failed" } });
    const text = savedScoreText(await scoreSavedRun(first.files.get("/out/e4.jsonl")!, first.files.get(FILE)!));
    expect(text).toContain("The suggestions failed");
    expect(text).not.toMatch(/PASS\. Minutes/);
  });

  it("makes no call for a build that is not complete", async () => {
    const { suggests, run, summary } = harness([step(PLAN), step(PROPOSER_REPLY), { error: platformError(504) }, step(REFERRAL_REPLY)], new Map(), "", [], good);
    await run();
    expect(suggests).toHaveLength(0);
    expect(summary().suggestions).toMatchObject({ state: "not-run" });
  });

  it("scores a saved run with and without the file of the suggestions", async () => {
    const { files, run } = harness(ALL(), new Map(), "", [], steps());
    await run();
    const old = await scoreSavedRun(files.get("/out/e4.jsonl")!);
    expect(old).not.toHaveProperty("suggestions");
    expect(savedScoreText(old)).not.toMatch(/suggest/i);
    const saved = await scoreSavedRun(files.get("/out/e4.jsonl")!, files.get(FILE)!);
    expect(saved.keyScore).toEqual(old.keyScore);
    const text = savedScoreText(saved);
    expect(text).toContain("Suggestions: found 1 of 6");
    expect(text).toContain(VAN.question);
    expect(text).toContain(`Calls: ${PARTS.length}`);
  });

  it("does not use a reply for another build, and gives the time of a line from before the parts", async () => {
    const { files, run } = harness(ALL(), new Map(), "", [], steps());
    await run();
    const line = { ...suggestLines(files)[0]!, caseId: "suggest", promptHash: "other", durationMs: 200_000, attemptDurationsMs: [200_000], error: "unavailable" };
    const saved = await scoreSavedRun(files.get("/out/e4.jsonl")!, `${JSON.stringify(line)}\n`);
    expect(saved.suggestions).toMatchObject({ state: "failed", error: "other-build" });
    expect(savedScoreText(saved)).toContain("The suggestions failed");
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
  const page = { caseId: "page-1~section-1", method: "response_format", strict: true, pageTitle: "A", pageId: null, section: { title: "Start", text: "x" }, index: { pages: [], otherNames: [] } };

  it("returns the record of the call with the fixed prompt hash", async () => {
    const response = await worker.fetch(post(plan), env([step(PLAN)]));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ caseId: "plan", method: "response_format", strict: true, model: MODEL, promptHash: await e4BuildWorkerHash(), promptTokens: 1000, completionTokens: 50, value: PLAN });
  });

  it.each([[429, 429, "rate-limited"], [504, 502, "unavailable"]] as const)("answers a platform %i with %i and the error kind", async (platform, status, error) => {
    const response = await worker.fetch(post(page), env([{ error: platformError(platform) }]));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ caseId: "page-1~section-1", error });
  });

  it.each<[string, unknown]>([
    ["a body that is not JSON", "{"],
    ["another case id", { ...plan, caseId: "e1-add-01" }],
    ["page-0", { ...page, caseId: "page-0~section-1" }],
    ["a page with no section", { ...page, caseId: "page-1" }],
    ["another method", { ...plan, method: "json" }],
    ["strict off", { ...plan, strict: false }],
    ["another effort", { ...plan, effort: "medium" }],
    ["the text of a section in the plan call", { ...plan, sections: [{ id: "section-1", ...page.section }] }],
    ["a section call with no index", { ...page, index: undefined }],
    ["a correction call with no fault", { ...page, caseId: "fix-1~round-1~section-1", faults: [], questions: [], controls: [] }],
    ["a suggestion call with no section", { caseId: "suggest~section-1~section-2", method: "response_format", strict: true, sections: [], otherSections: [], pages: [] }],
    ["a suggestion call with no part", { caseId: "suggest", method: "response_format", strict: true, sections: [{ ...page.section, above: [] }], otherSections: [], pages: [] }],
    ["round 0", { ...page, caseId: "fix-1~round-0~section-1", faults: [{ id: "a", question: null, text: "b" }], questions: [], controls: [] }],
  ])("refuses %s with 400 and makes no call", async (_name, body) => {
    const own = env([]);
    expect((await worker.fetch(post(body), own)).status).toBe(400);
    expect(own.AI.calls).toHaveLength(0);
  });

  it("sends the suggestion call with a prompt hash of its own", async () => {
    const response = await worker.fetch(post({ caseId: "suggest~section-9.1~section-9.2", method: "response_format", strict: true, sections: [{ ...page.section, above: [] }], otherSections: [], pages: [] }), env([step({ suggestions: [], notes: [] })]));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ caseId: "suggest~section-9.1~section-9.2", promptHash: await e4SuggestWorkerHash(), value: { suggestions: [], notes: [] } });
  });

  it("answers 405 for a method other than POST", async () => {
    expect((await worker.fetch(post(null, "GET"), env([]))).status).toBe(405);
  });
});

// The browser gives the same data to these calls (spec-calls.ts and useSpecBuild.ts).
it("gives the section call and the correction call the row of the cover and the part that the section names", () => {
  const text = `1. Boats\nSteel or timber.\n2. Places\n| Cover | Chosen for |\n| --- | --- |\n| Hull | each boat |\n| Crew | the policy |\n\n3. Hull\nUse the list in section 1.\n${rows("K1 | Hull name | Text | Yes | ", "K2 | Hull colour | Text | Yes | ")}`;
  const own = { ...input, sections: specSections(text) };
  const plan: SpecPlan = { pages: [{ title: "Client Details", sectionIds: ["section-3"] }], notUsed: ["section-1", "section-2"].map((sectionId) => ({ sectionId, reason: "It asks nothing." })) };
  const given = { general: ["| Cover | Chosen for |\n| Hull | each boat |"], references: [{ title: "1. Boats", text: "1. Boats\nSteel or timber.\n" }] };
  expect(sectionBody(plan, "page-1~section-3", [], own)).toMatchObject(given);
  const line = { caseId: "page-1~section-3", value: { operations: [addQuestion("Page1", "HullName", "Text", "Hull name")], conditions: [], notBuilt: null } } as unknown as E1Line;
  expect(nextCorrection(plan, [line], own, () => true)?.body).toMatchObject(given);
});
