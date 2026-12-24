import { describe, expect, it } from "vitest";
import { proveSection } from "./proof";
import type { SectionBlock, Statement } from "./presentation";
import type { SubmissionItem } from "./submission-items";

// The proof of a made-up presentation (slice 13 Task 38). All names and values are made up.

const item = (id: string, label: string, kind: SubmissionItem["kind"], value: string | string[], over: Partial<SubmissionItem> = {}): SubmissionItem => ({
  id,
  label,
  kind,
  unit: "plain",
  values: [value].flat(),
  options: [],
  row: null,
  ...over,
});
const START = item("a1", "Cover start date", "date", "2026-02-01");
const TURNOVER = item("a2", "Annual turnover", "number", "240000", { unit: "money" });
const EXCESS = item("a3", "Voluntary excess", "number", "500", { unit: "money" });
const CLAIMS = item("a4", "Any claims in the last 5 years?", "yes-no", "No");
const FLOOD = item("a5", "Has the property flooded?", "yes-no", "Yes");
const FLOORS = item("a6", "Number of floors", "number", "2");
const ROOF = item("a7", "Roof", "text", "Slate", { options: ["Slate", "Thatch", "Flat felt"] });
const NAME = item("a8", "Proposer name", "text", ["Mrs", "Ada", "Testerby"]);
const DISCOUNT = item("a9", "Discount", "number", "10", { unit: "percent" });
const ALL = [START, TURNOVER, EXCESS, CLAIMS, FLOOD, FLOORS, ROOF, NAME, DISCOUNT];

const say = (text: string, ...ids: string[]): Statement => ({ text, ids });
const text = (...statements: Statement[]): SectionBlock => ({ kind: "text", title: null, statements });
const prove = (own: SubmissionItem[], blocks: SectionBlock[], all: SubmissionItem[] = ALL) => proveSection(blocks, own, all);
const stateOf = (one: SubmissionItem, ...statements: Statement[]) => prove([one], [text(...statements)]).answers[0]!.state;
const state = (one: SubmissionItem, sentence: string) => stateOf(one, say(sentence, one.id));

describe("the forms that a broker writes", () => {
  it.each([
    [START, "Cover start date: 1 February 2026."],
    [START, "Cover starts on 01/02/2026"],
    [START, "Cover start 1.2.26"],
    [START, "Start date 1st Feb 26"],
    [START, "Start date 2026-02-01"],
    [START, "The cover is to start on the 1st of February 2026."],
    [TURNOVER, "Annual turnover is £240,000."],
    [TURNOVER, "Turnover £240k"],
    [TURNOVER, "Turnover: £0.24m"],
    [TURNOVER, "Annual turnover 240000.00 GBP"],
    [CLAIMS, "Any claims in the last 5 years? No"],
    [CLAIMS, "There have been no claims."],
    [CLAIMS, "Claims - none"],
    [CLAIMS, "Claims: N"],
    [FLOOD, "Has the property flooded? Yes"],
    [FLOOD, "Property flooded: Y"],
    [FLOORS, "Number of floors: 2"],
    [FLOORS, "No. of floors: 2"],
    [FLOORS, "It has two floors."],
    [ROOF, "The property has a slate roof."],
    [NAME, "The proposer is Mrs Ada Testerby."],
    [DISCOUNT, "Discount of 10%"],
    [DISCOUNT, "Discount: 10 per cent"],
  ])("proves $label in: %s", (one, sentence) => {
    expect(prove([one], [text(say(sentence, one.id))])).toEqual({ answers: [{ id: one.id, state: "held" }], extras: [] });
  });

  it("takes the short forms of the untidy style for the question", () => {
    const si = item("a1", "Buildings sum insured", "number", "300000", { unit: "money" });
    expect(prove([si], [text(say("Bldgs SI £300k", "a1"))], [si]).answers[0]!.state).toBe("held");
  });

  it("proves an answer of zero with a word", () => {
    const zero = item("a1", "Claims count", "number", "0");
    expect(prove([zero], [text(say("Claims count: nil", "a1"))], [zero]).answers[0]!.state).toBe("held");
  });
});

describe("a value that is absent or wrong", () => {
  it.each([
    [FLOORS, "The floors were new in 2026.", "wrong"],
    [FLOORS, "Number of floors: 12", "wrong"],
    [FLOORS, "Number of floors: 2nd", "wrong"],
    [TURNOVER, "Annual turnover £250,000", "wrong"],
    [TURNOVER, "Annual turnover 240", "wrong"],
    [TURNOVER, "Annual turnover 240000%", "wrong"],
    [DISCOUNT, "Discount £10", "wrong"],
    [START, "Cover start date 2 January 2026", "wrong"],
    [START, "Cover start date 31/02/2026", "wrong"],
    [CLAIMS, "Any claims in the last 5 years? Yes", "wrong"],
    [FLOOD, "The property has not flooded.", "wrong"],
    [ROOF, "The roof is thatch.", "wrong"],
    [ROOF, "The roof is in place.", "missing"],
    [ROOF, "Roof: slated", "missing"],
    [NAME, "The proposer is Mrs Testerby Ada.", "missing"],
    [TURNOVER, "£240,000", "unclear"],
    [CLAIMS, "No", "unclear"],
  ])("refuses $label in: %s", (one, sentence, found) => {
    expect(state(one, sentence)).toBe(found);
  });

  it("finds an answer that no statement gives", () => {
    expect(prove([ROOF, FLOORS], [text(say("Roof: slate", "a7"))]).answers).toEqual([{ id: "a7", state: "held" }, { id: "a6", state: "missing" }]);
  });

  it("does not take a value from the words of the question", () => {
    const roof = item("a1", "Is the roof slate, tile, or thatch?", "text", "tile", { options: ["slate", "tile", "thatch"] });
    expect(prove([roof], [text(say("Is the roof slate, tile, or thatch?", "a1"))], [roof]).answers[0]!.state).toBe("missing");
    expect(prove([roof], [text(say("Is the roof slate, tile, or thatch? Tile", "a1"))], [roof]).answers[0]!.state).toBe("held");
  });
});

describe("a second value that goes against the first", () => {
  it.each([
    [TURNOVER, "Annual turnover is £240,000.", "Turnover was £250,000 before."],
    [START, "Cover start date: 1 February 2026.", "Cover starts on 2 February 2026."],
    [CLAIMS, "Any claims in the last 5 years? No", "Claims: yes"],
    [ROOF, "Roof: slate", "Roof: thatch"],
    [FLOORS, "Number of floors: 2", "There are three floors."],
    [NAME, "Proposer: Mrs Ada Testerby", "The proposer is Ms Grace Trialby."],
  ])("refuses $label after: %s %s", (one, first, second) => {
    expect(stateOf(one, say(first, one.id), say(second, one.id))).toBe("against");
  });

  it("finds it in the statement that gives the right value", () => {
    expect(state(TURNOVER, "Annual turnover £240,000 (or £250,000)")).toBe("against");
    expect(state(ROOF, "Roof: slate, not thatch")).toBe("against");
    expect(state(TURNOVER, "Annual turnover is not £240,000")).toBe("against");
  });

  it("finds it in a statement that names another answer, or none", () => {
    const other = prove([TURNOVER, ROOF], [text(say("Annual turnover: £240,000", "a2"), say("Roof: slate. Turnover £900,000", "a7"))]);
    expect(other.extras).toEqual([{ text: "Roof: slate. Turnover £900,000", id: "a2" }]);
    expect(other.answers.find(({ id }) => id === "a2")!.state).toBe("against");
    expect(prove([ROOF], [text(say("Roof: slate", "a7"), say("Annual turnover £900,000"))]).extras).toEqual([{ text: "Annual turnover £900,000", id: "a2" }]);
  });
});

describe("two answers in one statement", () => {
  it("proves two answers with their questions before them, and finds a swap", () => {
    const both = (sentence: string) => prove([TURNOVER, EXCESS], [text(say(sentence, "a2", "a3"))]).answers.map((one) => one.state);
    expect(both("Annual turnover £240,000, voluntary excess £500")).toEqual(["held", "held"]);
    expect(both("Annual turnover £500, voluntary excess £240,000")).not.toContain("held");
  });

  it("does not prove an answer with the words of another question", () => {
    const buildings = item("a1", "Buildings sum insured", "number", "300000", { unit: "money" });
    const contents = item("a2", "Contents sum insured", "number", "50000", { unit: "money" });
    expect(prove([contents], [text(say("Buildings sum insured £50,000", "a2"))], [buildings, contents]).answers[0]!.state).toBe("unclear");
    expect(prove([contents], [text(say("Contents sum insured £50,000", "a2"))], [buildings, contents]).answers[0]!.state).toBe("held");
  });
});

describe("the words that many questions have", () => {
  const roof = item("a1", "Is the roof slate, tile, or flat?", "text", "Flat felt", { options: ["Slate", "Tile", "Flat", "Flat felt"] });
  const address = item("a2", "Address of the premises", "text", "1 Mocksworth Close");
  const flood = item("a3", "Has the premises flooded in the last 10 years?", "yes-no", "No");
  const alarm = item("a4", "Does the premises have an intruder alarm?", "yes-no", "Yes");
  const sprinklers = item("a5", "Does the premises have sprinklers?", "yes-no", "No");
  const all = [roof, address, flood, alarm, sprinklers, FLOORS];
  const states = (text: string, ...own: SubmissionItem[]) => prove(own, [{ kind: "text", title: null, statements: [say(text, ...own.map(({ id }) => id))] }], all).answers.map((one) => one.state);

  it("do not hide the question of an answer", () => {
    expect(states("The premises has 2 floors, with a flat felt roof.", FLOORS, roof)).toEqual(["held", "held"]);
  });

  it("proves three answers of yes or no in one statement, and finds a swap", () => {
    expect(states("Flooded in the last 10 years? No. Does the premises have an intruder alarm? Yes. Does the premises have sprinklers? No.", flood, alarm, sprinklers)).toEqual(["held", "held", "held"]);
    expect(states("Intruder alarm Y, sprinklers N", alarm, sprinklers)).toEqual(["held", "held"]);
    expect(states("Intruder alarm N, sprinklers Y", alarm, sprinklers)).not.toContain("held");
    expect(states("Flooded in the last 10 years? No. Intruder alarm? No. Sprinklers? Yes.", flood, alarm, sprinklers).slice(1)).not.toContain("held");
  });
});

describe("a text that no answer gives", () => {
  it.each(["The building is in good repair.", "The proposer has traded for 12 years.", "Contact Grace Trialby.", "No other cover is needed."])("reports: %s", (sentence) => {
    const { extras } = prove([ROOF], [text(say("Roof: slate", "a7"), say(sentence))]);
    expect(extras.map((one) => one.text)).toEqual([sentence]);
  });

  it("reports a number, a date, or a name beside a right answer", () => {
    for (const more of ["built in 1920", "seen on 3 March 2025", "seen by Grace Trialby"]) expect(prove([ROOF], [text(say(`Roof: slate, ${more}`, "a7"))]).extras).toHaveLength(1);
  });

  it("reports the text of another answer that the statement does not name", () => {
    const walls = item("a1", "Construction of the walls", "text", "Brick", { options: ["Brick", "Stone"] });
    expect(prove([ROOF], [text(say("Roof: Slate, or Brick", "a7"))], [ROOF, walls]).extras).toHaveLength(1);
    expect(prove([ROOF, walls], [text(say("Roof: Slate, walls: Brick", "a7", "a1"))], [ROOF, walls])).toMatchObject({ answers: [{ state: "held" }, { state: "held" }], extras: [] });
  });

  it("reports a value in the title of a block", () => {
    expect(prove([ROOF], [{ kind: "list", title: "Turnover £900,000", statements: [say("Roof: slate", "a7")] }]).extras).toHaveLength(1);
  });
});

describe("the rows of a table", () => {
  const row = (id: string, label: string, number: number, value: string, kind: SubmissionItem["kind"] = "number") => item(id, label, kind, value, { row: { table: "Previous claims", number }, unit: kind === "number" ? "money" : "plain" });
  const ROWS = [row("a1", "Amount paid", 1, "500"), row("a2", "Cause", 1, "Fire", "text"), row("a3", "Amount paid", 2, "900"), row("a4", "Cause", 2, "Storm", "text")];
  const table = (...rows: Statement[][]): SectionBlock => ({ kind: "table", title: "Previous claims", head: ["Cause", "Amount paid"], rows });
  const states = (block: SectionBlock) => prove(ROWS, [block], ROWS).answers.map((one) => one.state);

  it("proves each cell with the head of its column", () => {
    expect(states(table([say("Fire", "a2"), say("£500", "a1")], [say("Storm", "a4"), say("£900", "a3")]))).toEqual(["held", "held", "held", "held"]);
  });

  it("refuses the answers of two rows in one row, and a value in the wrong column", () => {
    expect(states(table([say("Fire", "a2"), say("£900", "a3")], [say("Storm", "a4"), say("£500", "a1")]))).toEqual(["row", "row", "row", "row"]);
    expect(states(table([say("£500", "a1"), say("Fire", "a2")], [say("Storm", "a4"), say("£900", "a3")])).slice(0, 2)).not.toContain("held");
  });

  it("proves a row in a list only when the text says which row it is", () => {
    const list = (title: string | null): SectionBlock => ({ kind: "list", title, statements: [say("Amount paid: £500", "a1"), say("Cause: fire", "a2")] });
    expect(states(list("Previous claims 1")).slice(0, 2)).toEqual(["held", "held"]);
    expect(states(list("Previous claims 2")).slice(0, 2)).toEqual(["row", "row"]);
    expect(states(list(null)).slice(0, 2)).toEqual(["row", "row"]);
  });

  it("does not take the name of a table for the words of another question", () => {
    const own = row("a1", "Description", 1, "Shed", "text");
    const other = item("a2", "Previous claims", "text", "See below");
    const block: SectionBlock = { kind: "list", title: "Previous claims 1", statements: [say("Description: Shed", "a1")] };
    expect(prove([own], [block], [own, other]).answers[0]!.state).toBe("held");
  });

  it("proves a table of questions and answers with the question in its own cell", () => {
    const block: SectionBlock = { kind: "table", title: null, head: ["Item", "Detail"], rows: [[say("Roof"), say("Slate", "a7")], [say("Annual turnover"), say("£240,000", "a2")]] };
    expect(prove([ROOF, TURNOVER], [block]).answers.map((one) => one.state)).toEqual(["held", "held"]);
    expect(prove([ROOF, TURNOVER], [block]).extras).toEqual([]);
  });
});
