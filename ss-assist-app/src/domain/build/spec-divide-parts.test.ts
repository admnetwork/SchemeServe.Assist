import { describe, expect, it } from "vitest";
import { DIVIDE_PART_CHARS, OVERLAP_CHARS, divideParts, divideText, parseSubjects, partsToDivide, type SubjectStart, type SubjectsReply } from "./spec-divide";

// The calls that find the sections of a long text at the same time (slice 11 Task 35), and what each subject and each general sentence
// gives. Synthetic values only.

const paragraph = (index: number) => `Subject ${index} asks for one fact. ${"It also says why the fact is needed. ".repeat(20)}`.trim();
const TEXT = Array.from({ length: 33 }, (_, index) => paragraph(index)).join("\n\n");
const start = (index: number, asks?: boolean): SubjectStart => ({ quote: `Subject ${index} asks for one fact`, title: `Title ${index}`, ...(asks === undefined ? {} : { asks }) });
const reply = (...starts: SubjectStart[]): SubjectsReply => ({ starts, general: [] });
const indexesIn = (text: string) => [...text.matchAll(/Subject (\d+) asks/g)].map((found) => Number(found[1]));
const asksOf = (text: string, starts: SubjectStart[]) => divideText(text, starts).sections.map(({ asks }) => asks);

describe("partsToDivide", () => {
  it("gives one part for a text up to the size, and two or three for a text of 24,600 characters", () => {
    expect(partsToDivide("a ".repeat(DIVIDE_PART_CHARS / 2))).toHaveLength(1);
    expect(TEXT.length).toBeGreaterThan(24_000);
    expect(TEXT.length).toBeLessThan(26_000);
    const parts = partsToDivide(TEXT);
    expect(parts).toHaveLength(3);
    // Each character has one part that decides about it, and each part starts at a paragraph.
    expect(parts.map(({ start: from }) => from)).toEqual([0, ...parts.slice(0, -1).map(({ end }) => end)]);
    expect(parts.at(-1)!.end).toBe(TEXT.length);
    expect(parts.filter((part) => !TEXT.startsWith("Subject", part.start))).toEqual([]);
    for (const [index, part] of parts.entries()) {
      expect(part.start - part.from).toBeLessThanOrEqual(2 * OVERLAP_CHARS);
      if (index > 0) expect(part.start - part.from).toBeGreaterThan(0);
      if (index < parts.length - 1) expect(part.to - part.end).toBeGreaterThan(0);
    }
  });

  it("gives the same parts each time, and no cut inside a long table", () => {
    expect(partsToDivide(TEXT)).toEqual(partsToDivide(TEXT));
    const table = `| Ref | Question |\n| --- | --- |\n${"| K1 | Breed of the dog in the pen |\n".repeat(900)}`;
    const text = `Some words.\n\n${table}\nThe end part.\n`;
    for (const part of partsToDivide(text)) expect(text.slice(0, part.start).endsWith("|\n") && text.startsWith("|", part.start)).toBe(false);
  });
});

describe("divideParts", () => {
  const parts = partsToDivide(TEXT);
  // What a good model gives for a part: each subject that it sees.
  const full = parts.map(({ from, to }) => reply(...indexesIn(TEXT.slice(from, to)).map((index) => start(index))));

  it("joins the replies of the parts to the division of one call, with each subject at an edge one time", () => {
    const one = divideText(TEXT, indexesIn(TEXT).map((index) => start(index)));
    expect(divideParts(TEXT, parts, full)).toEqual(one);
    expect(one.sections).toHaveLength(33);
  });

  it("does not use the start of a part as a subject", () => {
    const [second] = parts.slice(1);
    const words = TEXT.slice(second!.from, second!.from + 40);
    const added = full.map((one, index) => (index === 1 ? { ...one, starts: [{ quote: words, title: "The middle of something" }, ...one.starts] } : one));
    expect(divideParts(TEXT, parts, added).sections.map(({ title }) => title)).not.toContain("The middle of something");
  });

  it("finds a quote that is one time in its part and more times in the text", () => {
    const text = `${paragraph(0)}\n\nThe next subject.\n\n${Array.from({ length: 20 }, (_, index) => paragraph(index + 1)).join("\n\n")}\n\nThe next subject.\n\n${paragraph(40)}`;
    const own = partsToDivide(text);
    const replies = own.map((_, index) => (index === 0 || index === own.length - 1 ? reply({ quote: "The next subject", title: `Next ${index}` }) : reply()));
    const { sections, notPlaced } = divideParts(text, own, replies);
    const firsts = [`Next 0, part 1 of`, `Next ${own.length - 1}`].map((words) => sections.find(({ title }) => title.startsWith(words))!.start);
    expect(notPlaced).toBe(0);
    expect(firsts).toEqual([text.indexOf("The next subject."), text.lastIndexOf("The next subject.")]);
  });

  it("cuts only the part of a failed call with code, and says how many failed", () => {
    const division = divideParts(TEXT, parts, [full[0]!, null, full[2]!]);
    expect(division).toMatchObject({ by: "model", failedParts: 1 });
    expect(division.sections.map(({ text }) => text).join("")).toBe(TEXT);
    const inside = division.sections.filter((section) => section.start >= parts[1]!.start && section.end <= parts[1]!.end);
    expect(inside.length).toBeGreaterThan(1);
    expect(inside.every(({ title, asks }) => title.includes("Subject") && asks === undefined)).toBe(true);
    expect(division.sections.filter(({ title }) => title.startsWith("Title"))).toHaveLength(indexesIn(TEXT.slice(0, parts[1]!.start)).length + indexesIn(TEXT.slice(parts[2]!.start)).length);
    expect(divideParts(TEXT, parts, [null, null, null])).toMatchObject({ by: "code", failedParts: 3 });
  });
});

describe("asks of a section", () => {
  const SHORT = "The owner gives a name.\n\nEach dog needs a breed.\n\nWe never cover a dog that bites.\n";
  const at = (quote: string, asks?: boolean): SubjectStart => ({ quote, title: quote, ...(asks === undefined ? {} : { asks }) });

  it("is what the model says about the subject, and absent when it says nothing", () => {
    expect(asksOf(SHORT, [at("The owner gives", true), at("Each dog needs"), at("We never cover", false)])).toEqual([true, undefined, false]);
  });

  it("is true for a section with two subjects when one of them asks", () => {
    expect(asksOf(SHORT, [at("The owner gives", false), at("The owner gives a name", true), at("We never cover", false)])).toEqual([true, false]);
  });

  it("is not known for text before the first subject, and after a subject that has no place", () => {
    expect(asksOf(SHORT, [at("Each dog needs", false)])).toEqual([undefined, false]);
    expect(asksOf(SHORT, [at("The owner gives", false), at("Each cat needs", true), at("We never cover", false)])).toEqual([undefined, false]);
    expect(asksOf(SHORT, [at("The owner gives", false), at("Each cat needs", false), at("We never cover", false)])).toEqual([false, false]);
  });

  it("counts the subject before a cut that moved back to the start of its sentence", () => {
    const text = "Start here. The owner gives a name and each dog needs a breed.\n";
    expect(asksOf(text, [at("Start here", false), at("The owner gives", true), at("each dog needs", false)])).toEqual([false, true]);
  });

  it("stays on each piece of a long subject", () => {
    const text = `The owner gives a name.\n\n${TEXT}`;
    const asks = asksOf(text, [at("The owner gives", true), at("Subject 0 asks", false)]);
    expect(asks.length).toBeGreaterThan(3);
    expect(new Set(asks.slice(1))).toEqual(new Set([false]));
  });
});

describe("the general sentences", () => {
  const text = "Where we ask about a boat, ask it one time for each boat.\n\nThe owner gives a name. Every answer is needed before we quote.\n\n| Note | Text |\n| --- | --- |\n| N1 | Every answer is needed in this table. |\n\nWe ask if the\nPage 2\nboat is raced.\n";
  const generalOf = (...general: string[]) => divideParts(text, partsToDivide(text), [{ starts: [{ quote: "The owner gives", title: "Owner" }], general }]);
  const textsOf = (division: ReturnType<typeof generalOf>) => division.general.map((one) => one.text);

  it("are whole sentences of the text, in text order, each one time", () => {
    const division = generalOf("Every answer is needed", "one time for each boat", "ask about a boat");
    expect(textsOf(division)).toEqual(["Where we ask about a boat, ask it one time for each boat.", "Every answer is needed before we quote."]);
    expect(division.generalNotUsed).toBe(0);
    for (const { start: from, end } of division.general) expect(text.slice(from, end)).toMatch(/^[A-Z][^.]*\.\s*$/);
  });

  it("leaves a page mark out of the words", () => {
    expect(textsOf(generalOf("We ask if the boat is raced"))).toEqual(["We ask if the boat is raced."]);
  });

  it("refuses a quote that fits more than one sentence, and not one that has the same sentence two times", () => {
    const twice = "Every answer is needed for a boat. The owner gives a name. Every answer is needed for a mast. Ask it once. Ask it once.\n";
    const of = (...general: string[]) => divideParts(twice, partsToDivide(twice), [{ starts: [], general }]);
    expect(of("Every answer is needed")).toMatchObject({ general: [], generalNotUsed: 1 });
    expect(of("Ask it once").generalNotUsed).toBe(0);
    expect(textsOf(of("needed for a mast"))).toEqual(["Every answer is needed for a mast."]);
  });

  it("refuses a quote that is not in the text, that is in a table, or that is very long", () => {
    expect(generalOf("Each cat has a name", "needed in this table", " ")).toMatchObject({ general: [], generalNotUsed: 3 });
    const long = `Ask ${"it and ".repeat(200)}more.`;
    expect(divideParts(long, partsToDivide(long), [{ starts: [], general: ["Ask it and it"] }])).toMatchObject({ general: [], generalNotUsed: 1 });
  });

  it("come from the pattern of code only when the call failed", () => {
    expect(textsOf(generalOf())).toEqual([]);
    expect(divideText(text, null).general.map((one) => one.text)).toEqual(["Every answer is needed before we quote."]);
  });

  it("come from code for the part of a failed call", () => {
    const long = `Every answer is needed.\n\n${TEXT}\n\nEach question is optional for a yacht.`;
    const parts = partsToDivide(long);
    const replies = parts.map((_, index) => (index === parts.length - 1 ? null : reply()));
    expect(divideParts(long, parts, replies).general.map((one) => one.text)).toEqual(["Each question is optional for a yacht."]);
  });
});

describe("parseSubjects", () => {
  const item = { quote: "a", title: "b", asks: true };
  it("reads asks and the general quotes, and a reply from before them", () => {
    expect(parseSubjects({ subjects: [item], general: ["c"] })).toEqual({ ok: true, starts: [item], general: ["c"], changes: [] });
    expect(parseSubjects({ subjects: [{ quote: "a", title: "b" }] })).toEqual({ ok: true, starts: [{ quote: "a", title: "b" }], general: [], changes: [] });
  });

  it.each([["asks that is not a boolean", { subjects: [{ ...item, asks: "yes" }], general: [] }], ["a general quote that is not a text", { subjects: [item], general: [1] }], ["general that is not a list", { subjects: [item], general: "c" }]])("refuses %s", (_name, value) => {
    expect(parseSubjects(value)).toEqual({ ok: false });
  });
});
