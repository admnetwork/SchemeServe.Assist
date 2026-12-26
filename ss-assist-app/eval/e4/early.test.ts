import { describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, withUsage } from "../../test/fake-ai";
import { partsToDivide } from "../../src/domain/build/spec-divide";
import { e4InputHash } from "../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo } from "../runner";
import worker from "../worker";
import { dividedInput, loadE4, type E4Summary } from "./build";
import { savedScoreText, scoreSavedRun } from "./saved";

// E4 with a long specification with no heading (slice 11 Task 35): the parts of the text, the list calls beside the plan call, the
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
const planOf = ({ sections }: Body) => {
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
        const defaults: Required<Answers> = { sections: subjectsOf, plan: planOf, list: () => ({ questions: [] }), page: () => NOTHING };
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
    expect(new Set(lines().map(({ promptHash }) => promptHash))).toEqual(new Set([await e4InputHash(loadE4("plain"))]));
  });

  it("list the questions beside the plan call, only for a section that asks, and never two times", async () => {
    let started = () => {};
    const isStarted = new Promise<void>((done) => (started = done));
    // The plan call ends only after the start of a list call.
    const first = harness({ plan: async (body) => (await isStarted, planOf(body)), list: () => (started(), { questions: [] }) });
    await first.run();
    // The section that explains is on a page, so it gets its call after the plan. The last one is on no page, so it gets none after it.
    expect(first.ids("list~").sort()).toEqual(Array.from({ length: 15 }, (_, index) => `list~section-${index + 1}`).sort());
    expect(first.ids("list~").indexOf("list~section-2")).toBeGreaterThan(0);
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
    expect(by("fix-").map(({ general }) => general)).toEqual([[RULE]]);
  });

  it("report the questions of a section that the plan leaves out, and do not correct it", async () => {
    let read = () => {};
    const isRead = new Promise<void>((done) => (read = done));
    const list = ({ section }: Body) => {
      if ((section as { title: string }).title !== "Title 15") return { questions: [] };
      read();
      return { questions: [listed("Subject 15 asks for fact 15", "Fact 15")] };
    };
    const { run, summary, ids, text } = harness({ plan: async (body) => (await isRead, planOf(body)), list });
    await run();
    expect(summary().leftOutAsks).toEqual([{ sectionId: "section-16", title: "Title 15", questions: ["Fact 15"] }]);
    expect(ids("fix-")).toEqual([]);
    const score = await scoreSavedRun(text(), undefined, "plain");
    expect(score).toMatchObject({ sameInputs: true, complete: true });
  });

  it("go on with the list calls in progress when a call of the plan fails, and a resume keeps the sections", async () => {
    const first = harness({ plan: () => null });
    await first.run().catch(() => undefined);
    expect(first.lines().filter(({ caseId }) => caseId.startsWith("list~")).length).toBeGreaterThan(0);
    const second = harness({}, first.files);
    await second.run();
    expect(second.ids("sections")).toEqual([]);
    expect(second.summary().complete).toBe(true);
    const made = [...first.lines(), ...[]].map(({ caseId }) => caseId).filter((id) => id.startsWith("list~"));
    expect(new Set(made).size).toBe(made.length);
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
    await again.run("--suggest-effort", "high");
    expect(new Set([...again.efforts.values()])).toEqual(new Set(["high"]));
    expect(again.bodies.every(({ caseId }) => caseId.startsWith("suggest~"))).toBe(true);
  });

  it("sends no effort without an option", async () => {
    const { run, efforts, lines } = harness();
    await run();
    expect([...efforts.values()].every((effort) => effort === undefined)).toBe(true);
    expect(lines().every(({ effort }) => effort == null)).toBe(true);
  });

  it("needs E4, a known effort, and a specification that has the calls", () => {
    const parse = (...argv: string[]) => () => parseRunArgs(["--set", ...argv]);
    expect(parse("e4", "--sections-effort", "high")).toThrow(/need --spec plain/);
    expect(parse("e4", "--spec", "tables", "--list-effort", "high")).toThrow(/need --spec plain/);
    expect(parse("e4", "--suggest-effort", "more")).toThrow(/--suggest-effort takes/);
    expect(parse("e3", "--suggest-effort", "high")).toThrow(/need --set e4/);
    expect(parse("e4", "--suggest-effort", "high")().efforts).toEqual({ suggest: "high" });
  });

  it("is refused by the Worker for another call", async () => {
    const send = (body: object) => worker.fetch(new Request("http://localhost:8790/e4", { method: "POST", body: JSON.stringify({ method: "response_format", strict: true, effort: "high", ...body }) }), { AI: new FakeAi([]), AI_MODEL: "@cf/zai-org/glm-5.3" });
    expect((await send({ caseId: "plan", sections: [{ id: "section-1", title: "a" }], pageTitles: [] })).status).toBe(400);
    expect((await send({ caseId: "sections", text: "a", effort: "more" })).status).toBe(400);
  });
});
