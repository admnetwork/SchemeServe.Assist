import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import type { QuoteDraft } from "../quote/quote-answers";
import { checkMapping, coverAnswerName, withoutCoverAnswers, type CheckOptions } from "./check-mapping";
import type { Destination, Disposition, Fact } from "./facts";
import { acceptDerived, answerDecision, resolveDecisions, wantsClef, type Decision } from "./resolve";

// Task 9l (Nic, 2026-12-02): a mapped value on a number, date, or text question, or on a cover date, that differs from
// its fact passes only when code proves the conversion. An unproven value goes to the person as a decision with the
// model's value preselected. It is not sent until the person accepts or changes it. Synthetic data only.

const SUBMISSION = `Contents sum insured: £40,000
Start date: 1 Dec 2026
Old start date: 01/12/26
Trading name: ACME TRADING LTD.
Walls: brick walls
Flat roof: none
Staff: 12 employees
Contents again: £27,000 approx
Name: John Smith
Name again: Smith, John
Born: 13/10/1972
Rate: 15%`;

const NOW = new Date("2026-11-27T10:00:00Z");

function testSet() {
  return setOf([
    page("Page1", [
      q("Contents_SI", "Money"),
      q("Start_Date", "DatePicker"),
      q("Trading_Name", "Text"),
      q("Walls", "DropDown", {
        options: [
          { key: "Brick", value: "Brick" },
          { key: "Stone", value: "Stone" },
        ],
      }),
      q("Flat_Roof", "YesNo", { options: yesNo() }),
      q("Employees", "Number"),
      q("CN", "Client.ContactName"),
      q("DOB", "Client.DOB"),
      q("Pct", "Percentage"),
    ]),
  ]);
}

// A set with no InceptionDate question, so a cover date goes to the request field.
function coverSet() {
  return setOf([page("Page1", [q("Employees", "Number")])]);
}

function fact(id: string, value: string, quote: string): Fact {
  return { id, topic: "risk", label: `Fact ${id}`, value, source: "submission", quote };
}

function mapped(f: Fact, destination: Destination, value: string | Record<string, string>, conversion?: string): Disposition {
  return conversion === undefined ? { factId: f.id, state: "mapped", destination, value } : { factId: f.id, state: "mapped", destination, value, conversion };
}

function question(name: string): Destination {
  return { kind: "question", name };
}

function check(facts: Fact[], dispositions: Disposition[], options: CheckOptions = {}, set = testSet()) {
  return checkMapping({ facts, dispositions }, SUBMISSION, set, "FirstPremium", { now: NOW, ...options });
}

function decisionOf(decisions: Decision[], name: string): Decision {
  const found = decisions.find((item) => item.name === name);
  if (found === undefined) throw new Error(`no decision for ${name}`);
  return found;
}

const contents = fact("c", "£40,000", "Contents sum insured: £40,000");
const start = fact("s", "1 Dec 2026", "Start date: 1 Dec 2026");
const oldStart = fact("o", "01/12/26", "Old start date: 01/12/26");
const trading = fact("t", "ACME TRADING LTD.", "Trading name: ACME TRADING LTD.");

describe("checkMapping: a conversion that code proves", () => {
  it("sends a proved number with the conversion text of code", () => {
    const result = check([contents], [mapped(contents, question("Contents_SI"), "40000", "Removed the pound sign.")]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: "c", name: "Contents_SI", value: "40000" }]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code read the amount £40,000 as 40000." });
  });

  it("sends a proved date with the conversion text of code", () => {
    const result = check([start], [mapped(start, question("Start_Date"), "2026-12-01", "Converted the date.")]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: "s", name: "Start_Date", value: "2026-12-01" }]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code read the date 1 Dec 2026 as 2026-12-01." });
  });

  it("sends a proved text with the conversion text of code", () => {
    const result = check([trading], [mapped(trading, question("Trading_Name"), "Acme Trading Ltd", "Changed the case.")]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: "t", name: "Trading_Name", value: "Acme Trading Ltd" }]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code folded the case, the white space, and the punctuation at each end." });
  });

  it("keeps missing-conversion for a value that differs and has no conversion text", () => {
    const result = check([contents], [mapped(contents, question("Contents_SI"), "40000")]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "missing-conversion", factId: "c", blocking: true })]);
    expect(result.answers).toEqual([]);
  });

  it("holds back a computed number with any conversion text", () => {
    const result = check([contents], [mapped(contents, question("Contents_SI"), "27000", "Less the part of 13,000.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "unproven-conversion", factId: "c", blocking: true, name: "Contents_SI", value: "27000", conversion: "Less the part of 13,000." }),
    ]);
  });

  it("holds back a date in an order that code cannot be sure of", () => {
    const result = check([oldStart], [mapped(oldStart, question("Start_Date"), "2026-12-01", "A UK date.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", name: "Start_Date", value: "2026-12-01" })]);
  });

  it("holds back a text value with a word that is not in the fact", () => {
    const result = check([trading], [mapped(trading, question("Trading_Name"), "Acme Holdings Ltd", "The group name.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", name: "Trading_Name", value: "Acme Holdings Ltd" })]);
  });

  it("offers the fact value when the model's value fails the form check", () => {
    // Task 9ai: a value that fails the form check gets the value of the fact that code proves, for the person's accept.
    const result = check([contents], [mapped(contents, question("Contents_SI"), "27,000", "Less the part.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "40000", formFailed: expect.objectContaining({ value: "27,000", form: "number" }) })]);
  });

  it("leaves a choice and a Yes or No question on their own path", () => {
    const walls = fact("w", "brick walls", "Walls: brick walls");
    const roof = fact("r", "none", "Flat roof: none");
    const result = check(
      [walls, roof],
      [mapped(walls, question("Walls"), "Brick", "The walls are brick."), mapped(roof, question("Flat_Roof"), "No", "No flat roof.")],
    );
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: "w", name: "Walls", value: "Brick" },
      { factId: "r", name: "Flat_Roof", value: "No" },
    ]);
  });
});

describe("resolveDecisions: a value that code cannot prove", () => {
  const computed = () => check([contents], [mapped(contents, question("Contents_SI"), "27000", "Less the part of 13,000.")]);

  it("gives a decision with the model's value preselected, and the model's conversion text", () => {
    const decision = decisionOf(resolveDecisions(computed(), testSet(), "FirstPremium", { draft: new Map() }), "Contents_SI");
    expect(decision).toMatchObject({ kind: "conversion", value: "27000", conversion: "Less the part of 13,000.", factIds: ["c"], closed: null });
    expect(decision.derived).toMatchObject({ value: "27000", preselected: true, by: "model" });
    expect(decision.derived?.note).toContain("Less the part of 13,000.");
    expect(decision.control).toEqual({ kind: "number" });
    expect(wantsClef(decision)).toBe(false);
  });

  it("stays open with derivedNeedsAccept false, because code proved nothing", () => {
    const decision = decisionOf(resolveDecisions(computed(), testSet(), "FirstPremium", { draft: new Map(), derivedNeedsAccept: false }), "Contents_SI");
    expect(decision.closed).toBeNull();
  });

  it("sends the value on accept, and the new value on a change", () => {
    const decision = decisionOf(resolveDecisions(computed(), testSet(), "FirstPremium", { draft: new Map() }), "Contents_SI");
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted.ok && accepted.draft.get("Contents_SI")).toEqual({ value: "27000", source: "person" });
    const changed = answerDecision(new Map(), decision, "30000");
    expect(changed.ok && changed.draft.get("Contents_SI")).toEqual({ value: "30000", source: "person" });
    const draft: QuoteDraft = accepted.ok ? accepted.draft : new Map();
    const closed = decisionOf(resolveDecisions(computed(), testSet(), "FirstPremium", { draft }), "Contents_SI");
    expect(closed.closed).toEqual({ source: "person", answers: [{ name: "Contents_SI", value: "27000" }] });
  });

  it("gives the decision no convention, because the model's value prefills it", () => {
    const conventions = new Map([["CONTENTS_SI", { question: "Contents_SI", value: "0", condition: "no-answer" as const, basis: "A synthetic basis." }]]);
    const decision = decisionOf(resolveDecisions(computed(), testSet(), "FirstPremium", { draft: new Map(), conventions }), "Contents_SI");
    expect(decision.convention).toBeNull();
  });
});

describe("checkMapping and resolveDecisions: a cover date", () => {
  const cover = (f: Fact, value: string, conversion: string, options: CheckOptions = {}) =>
    check([f], [mapped(f, { kind: "cover", field: "inceptionDate" }, value, conversion)], options, coverSet());

  it("sends a proved cover date with the conversion text of code", () => {
    const result = cover(start, "2026-12-01", "Converted the date.");
    expect(result.issues).toEqual([]);
    expect(result.cover).toEqual({ inceptionDate: { factId: "s", value: "2026-12-01" } });
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code read the date 1 Dec 2026 as 2026-12-01." });
  });

  it("holds back a cover date that code cannot prove until the person accepts it", () => {
    const result = cover(oldStart, "2026-12-01", "A UK date.");
    expect(result.cover).toEqual({});
    const name = coverAnswerName("inceptionDate");
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", name, value: "2026-12-01", blocking: true })]);
    const decision = decisionOf(resolveDecisions(result, coverSet(), "FirstPremium", { draft: new Map() }), name);
    expect(decision).toMatchObject({ kind: "conversion", text: "Inception date", control: { kind: "date" }, closed: null });
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted.ok).toBe(true);
    const draft: QuoteDraft = accepted.ok ? accepted.draft : new Map();
    expect(draft.get(name)).toEqual({ value: "2026-12-01", source: "person" });
    // The accepted value goes to the cover field of the request, not to the answers.
    const after = cover(oldStart, "2026-12-01", "A UK date.", { answers: { [name]: "2026-12-01" } });
    expect(after.cover).toEqual({ inceptionDate: { factId: "o", value: "2026-12-01" } });
    expect(after.answers).toEqual([]);
    const changed = cover(oldStart, "2026-12-01", "A UK date.", { answers: { [name]: "2026-12-02" } });
    expect(changed.cover).toEqual({ inceptionDate: { factId: "o", value: "2026-12-02" } });
  });
});

describe("checkMapping: an answer of an answers decision that code cannot prove", () => {
  it("offers the model's value for the person's accept, with the note", () => {
    const staff = fact("e", "12 employees", "Staff: 12 employees");
    const result = check([staff], [mapped(staff, question("Employees"), "14", "Two more next year."), mapped(staff, question("Trading_Name"), "12 staff", "The staff count.")]);
    const issue = result.issues.find((item) => item.kind === "many-dispositions");
    expect(issue).toBeDefined();
    const picks = issue?.kind === "many-dispositions" ? issue.picks ?? [] : [];
    expect(picks.find((pick) => pick.name === "Employees")).toMatchObject({ state: "offer", answers: [{ name: "Employees", value: "14" }], issue: "Value from the model. Not accepted yet." });
    expect(result.answers).toEqual([]);
  });
});

// The review of Task 9l asked for these points. Synthetic data only.
describe("checkMapping and resolveDecisions: review points of Task 9l", () => {
  it("sends a composite value to the person when a part is not in the fact", () => {
    const name = fact("n", "John Smith", "Name: John Smith");
    const result = check([name], [mapped(name, question("CN"), { Title: "Dr", Firstname: "Jane", Surname: "Doe" }, "Split.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([
      expect.objectContaining({
        kind: "unproven-conversion",
        name: "CN",
        parts: [
          { name: "CN_Title", value: "Dr" },
          { name: "CN_Firstname", value: "Jane" },
          { name: "CN_Surname", value: "Doe" },
        ],
      }),
    ]);
    const decision = decisionOf(resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() }), "CN");
    expect(decision).toMatchObject({ kind: "conversion", closed: null });
    expect(decision.parts.map((part) => part.name)).toEqual(expect.arrayContaining(["CN_Title", "CN_Firstname", "CN_Surname"]));
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted.ok && [...accepted.draft]).toEqual([
      ["CN_Title", { value: "Dr", source: "person" }],
      ["CN_Firstname", { value: "Jane", source: "person" }],
      ["CN_Surname", { value: "Doe", source: "person" }],
    ]);
  });

  it("sends a composite value whose parts code proves as words of the fact, in the order of the fact", () => {
    const name = fact("m", "John Smith", "Name: John Smith");
    const result = check([name], [mapped(name, question("CN"), { Firstname: "John" }, "The first name only.")]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: "m", name: "CN_Firstname", value: "John" }]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code found each part as whole words of the fact, in the order of the fact." });
  });

  // Re-review of Task 9l: the parts keep the word order of the fact, as provenSplit does.
  it.each([
    ["John Smith", "Name: John Smith", { Firstname: "Smith", Surname: "John" }],
    ["Smith, John", "Name again: Smith, John", { Firstname: "John", Surname: "Smith" }],
  ])("sends a composite value whose parts change the word order of %s to the person", (value, quote, parts) => {
    const name = fact("m", value, quote);
    const result = check([name], [mapped(name, question("CN"), parts, "Reordered.")]);
    expect(result.answers).toEqual([]);
    expect(result.issues[0]).toMatchObject({ kind: "unproven-conversion", name: "CN" });
  });

  // Re-review of Task 9l: the fact value counts only as whole tokens of a quote piece.
  it("does not prove a value from a fact value that is only inside a number of the quote", () => {
    const inside = fact("i", "7,000", "Contents again: £27,000 approx");
    const result = check([inside], [mapped(inside, question("Contents_SI"), "7000", "x")]);
    expect(result.answers).toEqual([]);
    // One digit is lost, so code offers the amount of the quote.
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "27000", misread: { value: "7000", offered: true } })]);
  });

  // Re-review of Task 9l: the one Accept of a composite decision keeps a part that holds the person's answer.
  it("keeps the person's answer to a part when the person accepts the model's values", () => {
    const name = fact("n", "John Smith", "Name: John Smith");
    // A required name stays open until each required part has an answer.
    const required = setOf([page("Page1", [q("CN", "Client.ContactName", { required: true })])]);
    const result = check([name], [mapped(name, question("CN"), { Title: "Dr", Firstname: "Jane", Surname: "Doe" }, "Split.")], {}, required);
    const draft: QuoteDraft = new Map([["CN_Firstname", { value: "Janet", source: "person" }]]);
    const decision = decisionOf(resolveDecisions(result, required, "FirstPremium", { draft }), "CN");
    expect(decision.closed).toBeNull();
    const accepted = acceptDerived(draft, decision);
    expect(accepted.ok && accepted.draft.get("CN_Firstname")).toEqual({ value: "Janet", source: "person" });
    expect(accepted.ok && accepted.draft.get("CN_Surname")).toEqual({ value: "Doe", source: "person" });
  });

  it("gives a proved answer and an unproven value of two facts on one question the conflict decision", () => {
    const again = fact("b", "£27,000 approx", "Contents again: £27,000 approx");
    const result = check([contents, again], [mapped(contents, question("Contents_SI"), "40000", "x"), mapped(again, question("Contents_SI"), "12345", "x")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "conflict", factId: "b", with: "c", misfit: true })]));
    const decisions = resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() });
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: "conflict", name: "Contents_SI", factIds: ["c", "b"], values: ["40000", "12345"] });
  });

  it("puts each fact of one question in its conflict decision, also a third fact", () => {
    const again = fact("b", "£27,000 approx", "Contents again: £27,000 approx");
    const later = fact("e", "£27,000 approx", "Contents again: £27,000 approx");
    const result = check([contents, again, later], [mapped(contents, question("Contents_SI"), "40000", "x"), mapped(again, question("Contents_SI"), "12345", "x"), mapped(later, question("Contents_SI"), "54321", "x")]);
    const decisions = resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() });
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: "conflict", factIds: ["c", "b", "e"], values: ["40000", "12345", "54321"] });
  });

  it("asks the person to accept one value when the facts of a question all give that value", () => {
    const again = fact("b", "£27,000 approx", "Contents again: £27,000 approx");
    const result = check([contents, again], [mapped(contents, question("Contents_SI"), "40000", "x"), mapped(again, question("Contents_SI"), "40000", "x")]);
    const decisions = resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() });
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: "conversion", name: "Contents_SI", factIds: ["c", "b"], value: "40000", closed: null, derived: { value: "40000", preselected: true, by: "model" } });
  });

  it("proves a date of birth as a date", () => {
    const born = fact("d", "13/10/1972", "Born: 13/10/1972");
    const result = check([born], [mapped(born, question("DOB"), "1972-10-13", "x")]);
    expect(result.issues).toEqual([]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code read the date 13/10/1972 as 1972-10-13." });
  });

  it("does not prove a value from a fact value that no quote piece holds", () => {
    const fake = fact("z", "27,000", "Contents sum insured: £40,000");
    const result = check([fake], [mapped(fake, question("Contents_SI"), "27000", "x")]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "27000" })]);
  });

  it("removes one trailing % only on a Percentage question", () => {
    const rate = fact("p", "15%", "Rate: 15%");
    expect(check([rate], [mapped(rate, question("Pct"), "15", "x")]).answers).toEqual([{ factId: "p", name: "Pct", value: "15" }]);
    expect(check([rate], [mapped(rate, question("Employees"), "15", "x")]).issues).toEqual([expect.objectContaining({ kind: "unproven-conversion" })]);
  });

  it("keeps a cover date decision open when the person's answer is not yyyy-MM-dd", () => {
    const name = coverAnswerName("inceptionDate");
    const options = { answers: { [name]: "01/12/2026" } };
    const result = check([oldStart], [mapped(oldStart, { kind: "cover", field: "inceptionDate" }, "2026-12-01", "A UK date.")], options, coverSet());
    expect(result.cover).toEqual({});
    const draft: QuoteDraft = new Map([[name, { value: "01/12/2026", source: "person" }]]);
    expect(decisionOf(resolveDecisions(result, coverSet(), "FirstPremium", { draft }), name).closed).toBeNull();
  });
});

describe("withoutCoverAnswers", () => {
  it("removes the answers of the cover dates and keeps the others", () => {
    const draft = new Map([
      [coverAnswerName("inceptionDate"), 1],
      ["cover EXPIRYDATE", 2],
      ["Employees", 3],
    ]);
    expect([...withoutCoverAnswers(draft)]).toEqual([["Employees", 3]]);
  });
});

// A clean copy (slice 13 Task 44): restore.ts marks an answer with a number that its quote does not hold.
describe("checkMapping: an answer that a clean copy must not offer", () => {
  const staff = fact("e", "12 employees", "Staff: 12 employees");
  const open = { kind: "unproven-conversion", factId: "e", blocking: true, value: "", conversion: "", notRestored: true };
  const marked = (name: string, value: string): Disposition => ({ ...mapped(staff, question(name), value, "Two more next year."), notOffered: /\d/.test(value) ? "number" : "text" }) as Disposition;

  it("opens with no value when code cannot prove it", () => {
    const result = check([staff], [marked("Employees", "14")]);
    expect(result.issues).toEqual([expect.objectContaining({ ...open, name: "Employees" })]);
    const decision = decisionOf(resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() }), "Employees");
    expect([decision.derived, decision.closed]).toEqual([null, null]);
    expect(JSON.stringify(decision)).not.toContain("14");
  });

  it("opens for an option too, which needs no proof in a mapping of the original text", () => {
    const set = setOf([page("Page1", [q("Band", "DropDown", { options: ["1", "2-5", "14-20"].map((value) => ({ key: value, value })) })])]);
    expect(check([staff], [mapped(staff, question("Band"), "14-20", "Two more next year.")], {}, set).answers).toHaveLength(1);
    const result = check([staff], [marked("Band", "14-20")], {}, set);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ ...open, name: "Band" })]);
  });

  it("opens with no value for words too, but keeps an option in words", () => {
    const result = check([staff], [marked("Trading_Name", "forty-four")]);
    expect(result.issues).toEqual([expect.objectContaining({ ...open, name: "Trading_Name" })]);
    const decision = decisionOf(resolveDecisions(result, testSet(), "FirstPremium", { draft: new Map() }), "Trading_Name");
    expect([decision.derived, decision.closed]).toEqual([null, null]);
    expect(JSON.stringify(decision)).not.toContain("forty");
    expect(check([staff], [marked("Walls", "Brick")]).answers).toEqual([{ factId: "e", name: "Walls", value: "Brick" }]);
  });

  it("opens the reading of a tick box with no value", () => {
    const text = "Listed   [x]";
    const box = fact("b", "Yes", text);
    const set = setOf([page("Page1", [q("Flat_Roof", "YesNo", { options: yesNo() })])]);
    const run = (extra: object) => checkMapping({ facts: [box], dispositions: [{ ...mapped(box, question("Flat_Roof"), "Yes"), ...extra } as Disposition] }, text, set, "FirstPremium", { now: NOW });
    expect(run({}).issues).toEqual([expect.objectContaining({ kind: "misfit", reading: true, value: "Yes" })]);
    expect(run({ notOffered: "text" }).issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "", notRestored: true })]);
  });

  it("needs no decision for a text that gives no answer when another fact gives the same answer", () => {
    const none = fact("n", "Staff again: 14 employees", "Contents again: £27,000 approx");
    const roof = fact("r", "none", "Flat roof: none");
    const run = (extra: object) => check([none, roof], [{ ...mapped(none, question("Flat_Roof"), "No", "Nothing says so."), ...extra } as Disposition, mapped(roof, question("Flat_Roof"), "No", "None means No.")]);
    expect(run({ notOffered: "text" }).issues.map(({ kind }) => kind)).toEqual(run({}).issues.map(({ kind }) => kind));
  });

  it("is a choice with no value beside another answer of the fact", () => {
    const result = check([staff], [marked("Employees", "14"), mapped(staff, question("Trading_Name"), "12 staff", "The staff count.")]);
    const issue = result.issues.find((item) => item.kind === "many-dispositions");
    const picks = issue?.kind === "many-dispositions" ? issue.picks ?? [] : [];
    expect(picks.find((pick) => pick.name === "Employees")).toMatchObject({ state: "choose", value: "", conversion: null, answers: [] });
  });
});
