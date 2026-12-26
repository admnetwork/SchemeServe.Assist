import { describe, expect, it } from "vitest";
import { divideText } from "../../src/domain/build/spec-divide";
import { planSchema, type SpecPlan } from "../../src/domain/build/spec-plan";
import { FakeAi, choicesReply, withUsage } from "../../test/fake-ai";
import { e4InputHash, PRODUCT_EFFORTS } from "../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo } from "../runner";
import worker from "../worker";
import { loadE4 } from "./build";
import { specFile, scoreSavedRun, savedScoreText } from "./saved";

// The runner and the offline scorer with the specification in plain language. No test calls a real model.

const input = loadE4("plain-pdf");
// The fake call for the sections gives no place, so code cuts the text.
const { sections } = divideText(input.sections.map(({ text }) => text).join(""), null);
const ids = sections.map(({ id }) => id);
const PLAN: SpecPlan = { pages: [{ title: "Client Details", sectionIds: ids }], notUsed: [] };
const REPLY = {
  operations: [{ op: "add-question", page: "Page1", question: { formName: "ProposerName", controlType: "Client.CompanyName", text: "Proposer name", required: true, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true } }],
  notBuilt: "Does the policy term have other choices than 12 months?",
};

const NOTHING = { operations: [], notBuilt: "Does the policy term have other choices than 12 months?", conditions: [], needs: [] };

function harness(files = new Map<string, string>()) {
  const bodies: unknown[] = [];
  const reply = (value: unknown) => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) });
  const values: Record<string, unknown> = { build_plan: PLAN, build_sections: { subjects: [] }, build_checklist: { questions: [] }, build_suggest: { suggestions: [], notes: [] } };
  let clock = 0;
  const io: CommandIo = {
    fetch: (url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      const run = (model: string, inputs: Record<string, unknown>) => {
        const { name } = (inputs.response_format as { json_schema: { name: string } }).json_schema;
        const page = JSON.stringify(inputs.messages).includes("We need the proposer's name") ? REPLY : NOTHING;
        return new FakeAi([reply(name === "build_page" ? page : values[name])]).run(model, inputs);
      };
      return worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" });
    },
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    progress: () => undefined,
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "",
    ownPid: 1,
  };
  return { files, bodies, run: (...argv: string[]) => runCommand(parseRunArgs(["--set", "e4", ...argv]), "/out", io) };
}

describe("eval:e4 --spec", () => {
  it("runs the plain specification into files of its own, with a hash of its own", async () => {
    const { files, bodies, run } = harness();
    expect(await run("--spec", "plain-pdf")).toEqual({ resultsFile: "/out/e4-plain-pdf.jsonl", summaryFile: "/out/e4-plain-pdf-summary.json" });
    expect([...files.keys()].filter((file) => !file.startsWith("/out/e4-plain-pdf"))).toEqual([]);
    expect(JSON.stringify(bodies)).toContain("We need the proposer's name");
    const lines = readLines(files.get("/out/e4-plain-pdf.jsonl")!);
    const hashes = await Promise.all((["tables", "plain", "plain-pdf"] as const).map((spec) => e4InputHash(loadE4(spec), PRODUCT_EFFORTS)));
    expect(new Set(hashes).size).toBe(3);
    expect(new Set(lines.map(({ promptHash }) => promptHash))).toEqual(new Set([hashes[2]]));
    expect(JSON.parse(files.get("/out/e4-plain-pdf-summary.json")!)).toMatchObject({ spec: "plain-pdf", complete: true, keyScore: { built: { of: 63, passed: 1 } } });
  });

  it("scores the saved run with the five marks and the reasons of the plain form", async () => {
    const { files, run } = harness();
    await run("--spec", "plain-pdf");
    const text = files.get("/out/e4-plain-pdf.jsonl")!;
    const saved = await scoreSavedRun(text, undefined, "plain-pdf");
    expect(saved).toMatchObject({ spec: "plain-pdf", sameInputs: true, complete: true });
    expect(saved.passMarks.map(({ id, state }) => [id, state])).toEqual([["basic", "fail"], ["named", "to-check"], ["invented", "pass"], ["conditions", "pass"], ["minutes", "pass"]]);
    expect(saved.keyScore.missingWithReason.find(({ ref }) => ref === "Q11")?.statement).toBe(REPLY.notBuilt);
    const report = savedScoreText(saved);
    expect(report).toContain("Specification: plain-pdf");
    expect(report).toMatch(/FAIL\. Basic questions that are missing: 50\./);
    expect(report).toContain("Basic questions: approved by Nic on 2026-12-26. The approval is provisional. Ask Nic again, with detail, at the first scored results.");
    expect(report).toContain("Built: 1 of 63, for information. 1 of them have no fault.");
    expect(report).toContain(`| Q11 Policy term | The term of the policy should be picked from a list, and 12 months is our standard. | The build does not have it. It says: "${REPLY.notBuilt}" | It sets the end of the policy.`);
    // The scorer does not take the lines for a run of the first specification.
    expect((await scoreSavedRun(text)).sameInputs).toBe(false);
  });

  it("takes the option for E4 only, and only a known name", () => {
    expect(parseRunArgs(["--set", "e4"])).not.toHaveProperty("spec");
    expect(parseRunArgs(["--set", "e4", "--spec", "plain"]).spec).toBe("plain");
    expect(() => parseRunArgs(["--set", "e4", "--spec", "prose"])).toThrow("--spec takes tables, plain, plain-pdf, or motor-trade-pdf.");
    expect(() => parseRunArgs(["--set", "e1", "--spec", "plain"])).toThrow("--spec needs --set e4.");
  });
});

describe("the file of a saved run", () => {
  const inFolder = (...names: string[]) => (name: string) => names.includes(name);
  it("finds the specification from the name of the file", () => {
    expect(specFile(inFolder("e4.jsonl", "e4-suggest.jsonl"))).toEqual({ spec: "tables", file: "e4.jsonl", suggestFile: "e4-suggest.jsonl" });
    expect(specFile(inFolder("e4-plain-pdf.jsonl"))).toEqual({ spec: "plain-pdf", file: "e4-plain-pdf.jsonl", suggestFile: "e4-plain-pdf-suggest.jsonl" });
  });
  it("asks for the name when the folder has two runs, and says when it has none", () => {
    const two = inFolder("e4.jsonl", "e4-plain.jsonl");
    expect(() => specFile(two)).toThrow("The folder has more than one run: tables, plain. Give --spec.");
    expect(specFile(two, "plain").file).toBe("e4-plain.jsonl");
    expect(() => specFile(two, "plain-pdf")).toThrow("The folder has no e4-plain-pdf.jsonl.");
    expect(() => specFile(two, "prose")).toThrow("--spec takes tables, plain, plain-pdf, or motor-trade-pdf.");
    expect(() => specFile(inFolder())).toThrow("The folder has no saved run of E4.");
  });
});

it("gives a plan schema for the sections of the plain specification", () => {
  expect(JSON.stringify(planSchema(ids))).toContain(ids[0]);
});
