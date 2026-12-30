import { describe, expect, it } from "vitest";
import { specNameIndex } from "../../src/domain/build/spec-build";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../../test/fake-ai";
import { addColumns, addQuestion, addTable } from "../../test/spec-build";
import { correction } from "../../test/spec-kennel";
import { parseRunArgs, readLines, runCommand, type CommandIo, type E1Line } from "../runner";
import worker from "../worker";
import { buildOf, loadE4, planOf, type E4Summary } from "./build";
import { savedScoreText, scoreSavedRun } from "./saved";

// The sections of E4 at the same time (slice 11 Task 39), with the fake AI binding. No test calls a real model.

const input = loadE4();
const [OWNER, POLICY, PROPERTY, COVER] = ["section-7", "section-8", "section-9", "section-10"] as const;
const planWith = (coverNeeds: string[]) => ({
  pages: [
    { title: "Client Details", sections: [{ id: OWNER, needs: [] }, { id: POLICY, needs: [] }] },
    { title: "Property Schedule", sections: [{ id: PROPERTY, needs: [] }, { id: COVER, needs: coverNeeds }] },
  ],
  notUsed: input.sections.filter(({ id }) => !([OWNER, POLICY, PROPERTY, COVER] as string[]).includes(id)).map(({ id }) => ({ sectionId: id, reason: "It asks no question." })),
});
const PLAN = planWith([PROPERTY]);
const REPLIES: Record<string, object> = {
  [OWNER]: { operations: [addQuestion("Page1", "ProposerName", { text: "Proposer name" })], notBuilt: null },
  [POLICY]: { operations: [addQuestion("Page1", "StartDate", { text: "Required policy start date", controlType: "InceptionDate" })], notBuilt: null },
  [PROPERTY]: { operations: [addTable("PagePropertySchedule", "Properties", ["Postcode"])], notBuilt: null },
  [COVER]: { operations: [addColumns("Properties", "BuildingsYN")], notBuilt: null },
};
const DURATION: Record<string, number> = { [OWNER]: 30, [POLICY]: 20, [PROPERTY]: 60, [COVER]: 40 };
const idOf = (caseId: string) => caseId.split("~")[1] ?? caseId;

// Each section call ends after its duration on a clock of the test. fail names the sections that fail.
function harness({ plan = PLAN, files = new Map<string, string>(), fail = [] as string[], replies = REPLIES, again = {} as Record<string, object>, failAgain = false } = {}) {
  const reply = (value: unknown): FakeAiStep => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) });
  let clock = 0;
  let most = 0;
  const sent: string[] = [];
  const bodies = new Map<string, Record<string, unknown>>();
  const timers: { at: number; go: () => void }[] = [];
  const tick = () => {
    if (timers.length === 0) return;
    timers.sort((a, b) => a.at - b.at);
    const { at, go } = timers.shift()!;
    clock = Math.max(clock, at);
    go();
  };
  const stepOf = (caseId: string): FakeAiStep => {
    if (caseId === "plan") return reply(plan);
    if (caseId.startsWith("fix-")) return reply(correction({}));
    if (caseId.startsWith("suggest~")) return reply({ suggestions: [], notes: [] });
    if (caseId.endsWith("~again")) return failAgain ? { error: platformError(504) } : reply(again[idOf(caseId)]);
    return fail.includes(idOf(caseId)) ? { error: platformError(504) } : reply(replies[idOf(caseId)]);
  };
  let open = 0;
  const io: CommandIo = {
    fetch: async (url, init) => {
      const body = JSON.parse(String(init.body)) as { caseId: string } & Record<string, unknown>;
      const { caseId } = body;
      const isSection = caseId.startsWith("page-");
      if (isSection) {
        sent.push(idOf(caseId));
        bodies.set(idOf(caseId), body);
        most = Math.max(most, (open += 1));
        await new Promise<void>((go) => {
          timers.push({ at: clock + DURATION[idOf(caseId)]! * 1000, go });
          setTimeout(tick, 5);
        });
        open -= 1;
      }
      const ai = new FakeAi([stepOf(caseId)]);
      return worker.fetch(new Request(url, init), { AI: { run: (model: string, inputs: Record<string, unknown>) => ai.run(model, inputs) }, AI_MODEL: "@cf/zai-org/glm-5.3" });
    },
    now: () => clock,
    sleep: async () => undefined,
    progress: () => undefined,
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  const run = () => runCommand(parseRunArgs(["--set", "e4"]), "/out", io);
  const lines = (): E1Line[] => readLines(files.get("/out/e4.jsonl") ?? "");
  const summary = () => JSON.parse(files.get("/out/e4-summary.json") ?? "null") as E4Summary;
  return { run, files, sent, bodies, lines, summary, most: () => most };
}

function orders<T>(items: readonly T[]): T[][] {
  return items.length < 2 ? [[...items]] : items.flatMap((one, index) => orders([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [one, ...rest]));
}

describe("the sections of E4 at the same time", { timeout: 30_000 }, () => {
  it("run as in the product: 3 at one time, each with only the sections that it needs", async () => {
    const { run, sent, bodies, summary, most } = harness();
    await run();
    expect(sent).toEqual([OWNER, POLICY, PROPERTY, COVER]);
    expect(most()).toBe(3);
    const base = specNameIndex(input.base);
    expect(bodies.get(POLICY)).toMatchObject({ pageId: "Page1", index: base });
    expect(bodies.get(PROPERTY)).toMatchObject({ pageId: "PagePropertySchedule", index: { ...base, pages: [...base.pages, { id: "PagePropertySchedule", title: "Property Schedule", questions: [] }] } });
    const cover = JSON.stringify(bodies.get(COVER)!.index);
    expect(cover).toContain('"columns":["Postcode"]');
    expect(cover).not.toContain("ProposerName");
    expect(summary()).toMatchObject({ complete: true, failedSections: [], sections: { byState: { built: 4 } } });
  });

  it("report the time that the person waits, and not the sum of the calls", async () => {
    const { run, files } = harness();
    await run();
    const text = files.get("/out/e4.jsonl")!;
    const { durationMs } = await scoreSavedRun(text);
    const others = readLines(text).filter(({ caseId }) => !caseId.startsWith("page-")).reduce((sum, { attemptDurationsMs }) => sum + attemptDurationsMs.reduce((a, b) => a + b, 0), 0);
    // The cover starts after the property: 60 s and 40 s. The sum of the calls is 150 s.
    expect(durationMs! - others).toBe(100_000);
  });

  it("give the same build and the same score for each order of the lines", async () => {
    const { run, files, lines } = harness();
    await run();
    const [plan, ...rest] = lines();
    const read = planOf(lines(), input);
    if (!read.ok) throw new Error("no plan");
    const sections = rest.filter(({ caseId }) => caseId.startsWith("page-"));
    const others = rest.filter(({ caseId }) => !caseId.startsWith("page-"));
    const first = buildOf(read.plan, lines(), input);
    for (const order of orders(sections)) expect(buildOf(read.plan, [plan!, ...order, ...others], input)).toEqual(first);
    const back = [plan!, ...[...sections].reverse(), ...others].map((line) => JSON.stringify(line)).join("\n");
    expect((await scoreSavedRun(back)).keyScore).toEqual((await scoreSavedRun(files.get("/out/e4.jsonl")!)).keyScore);
  });

  describe("when the plan misses the need of the cover", () => {
    const missed = { plan: planWith([]), replies: { ...REPLIES, [COVER]: { operations: [addQuestion("PagePropertySchedule", "BuildingsYN")], needs: [PROPERTY], notBuilt: null } }, again: { [COVER]: REPLIES[COVER]! } };
    const AGAIN = `page-2~${COVER}~again`;

    it("run the cover again after the property, use only its second reply, and report it", async () => {
      const { run, sent, bodies, summary, files } = harness(missed);
      await run();
      expect(sent).toEqual([OWNER, POLICY, PROPERTY, COVER, COVER]);
      expect(JSON.stringify(bodies.get(COVER)!.index)).toContain('"columns":["Postcode"]');
      expect(summary()).toMatchObject({ complete: true, again: [{ sectionId: COVER, needs: [PROPERTY], result: "used" }] });
      expect(savedScoreText(await scoreSavedRun(files.get("/out/e4.jsonl")!))).toMatch(/Sections that named a need that the plan missed: 1\n.*5\.4.*needs.*5\.3/);
    });

    it("give the same build for each order of the lines, also with the second line before the first", async () => {
      const { run, lines } = harness(missed);
      await run();
      const read = planOf(lines(), input);
      if (!read.ok) throw new Error("no plan");
      const [plan, ...rest] = lines();
      const first = JSON.stringify(buildOf(read.plan, lines(), input));
      expect(first).toContain('"BuildingsYN"');
      const all = orders(rest.filter(({ caseId }) => caseId.startsWith("page-")));
      expect(all).toHaveLength(120);
      for (const order of all) expect(JSON.stringify(buildOf(read.plan, [plan!, ...order], input))).toBe(first);
    });

    it("make only the second call on a resume, and the first reply stays when that call fails", async () => {
      const files = new Map<string, string>();
      const first = harness({ ...missed, files, failAgain: true });
      await first.run();
      expect(first.lines().filter(({ caseId }) => caseId === AGAIN)).toHaveLength(1);
      expect(first.summary()).toMatchObject({ again: [{ sectionId: COVER, result: "failed" }] });
      const cut = harness({ ...missed, files: new Map([["/out/e4.jsonl", first.files.get("/out/e4.jsonl")!.split("\n").filter((line) => !line.includes("fix-")).join("\n")]]) });
      await cut.run();
      expect(cut.sent).toEqual([COVER]);
      expect(cut.summary()).toMatchObject({ complete: true, again: [{ sectionId: COVER, result: "used" }] });
      const whole = harness(missed);
      await whole.run();
      expect(cut.summary().keyScore).toEqual(whole.summary().keyScore);
    });
  });

  it("hold only the section that needs a failed one, and a second run makes only these calls", async () => {
    const first = harness({ fail: [PROPERTY] });
    await first.run();
    expect(first.sent).toEqual([OWNER, POLICY, PROPERTY]);
    expect(first.summary()).toMatchObject({ complete: false, sections: { byState: { built: 2, failed: 1, "not-run": 1 } } });
    const second = harness({ files: first.files });
    await second.run();
    expect(second.sent).toEqual([PROPERTY, COVER]);
    expect(second.summary()).toMatchObject({ complete: true, failedSections: [], sections: { byState: { built: 4 } } });
    const whole = harness();
    await whole.run();
    expect(second.summary().keyScore).toEqual(whole.summary().keyScore);
  });

  it("end when a needed section has a reply that code cannot read: the same call is not made again, and the correction goes on", async () => {
    const files = new Map<string, string>();
    const first = harness({ files, replies: { ...REPLIES, [PROPERTY]: { operations: "none" } } });
    await first.run();
    expect(first.summary()).toMatchObject({ complete: false, stopped: null, correction: { state: "ended" }, sections: { byState: { built: 2, failed: 1, "not-run": 1 } } });
    const second = harness({ files });
    await second.run();
    expect(second.sent).toEqual([]);
  });

  it("run one after the other when the needs make a circle", async () => {
    const plan = planWith([COVER]);
    const { run, sent, most, bodies } = harness({ plan });
    await run();
    expect(sent).toEqual([OWNER, POLICY, PROPERTY, COVER]);
    expect(most()).toBe(1);
    expect(JSON.stringify(bodies.get(PROPERTY)!.index)).toContain("ProposerName");
  });
});
