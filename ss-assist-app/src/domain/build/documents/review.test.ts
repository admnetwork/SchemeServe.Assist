import { describe, expect, it } from "vitest";
import { propertyOwners } from "../../../../test/property-owners-spec";
import { perfectBuild } from "../../../../test/property-owners-build";
import { rewordedBuild, rewordedSections, withKey } from "../../../../test/documents-build";
import { validSet } from "../../../../test/question-set-builder";
import { specSections } from "../spec-sections";
import { checkFile } from "./check";
import { choiceCount, documentDefaults, likelyQuestions, NO_CHOICES, reviewDocuments, type DocumentsReview, type ReviewChoices } from "./review";
import { writeDocument } from "./write";

// The choices of a person for the two documents. The specification and the set are synthetic.

const set = rewordedBuild();
const defaults = documentDefaults(set, rewordedSections());
type Own = { statement?: Partial<ReviewChoices["documents"]["statement"]>; schedule?: Partial<ReviewChoices["documents"]["schedule"]>; items?: ReviewChoices["items"] };
const choicesOf = ({ statement, schedule, items = {} }: Own): ReviewChoices => ({
  documents: { statement: { ...NO_CHOICES.documents.statement, ...statement }, schedule: { ...NO_CHOICES.documents.schedule, ...schedule } },
  items,
});
const review = (own: Own = {}, of = defaults) => reviewDocuments(of, choicesOf(own));
const itemOf = (text: string, of: DocumentsReview = review()) => of.items.find((item) => item.text === text)!;
const fileOf = (of: DocumentsReview, kind: "statement" | "schedule") => writeDocument(of.documents[kind].layout);
const keyOf = (label: string, kind: "statement" | "schedule" = "schedule", of = review()) => of.documents[kind].parts.flatMap(({ rows }) => rows).find((row) => row.label === label)!.key;
const questionOf = (label: string) => defaults.questions.find((question) => question.label === label)!;

describe("reviewDocuments", () => {
  it("gives the defaults of Assist when the person changed nothing", () => {
    const own = review();
    expect(own.counts).toEqual({ total: 63, built: 51, uncertain: 4, needsDecision: 10, notBuilt: 2 });
    // With the words of the specification in the questions, only the texts and one item are open.
    expect(review({}, documentDefaults(withKey(perfectBuild()), propertyOwners().sections)).counts).toEqual({ total: 63, built: 53, uncertain: 0, needsDecision: 8, notBuilt: 2 });
    expect(choiceCount(NO_CHOICES)).toBe(0);
    for (const kind of ["statement", "schedule"] as const) expect(checkFile(fileOf(own, kind), set)).toEqual([]);
  });

  it("switches a part on and off, and an item follows its part", () => {
    const own = review({ statement: { off: { "Referral notes#1": false } }, schedule: { off: { [keyOf("Commission")]: false, [keyOf("Net premium")]: true } } });
    expect(itemOf("commission if shown", own)).toMatchObject({ state: "built" });
    expect(itemOf("Referral notes where applicable", own)).toMatchObject({ state: "built" });
    expect(itemOf("Net premium", own)).toMatchObject({ state: "not-built", reason: "off" });
    expect(fileOf(own, "schedule")).toContain("Commission");
    expect(fileOf(own, "schedule")).not.toContain("Net premium");
  });

  it("leaves out a heading with nothing under it", () => {
    const premium = review().documents.schedule.parts.find(({ heading }) => heading === "Premium")!;
    const off = Object.fromEntries(premium.rows.map(({ key }) => [key, true]));
    expect(fileOf(review({ schedule: { off } }), "schedule")).not.toContain("Premium</h2>");
  });

  it("changes the name, a heading, and a label, and keeps the matches", () => {
    const own = review({ schedule: { title: "Your cover", labels: { [keyOf("Net premium")]: "Premium before tax", "Broker#1": "Your broker" } } });
    const file = fileOf(own, "schedule");
    for (const text of ["Your cover</h1>", "Premium before tax", "Your broker</h2>"]) expect(file).toContain(text);
    expect(itemOf("Net premium", own)).toMatchObject({ state: "built" });
    expect(own.counts).toEqual(review().counts);
    expect(checkFile(file, set)).toEqual([]);
  });

  it("does not use an empty name or label", () => {
    const own = review({ schedule: { title: " ", labels: { [keyOf("Net premium")]: "" } } });
    expect(own.documents.schedule.layout.title).toBe("Policy Schedule");
    expect(fileOf(own, "schedule")).toContain("Net premium");
  });

  it("uses the wording of the person for each item that asks for it", () => {
    const own = review({ schedule: { texts: { "Special excesses": "The underwriter can change an excess." } } });
    expect(own.items.filter(({ kind }) => kind === "special-excess").map(({ state }) => state)).toEqual(["built", "built"]);
    expect(fileOf(own, "schedule")).toContain("The underwriter can change an excess.");
    expect(fileOf(own, "schedule")).not.toContain("Wording needed: Special excesses");
  });

  it("leaves out a notice, and says so", () => {
    const own = review({ schedule: { off: { "text:claims notification": true } } });
    expect(itemOf("claims notification", own)).toMatchObject({ state: "not-built", reason: "off" });
    expect(fileOf(own, "schedule")).not.toContain("claims notification");
  });

  it("lists each text that needs a wording, also one that no item asks for", () => {
    const small = documentDefaults(set, specSections("# 1. Policy Schedule\n\n- Net premium\n"));
    const own = reviewDocuments(small, NO_CHOICES);
    expect(own.wordings.map(({ document, subject, asks }) => [document, subject, asks])).toEqual([
      ["statement", "The insurer relies on this information, and incorrect or incomplete information can affect the cover.", []],
      ["schedule", "Policy and section limits", []],
      ["schedule", "Standard excesses", []],
    ]);
    expect(review().wordings.find(({ subject }) => subject === "Special excesses")!.asks).toHaveLength(2);
  });

  it("puts the question that the person picks in the document, one time", () => {
    const { id } = itemOf("Material disclosures");
    const question = questionOf("Construction type");
    const own = review({ items: { [id]: { use: "pick", questions: [question.key] } } });
    expect(itemOf("Material disclosures", own)).toMatchObject({ state: "built", reason: null, by: ["Construction type"], isCertain: true });
    // The Statement of Fact has each question already.
    expect(fileOf(own, "statement")).toBe(fileOf(review(), "statement"));
  });

  it("adds a picked question that the schedule does not have, in the section of the item", () => {
    const { id } = itemOf("contact information");
    const single = questionOf("Proposer type");
    const column = questionOf("Construction type");
    const own = review({ items: { [id]: { use: "pick", questions: [single.key, column.key] } } });
    const at = (label: string) => own.documents.schedule.parts.find(({ rows }) => rows.some((row) => row.label === label))!.heading;
    expect([at("Proposer type"), at("Construction type")]).toEqual(["Insured", "Property schedule"]);
    expect(itemOf("contact information", own)).toMatchObject({ state: "built", by: ["Proposer type", "Construction type"], isCertain: true });
    expect(checkFile(fileOf(own, "schedule"), set)).toEqual([]);
    expect(fileOf(own, "schedule").match(/GroupBy Field="Prop"/g)).toHaveLength(2);
  });

  it("says that a picked question is off when the person switches its row off", () => {
    const { id } = itemOf("Net premium");
    const question = questionOf("Buildings sum insured");
    const items = { [id]: { use: "pick" as const, questions: [question.key] } };
    expect(itemOf("Net premium", review({ items }))).toMatchObject({ state: "built" });
    expect(itemOf("Net premium", review({ items, schedule: { off: { [keyOf("Buildings sum insured")]: true } } }))).toMatchObject({ state: "not-built", reason: "off" });
  });

  it("adds the text that the person writes for an item", () => {
    const { id } = itemOf("Unoccupancy status");
    const own = review({ items: { [id]: { use: "write", text: "See the survey." } } });
    expect(itemOf("Unoccupancy status", own)).toMatchObject({ state: "built", isCertain: true });
    expect(fileOf(own, "statement")).toContain("See the survey.");
    expect(itemOf("Unoccupancy status", review({ items: { [id]: { use: "write", text: " " } } }))).toMatchObject({ state: "needs-decision" });
  });

  it("puts the amount of an excess that the person writes in the section of the excesses", () => {
    const small = documentDefaults(set, specSections("# 1. Policy Schedule\n\n| Cover | Standard excess |\n| --- | --- |\n| Fire | |\n| Theft | GBP 100 |\n"));
    const fire = reviewDocuments(small, NO_CHOICES).items.find(({ text }) => text === "Fire")!;
    const own = reviewDocuments(small, choicesOf({ items: { [fire.id]: { use: "write", text: "GBP 250" } } }));
    expect(own.documents.schedule.parts.find(({ heading }) => heading === "Excesses")!.rows.map(({ label }) => label)).toEqual(["Theft", "Fire"]);
    expect(own.items.map(({ state }) => state)).toEqual(["built", "built"]);
  });

  it("makes a match certain when the person says that it is correct", () => {
    const { id } = itemOf("contact information");
    const own = review({ items: { [id]: { use: "accept" } } });
    expect(itemOf("contact information", own)).toMatchObject({ state: "built", isCertain: true });
    expect(own.counts.uncertain).toBe(3);
  });

  it("leaves out an item", () => {
    const { id } = itemOf("Material disclosures");
    expect(itemOf("Material disclosures", review({ items: { [id]: { isOut: true } } }))).toMatchObject({ state: "not-built", reason: "left-out" });
  });

  it("takes the rows of a left-out match out of the document, and puts them back", () => {
    const { id } = itemOf("contact information");
    const own = review({ items: { [id]: { isOut: true } } });
    for (const label of ["Contact name", "Contact email", "Contact telephone"]) expect(fileOf(own, "schedule")).not.toContain(label);
    expect(itemOf("contact information", own)).toMatchObject({ state: "not-built", reason: "left-out", by: [] });
    // A switch of the person wins.
    const key = keyOf("Contact email");
    const shown = review({ items: { [id]: { isOut: true } }, schedule: { off: { [key]: false } } });
    expect(fileOf(shown, "schedule")).toContain("Contact email");
    expect(itemOf("contact information", shown).by).toEqual(["Contact email"]);
  });

  it("keeps a row that another item needs, and names it", () => {
    const own = review({ items: { [itemOf("terrorism").id]: { isOut: true } } });
    // "Each insured property and selected covers" needs the row too.
    expect(fileOf(own, "schedule")).toContain("Terrorism cover to include?");
    expect(itemOf("terrorism", own)).toMatchObject({ state: "not-built", reason: "left-out", by: ["Terrorism cover to include?"] });
    const both = review({ items: { [itemOf("terrorism").id]: { isOut: true }, [itemOf("Each insured property and selected covers").id]: { isOut: true } } });
    expect(fileOf(both, "schedule")).not.toContain("Terrorism cover to include?");
  });

  it("keeps an earlier answer of the person when an item comes back", () => {
    const { id } = itemOf("contact information");
    expect(itemOf("contact information", review({ items: { [id]: { use: "accept", isOut: false } } }))).toMatchObject({ state: "built", isCertain: true });
  });

  it("does not count a written text as built when its section is off", () => {
    const { id } = itemOf("Unoccupancy status");
    const items = { [id]: { use: "write" as const, text: "See the survey." } };
    const { key } = review({ items }).documents.statement.parts.find(({ rows }) => rows.some(({ label }) => label === "Unoccupancy status"))!;
    const own = review({ items, statement: { off: { [key]: true } } });
    expect(fileOf(own, "statement")).not.toContain("See the survey.");
    expect(itemOf("Unoccupancy status", own)).toMatchObject({ state: "not-built", reason: "off" });
  });

  it("builds a fact in part when one of its two rows is off, and names the missing one", () => {
    const own = review({ schedule: { off: { [keyOf("Cover ends")]: true } } });
    expect(itemOf("policy period", own)).toMatchObject({ state: "needs-decision", reason: "part-only", by: ["Cover starts"], missing: ["Cover ends"] });
    const none = review({ schedule: { off: { [keyOf("Cover ends")]: true, [keyOf("Cover starts")]: true } } });
    expect(itemOf("policy period", none)).toMatchObject({ state: "not-built", reason: "off" });
  });

  it("names the part of an item that has no question", () => {
    expect(itemOf("Assumptions and declarations")).toMatchObject({ reason: "part-only", missing: ["Assumptions"] });
  });

  it("gives the note of the premium a switch, and says that it prints on an adjustment only", () => {
    const row = review().documents.schedule.parts.find(({ heading }) => heading === "Premium")!.rows.find(({ kind }) => kind === "sentence")!;
    expect(row).toMatchObject({ onAdjustment: true, isOff: false });
    expect(row.label).toMatch(/change in premium/);
    expect(fileOf(review({ schedule: { off: { [row.key]: true } } }), "schedule")).not.toMatch(/change in premium/);
    expect(review().documents.schedule.parts.flatMap(({ rows }) => rows).find(({ label }) => label === "Date of this change")).toMatchObject({ onAdjustment: true });
  });

  it("gives each table question a row, so that the person can take it out and change its heading", () => {
    const { key } = questionOf("Claims table");
    const added = [{ section: "Cover summary", question: key }];
    const own = review({ schedule: { added } });
    const row = own.documents.schedule.parts.find(({ heading }) => heading === "Cover summary")!.rows.find(({ label }) => label === "Claims table")!;
    expect(fileOf(own, "schedule")).toContain("Claims table");
    expect(fileOf(review({ schedule: { added, off: { [row.key]: true } } }), "schedule")).not.toContain("Claims table");
    expect(fileOf(review({ schedule: { added, labels: { [row.key]: "Losses" } } }), "schedule")).toContain("Losses</h3>");
    const statementRow = keyOf("Claims table", "statement");
    expect(fileOf(review({ statement: { off: { [statementRow]: true } } }), "statement")).not.toContain("Claims table");
  });

  it("switches the endorsements of the policy and of each property on their own", () => {
    const rows = review().documents.schedule.parts.find(({ heading }) => heading === "Endorsements")!.rows;
    expect(rows.map(({ label }) => label)).toEqual(["Endorsements of the policy", "Endorsements of each row: Property"]);
    const own = review({ schedule: { off: { [rows[1]!.key]: true } } });
    expect(fileOf(own, "schedule")).toContain("[Underwriting.Memorandum.Policy]");
    expect(fileOf(own, "schedule")).not.toContain("[Underwriting.Memorandum.Prop]");
    expect(itemOf("All policy-level and property-level endorsements", own)).toMatchObject({ state: "needs-decision", reason: "part-only", missing: ["The endorsements of each property"] });
    expect(fileOf(review({ schedule: { off: { [rows[0]!.key]: true } } }), "schedule")).not.toContain("[Underwriting.Memorandum.Policy]");
  });

  it("names a match by the label that the person gave", () => {
    const own = review({ schedule: { labels: { [keyOf("Net premium")]: "Before tax" } } });
    expect(itemOf("Net premium", own).by).toEqual(["Before tax"]);
  });

  it("gives the introductions", () => {
    expect(review().intros.map(({ text }) => text)).toContain("The SOF should show one row per property with:");
  });

  it("does not build the items of a document that is out", () => {
    const own = review({ schedule: { isOut: true } });
    expect(own.items.filter(({ document }) => document === "schedule").every(({ state, reason }) => state === "not-built" && reason === "left-out")).toBe(true);
    expect(own.wordings.map(({ document }) => document)).toEqual(["statement"]);
  });

  it("names each empty section, and the person can add a question to it", () => {
    const empty = documentDefaults(validSet(), specSections("# 1. Policy Schedule\n\n- Net premium\n"));
    const first = reviewDocuments(empty, NO_CHOICES);
    expect(first.documents.schedule.empty).toContain("Insured");
    const [question] = first.questions;
    const own = reviewDocuments(empty, choicesOf({ schedule: { added: [{ section: "Insured", question: question!.key }] } }));
    expect(own.documents.schedule.empty).not.toContain("Insured");
    expect(own.documents.schedule.parts.map(({ heading }) => heading).slice(0, 3)).toEqual(["Policy", "Insured", "Broker"]);
  });

  it("adds a question to a section one time", () => {
    const { key } = questionOf("Terrorism cover to include?");
    const own = review({ schedule: { added: [{ section: "Cover summary", question: key }] } });
    expect(fileOf(own, "schedule")).toBe(fileOf(review(), "schedule"));
  });

  it("adds the key column to the endorsements, although the block of the endorsements has it", () => {
    const { key } = questionOf("Property address");
    const own = review({ schedule: { added: [{ section: "Endorsements", question: key }] } });
    expect(own.documents.schedule.parts.find(({ heading }) => heading === "Endorsements")!.rows.map(({ label }) => label)).toEqual(expect.arrayContaining(["Property address"]));
  });

  it("ignores a choice for a question or an item that the build no longer has", () => {
    const own = review({ items: { gone: { use: "accept" }, [itemOf("contact information").id]: { use: "pick", questions: ["gone"] } }, schedule: { added: [{ section: "Insured", question: "gone" }] } });
    expect(own.counts).toEqual(review().counts);
  });

  it("counts the changes of the person", () => {
    expect(choiceCount(choicesOf({ schedule: { title: "A", texts: { x: "y" }, off: { a: true }, added: [{ section: "Insured", question: "q" }] }, items: { i: { use: "accept" }, j: {} } }))).toBe(5);
  });
});

describe("likelyQuestions", () => {
  it("gives the questions that share a word first, and no other", () => {
    const labels = likelyQuestions(itemOf("Unoccupancy status"), defaults.questions).map(({ label }) => label);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThanOrEqual(5);
    expect(labels.every((label) => /occup/i.test(label))).toBe(true);
  });

  it("gives the question with the most words of the item first", () => {
    const ask = { ...itemOf("Unoccupancy status"), kind: "part" as const, text: "Terrorism cover" };
    expect(likelyQuestions(ask, defaults.questions)[0]?.label).toBe("Terrorism cover to include?");
  });
});

describe("the times of a document", () => {
  const made = (kind: "statement" | "schedule", of: DocumentsReview) => of.items.find((item) => item.kind === "production" && item.document === kind)!;

  it("reads the times from the specification, and the item is built", () => {
    const own = review();
    expect(own.documents.statement.times).toMatchObject({ statuses: ["Quotation", "On Cover"], recordType: "All" });
    expect(own.documents.schedule.times).toMatchObject({ statuses: ["On Cover"], recordType: "All" });
    for (const kind of ["statement", "schedule"] as const) expect(made(kind, own)).toMatchObject({ state: "built", reason: null, isCertain: true });
  });

  it("does not have the item when the person takes a time out, and has it with one more", () => {
    expect(made("statement", review({ statement: { statuses: ["Quotation"] } }))).toMatchObject({ state: "not-built", reason: "rules" });
    expect(made("statement", review({ statement: { recordType: "Renewal" } }))).toMatchObject({ state: "not-built", reason: "rules" });
    expect(made("schedule", review({ schedule: { statuses: ["Quotation", "On Cover"] } }))).toMatchObject({ state: "built" });
    expect(made("schedule", review({ schedule: { isOut: true } }))).toMatchObject({ state: "not-built", reason: "left-out" });
  });

  it("uses a default when the specification does not say it, and the person must check a text that is not clear", () => {
    const of = (text: string) => documentDefaults(set, specSections(text));
    const silent = review({}, of("# 1. Business\n\nWe insure kennels.\n"));
    expect(silent.documents.statement.times.statuses).toEqual(["Quotation", "On Cover"]);
    expect(silent.documents.schedule.times.statuses).toEqual(["On Cover"]);
    const unclear = of("# 9. Outputs\n\n- Policy Schedule on request\n");
    expect(made("schedule", review({}, unclear))).toMatchObject({ state: "needs-decision", reason: "times" });
    expect(review({}, unclear).documents.schedule.times.statuses).toEqual(["On Cover"]);
    expect(made("schedule", review({ schedule: { statuses: ["Pending"] } }, unclear))).toMatchObject({ state: "built", isCertain: true });
  });

  it.each(["not on cancellation", "Never at quote", "On renewal only"])("uses the default for %s, and the person must decide", (when) => {
    const of = documentDefaults(set, specSections(`# 9. Outputs\n\n- Policy Schedule ${when}\n`));
    const own = review({}, of);
    expect(own.documents.schedule.times).toEqual({ statuses: ["On Cover"], recordType: "All" });
    const item = made("schedule", own);
    expect(item).toMatchObject({ state: "needs-decision", reason: "times", by: ["On Cover"] });
    expect(made("schedule", review({ items: { [item.id]: { use: "accept" } } }, of))).toMatchObject({ state: "built", isCertain: true });
    expect(made("schedule", review({ schedule: { recordType: "Renewal" } }, of))).toMatchObject({ state: "built", isCertain: true });
    expect(made("schedule", review({ schedule: { statuses: [] } }, of))).toMatchObject({ state: "not-built", reason: "rules" });
  });

  it("counts a change of the times", () => {
    expect(choiceCount(choicesOf({ statement: { statuses: [], recordType: "Renewal" } }))).toBe(2);
  });
});
