import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { specChecklist } from "../../../src/domain/build/spec-checklist";
import { divideText } from "../../../src/domain/build/spec-divide";
import type { SpecPlan } from "../../../src/domain/build/spec-plan";
import { specSections } from "../../../src/domain/build/spec-sections";
import { quoteFinder } from "../../../src/domain/ingest/facts";
import { readPdf, type PdfJsLib } from "../../../src/jobs/submission/pdf-text";
import { FakeAi, choicesReply, withUsage } from "../../../test/fake-ai";
import { e4InputHash, PRODUCT_EFFORTS } from "../../prompt";
import { parseRunArgs, readLines, runCommand, type CommandIo } from "../../runner";
import worker from "../../worker";
import { E4_SPECS, loadE4, type E4SpecName } from "../build";
import { prosePdf } from "../plain-pdf";
import { savedScoreText, scoreSavedRun, specFile } from "../saved";
import { ANSWER_KEY, GROUPS, HIDDEN_NEEDS } from "./answer-key";
import { isSecond, SECOND_SPEC } from "./name";
import { SECOND_TRACE } from "./subject";
import transcript from "./specification-pdf.txt?raw";
import text from "./specification.txt?raw";
import { ACCEPTED, MORE_WORDS } from "./words";

// The files, the runner, and the offline scorer of the second specification. No test calls a real model.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

describe("the PDF of the second specification", () => {
  it("is current, and the reader of the product loses no word", async () => {
    const bytes = prosePdf(text);
    expect(Buffer.compare(readFileSync(fileURLToPath(new URL("./specification.pdf", import.meta.url))), Buffer.from(bytes))).toBe(0);
    const read = await readPdf(new Blob([bytes]), legacy);
    if (!read.ok) throw new Error(read.reason);
    expect(read.unread).toEqual([]);
    expect(`${read.text}\n`).toBe(transcript);
    const words = (one: string) => one.replace(/^Page \d+$/gm, "").split(/\s+/).filter(Boolean).join(" ");
    expect(words(read.text)).toBe(words(text));
  });

  it("holds the quote of each question, and the form finds it in the transcript", () => {
    const find = quoteFinder(transcript);
    const quotes = [...Object.entries(SECOND_TRACE.quotes).map(([ref, quote]) => ({ ref, quote })), ...GROUPS.map(({ name, quote }) => ({ ref: name, quote })), ...HIDDEN_NEEDS.map(({ id, quote }) => ({ ref: id, quote }))];
    expect(quotes.filter(({ quote }) => find(quote) === null).map(({ ref }) => ref)).toEqual([]);
    // The pieces of a quote are the quote of the key.
    expect(ANSWER_KEY.filter(({ ref, quote }) => [SECOND_TRACE.quotes[ref]!].flat().join(" ") !== quote).map(({ ref }) => ref)).toEqual([]);
  });

  it("has no heading and no table that code can read, so the run finds the sections with a call", () => {
    expect(specSections(transcript).map(({ title }) => title)).toEqual(["Start"]);
    expect(specChecklist(specSections(transcript)).sections.flatMap(({ items }) => items)).toEqual([]);
  });
});

it("has words for questions of the key only", () => {
  const refs = ANSWER_KEY.map(({ ref }) => ref);
  expect([...Object.keys(MORE_WORDS), ...Object.keys(ACCEPTED)].filter((ref) => !refs.includes(ref))).toEqual([]);
});

const { sections } = divideText(loadE4(SECOND_SPEC).sections.map((section) => section.text).join(""), null);
const PLAN: SpecPlan = { pages: [{ title: "Client Details", sectionIds: sections.map(({ id }) => id) }], notUsed: [] };
const QUESTION = { formName: "BusinessName", controlType: "Client.CompanyName", text: "Name of the business", required: true, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
const REPLY = { operations: [{ op: "add-question", page: "Page1", question: QUESTION }], notBuilt: "Which answers must the main activity have?" };
const NOTHING = { operations: [], notBuilt: "Which answers must the main activity have?", conditions: [], needs: [] };
const SUGGESTIONS = { suggestions: [], notes: [] };

function harness() {
  const files = new Map<string, string>();
  const reply = (value: unknown) => ({ reply: withUsage(choicesReply(JSON.stringify(value)), 1000, 50) });
  const values: Record<string, unknown> = { build_plan: PLAN, build_sections: { subjects: [] }, build_checklist: { questions: [] }, build_suggest: SUGGESTIONS };
  let clock = 0;
  const io: CommandIo = {
    fetch: (url, init) => {
      const run = (model: string, inputs: Record<string, unknown>) => {
        const { name } = (inputs.response_format as { json_schema: { name: string } }).json_schema;
        const page = JSON.stringify(inputs.messages).includes("We need the name of the business") ? REPLY : NOTHING;
        return new FakeAi([reply(name === "build_page" ? page : values[name])]).run(model, inputs);
      };
      return worker.fetch(new Request(url, init), { AI: { run }, AI_MODEL: "@cf/zai-org/glm-5.3" });
    },
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    progress: () => undefined,
    read: (path) => files.get(path),
    append: (path, more) => void files.set(path, (files.get(path) ?? "") + more),
    write: (path, more) => void files.set(path, more),
    processes: () => "",
    ownPid: 1,
  };
  return { files, run: () => runCommand(parseRunArgs(["--set", "e4", "--spec", SECOND_SPEC]), "/out", io) };
}

describe("eval:e4 --spec motor-trade-pdf", () => {
  it("has files and a hash of its own, and the scorer uses the second key", async () => {
    const { files, run } = harness();
    expect(await run()).toEqual({ resultsFile: "/out/e4-motor-trade-pdf.jsonl", summaryFile: "/out/e4-motor-trade-pdf-summary.json" });
    expect([...files.keys()].filter((file) => !file.startsWith("/out/e4-motor-trade-pdf"))).toEqual([]);
    const names = Object.keys(E4_SPECS) as E4SpecName[];
    const hashes = await Promise.all(names.map((spec) => e4InputHash(loadE4(spec), PRODUCT_EFFORTS)));
    expect(new Set(hashes).size).toBe(4);
    const lines = files.get("/out/e4-motor-trade-pdf.jsonl")!;
    expect(new Set(readLines(lines).map(({ promptHash }) => promptHash))).toEqual(new Set([hashes[names.findIndex(isSecond)]]));
    // The build has one question of the key. The box for notes that each new scheme has answers another one.
    expect(JSON.parse(files.get("/out/e4-motor-trade-pdf-summary.json")!)).toMatchObject({ spec: SECOND_SPEC, complete: true, keyScore: { approved: null, built: { of: 66, passed: 2 } } });

    const found = specFile((name) => files.has(`/out/${name}`));
    expect(found).toEqual({ spec: SECOND_SPEC, file: "e4-motor-trade-pdf.jsonl", suggestFile: "e4-motor-trade-pdf-suggest.jsonl" });
    const saved = await scoreSavedRun(lines, files.get(`/out/${found.suggestFile}`), SECOND_SPEC);
    expect(saved).toMatchObject({ spec: SECOND_SPEC, sameInputs: true, complete: true });
    expect(saved.passMarks.map(({ id, state }) => [id, state])).toEqual([["basic", "fail"], ["named", "to-check"], ["invented", "pass"], ["conditions", "pass"], ["minutes", "pass"]]);
    expect(saved.suggestions?.score?.missed).toEqual(HIDDEN_NEEDS.map(({ about }) => about));
    const report = savedScoreText(saved);
    expect(report).toContain("Key: a draft that no expert approved");
    expect(report).toContain("Basic questions: a draft. No expert approved the key of this specification.");
    expect(report).toMatch(/FAIL\. Basic questions that are missing: 55\./);
    expect(report).toContain("Suggestions: found 0 of 6 cases.");
    expect(report).toContain('| B10 Main activity | whichever brings in the most money');
  });
});
