import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_CHECKS } from "../checks/run-checks";
import { RULE_FILES, SCHEMESERVE_RULES, type SchemeServeRule, promptRules } from "./schemeserve-rules";
import { NOTE_RULE_IDS } from "./spec-rule-notes";

// The SchemeServe rules of a specification build (slice 11 Task 29).

const RULES: readonly SchemeServeRule[] = SCHEMESERVE_RULES;

// The copy to the Workers repo has no docs of this repo.
const DOCS = new URL("../../../../docs/", import.meta.url);
const inAssistRepo = existsSync(new URL("rewrite-brief.md", DOCS));

describe("SCHEMESERVE_RULES", () => {
  it("has one record for each id, each with a text, a call, and a place that applies it", () => {
    expect(new Set(RULES.map(({ id }) => id)).size).toBe(RULES.length);
    for (const { id, text, calls, prompt, code } of RULES) {
      expect(text.trim(), id).not.toBe("");
      expect(calls.length, id).toBeGreaterThan(0);
      expect(prompt !== undefined || code !== undefined, id).toBe(true);
    }
  });

  it("names a check that exists for each rule that a check of the set applies", () => {
    const checks = RULES.flatMap(({ code }) => (code?.kind === "check" ? [code.id] : []));
    expect(checks.length).toBeGreaterThan(0);
    for (const id of checks) expect(ALL_CHECKS.map((check) => check.id)).toContain(id);
  });

  it("has a finder for each rule that gives a note, and no other finder", () => {
    expect(RULES.filter(({ code }) => code?.kind === "note").map(({ id }) => id).sort()).toEqual([...NOTE_RULE_IDS].sort());
  });

  it.skipIf(!inAssistRepo)("names a heading that its source file has", () => {
    const headings = new Map(
      Object.entries(RULE_FILES).map(([key, name]) => [key, readFileSync(new URL(`schemeserve-rules/${name}`, DOCS), "utf8").split("\n").flatMap((line) => /^#{1,6} (.+)$/.exec(line)?.[1] ?? [])]),
    );
    for (const { id, source } of RULES) expect(headings.get(source.file), id).toContain(source.section);
  });

  it.skipIf(!inAssistRepo)("has each rule in docs/schemeserve-rules.md", () => {
    const doc = readFileSync(new URL("schemeserve-rules.md", DOCS), "utf8");
    const listed = [...doc.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]);
    expect(listed).toEqual(RULES.map(({ id }) => id));
  });
});

describe("promptRules", () => {
  const plan = promptRules("plan");
  const section = promptRules("section");

  it("gives each call its own rules only, one for each line", () => {
    for (const [call, text] of [["plan", plan], ["section", section]] as const) {
      const own = RULES.filter((rule) => rule.prompt === "list" && rule.calls.includes(call));
      expect(own.length).toBeGreaterThan(0);
      expect(text.split("\n").filter((line) => line.startsWith("- "))).toEqual(own.map((rule) => `- ${rule.text}`));
    }
  });

  it("gives the page order to the plan call, and not to the section call", () => {
    const order = RULES.find(({ id }) => id === "page-order")!.text;
    expect(plan).toContain(order);
    expect(section).not.toContain(order);
  });

  it("stays compact", () => {
    expect(plan.length).toBeLessThan(2000);
    expect(section.length).toBeLessThan(5000);
  });
});
