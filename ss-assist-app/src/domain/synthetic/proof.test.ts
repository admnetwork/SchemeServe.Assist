import { describe, expect, it } from "vitest";
import { proveSection } from "./proof";
import type { SectionBlock, Statement } from "./presentation";
import type { SubmissionItem } from "./submission-items";
import { cpuTimer } from "../../../test/cpu-time";

// The proof of a made-up presentation (slice 13 Task 38). All names and values are made up.

const item = (id: string, label: string, kind: SubmissionItem["kind"], value: string | string[], over: Partial<SubmissionItem> = {}): SubmissionItem => ({
  id,
  label,
  kind,
  unit: "plain",
  values: [value].flat(),
  options: [],
  row: null,
  target: { destination: { kind: "question", name: id }, value: String(value) },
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
    [NAME, "The proposer is Mrs Ada Testerby-Smith.", "missing"],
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

  it("proves a table with one column when the rows have their numbers", () => {
    const block: SectionBlock = { kind: "table", title: "Previous claims", head: ["Row", "Cause"], rows: [[say("1"), say("Fire", "a2")], [say("2"), say("Storm", "a4")]] };
    expect(states(block)).toEqual(["missing", "held", "missing", "held"]);
    expect(prove(ROWS, [block], ROWS).extras).toEqual([]);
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

describe("a second answer with the same value", () => {
  const alarm = item("a1", "Does the premises have an intruder alarm?", "yes-no", "No");
  const sprinklers = item("a2", "Does the premises have sprinklers?", "yes-no", "No");
  const buildings = item("a3", "Buildings sum insured", "number", "50000", { unit: "money" });
  const contents = item("a4", "Contents sum insured", "number", "50000", { unit: "money" });
  const all = [alarm, sprinklers, buildings, contents];
  const states = (text: string, ...own: SubmissionItem[]) => prove(own, [{ kind: "text", title: null, statements: [say(text, ...own.map(({ id }) => id))] }], all).answers.map((one) => one.state);

  it("needs a word of its own question", () => {
    expect(states("Does the premises have an intruder alarm? No", alarm, sprinklers)).toEqual(["held", "unclear"]);
    expect(states("Buildings sum insured: £50,000", buildings, contents)).toEqual(["held", "unclear"]);
    expect(states("Buildings and contents sum insured: £50,000 each", buildings, contents)).toEqual(["held", "held"]);
    expect(states("Intruder alarm: No. Sprinklers: No.", alarm, sprinklers)).toEqual(["held", "held"]);
  });

  it("needs its own question beside the value, not only in the statement", () => {
    expect(states("Intruder alarm: No. Sprinklers: see the survey.", alarm, sprinklers)[1]).toBe("unclear");
    expect(states("Intruder alarm: No. Sprinklers: fitted throughout.", alarm, sprinklers)).toEqual(["held", "unclear"]);
    expect(states("No intruder alarm; sprinklers fitted throughout.", alarm, sprinklers)).toEqual(["held", "unclear"]);
    expect(states("Buildings sum insured £50,000, contents sum insured to follow", buildings, contents)[1]).toBe("unclear");
    expect(states("Buildings sum insured £50,000, contents sum insured in the schedule", buildings, contents)).toEqual(["held", "unclear"]);
    expect(states("No intruder alarm or sprinklers.", alarm, sprinklers)).toEqual(["held", "held"]);
    expect(states("The premises have no intruder alarm and do not have sprinklers.", alarm, sprinklers)).toEqual(["held", "held"]);
    expect(states("No intruder alarm, no sprinklers.", alarm, sprinklers)).toEqual(["held", "held"]);
    expect(states("£50,000 buildings sum insured, £50,000 contents sum insured", buildings, contents)).toEqual(["held", "held"]);
  });

  it("tells two questions apart that differ in a number only", () => {
    const [one, two] = [item("a1", "Director 1 age", "number", "40"), item("a2", "Director 2 age", "number", "40")];
    expect(prove([one, two], [text(say("Director 1 age: 40", "a1"), say("Director 2 age: 40", "a2"))], [one, two]).answers.map((answer) => answer.state)).toEqual(["held", "held"]);
    expect(prove([one, two], [text(say("Director 1 age: 40", "a1", "a2"))], [one, two]).answers.map((answer) => answer.state)).toEqual(["held", "unclear"]);
  });
});

describe("a number with a sign, a currency, or a scale", () => {
  it.each(["-£240,000", "£-240,000", "minus £240,000", "£(240,000)", "$240,000", "€240,000", "240,000 USD", "240,000 euros", "£240,000 billion", "£240,000bn"])("does not read %s as £240,000", (value) => {
    expect(state(TURNOVER, `Annual turnover: ${value}`)).not.toBe("held");
  });

  it.each(["2 hundred", "2 dozen", "two hundred", "two dozen", "2 and a half"])("does not read %s as 2", (value) => {
    expect(state(FLOORS, `Number of floors: ${value}`)).not.toBe("held");
  });

  it("reads a dash before the value as a dash, and a negative answer as negative", () => {
    expect(state(TURNOVER, "Annual turnover - £240,000")).toBe("held");
    const loss = item("a1", "Net result", "number", "-500", { unit: "money" });
    for (const value of ["-£500", "minus £500", "-500"]) expect(prove([loss], [text(say(`Net result: ${value}`, "a1"))], [loss]).answers[0]!.state).toBe("held");
    expect(prove([loss], [text(say("Net result: £500", "a1"))], [loss]).answers[0]!.state).toBe("wrong");
  });
});

describe("a word beside the value that changes it", () => {
  it.each([
    [TURNOVER, "Annual turnover: over £240,000"],
    [TURNOVER, "Annual turnover: less than £240,000"],
    [TURNOVER, "Annual turnover: £240,000 a month"],
    [ROOF, "Roof: Slate was replaced by iron"],
    [CLAIMS, "Any claims in the last 5 years? No, except a fire"],
    [CLAIMS, "Any claims in the last 5 years? No idea"],
    [CLAIMS, "Any claims in the last 5 years? None, several pending"],
    [START, "Cover start date: before 1 February 2026"],
  ])("does not prove $label in: %s", (one, sentence) => {
    expect(state(one, sentence)).toBe("unclear");
  });

  it.each(["roughly £240,000", "from £240,000", "~£240,000", "~ £240,000", "<£240,000", "> £240,000", "£240,000+", "£240,000 +"])("does not prove a turnover of: %s", (value) => {
    expect(state(TURNOVER, `Annual turnover: ${value}`)).toBe("unclear");
  });

  it("takes from before a date or a year as a normal word", () => {
    expect(state(START, "Cover start: from 1 February 2026")).toBe("held");
    const traded = item("a1", "Year of trading", "number", "1985");
    expect(prove([traded], [text(say("Trading from 1985", "a1"))], [traded]).answers[0]!.state).toBe("held");
  });

  it.each(["No criminal prosecutions are pending.", "Prosecutions pending: no"])("does not count an unsure word of the question: %s", (sentence) => {
    const pending = item("a1", "Are any criminal prosecutions pending?", "yes-no", "No");
    expect(prove([pending], [text(say(sentence, "a1"))], [pending]).answers[0]!.state).toBe("held");
    expect(prove([pending], [text(say(`${sentence} To be confirmed.`, "a1"))], [pending]).answers[0]!.state).toBe("unclear");
  });

  it("does not count a word of the question", () => {
    const rent = item("a1", "Monthly rent", "number", "900", { unit: "money" });
    expect(prove([rent], [text(say("Rent: £900 a month", "a1"))], [rent]).answers[0]!.state).toBe("held");
  });
});

describe("a value before its question", () => {
  const buildings = item("a1", "Buildings sum insured", "number", "1500000", { unit: "money" });
  const contents = item("a2", "Contents sum insured", "number", "50000", { unit: "money" });
  const states = (sentence: string) => prove([buildings, contents], [text(say(sentence, "a1", "a2"))], [buildings, contents]).answers.map((one) => one.state);

  it("counts when each value has its own question after it", () => {
    expect(states("£1,500,000 buildings sum insured, £50,000 contents sum insured")).toEqual(["held", "held"]);
    expect(states("£50,000 buildings sum insured, £1,500,000 contents sum insured")).toEqual(["unclear", "unclear"]);
    expect(states("£1,500,000 buildings sum insured, £50,000")).not.toEqual(["held", "held"]);
    expect(states("Buildings sum insured £50,000, contents sum insured £1,500,000, buildings")).not.toContain("held");
  });
});

it("proves 600 answers in a short time", () => {
  const stems = "roof wall building contents stock machinery turnover wages claims alarm heating address flood lease vehicle cargo glass".split(" ");
  const kinds = ["number", "text", "yes-no", "date"] as const;
  const items = Array.from({ length: 600 }, (_, n) => item(`a${n + 1}`, `${stems[n % 17]} ${stems[(n * 7 + 3) % 17]} value ${String.fromCharCode(97 + (n % 26), 97 + (Math.floor(n / 26) % 26))}x`, kinds[n % 4]!, [`12${n}`, `Made up ${n}`, "Yes", "2026-02-01"][n % 4]!));
  const started = cpuTimer();
  for (let from = 0; from < items.length; from += 20) {
    const own = items.slice(from, from + 20);
    prove(own, [text(...own.map(({ id, label, values }) => say(`${label}: ${values[0]}`, id)))], items);
  }
  // About 0.15 s on this machine. The limit leaves room for a slower one. The first form of the proof took more than 7 s.
  expect(started()).toBeLessThan(1_500);
});
