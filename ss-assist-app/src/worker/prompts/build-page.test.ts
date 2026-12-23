import { describe, expect, it } from "vitest";
import { PAGE_REPLY_SCHEMA, pageReplySchema } from "../../domain/build/spec-build";
import { RESERVED_NAMES } from "../../domain/question-set/reserved-names";
import {
  BUILD_PAGE_OUTPUT_NAME,
  MAX_INDEX_NAMES,
  MAX_INDEX_PAGES,
  MAX_PAGE_SECTIONS,
  MAX_SECTION_TEXT_CHARS,
  buildPageFixedPart,
  buildPageMessages,
  buildPageRequest,
  readBuildPageInput,
  type BuildPageInput,
} from "./build-page";

// The prompt of the page call of a specification build (slice 11 Task 21). All values are synthetic.

const SECTIONS = [
  { id: "section-2", title: "1. Property details", text: "1. Property details\nAsk the year the building was built.\n" },
  { id: "section-3", title: "2. Walls", text: "2. Walls\nAsk the wall type: brick or timber.\n" },
];
const INDEX = {
  pages: [
    { id: "Page1", title: "Proposer", postQuote: false },
    { id: "PageUnderwriting", title: "Endorsements", postQuote: true },
  ],
  formNames: ["ProposerName", "ProposerDob"],
};
const INPUT: BuildPageInput = { pageTitle: "Property", sections: SECTIONS, index: INDEX };

describe("buildPageMessages", () => {
  it("puts the fixed part first as the system message, then the name index, the page, and the text of its sections", () => {
    const [system, user] = buildPageMessages(INPUT);
    expect(system).toEqual({ role: "system", content: buildPageFixedPart() });
    const content = user!.content;
    expect(user?.role).toBe("user");
    expect(content).toContain(JSON.stringify(INDEX.pages));
    expect(content).toContain(JSON.stringify(INDEX.formNames));
    expect(content).toContain(JSON.stringify("Property"));
    for (const section of SECTIONS) expect(content).toContain(JSON.stringify(section));
    expect(content.indexOf("ProposerName")).toBeLessThan(content.indexOf("section-2"));
    expect(content.indexOf("section-2")).toBeLessThan(content.indexOf("section-3"));
  });

  it("keeps the same system message for each page, so that cached input applies", () => {
    expect(buildPageMessages(INPUT)[0]).toEqual(buildPageMessages({ ...INPUT, pageTitle: "Cover", sections: [SECTIONS[0]!] })[0]);
  });
});

describe("buildPageFixedPart", () => {
  const fixed = buildPageFixedPart();

  it("names the output, and holds the prompt form of the schema", () => {
    expect(BUILD_PAGE_OUTPUT_NAME).toBe("build_page");
    expect(fixed).toContain(JSON.stringify(PAGE_REPLY_SCHEMA));
  });

  it("asks for the section id of each operation, and a reason for each section that the page does not build", () => {
    expect(fixed).toMatch(/sectionId/);
    expect(fixed).toMatch(/notBuilt/);
    expect(fixed).toMatch(/reason/);
  });

  it("asks for a table with its columns, and keeps triggers and risk groups in notBuilt", () => {
    expect(fixed).toContain('"add-table"');
    const notBuilt = fixed.split("\n").find((line) => line.includes('Put a section in "notBuilt" only'))!;
    for (const word of ["a rule", "a trigger", "a risk group"]) expect(notBuilt).toContain(word);
    expect(notBuilt).not.toMatch(/table|column/);
  });

  it("asks for null, not a guess, for a key question, a link text, or a row limit that the specification does not give", () => {
    for (const field of ["keyColumn", "linkText", "rowLimit"]) expect(fixed).toMatch(new RegExp(`"${field}"[^\n]*null`));
  });

  it("asks for one TextArea column for a table inside a row, with each part named in its text, and a type that a TableControl permits", () => {
    const nested = fixed.split("\n").find((line) => line.includes("A table cannot hold a table"))!;
    expect(nested).toContain("TextArea");
    expect(nested).toMatch(/name each part .* in the text of that column/);
    expect(nested).toContain('"YesNoDropDown"');
    expect(nested).not.toContain('"YesNo"');
  });

  it("gives the largest row limit of a TableControl, and says that the case of a name does not count", () => {
    expect(fixed).toMatch(/TableControl has at most 200 rows/);
    expect(fixed).toMatch(/differ only in case are equal/);
  });

  it("names each reserved form name that a name of the build can have, and no other name", () => {
    const line = fixed.split("\n").find((item) => item.includes("SchemeServe keeps these names"))!;
    const named = [...line.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
    // Rule 13 permits letters and digits only, with a letter first. SchemeServe joins the name of a table and the name of
    // a column with one underscore. Each other reserved name breaks that rule.
    const possible = RESERVED_NAMES.filter((name) => /^[a-z][a-z0-9]*(_[a-z][a-z0-9]*)?$/i.test(name));
    expect(possible.length).toBeGreaterThan(50);
    expect([...named].sort()).toEqual([...new Set(possible)].sort());
    expect(named).toContain("CorrespondenceAddress");
    expect(named).toContain("DD_Amount");
  });

  it("asks for another form name when the natural one is reserved, and keeps the question and its control type", () => {
    const line = fixed.split("\n").find((item) => item.includes("natural form name"))!;
    expect(line).toMatch(/keep the question/);
    expect(line).toContain('"Client."');
    expect(line).toMatch(/do not add a question for a part/i);
  });

  it("says that the list of pages leaves out Core's own pages, and that a page with such a title is a new page", () => {
    const line = fixed.split("\n").find((item) => item.includes("PageCalculation"))!;
    expect(line).toContain("PageUnderwriting");
    expect(line).toMatch(/never add a question/i);
    expect(line).toMatch(/same title/);
  });

  it("has no token cap or reasoning setting", () => {
    for (const word of ["max_tokens", "reasoning_effort"]) expect(fixed).not.toContain(word);
  });
});

describe("buildPageRequest", () => {
  it("asks GLM 5.3 through response_format with strict on, the enum of the page's section ids, and no effort or token cap", () => {
    expect(buildPageRequest(INPUT)).toEqual({
      task: "build-page",
      messages: buildPageMessages(INPUT),
      output: { method: "response_format", name: BUILD_PAGE_OUTPUT_NAME, schema: pageReplySchema(["section-2", "section-3"]), strict: true },
    });
  });
});

describe("readBuildPageInput", () => {
  const body = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ pageTitle: "Property", sections: SECTIONS, index: INDEX, ...overrides });

  it("reads the page title, the sections with their text, and the name index", () => {
    expect(readBuildPageInput(body(), [])).toEqual(INPUT);
  });

  it("takes the extra keys that the caller allows", () => {
    expect(readBuildPageInput({ ...body(), task: "build-page" }, ["task"])).toEqual(INPUT);
  });

  it("takes a set with no page and no form name", () => {
    const index = { pages: [], formNames: [] };
    expect(readBuildPageInput(body({ index }), [])).toEqual({ ...INPUT, index });
  });

  it("takes a section text with line ends and tabs, up to its limit", () => {
    const sections = [{ ...SECTIONS[0], text: `a\tb\r\n${"c".repeat(MAX_SECTION_TEXT_CHARS - 5)}` }];
    expect(readBuildPageInput(body({ sections }), [])).toEqual({ ...INPUT, sections });
  });

  it.each([
    ["an extra key", body({ effort: "low" })],
    ["no page title", body({ pageTitle: "" })],
    ["a page title with a control character", body({ pageTitle: "Pro\u0000perty" })],
    ["a page title over its limit", body({ pageTitle: "a".repeat(201) })],
    ["no sections", body({ sections: [] })],
    ["too many sections", body({ sections: Array.from({ length: MAX_PAGE_SECTIONS + 1 }, (_, index) => ({ id: `section-${index + 1}`, title: "A", text: "A" })) })],
    ["a section with no text", body({ sections: [{ id: "section-2", title: "A" }] })],
    ["a section with an extra field", body({ sections: [{ ...SECTIONS[0], start: 0 }] })],
    ["a section id that code does not give", body({ sections: [{ ...SECTIONS[0], id: "2" }] })],
    ["a section id twice", body({ sections: [SECTIONS[0], SECTIONS[0]] })],
    ["a blank section title", body({ sections: [{ ...SECTIONS[0], title: " " }] })],
    ["a section text that is not text", body({ sections: [{ ...SECTIONS[0], text: 1 }] })],
    ["a section text over its limit", body({ sections: [{ ...SECTIONS[0], text: "a".repeat(MAX_SECTION_TEXT_CHARS + 1) }] })],
    ["no index", body({ index: undefined })],
    ["an index with an extra field", body({ index: { ...INDEX, lookups: [] } })],
    ["an index page with an extra field", body({ index: { ...INDEX, pages: [{ ...INDEX.pages[0], questions: [] }] } })],
    ["an index page with a blank id", body({ index: { ...INDEX, pages: [{ ...INDEX.pages[0], id: "" }] } })],
    ["an index page with no post-quote mark", body({ index: { ...INDEX, pages: [{ id: "Page1", title: "Proposer" }] } })],
    ["too many index pages", body({ index: { ...INDEX, pages: Array.from({ length: MAX_INDEX_PAGES + 1 }, (_, index) => ({ id: `Page${index}`, title: "A", postQuote: false })) } })],
    ["a form name that is not text", body({ index: { ...INDEX, formNames: [1] } })],
    ["a blank form name", body({ index: { ...INDEX, formNames: [""] } })],
    ["too many form names", body({ index: { ...INDEX, formNames: Array.from({ length: MAX_INDEX_NAMES + 1 }, (_, index) => `Name${index}`) } })],
  ])("refuses %s", (_name, value) => {
    expect(typeof readBuildPageInput(value, [])).toBe("string");
  });
});
