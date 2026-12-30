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

  it("gives the rules of a section to the correction call, with no field that its reply does not have", () => {
    const correction = promptRules("correction");
    expect(correction).not.toContain("notBuilt");
    for (const { id, text, calls, prompt } of RULES) if (prompt === "list" && calls.includes("section") && !text.includes("notBuilt")) expect(correction, id).toContain(text);
    expect(correction).toContain("use Client.CompanyName");
    expect(correction).toContain("Do not add a question for the premium");
    expect(correction).toContain("each column of a TableControl");
  });

  it("stays compact", () => {
    expect(plan.length).toBeLessThan(2000);
    expect(section.length).toBeLessThan(5000);
  });
});

// The meaning of the rules that can change a quote or lose a question. promptRules builds both sides of the tests above,
// so only a fixed text finds a rule with a reversed meaning.
describe("the meaning of the rules", () => {
  const line = (id: string) => RULES.find((rule) => rule.id === id)?.text ?? "";
  const PINS: [string, string[]][] = [
    ["page-order", ["the client details, then the questions about the policy and the main risks, then the optional covers, then the claims history, then other information."]],
    ["no-cover-details-title", ['Do not give a page the title "Cover Details".']],
    ["specification-system-id", ["use it as the form name if the numbered rules permit it"]],
    ["yes-no-suffix", ["End the form name that you choose for a yes or no question or column with YN"]],
    ["client-types", ["use each of these types for one question only", "does not give the control types of the set so far", "use a type with no link to the client"]],
    ["client-person-or-company", ["asks for one name, use Client.CompanyName", 'name this doubt in "notBuilt"']],
    ["start-date-type", ["Use InceptionDate for the start date of the policy, for one question only.", "use DatePicker for the new question", "Use ExpiryDate for the date on which something expires", "Use DatePicker for a date that has no type of its own"]],
    ["several-answers", ["add one CheckBox question or column for each answer", "A TableControl cannot have a CheckBox, so use a YesNoDropDown column"]],
    ["repeated-items", ["Use a MultiPage for insured items that repeat", "Use a TableControl for records of the policy that repeat"]],
    ["neutral-text", ["leave that note out of the text", "Keep the words of a declaration that the person must confirm."]],
    ["no-broker-identity", ["Do not add a question about the broker that the specification does not ask for.", "When it asks for one, such as the name of the broker, add it"]],
    ["cover-per-item", ["applies to each item of a MultiPage", "has the sum insured or the value of that cover", 'add the question there as a column with "add-columns"', "Each other cover is one question on the page to build."]],
    ["cover-details-follow", ["When this section asks for a detail of an optional cover", "Do not add a detail that the set so far has."]],
    [
      "required-by-default",
      [
        'Set "required" to true for each question and column that the specification requires, and to false for each one that it makes optional.',
        "This also applies to a column of a MultiPage.",
        "When the specification does not say it, set it to true for a question that it asks in every case.",
        "For a question that you give a condition in \"conditions\", set it to true when a person must answer it when it shows, because SchemeServe asks for no answer of a hidden question.",
        'When you cannot give its condition, set it to false and name the condition in "notBuilt".',
        "Set it to false for each column of a TableControl",
        "Only a condition on another column of its table permits true for such a column.",
      ],
    ],
    ["no-prompt-option", ['Do not give a prompt such as "- Select -" as an option, also when the specification lists it.']],
    ["no-calculated-value", ["that SchemeServe calculates for this quote", "When the person enters the value", "add the question", 'Name each one that you leave out in "notBuilt".']],
    ["no-total-type", ["Do not use the control type Total."]],
  ];

  it.each(PINS)("of %s", (id, texts) => {
    for (const text of texts) expect(line(id)).toContain(text);
  });

  it("puts the specification before the list, and the numbered rules before both", () => {
    const lead =
      "How a SchemeServe person builds a question set. When the specification asks for something else, the specification wins, unless the rule says that it does not. The numbered rules win over these rules, except where a numbered rule names an exception:";
    for (const call of ["plan", "section"] as const) expect(promptRules(call).split("\n")[0]).toBe(lead);
  });

  // Nic, 2026-12-24: required or optional follows the specification with no exception, and only Core gives an exception.
  it("makes no column of a MultiPage and no table optional against the specification", () => {
    expect(line("required-by-default")).not.toMatch(/MultiPage that|first row|for a table\./);
  });

  it("assumes no length of a policy", () => {
    for (const { id, text } of RULES) expect(text, id).not.toMatch(/\b12\b|\btwelve\b|\bmonths?\b|\bannual\b/i);
  });

  it("has no page for declarations in the order, because only one example product shows it", () => {
    expect(line("page-order")).not.toMatch(/declaration/i);
  });
});
