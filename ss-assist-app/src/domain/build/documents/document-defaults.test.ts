import { describe, expect, it } from "vitest";
import { propertyOwners } from "../../../../test/property-owners-spec";
import { perfectBuild } from "../../../../test/property-owners-build";
import { withKey } from "../../../../test/documents-build";
import { col, q } from "../../../../test/property-owners-set";
import { validSet } from "../../../../test/question-set-builder";
import type { Question, QuestionSet } from "../../question-set/types";
import { warningName } from "../rules/warning-questions";
import { specSections } from "../spec-sections";
import { proposedLimits } from "./limits";
import { documentDefaults, NO_CHOICES, reviewDocuments, type ReviewChoices } from "./review";
import { singularOf } from "./words";
import { writeDocument } from "./write";

// What the documents show with no choice of the person: no prompt for the broker, one line for the covers of each property, and a proposal
// for the limits. All values are synthetic.

type Own = { statement?: Partial<ReviewChoices["documents"]["statement"]>; schedule?: Partial<ReviewChoices["documents"]["schedule"]>; items?: ReviewChoices["items"] };
const choices = ({ statement, schedule, items = {} }: Own): ReviewChoices => ({ documents: { statement: { ...NO_CHOICES.documents.statement, ...statement }, schedule: { ...NO_CHOICES.documents.schedule, ...schedule } }, items });
// The names in the list of withWarnings.
const PROMPT = "Please check the contents cover required by the client.";
const PROMPTS = new Set([`${warningName(PROMPT)}2`, `Site_${warningName(PROMPT)}`]);
const setOf = (...questions: Question[]): QuestionSet => ({ ...validSet(), pageTriggers: [], questionPages: [{ ...validSet().questionPages[0]!, pageTitle: "Page", questionPageId: "P", questionTriggers: [], isCalculationPage: false, isUnwritingPage: false, questions }] });
const reviewOf = (set: QuestionSet, spec: string, own: Own = {}) => reviewDocuments(documentDefaults(set, specSections(spec), PROMPTS), choices(own));

describe("a prompt for the broker", () => {
  const ASKED = "Please describe the kennel.";
  const set = setOf(q("Desc", "TextArea", { text: ASKED }), q(`${warningName(PROMPT)}2`, "CheckBox", { text: PROMPT }), q("Site", "MultiPage", { text: "Sites", columns: [col("Place", "Address", { text: "Place" }), col(warningName(PROMPT), "CheckBox", { text: PROMPT })] }));
  const SPEC = "# 10. Statement of Fact\n\n- Contents status\n\n# 11. Policy Schedule\n\n| Section | Required content |\n| --- | --- |\n| Cover summary | Contents |\n";
  const rowsOf = (own?: Own) => reviewOf(set, SPEC, own).documents.statement.parts.flatMap(({ rows }) => rows);
  const file = (own?: Own, kind: "statement" | "schedule" = "statement") => writeDocument(reviewOf(set, SPEC, own).documents[kind].layout);

  it("does not print, and a question of the build that starts with the same word does", () => {
    expect(file()).not.toContain("Please check");
    expect(file()).toContain(ASKED);
    expect(rowsOf().filter(({ isPrompt }) => isPrompt).map(({ isOff, isOffByDefault }) => [isOff, isOffByDefault])).toEqual([[true, true], [true, true]]);
  });

  it("comes from the list of the warnings, and not from the name of the question", () => {
    const named = (prompts?: ReadonlySet<string>) => reviewDocuments(documentDefaults(set, specSections(SPEC), prompts), NO_CHOICES).documents.statement;
    expect(named().parts.flatMap(({ rows }) => rows).filter(({ isPrompt }) => isPrompt)).toEqual([]);
    expect(writeDocument(named().layout).split(PROMPT)).toHaveLength(3);
    const own = named(new Set(["Desc"]));
    expect(own.parts.flatMap(({ rows }) => rows).filter(({ isPrompt }) => isPrompt).map(({ label }) => label)).toEqual([ASKED]);
    expect(writeDocument(own.layout)).not.toContain(ASKED);
  });

  it("prints when the person switches it on", () => {
    const [first] = rowsOf().filter(({ isPrompt }) => isPrompt);
    expect(file({ statement: { off: { [first!.key]: false } } }).split(PROMPT)).toHaveLength(2);
  });

  it("answers no item, and is no cover of the schedule", () => {
    expect(reviewOf(set, SPEC).items.map(({ state, by }) => [state, by])).toEqual([["needs-decision", []], ["needs-decision", []]]);
    expect(file({}, "schedule")).not.toContain("Please check");
  });

  it("prints when the person picks it for an item, and has a switch that takes it out again", () => {
    const { items } = reviewOf(set, SPEC);
    const pick = { items: { [items[0]!.id]: { use: "pick" as const, questions: [`${warningName(PROMPT)}2`] } } };
    expect(reviewOf(set, SPEC, pick).items[0]).toMatchObject({ state: "built", by: [PROMPT] });
    expect(file(pick)).toContain(PROMPT);
    const row = rowsOf(pick).find(({ isPrompt, isOff }) => isPrompt && !isOff)!;
    expect(row.isAutoOff).toBe(false);
    expect(file({ ...pick, statement: { off: { [row.key]: true } } })).not.toContain(PROMPT);
  });
});

describe("the covers of each property", () => {
  const { sections } = propertyOwners();
  const defaults = documentDefaults(withKey(perfectBuild()), sections);
  const LINE = "The covers of each item are in: Property schedule.";
  const file = (own: Own = {}) => writeDocument(reviewDocuments(defaults, choices(own)).documents.schedule.layout);

  it("have one line in the cover summary, after the covers of the policy", () => {
    const { layout, parts } = reviewDocuments(defaults, NO_CHOICES).documents.schedule;
    expect(layout.sections.find(({ heading }) => heading === "Cover summary")!.blocks.map(({ kind }) => kind)).toEqual(["rows", "text"]);
    expect(file().split(LINE)).toHaveLength(2);
    const row = parts.find(({ heading }) => heading === "Cover summary")!.rows.find(({ kind }) => kind === "sentence")!;
    expect(file({ schedule: { off: { [row.key]: true } } })).not.toContain(LINE);
  });

  it("have the new name of the section in the line", () => {
    const own = { schedule: { labels: { "Property schedule#1": "Your kennels" } } };
    expect(file(own)).toContain("The covers of each item are in: Your kennels.");
    expect(file(own)).not.toContain(LINE);
    const row = reviewDocuments(defaults, choices(own)).documents.schedule.parts.flatMap(({ rows }) => rows).find(({ label }) => label.startsWith("The covers of each item"))!;
    expect(row.label).toContain("Your kennels");
    expect(file({ schedule: { ...own.schedule, off: { [row.key]: true } } })).not.toContain("The covers of each item");
  });

  it("have no line when the property schedule does not show them", () => {
    expect(file({ schedule: { off: { "Property schedule#1": true } } })).not.toContain(LINE);
    const rows = reviewDocuments(defaults, NO_CHOICES).documents.schedule.parts.find(({ heading }) => heading === "Property schedule")!.rows;
    const off = Object.fromEntries(rows.filter(({ label }) => label !== "Property address").map(({ key }) => [key, true]));
    expect(file({ schedule: { off } })).not.toContain(LINE);
  });

  it("have no line when each cover is of the policy", () => {
    const own = reviewOf(setOf(q("C", "YesNo", { text: "Contents cover required?" }), q("Site", "MultiPage", { text: "Sites", columns: [col("Place", "Address", { text: "Place" })] })), "# 11. Policy Schedule\n\n- Net premium\n");
    expect(writeDocument(own.documents.schedule.layout)).not.toContain(LINE);
  });
});

describe("the heading of one row", () => {
  it.each([
    ["Property schedule", "Property"],
    ["Schedule of properties", "Property"],
    ["Insured properties", "Insured property"],
    ["Vehicles", "Vehicle"],
    ["Premises schedule", "Premises"],
    // Code does not know these with certainty, so the name stays.
    ["Buses", "Buses"],
    ["Movies", "Movies"],
    ["Price list", "Price list"],
    ["Number of properties", "Number of properties"],
    ["Previous policies schedule", "Previous policies schedule"],
  ])("%s gives %s", (name, one) => expect(singularOf(name)).toBe(one));
});

describe("the limits", () => {
  const { sections } = propertyOwners();
  const table = (note: string, cover = "Property owners liability required?") => `# 5. Covers\n\n| Ref | Question | Notes |\n| --- | --- | --- |\n| C3 | ${cover} | ${note} |\n`;
  const ofText = (text: string, covers = ["liability"]) => proposedLimits(specSections(text), covers)?.text ?? null;

  it("are a proposal with each quote, and the document has no amount before the person uses it", () => {
    const defaults = documentDefaults(withKey(perfectBuild()), sections);
    const own = reviewDocuments(defaults, NO_CHOICES);
    const wording = own.wordings.find(({ subject }) => subject === "Policy and section limits")!;
    expect(wording).toMatchObject({ text: null, proposal: { text: "Property owners liability: GBP 5,000,000" } });
    expect(wording.proposal!.units.map(({ text }) => text)).toEqual([expect.stringContaining("Standard limit GBP 5,000,000"), "Default limit should be GBP 5,000,000 unless the MGA confirms otherwise."]);
    expect(own.items.find(({ kind }) => kind === "limit")).toMatchObject({ state: "needs-decision", reason: "wording" });
    expect(writeDocument(own.documents.schedule.layout)).not.toContain("5,000,000");
    expect(own.wordings.filter(({ proposal }) => proposal !== null)).toHaveLength(1);
  });

  it("come from a standard limit of a cover only", () => {
    expect(ofText(table("Standard limit £2m"))).toBe("Property owners liability: £2m");
    expect(ofText(table("Maximum claim GBP 50"))).toBeNull();
    expect(ofText(table("Property count exceeds standard limit"))).toBeNull();
    expect(ofText(table("The standard limit is not GBP 50"))).toBeNull();
    expect(ofText(table("Standard limit GBP 50", "Referral amount"))).toBeNull();
  });

  it.each([
    "Standard limit £5m, or £2m for glass",
    "Standard limit £5m for glass",
    "Standard limit £5mn",
    "Standard limit £5m, no other limit",
    "Standard limit is never £5m",
    "Standard limit increases to £5m",
    "There is no standard limit £5m",
    "Standard limit £5m. It increases to £10m for a tower",
  ])("have no proposal for %s", (note) => {
    expect(ofText(table(note))).toBeNull();
    // Another text about the same cover makes it unclear, although one text is clear.
    if (/standard limit/i.test(note)) expect(ofText(`${table("Standard limit £5m")}\n# 6. Property owner's liability\n\n${note}.\n`)).toBeNull();
  });

  it("are for one cover, also when two texts write its name in different ways", () => {
    expect(ofText(`${table("Standard limit £5m")}\n# 6. Property Owner's Liability\n\nDefault limit should be £2m.\n`)).toBeNull();
    expect(ofText(`${table("Standard limit £5m")}\n# 6. Property Owner's Liability\n\nDefault limit should be £5m.\n`)).toBe("Property owners liability: £5m");
  });

  it("are for the class of liability, and a general limit is only a quote", () => {
    const own = proposedLimits(specSections(`${table("Standard limit £5m")}\n# 6. Liability\n\nDefault limit should be £2m.\n`), ["liability"])!;
    expect(own.text).toBe("Property owners liability: £5m");
    expect(own.units.map(({ text }) => text)).toEqual([expect.stringContaining("£5m"), "Default limit should be £2m."]);
    expect(ofText("# 6. Liability\n\nDefault limit should be £2m.\n")).toBe("Liability: £2m");
  });

  it("have a quote for each other limit of the same cover", () => {
    const own = proposedLimits(specSections(`# 6. Property Owners Liability\n\nDefault limit should be £5m.\n\nThe maximum is £2,000 for new clients.\n\nThe premium is £50.\n`), ["liability"])!;
    expect(own.text).toBe("Property Owners Liability: £5m");
    expect(own.units.map(({ text }) => text)).toEqual(["Default limit should be £5m.", "The maximum is £2,000 for new clients."]);
  });

  it("come from a column of standard limits", () => {
    const rows = (header: string, ...lines: string[]) => `# 5. Limits\n\n| ${header} |\n|${" --- |".repeat(header.split("|").length)}\n${lines.map((line) => `| ${line} |\n`).join("")}`;
    expect(ofText(rows("Cover | Standard limit | Premium", "Public liability | £5m | £50", "Employers liability | GBP 10,000,000 | GBP 75", "Products liability | Not applicable | £5"))).toBe("Public liability: £5m\nEmployers liability: GBP 10,000,000");
    expect(ofText(rows("Cover | Standard limit", "Public liability | £5m, £2m for glass"))).toBeNull();
    expect(ofText(rows("Cover | Standard limit | Limit for glass", "Public liability | £5m | £2m"))).toBeNull();
    expect(ofText(rows("Cover | Standard limit | Notes", "Public liability | £5m | Increases to £10m"))).toBeNull();
  });

  it("have no proposal when two texts give different amounts", () => {
    expect(ofText(`${table("Standard limit GBP 5,000,000")}\n# 6. Property Owners Liability\n\nDefault limit should be GBP 2,000,000.\n`)).toBeNull();
  });
});
