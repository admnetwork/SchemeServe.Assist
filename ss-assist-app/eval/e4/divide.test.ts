import { expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { BUILD_CHECKLIST_OUTPUT_NAME, buildChecklistMessages } from "../../src/worker/prompts/build-checklist";
import { buildSectionsMessages } from "../../src/worker/prompts/build-sections";
import { specSections } from "../../src/domain/build/spec-sections";
import { e4BuildWorkerHash, e4ListWorkerHash, e4InputHash, e4SectionsPromptHash, PRODUCT_EFFORTS } from "../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo } from "../runner";
import worker from "../worker";
import { E4_SECTIONS_ID, dividedInput, loadE4, type E4Summary } from "./build";
import { scoreSavedRun } from "./saved";

// E4 with a specification that has no heading (slice 11 Task 35): the call that finds the sections comes before the plan call.
// The specification of this file is synthetic, and the AI binding is a fake.

const { TEXT } = vi.hoisted(() => {
  const filler = "It also says why the fact is needed. ".repeat(90).trim();
  return { TEXT: `The owner gives a name. ${filler}\n\nEach dog needs a breed. ${filler}\n` };
});
vi.mock("./specification.txt?raw", () => ({ default: TEXT }));

const step = (value: unknown): FakeAiStep => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) });
const STARTS = step({ subjects: [{ quote: "The owner gives a name", title: "Owner" }, { quote: "Each dog needs", title: "Dogs" }] });
const PLAN = step({ pages: [{ title: "Client Details", sections: [{ id: "section-1", needs: [] }, { id: "section-2", needs: [] }] }], notUsed: [] });
const NO_LIST = step({ questions: [] });
const NOTHING = step({ operations: [], notBuilt: "It holds no question.", conditions: [], needs: [] });

// listStep gives the reply for one call that lists the questions in a text, by its case id. These calls run at the same time, and each one waits for
// its hash first. So their order can change, and it has no meaning: the build reads each line by its case id.
function harness(steps: FakeAiStep[], files = new Map<string, string>(), listStep: (caseId: string) => FakeAiStep = () => NO_LIST) {
  const ai = new FakeAi(steps);
  const texts = new Map<string, unknown>();
  const nameOf = (inputs: Record<string, unknown>) => (inputs.response_format as { json_schema: { name: string } }).json_schema.name;
  const bindingOf = (caseId: string) => ({
    run: (model: string, inputs: Record<string, unknown>) => {
      if (nameOf(inputs) !== BUILD_CHECKLIST_OUTPUT_NAME) return ai.run(model, inputs);
      texts.set(caseId, structuredClone(inputs.messages));
      return new FakeAi([listStep(caseId)]).run(model, inputs);
    },
  });
  let clock = 0;
  const io: CommandIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: bindingOf((JSON.parse(String(init.body)) as { caseId: string }).caseId), AI_MODEL: "@cf/zai-org/glm-5.3" }),
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    progress: () => {},
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  const run = () => runCommand(parseRunArgs(["--set", "e4"]), "/out", io);
  const lines = () => readLines(files.get("/out/e4.jsonl") ?? "");
  return { ai, texts, files, run, lines, summary: () => JSON.parse(files.get("/out/e4-summary.json")!) as E4Summary };
}
const contentOf = (ai: FakeAi, call: number) => (ai.calls[call]!.inputs.messages as { content: string }[])[1]!.content;

it("finds the sections with the request of the act route, and builds them", async () => {
  const { ai, run, lines, summary, files } = harness([STARTS, PLAN, NOTHING, NOTHING, step({ suggestions: [], notes: [] })]);
  await run();
  expect(ai.calls[0]!.inputs.messages).toEqual(buildSectionsMessages({ text: TEXT }));
  expect(contentOf(ai, 1)).toContain('{"id":"section-1","title":"Owner","questions":[]}\n{"id":"section-2","title":"Dogs","questions":[]}');
  const ids = lines().map(({ caseId }) => caseId);
  expect([ids[0], ids.slice(1, 3).sort(), ids[3]]).toEqual([E4_SECTIONS_ID, ["list~section-1", "list~section-2"], "plan"]);
  expect(summary()).toMatchObject({ division: { by: "model", notPlaced: 0 }, plan: { state: "ok", sections: 2 } });
  expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([await e4InputHash(loadE4(), PRODUCT_EFFORTS)]));
  expect(await scoreSavedRun(files.get("/out/e4.jsonl")!)).toMatchObject({ sameInputs: true });
  expect(dividedInput(loadE4(), lines()).sections.map(({ text }) => text).join("")).toBe(TEXT);
});

it("cuts the text with code when the call fails, as the product, and a resume keeps these sections", async () => {
  const first = harness([{ error: platformError(504) }, PLAN]);
  await first.run().catch(() => undefined);
  expect(first.summary()).toMatchObject({ division: { by: "code" }, plan: { sections: 2 } });
  expect(contentOf(first.ai, 1)).toContain('"title":"Part 1 of 2: The owner gives a name.');

  const second = harness([NOTHING, NOTHING, step({ suggestions: [], notes: [] })], first.files);
  await second.run();
  expect(second.lines().filter(({ caseId }) => caseId === E4_SECTIONS_ID)).toHaveLength(1);
});

const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const BREED = step({ questions: [listed("Each dog needs a breed", "Breed of the dog"), listed("Ask the colour", "Colour")] });
const FIXED = step({ questions: [], remove: [], operations: [], conditions: [], reasons: [{ fault: "missing:section-2/item:1", reason: "It is not a question." }] });

it("reads the questions in the text with the request of the act route, and corrects the build with them", async () => {
  const { ai, texts, run, lines, summary, files } = harness([STARTS, PLAN, NOTHING, NOTHING, FIXED, step({ suggestions: [], notes: [] })], new Map(), (caseId) => (caseId === "list~section-2" ? BREED : NO_LIST));
  await run();
  expect(lines().map(({ caseId }) => caseId).filter((id) => id.startsWith("list~")).sort()).toEqual(["list~section-1", "list~section-2"]);
  const { sections } = dividedInput(loadE4(), lines());
  expect(texts.get("list~section-2")).toEqual(buildChecklistMessages({ section: { title: "Dogs", text: sections[1]!.text }, known: [] }));
  expect(contentOf(ai, 4)).toContain("Breed of the dog");
  expect(summary()).toMatchObject({ complete: true, textReads: { calls: 2, questions: 1, refused: 1, dropped: 0, failed: [] } });
  expect((await scoreSavedRun(files.get("/out/e4.jsonl")!)).correction).toEqual(summary().correction);
  // The answer key is not in a call.
  expect(JSON.stringify([...ai.calls.map(({ inputs }) => inputs.messages), ...texts.values()])).not.toContain("questionPages");
});

it("makes a failed call again on a resume, and a good one only one time", async () => {
  const first = harness([STARTS], new Map(), (caseId) => (caseId === "list~section-2" ? { error: platformError(504) } : NO_LIST));
  await expect(first.run()).rejects.toThrow(/1 of the calls that list questions/);
  expect(first.summary()).toMatchObject({ complete: false, plan: { state: "failed", error: "no-call" } });
  const second = harness([PLAN, NOTHING, NOTHING, FIXED, step({ suggestions: [], notes: [] }), step({ suggestions: [], notes: [] })], first.files, () => BREED);
  await second.run();
  expect(second.lines().filter(({ caseId }) => caseId === "list~section-2")).toHaveLength(2);
  expect(second.summary()).toMatchObject({ textReads: { questions: 1, failed: [] } });
  const third = harness([], second.files);
  await third.run();
  expect(third.ai.calls.length + third.texts.size).toBe(0);
});

it("has the version of the cut in the hash of a divided text only", async () => {
  const hashWith = async (version: number, sections: ReturnType<typeof specSections>) => {
    vi.resetModules();
    vi.doMock("../../src/domain/build/spec-divide", async (original) => ({ ...(await original<object>()), DIVISION_VERSION: version }));
    const { e4InputHash: hash } = await import("../prompt");
    vi.doUnmock("../../src/domain/build/spec-divide");
    return hash({ sections, base: loadE4().base });
  };
  const [plain, headed] = [specSections(TEXT), specSections(`1. Owner\n${TEXT}`)];
  expect(await hashWith(1, plain)).not.toBe(await hashWith(2, plain));
  expect(await hashWith(1, headed)).toBe(await hashWith(2, headed));
});

it("has a prompt hash of its own", async () => {
  const body = { caseId: E4_SECTIONS_ID, method: "response_format", strict: true, text: TEXT };
  const send = (value: unknown, steps: FakeAiStep[]) => worker.fetch(new Request("http://localhost:8790/e4", { method: "POST", body: JSON.stringify(value) }), { AI: new FakeAi(steps), AI_MODEL: "@cf/zai-org/glm-5.3" });
  expect(await (await send(body, [STARTS])).json()).toMatchObject({ caseId: E4_SECTIONS_ID, promptHash: await e4SectionsPromptHash() });
  expect((await send({ ...body, text: "" }, [])).status).toBe(400);
  const list = { caseId: "list~section-1", method: "response_format", strict: true, section: { title: "Dogs", text: "Each dog needs a breed." }, known: [] };
  expect(await (await send(list, [NO_LIST])).json()).toMatchObject({ caseId: "list~section-1", promptHash: await e4ListWorkerHash() });
  expect((await send({ ...list, known: null }, [])).status).toBe(400);
});

// An eval Worker that runs with old code gives another hash, and the run stops.
it("has the general sentences, the later changes, and the mark of a divided text in the hash of the Worker", async () => {
  const hashesWith = async (path: "general" | "changes" | "divided" | null) => {
    vi.resetModules();
    vi.doMock("../../src/worker/prompts/general-sentences", async (original) => {
      const own = await original<typeof import("../../src/worker/prompts/general-sentences")>();
      return { ...own, ...(path === "general" ? { generalBlock: (general: unknown) => (general === undefined ? "" : "other") } : path === "changes" ? { changesBlock: (changes: unknown) => (changes === undefined ? "" : "other") } : path === "divided" ? { dividedBlock: (divided: unknown) => (divided === undefined ? "" : "other") } : {}) };
    });
    const { e4BuildWorkerHash: build, e4ListWorkerHash: list, e4PromptHash: plain } = await import("../prompt");
    vi.doUnmock("../../src/worker/prompts/general-sentences");
    return [await build(), await list(), await plain()];
  };
  const [own, general, changes, divided] = [await hashesWith(null), await hashesWith("general"), await hashesWith("changes"), await hashesWith("divided")];
  expect(own).toEqual([await e4BuildWorkerHash(), await e4ListWorkerHash(), own[2]]);
  expect(own.map((hash, index) => [hash === general[index], hash === changes[index], hash === divided[index]])).toEqual([[false, false, false], [false, false, true], [true, true, true]]);
});
