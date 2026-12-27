import { promptRules } from "../../domain/build/schemeserve-rules";
import { describe, expect, it } from "vitest";
import { SECTION_REPLY_SCHEMA, parseSectionReply, sectionReplySchema } from "../../domain/build/spec-build";
import { RESERVED_NAMES } from "../../domain/question-set/reserved-names";
import {
  BUILD_PAGE_OUTPUT_NAME,
  MAX_INDEX_NAMES,
  MAX_INDEX_PAGES,
  MAX_SECTION_TEXT_CHARS,
  buildPageFixedPart,
  buildPageMessages,
  buildPageRequest,
  readBuildPageInput,
  type BuildPageInput,
  QUESTION_TEXT_RULE,
} from "./build-page";

// The prompt of the section call of a specification build (slice 11 Tasks 21 and 28). All values are synthetic.

const SECTION = { title: "1. Property details", text: "1. Property details\nAsk the year the building was built.\n" };
const INDEX = {
  pages: [
    { id: "Page1", title: "Proposer", questions: ["ProposerName", { table: "Partners", type: "MultiPage", columns: ["Surname"] }, "ProposerDob"] },
    { id: "PageCover", title: "", questions: [] },
  ],
  otherNames: ["TotalPremium"],
};
const INPUT: BuildPageInput = { pageTitle: "Property", pageId: null, section: SECTION, index: INDEX };

describe("buildPageMessages", () => {
  it("puts the fixed part first as the system message, then the name index, the page, and the text of the section", () => {
    const [system, user] = buildPageMessages(INPUT);
    expect(system).toEqual({ role: "system", content: buildPageFixedPart() });
    expect(user?.role).toBe("user");
    const parts = [JSON.stringify(INDEX.pages), JSON.stringify(INDEX.otherNames), JSON.stringify({ title: "Property", id: null }), JSON.stringify(SECTION)];
    const places = parts.map((part) => user!.content.indexOf(part));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("keeps the same system message for each section, so that cached input applies", () => {
    expect(buildPageMessages(INPUT)[0]).toEqual(buildPageMessages({ ...INPUT, pageTitle: "Cover", pageId: "PageCover", section: { title: "2. Walls", text: "" } })[0]);
  });
});

describe("buildPageFixedPart", () => {
  const fixed = buildPageFixedPart();

  it("names the output, and holds the prompt form of the schema", () => {
    expect(BUILD_PAGE_OUTPUT_NAME).toBe("build_page");
    expect(fixed).toContain(JSON.stringify(SECTION_REPLY_SCHEMA));
  });

  it("asks for a reason for each part that gives no change, also beside changes", () => {
    const line = fixed.split("\n").find((item) => item.includes('"notBuilt" is null when'))!;
    for (const word of ["a referral or decline rule", "a validation", "a risk group"]) expect(line).toContain(word);
    // The build can make a condition since Task 31.
    expect(line).not.toContain("a trigger");
    expect(line).toMatch(/Give the changes for each other part/);
  });

  // Nic, 2026-12-24: build what the specification asks for, and let the underwriter decide.
  it("asks to build a part that looks odd, and to say why it is odd", () => {
    expect(fixed).toMatch(/When a part looks odd, .* build it as the specification asks, and say in "notBuilt" why it is odd/);
  });

  it("asks for the question on the page when no table for it exists yet", () => {
    expect(fixed).toMatch(/table that the set does not have, .* add them to the page to build, and name that table in "notBuilt"/);
  });

  // Task 39: the sections run at the same time, so a section does not see each question of the set.
  it("says which questions the call sees, and asks for no own question for an answer that it cannot see", () => {
    expect(fixed).not.toMatch(/own call, in order/);
    expect(fixed).toMatch(/shows the questions of the sections that this section needs/);
    expect(fixed).toMatch(/at the same time/);
    const line = fixed.split("\n").find((item) => item.includes("cannot see"))!;
    expect(line).toMatch(/do not add a question of your own/i);
    expect(line).toMatch(/say in "notBuilt"/);
    // "If there is an alarm, ask its type" can be the only text about the alarm.
    // A question that only the text of the section implies is a suggestion (Task 34).
    expect(line).toMatch(/say in "notBuilt" which answer it needs\.$/);
  });

  it("says when to name a section in the needs, when not, and that the first reply must be complete", () => {
    const line = fixed.split("\n").find((item) => item.includes('"needs" lists'))!;
    for (const part of [/each row of a table/, /cannot be correct without/, /condition alone/, /order/, /empty list/, /full reply/]) expect(line).toMatch(part);
    // The strict schema always has the field, so the model must always give it.
    expect(line).toMatch(/When the user message lists no such section, give an empty list\.$/);
    // The relation of the example is not the one of E4: covers in a table.
    expect(/For example, [^.]*\./.exec(line)![0]).not.toMatch(/table|row|cover/);
  });

  it("lists the sections that the call does not see by id and title only, and has no list when it sees all", () => {
    const others = [{ id: "section-4", title: "Crew" }];
    expect(buildPageMessages({ ...INPUT, others })[1]!.content).toContain(`The sections that you do not see:\n${JSON.stringify(others)}`);
    expect(buildPageMessages(INPUT)[1]!.content).not.toContain("do not see");
    expect(readBuildPageInput({ ...INPUT, others }, [])).toEqual({ ...INPUT, others });
    for (const wrong of ["x", [{ id: "x", title: "Crew" }], [{ ...others[0], text: "More" }], [others[0], others[0]]]) expect(typeof readBuildPageInput({ ...INPUT, others: wrong }, [])).toBe("string");
  });

  it("asks for no page when the section only adds columns", () => {
    expect(fixed).toMatch(/When the section adds no question and no table to the page, do not give "add-page"/);
  });

  it("gives no position and no section id to the model", () => {
    expect(fixed).not.toMatch(/"after"|sectionId/);
    expect(fixed).toMatch(/in the order of the section/);
  });

  it("asks for add-page only when the page has no id", () => {
    const line = fixed.split("\n").find((item) => item.includes('"pageTitle" set to'))!;
    expect(line).toMatch(/"id" .*null/);
    expect(line).toMatch(/do not give "add-page"/);
    // Rule 2: a section that builds nothing gives an empty list of changes and the reason.
    expect(line).toMatch(/builds nothing.*empty list of changes and the reason/);
  });

  it("asks for a new table in add-table, and for a question of a table that the set has in add-columns", () => {
    expect(fixed).toContain('"add-table"');
    const line = fixed.split("\n").find((item) => item.includes('"add-columns" adds'))!;
    expect(line).toMatch(/do not add the table again/i);
    expect(line).toMatch(/cannot set the key question, the link text, or the row limit/);
    expect(line).toContain('"notBuilt"');
  });

  it("asks for null, not a guess, for a key question, a link text, or a row limit that the specification does not give", () => {
    for (const field of ["keyColumn", "linkText", "rowLimit"]) expect(fixed).toMatch(new RegExp(`"${field}"[^\n]*null`));
  });

  it("asks for a table of the policy or one TextArea column for a table inside a row, and a type that a TableControl permits", () => {
    const nested = fixed.split("\n").find((line) => line.includes("A table cannot hold a table"))!;
    expect(nested).toContain("TextArea");
    expect(nested).toMatch(/first choice is one table of the policy.*a column that names the item/);
    expect(nested).toMatch(/name each part .* in the text of that column/);
    expect(nested).toMatch(/say in "notBuilt" why the build differs/);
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
    expect(line).toMatch(/do not add a question for a part, unless the specification asks for that part separately/i);
    expect(line).toMatch(/can use the answer .* not in each case/);
  });

  it("says that the list of pages leaves out Core's own pages, and that a page with such a title is a new page", () => {
    const line = fixed.split("\n").find((item) => item.includes("PageCalculation"))!;
    expect(line).toContain("PageUnderwriting");
    expect(line).toMatch(/never add a question/i);
    expect(line).toMatch(/same title/);
  });

  it("tells how to give a condition, with a question, a column, and a number, and what a condition cannot do", () => {
    const line = fixed.split("\n").find((item) => item.includes('"conditions" says'))!;
    for (const field of ['"show"', '"question"', '"test"', '"answers"', '"is"', '"more-than"', '"at-least"']) expect(line).toContain(field);
    expect(line).toMatch(/Add the question as an operation too/);
    expect(line).toMatch(/A question or a table outside a MultiPage can depend on a column of the MultiPage, and it then shows when at least one row matches/);
    expect(line).toMatch(/not possible when the MultiPage has a condition of its own/);
    expect(line).toMatch(/A question or a table outside a TableControl cannot depend on a column of it/);
    expect(line).toMatch(/name the condition in "notBuilt"/);
    expect(line).toMatch(/empty list/);
    // Each example is a condition that the reader takes.
    const examples = [...line.matchAll(/\{"show".*?\]\}/g)].map(([text]) => JSON.parse(text) as unknown);
    expect(examples).toHaveLength(3);
    expect(parseSectionReply({ operations: [], conditions: examples, notBuilt: "None." }).ok).toBe(true);
  });

  it("holds the SchemeServe rules of the section call, and none of the plan call", () => {
    expect(fixed).toContain(promptRules("section"));
    expect(fixed).not.toContain(promptRules("plan"));
  });

  // The numbered rules win over the SchemeServe rules, so each one that a SchemeServe rule limits names the exception.
  it.each([
    ["2. ", "or when a SchemeServe rule above says to leave it out, such as a value that SchemeServe calculates"],
    ["7. ", "except that a question with more than one answer can give one column for each answer, as a SchemeServe rule above says"],
    ["14. ", "leave out a note only when a SchemeServe rule above says to leave it out"],
    ["15. ", 'except a prompt such as "- Select -"'],
  ])("names the exception in the numbered rule %s", (start, text) => {
    expect(fixed.split("\n").find((line) => line.startsWith(start))).toContain(text);
  });

  it("asks for a question that a broker can read alone, and keeps the text that the specification gives", () => {
    const line = fixed.split("\n").find((item) => item.startsWith("14. "))!;
    expect(line).toContain(QUESTION_TEXT_RULE);
    expect(line).toMatch(/reads each question alone/);
    expect(line).toMatch(/gives the text of a question.*do not change a word/);
    expect(line).toMatch(/who or what/);
    expect(line).toMatch(/Never make a full sentence of a short row/);
    expect(line).toMatch(/follows another one also says what it is about/);
    expect(line).toMatch(/"We", "us", and "our" are the insurer.*about events of the client, they can mean the client/);
    expect(line).toMatch(/Keep the tense, the period.*Joined parts keep their own tense/);
    expect(line).toMatch(/names the thing to ask for, keep that name/);
  });

  it("has no token cap or reasoning setting", () => {
    for (const word of ["max_tokens", "reasoning_effort"]) expect(fixed).not.toContain(word);
  });
});

describe("buildPageRequest", () => {
  it.each([null, "Page1"])("asks GLM 5.3 through response_format with strict on, the schema for the page id %s, and no effort or token cap", (pageId) => {
    const input = { ...INPUT, pageId };
    expect(buildPageRequest(input)).toEqual({
      task: "build-page",
      messages: buildPageMessages(input),
      output: { method: "response_format", name: BUILD_PAGE_OUTPUT_NAME, schema: sectionReplySchema(pageId), strict: true },
    });
  });
});

describe("readBuildPageInput", () => {
  const body = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ ...INPUT, ...overrides });
  const withPage = (overrides: Record<string, unknown>) => body({ index: { ...INDEX, pages: [{ ...INDEX.pages[0], ...overrides }] } });

  it("reads the page, the section with its text, and the name index", () => {
    expect(readBuildPageInput(body(), [])).toEqual(INPUT);
    expect(readBuildPageInput(body({ pageId: "Page1" }), [])).toEqual({ ...INPUT, pageId: "Page1" });
  });

  it("takes the extra keys that the caller allows", () => {
    expect(readBuildPageInput({ ...body(), task: "build-page" }, ["task"])).toEqual(INPUT);
  });

  it("takes a set with no page and no form name", () => {
    const index = { pages: [], otherNames: [] };
    expect(readBuildPageInput(body({ index }), [])).toEqual({ ...INPUT, index });
  });

  it("takes a section text with line ends and tabs, up to its limit", () => {
    const section = { ...SECTION, text: `a\tb\r\n${"c".repeat(MAX_SECTION_TEXT_CHARS - 5)}` };
    expect(readBuildPageInput(body({ section }), [])).toEqual({ ...INPUT, section });
  });

  const names = Array.from({ length: MAX_INDEX_NAMES }, (_, index) => `Name${index}`);
  it.each([
    ["an extra key", body({ effort: "low" })],
    ["no page title", body({ pageTitle: "" })],
    ["a page title with a control character", body({ pageTitle: "Pro\u0000perty" })],
    ["a page title over its limit", body({ pageTitle: "a".repeat(201) })],
    ["no page id field", body({ pageId: undefined })],
    ["a page id that is not in the index", body({ pageId: "PageOther" })],
    ["no section", body({ section: undefined })],
    ["a list of sections", body({ section: [SECTION] })],
    ["a section with no text", body({ section: { title: "A" } })],
    ["a section with an extra field", body({ section: { ...SECTION, id: "section-2" } })],
    ["a blank section title", body({ section: { ...SECTION, title: " " } })],
    ["a section text that is not text", body({ section: { ...SECTION, text: 1 } })],
    ["a section text over its limit", body({ section: { ...SECTION, text: "a".repeat(MAX_SECTION_TEXT_CHARS + 1) } })],
    ["no index", body({ index: undefined })],
    ["an index with an extra field", body({ index: { ...INDEX, lookups: [] } })],
    ["an index page with an extra field", withPage({ text: "x" })],
    ["an index page with a blank id", withPage({ id: "" })],
    ["an index page with no questions", withPage({ questions: undefined })],
    ["a question of the index with its text", withPage({ questions: [{ formName: "A", text: "x" }] })],
    ["a table of the index with a column that is not a name", withPage({ questions: [{ table: "A", type: "MultiPage", columns: [{ text: "x" }] }] })],
    ["a table of the index with another type", withPage({ questions: [{ table: "A", type: "Text", columns: [] }] })],
    ["too many index pages", body({ index: { ...INDEX, pages: Array.from({ length: MAX_INDEX_PAGES + 1 }, (_, index) => ({ id: `Page${index}`, title: "A", questions: [] })) } })],
    ["a form name that is not text", body({ index: { ...INDEX, otherNames: [1] } })],
    ["a blank form name", body({ index: { ...INDEX, otherNames: [""] } })],
    ["too many form names in all", body({ index: { ...INDEX, otherNames: names } })],
  ])("refuses %s", (_name, value) => {
    expect(typeof readBuildPageInput(value, [])).toBe("string");
  });
});
