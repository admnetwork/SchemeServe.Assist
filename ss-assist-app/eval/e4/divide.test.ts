import { expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { buildSectionsMessages } from "../../src/worker/prompts/build-sections";
import { specSections } from "../../src/domain/build/spec-sections";
import { e4InputHash, e4SectionsPromptHash } from "../prompt";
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
const NOTHING = step({ operations: [], notBuilt: "It holds no question.", conditions: [], needs: [] });

function harness(steps: FakeAiStep[], files = new Map<string, string>()) {
  const ai = new FakeAi(steps);
  let clock = 0;
  const io: CommandIo = {
    fetch: (url, init) => worker.fetch(new Request(url, init), { AI: ai, AI_MODEL: "@cf/zai-org/glm-5.3" }),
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
  return { ai, files, run, lines, summary: () => JSON.parse(files.get("/out/e4-summary.json")!) as E4Summary };
}
const contentOf = (ai: FakeAi, call: number) => (ai.calls[call]!.inputs.messages as { content: string }[])[1]!.content;

it("finds the sections with the request of the act route, and builds them", async () => {
  const { ai, run, lines, summary, files } = harness([STARTS, PLAN, NOTHING, NOTHING, step({ suggestions: [], notes: [] })]);
  await run();
  expect(ai.calls[0]!.inputs.messages).toEqual(buildSectionsMessages({ text: TEXT }));
  expect(contentOf(ai, 1)).toContain('{"id":"section-1","title":"Owner"}\n{"id":"section-2","title":"Dogs"}');
  expect(lines().slice(0, 2).map(({ caseId }) => caseId)).toEqual([E4_SECTIONS_ID, "plan"]);
  expect(summary()).toMatchObject({ division: { by: "model", notPlaced: 0 }, plan: { state: "ok", sections: 2 } });
  expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([await e4InputHash(loadE4())]));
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
});
