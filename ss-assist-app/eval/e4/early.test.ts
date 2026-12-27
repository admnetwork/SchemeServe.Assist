import { describe, expect, it, vi } from "vitest";
import { BUILD_READING_EFFORT } from "../../src/worker/routes/act";
import { FakeAi, choicesReply, platformError, withUsage } from "../../test/fake-ai";
import { partsToDivide } from "../../src/domain/build/spec-divide";
import { e4InputHash, PRODUCT_EFFORTS } from "../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo } from "../runner";
import worker from "../worker";
import { dividedInput, loadE4, planOf, type E4Summary, type TimedLine } from "./build";
import { savedScoreText, scoreSavedRun } from "./saved";

// E4 with a long specification with no heading (slice 11 Task 35): the parts of the text, the list calls before the plan call, the
// general sentences, and the effort of the calls that read text. The specification is synthetic, and the AI binding is a fake.

const { TEXT, RULE } = vi.hoisted(() => {
  const RULE = "Where we ask about a dog, ask it one time for each dog.";
  const filler = "It also says why the fact is needed. ".repeat(20).trim();
  const own = (index: number) => (index === 1 ? `Subject 1 explains. ${RULE}` : `Subject ${index} asks for fact ${index}.`);
  return { RULE, TEXT: Array.from({ length: 16 }, (_, index) => `${own(index)} ${filler}`).join("\n\n") };
});
vi.mock("./specification-plain.txt?raw", () => ({ default: TEXT }));

type Body = Record<string, unknown> & { caseId: string };
const reply = (value: unknown) => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) });
const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const NOTHING = { operations: [], notBuilt: "It holds no question.", conditions: [], needs: [] };

type Answers = Partial<Record<"sections" | "plan" | "list" | "page", (body: Body) => unknown>>;
// The plan leaves out the last section.
const planReply = ({ sections }: Body) => {
  const ids = (sections as { id: string }[]).map(({ id }) => id);
  return { pages: [{ title: "Client Details", sections: ids.slice(0, -1).map((id) => ({ id, needs: [] })) }], notUsed: [{ sectionId: ids.at(-1), reason: "It asks nothing." }] };
};
const subjectsOf = ({ text }: Body) => ({ subjects: [...String(text).matchAll(/Subject (\d+) (asks|explains)/g)].map((found) => ({ quote: found[0], title: `Title ${found[1]}`, asks: found[2] === "asks" })), general: String(text).includes(RULE) ? [RULE] : [] });

function harness(answers: Answers = {}, files = new Map<string, string>()) {
  const bodies: Body[] = [];
  const efforts = new Map<string, unknown>();
  let clock = 0;
  const io: CommandIo = {
    fetch: (url, init) => {
      const body = JSON.parse(String(init?.body)) as Body;
      bodies.push(body);
      const run = async (model: string, inputs: Record<string, unknown>) => {
        efforts.set(body.caseId, inputs.reasoning_effort);
        const kind = body.caseId.startsWith("sections") ? "sections" : body.caseId === "plan" ? "plan" : body.caseId.startsWith("list~") ? "list" : body.caseId.startsWith("page-") ? "page" : null;
        const defaults: Required<Answers> = { sections: subjectsOf, plan: planReply, list: () => ({ questions: [] }), page: () => NOTHING };
        const value = kind === null ? (body.caseId.startsWith("fix-") ? { questions: [], remove: [], operations: [], conditions: [], reasons: [], same: [], settings: [] } : { suggestions: [], notes: [] }) : await (answers[kind] ?? defaults[kind])(body);
        return new FakeAi([value === null ? { error: platformError(504) } : reply(value)]).run(model, inputs);
      };
      return worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" });
    },
    now: () => (clock += 1),
    sleep: async (ms) => void (clock += ms),
    progress: () => {},
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  const run = (...argv: string[]) => runCommand(parseRunArgs(["--set", "e4", "--spec", "plain", ...argv]), "/out", io);
  const text = () => files.get("/out/e4-plain.jsonl") ?? "";
  const ids = (start: string) => bodies.map(({ caseId }) => caseId).filter((id) => id.startsWith(start));
  return { bodies, efforts, files, run, text, ids, lines: () => readLines(text()), summary: () => JSON.parse(files.get("/out/e4-plain-summary.json")!) as E4Summary };
}
const COUNT = partsToDivide(TEXT).length;

describe("the calls of a long text", () => {
  it("send each part of the text, and join the replies as the browser does", async () => {
    const { bodies, run, lines, ids, summary } = harness();
    await run();
    expect(COUNT).toBe(2);
    expect(ids("sections")).toEqual(["sections~1", "sections~2"]);
    expect(bodies[1]).toMatchObject({ part: { n: 2, of: 2 } });
    expect(dividedInput(loadE4("plain"), lines()).sections.map(({ title }) => title)).toEqual(Array.from({ length: 16 }, (_, index) => `Title ${index}`));
    expect(summary()).toMatchObject({ complete: true, division: { by: "model", failedParts: 0 }, general: [RULE] });
    expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([await e4InputHash(loadE4("plain"), PRODUCT_EFFORTS)]));
  });

  it("list the questions before the plan call, also for a section that asks nothing for the model but has words that ask, and never two times", async () => {
    const first = harness({ list: ({ section }) => ({ questions: (section as { title: string }).title === "Title 3" ? [listed("Subject 3 asks for fact 3", "Fact 3")] : [] }) });
    await first.run();
    const ids = first.bodies.map(({ caseId }) => caseId);
    const [before, after] = [ids.slice(0, ids.indexOf("plan")), ids.slice(ids.indexOf("plan"))].map((some) => some.filter((id) => id.startsWith("list~")));
    // The section that explains has the words "we ask", so it gets its call before the plan too.
    expect(before).toHaveLength(16);
    expect(before).toContain("list~section-2");
    expect(after).toEqual([]);
    const { sections } = first.bodies.find(({ caseId }) => caseId === "plan")! as unknown as { sections: object[] };
    expect(sections.slice(0, 4)).toEqual([
      { id: "section-1", title: "Title 0", questions: [] },
      { id: "section-2", title: "Title 1", questions: [] },
      { id: "section-3", title: "Title 2", questions: [] },
      { id: "section-4", title: "Title 3", questions: [{ text: "Fact 3" }] },
    ]);
    const again = harness({}, first.files);
    await again.run();
    expect(again.bodies).toEqual([]);
  });

  it("give the general sentence to each call, and not to the section that has it", async () => {
    const { bodies, run } = harness({ list: ({ section }) => ({ questions: (section as { title: string }).title === "Title 3" ? [listed("Subject 3 asks for fact 3", "Fact 3")] : [] }) });
    await run();
    const by = (start: string) => bodies.filter(({ caseId }) => caseId.startsWith(start));
    expect(by("plan")[0]!.general).toEqual([RULE]);
    for (const body of [...by("page-"), ...by("list~")]) expect(body.general).toEqual((body.section as { title: string }).title === "Title 1" ? undefined : [RULE]);
    for (const body of [...by("page-"), ...by("fix-")]) expect(body.divided).toBe(true);
    expect(by("fix-").map(({ general }) => general)).toEqual([[RULE]]);
  });

  const last = ({ section }: Body) => ({ questions: (section as { title: string }).title === "Title 15" ? [listed("Subject 15 asks for fact 15", "Fact 15")] : [] });

  it("put a section with questions on a page when the plan leaves it out, and report it", async () => {
    const { run, summary, ids, text } = harness({ list: last });
    await run();
    expect(summary().placed).toEqual([{ sectionId: "section-16", title: "Title 15", page: "Client Details", reason: "It asks nothing." }]);
    expect(summary()).not.toHaveProperty("leftOutAsks");
    expect(ids("page-")).toContain("page-1~section-16");
    expect(await scoreSavedRun(text(), undefined, "plain")).toMatchObject({ sameInputs: true, complete: true });
  });

  it("keep the plan of a run from before this order, whose list calls ended after the start of the plan call", async () => {
    const { run, lines } = harness({ list: last });
    await run();
    const input = dividedInput(loadE4("plain"), lines());
    const plan = lines().find(({ caseId }) => caseId === "plan")! as TimedLine;
    const old = lines().map((line) => (line.caseId.startsWith("list~") ? { ...line, runAt: plan.runAt, startMs: plan.startMs, endMs: plan.endMs! + 1 } : line));
    const [now, before] = [planOf(lines(), input), planOf(old, input)].map((one) => (one.ok ? one : null));
    expect(now!.placed).toHaveLength(1);
    expect(before!.placed).toEqual([]);
    expect(before!.plan.notUsed.map(({ sectionId }) => sectionId)).toEqual(["section-16"]);
  });

  it("report a section on no page when its list call failed", async () => {
    const { run, summary } = harness({ list: (body) => ((body.section as { title: string }).title === "Title 15" ? { wrong: true } : { questions: [] }) });
    await run();
    expect(summary().leftOutAsks).toEqual([{ sectionId: "section-16", title: "Title 15", questions: null }]);
    expect(summary()).not.toHaveProperty("placed");
  });

  it("stay in the file when the plan call fails, and a resume makes only the plan call and the ones after it, with no list call again", async () => {
    const first = harness({ plan: () => null });
    await first.run().catch(() => undefined);
    expect(first.lines().filter(({ caseId }) => caseId.startsWith("list~"))).toHaveLength(16);
    const second = harness({}, first.files);
    await second.run();
    expect(second.ids("sections")).toEqual([]);
    expect(second.ids("list~")).toEqual([]);
    expect(second.summary().complete).toBe(true);
  });

  it("cut a failed part with code", async () => {
    const { run, summary } = harness({ sections: (body) => (body.caseId === "sections~2" ? null : subjectsOf(body)) });
    await run();
    expect(summary()).toMatchObject({ division: { by: "model", failedParts: 1 } });
  });
});

it("reads the line of a run from before the parts", async () => {
  const line = { caseId: "sections", value: { subjects: [{ quote: "Subject 3 asks", title: "Three" }] } };
  const input = dividedInput(loadE4("plain"), [line as never]);
  expect(input.sections.find(({ start }) => start > 0)!.title).toMatch(/^Three/);
});

describe("the efforts of a run", () => {
  const kindOf = (id: string) => (id.startsWith("sections") ? "low" : id.startsWith("list~") ? "max" : id.startsWith("suggest~") ? "high" : undefined);

  it("sets each kind of call apart, and has it in the lines and in the hash", async () => {
    const { run, efforts, lines, files, text } = harness();
    await run("--sections-effort", "low", "--list-effort", "max", "--suggest-effort", "high");
    const suggestText = files.get("/out/e4-plain-suggest.jsonl")!;
    for (const [id, effort] of efforts) expect([id, effort]).toEqual([id, kindOf(id)]);
    for (const line of [...lines(), ...readLines(suggestText)]) expect([line.caseId, line.effort]).toEqual([line.caseId, kindOf(line.caseId)]);
    expect([...efforts.keys()].some((id) => id.startsWith("suggest~"))).toBe(true);
    const own = await e4InputHash(loadE4("plain"), { sections: "low", list: "max" });
    expect(new Set([own, await e4InputHash(loadE4("plain")), await e4InputHash(loadE4("plain"), { list: "low", sections: "max" })]).size).toBe(3);
    expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([own]));
    const score = await scoreSavedRun(text(), suggestText, "plain");
    expect(score).toMatchObject({ sameInputs: true, efforts: { sections: "low", list: "max", suggest: "high" }, suggestions: { state: "ok" } });
    expect(savedScoreText(score)).toContain("Efforts of the run: sections low, list max, suggest high");
    await expect(harness({}, files).run()).rejects.toThrow(/prompt/);
  });

  it("sets the effort of the suggestions with no other line of the build", async () => {
    const first = harness();
    await first.run();
    first.files.delete("/out/e4-plain-suggest.jsonl");
    const again = harness({}, first.files);
    await again.run("--suggest-effort", "low");
    expect(new Set([...again.efforts.values()])).toEqual(new Set(["low"]));
    expect(again.bodies.every(({ caseId }) => caseId.startsWith("suggest~"))).toBe(true);
  });

  it("are those of the product without an option", async () => {
    const { run, efforts, lines, text } = harness();
    await run();
    const isReading = (id: string) => /^(sections|list~|suggest~)/.test(id);
    for (const [id, effort] of efforts) expect([id, effort]).toEqual([id, isReading(id) ? BUILD_READING_EFFORT : undefined]);
    expect(BUILD_READING_EFFORT).toBe("high");
    expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([await e4InputHash(loadE4("plain"), { sections: "high", list: "high" })]));
    expect(await scoreSavedRun(text(), undefined, "plain")).toMatchObject({ sameInputs: true, efforts: { sections: "high", list: "high" } });
  });

  it("can be set for the plan, the sections, and the corrections, each kind apart", async () => {
    const { run, efforts, text } = harness({ list: ({ section }) => ({ questions: (section as { title: string }).title === "Title 3" ? [listed("Subject 3 asks for fact 3", "Fact 3")] : [] }) });
    await run("--plan-effort", "high", "--page-effort", "low", "--correct-effort", "max");
    const own = (id: string) => (id === "plan" ? "high" : id.startsWith("page-") ? "low" : id.startsWith("fix-") ? "max" : "high");
    for (const [id, effort] of efforts) expect([id, effort]).toEqual([id, own(id)]);
    for (const start of ["plan", "page-", "fix-"]) expect([...efforts.keys()].some((id) => id.startsWith(start))).toBe(true);
    expect(await scoreSavedRun(text(), undefined, "plain")).toMatchObject({ sameInputs: true, efforts: { plan: "high", page: "low", correct: "max" } });
    // A run with no correction call has no line with that effort, and its hash still has it.
    const hash = await e4InputHash(loadE4("plain"), { sections: "high", list: "high", plan: "high", page: "low", correct: "low" });
    const without = text().split("\n").filter((line) => line !== "" && !line.includes('"caseId":"fix-')).map((line) => JSON.stringify({ ...JSON.parse(line), promptHash: hash })).join("\n");
    expect((await scoreSavedRun(without, undefined, "plain")).sameInputs).toBe(true);
  });

  // A section with no table of questions has a list call also in such a specification.
  it("changes the hash of a specification with tables, but not for the calls that it never makes in the build", async () => {
    const tables = loadE4();
    const plain = await e4InputHash(tables);
    expect(await e4InputHash(tables, { sections: "high", suggest: "high" })).toBe(plain);
    expect(new Set([plain, ...(await Promise.all((["list", "plan", "page", "correct"] as const).map((kind) => e4InputHash(tables, { [kind]: "high" }))))]).size).toBe(5);
  });

  it("needs E4, a known effort, and a specification that has the calls", () => {
    const parse = (...argv: string[]) => () => parseRunArgs(["--set", ...argv]);
    expect(parse("e4", "--sections-effort", "high")).toThrow(/needs --spec plain/);
    expect(parse("e4", "--suggest-effort", "more")).toThrow(/--suggest-effort takes/);
    expect(parse("e3", "--suggest-effort", "high")).toThrow(/need --set e4/);
    expect(parse("e4", "--suggest-effort", "high")().efforts).toEqual({ suggest: "high" });
    expect(parse("e4", "--plan-effort", "high", "--page-effort", "low", "--correct-effort", "max")().efforts).toEqual({ plan: "high", page: "low", correct: "max" });
  });

  it("is read strictly by the Worker", async () => {
    const send = (body: object) => worker.fetch(new Request("http://localhost:8790/e4", { method: "POST", body: JSON.stringify({ method: "response_format", strict: true, effort: "high", ...body }) }), { AI: new FakeAi([]), AI_MODEL: "@cf/zai-org/glm-5.3" });
    expect((await send({ caseId: "plan", sections: [{ id: "section-1", title: "a" }], pageTitles: [], effort: "medium" })).status).toBe(400);
    expect((await send({ caseId: "sections", text: "a", effort: "more" })).status).toBe(400);
  });
});
