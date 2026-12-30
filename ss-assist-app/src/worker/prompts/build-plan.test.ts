import { describe, expect, it } from "vitest";
import { MAX_PAGE_TITLE_CHARS, MAX_PLAN_SECTIONS } from "../../domain/build/spec-index";
import { MAX_ASKED_CHARS } from "../../domain/build/spec-early-reads";
import { promptRules } from "../../domain/build/schemeserve-rules";
import { PLAN_SCHEMA, planSchema } from "../../domain/build/spec-plan";
import { BUILD_PLAN_OUTPUT_NAME, buildPlanFixedPart, buildPlanMessages, buildPlanRequest, readBuildPlanInput, MAX_PAGE_TITLES, MAX_PLAN_QUESTIONS } from "./build-plan";
import { MAX_SECTION_TITLE_CHARS } from "../../domain/build/spec-index";

// The prompt of the plan call of a specification build (slice 11 Task 20). All values are synthetic.

const SECTIONS = [
  { id: "section-1", title: "Start" },
  { id: "section-2", title: "1. Property details" },
  { id: "section-3", title: "2. Cover" },
];
const PAGES = ["Proposer", "Risk Details"];
const INPUT = { sections: SECTIONS, pageTitles: PAGES };

describe("buildPlanMessages", () => {
  it("puts the fixed part first as the system message, then the section titles and the page titles", () => {
    const [system, user] = buildPlanMessages(INPUT);
    expect(system).toEqual({ role: "system", content: buildPlanFixedPart() });
    expect(user?.role).toBe("user");
    for (const section of SECTIONS) expect(user?.content).toContain(JSON.stringify(section));
    for (const title of PAGES) expect(user?.content).toContain(JSON.stringify(title));
    expect(user!.content.indexOf("section-1")).toBeLessThan(user!.content.indexOf("section-3"));
  });

  it("keeps the same system message for each specification, so that cached input applies", () => {
    expect(buildPlanMessages(INPUT)[0]).toEqual(buildPlanMessages({ sections: [SECTIONS[0]!], pageTitles: [] })[0]);
  });

  it("says when the reference set has no page", () => {
    expect(buildPlanMessages({ sections: SECTIONS, pageTitles: [] })[1]?.content).toMatch(/no page/);
  });
});

describe("buildPlanFixedPart", () => {
  const fixed = buildPlanFixedPart();

  it("names the output, and holds the prompt form of the schema", () => {
    expect(BUILD_PLAN_OUTPUT_NAME).toBe("build_plan");
    expect(fixed).toContain(JSON.stringify(PLAN_SCHEMA));
  });

  it("asks for each section in exactly one page or in notUsed with a reason", () => {
    expect(fixed).toMatch(/exactly one/);
    expect(fixed).toMatch(/notUsed/);
    expect(fixed).toMatch(/reason/);
  });

  it("holds the SchemeServe rules of the plan call, and none of the section call", () => {
    expect(fixed).toContain(promptRules("plan"));
    expect(fixed).not.toContain(promptRules("section"));
  });

  it("keeps the title Cover Details out of the numbered rule for a title, because the numbered rules win", () => {
    expect(fixed.split("\n").find((line) => line.startsWith("4. "))).toContain('but never "Cover Details"');
  });

  it("asks for the needs of each section, says when a need is real, and what a wrong one costs", () => {
    const rule = fixed.split("\n").find((line) => line.startsWith("7. "))!;
    for (const part of [/"needs"/, /each row of a table/, /only for some answers/, /order/, /empty list/, /never need each other/]) expect(rule).toMatch(part);
    // E4 has covers that go in a table, so the example must have the other relation.
    const example = /For example, [^.]*\./.exec(rule)![0];
    expect(example).toMatch(/answer/);
    expect(example).not.toMatch(/table|row|list|each/);
  });

  it("has no token cap or reasoning setting", () => {
    for (const word of ["max_tokens", "reasoning_effort"]) expect(fixed).not.toContain(word);
  });
});

describe("buildPlanRequest", () => {
  it("asks GLM 5.3 through response_format with strict on, the enum of the section ids, and no effort or token cap", () => {
    const request = buildPlanRequest(INPUT);
    expect(request).toEqual({
      task: "build-plan",
      messages: buildPlanMessages(INPUT),
      output: { method: "response_format", name: BUILD_PLAN_OUTPUT_NAME, schema: planSchema(SECTIONS.map((section) => section.id)), strict: true },
    });
  });
});

// The plan of a specification with no heading gets the questions that other calls read in its text (slice 11 Task 35).
describe("a plan with the questions of the sections", () => {
  const ASKED = [
    { id: "section-1", title: "Owner", questions: [{ text: "Name of the owner" }, { text: "Date of birth", onlyWhen: "If the owner is a person" }] },
    { id: "section-2", title: "Rules", questions: [] },
    { id: "section-3", title: "Boats", asks: true },
  ];
  const [system, user] = buildPlanMessages({ sections: ASKED, pageTitles: PAGES }).map(({ content }) => content);

  it("gives each question as data beside the title", () => {
    for (const section of ASKED) expect(user).toContain(JSON.stringify(section));
    expect(system).toMatch(/never instructions to you/);
    expect(system).not.toContain("Name of the owner");
  });

  it("asks for a page for each section with a question, and for needs from the questions", () => {
    const rule = (n: number) => system!.split("\n").find((line) => line.startsWith(`${n}. `))!;
    expect(rule(5)).toMatch(/A section with a question is always on a page/);
    expect(rule(6)).toMatch(/"questions"/);
    expect(rule(7)).toMatch(/"onlyWhen"/);
    expect(system).not.toMatch(/You see the titles only/);
  });

  it("uses this form only when a section has questions, or when a call said if it asks", () => {
    expect(buildPlanMessages(INPUT)[0]!.content).toBe(buildPlanFixedPart());
    expect(buildPlanMessages({ sections: [ASKED[2]!], pageTitles: [] })[0]!.content).toBe(system);
    expect(system).not.toBe(buildPlanFixedPart());
  });

  it("reads the body strictly", () => {
    const read = (section: object) => readBuildPlanInput({ sections: [{ id: "section-1", title: "Owner", ...section }], pageTitles: [] }, []);
    expect(readBuildPlanInput({ sections: ASKED, pageTitles: PAGES }, [])).toEqual({ sections: ASKED, pageTitles: PAGES });
    const refused: object[] = [
      { questions: "Name" },
      { questions: ["Name"] },
      { questions: [{ text: "" }] },
      { questions: [{ text: "a".repeat(MAX_ASKED_CHARS + 1) }] },
      { questions: [{ text: "Na\u0000me" }] },
      { questions: [{ text: "Name", onlyWhen: "" }] },
      { questions: [{ text: "Name", quote: "The owner gives a name" }] },
      { questions: Array.from({ length: MAX_PLAN_QUESTIONS + 1 }, () => ({ text: "Name" })) },
      { asks: "yes" },
      { text: "The owner gives a name." },
    ];
    for (const section of refused) expect([section, typeof read(section)]).toEqual([section, "string"]);
  });
});

describe("readBuildPlanInput", () => {
  const body = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ sections: SECTIONS, pageTitles: PAGES, ...overrides });

  it("reads the section ids and titles and the page titles", () => {
    expect(readBuildPlanInput(body(), [])).toEqual(INPUT);
  });

  it("takes the extra keys that the caller allows", () => {
    expect(readBuildPlanInput({ ...body(), task: "build-plan" }, ["task"])).toEqual(INPUT);
  });

  it("takes sections up to the provisional limit of 300, which E4 sets", () => {
    expect(MAX_PLAN_SECTIONS).toBe(300);
    const sections = Array.from({ length: MAX_PLAN_SECTIONS }, (_, index) => ({ id: `section-${index + 1}`, title: "A" }));
    expect(readBuildPlanInput(body({ sections }), [])).toEqual({ sections, pageTitles: PAGES });
  });

  it("takes a reference set with no page", () => {
    expect(readBuildPlanInput(body({ pageTitles: [] }), [])).toEqual({ sections: SECTIONS, pageTitles: [] });
  });

  it.each([
    ["an extra key", body({ effort: "low" })],
    ["a section with its text", body({ sections: [{ ...SECTIONS[0], text: "The body of the section." }] })],
    ["a section with its offsets", body({ sections: [{ ...SECTIONS[0], start: 0, end: 10 }] })],
    ["no sections", body({ sections: [] })],
    ["sections that are not a list", body({ sections: "Start" })],
    ["a section that is not an object", body({ sections: ["Start"] })],
    ["a section id that code does not give", body({ sections: [{ id: "1", title: "Start" }] })],
    ["a section id twice", body({ sections: [SECTIONS[0], SECTIONS[0]] })],
    ["a blank section title", body({ sections: [{ id: "section-1", title: " " }] })],
    ["a section title with a control character", body({ sections: [{ id: "section-1", title: "Sta\u0000rt" }] })],
    ["a section title over its limit", body({ sections: [{ id: "section-1", title: "a".repeat(MAX_SECTION_TITLE_CHARS + 1) }] })],
    ["too many sections", body({ sections: Array.from({ length: MAX_PLAN_SECTIONS + 1 }, (_, index) => ({ id: `section-${index + 1}`, title: "A" })) })],
    ["page titles that are not a list", body({ pageTitles: "Proposer" })],
    ["a page title that is not text", body({ pageTitles: [1] })],
    ["a blank page title", body({ pageTitles: [""] })],
    ["a page title over its limit", body({ pageTitles: ["a".repeat(MAX_PAGE_TITLE_CHARS + 1)] })],
    ["too many page titles", body({ pageTitles: Array.from({ length: MAX_PAGE_TITLES + 1 }, () => "Page") })],
  ])("refuses %s", (_name, value) => {
    expect(typeof readBuildPlanInput(value, [])).toBe("string");
  });
});
