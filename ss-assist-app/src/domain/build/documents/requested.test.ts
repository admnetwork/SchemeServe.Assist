import { describe, expect, it } from "vitest";
import { propertyOwners } from "../../../../test/property-owners-spec";
import { perfectBuild } from "../../../../test/property-owners-build";
import { rewordedBuild, withKey } from "../../../../test/documents-build";
import { specSections } from "../spec-sections";
import type { QuestionSet } from "../../question-set/types";
import { specUnits } from "../rules/units";
import { wordsOf } from "./words";
import type { DocumentLayout } from "./layout";
import { policySchedule as makeSchedule, type ScheduleNeeds } from "./policy-schedule";
import { readRequests, requestCounts, requestStates, scheduleNeeds, type RequestedItem } from "./requested";
import { statementOfFact } from "./statement-of-fact";
import { writeDocument } from "./write";

// The items that a specification asks for, and what the two documents do with each. The specification is synthetic.

const set = withKey(perfectBuild());
// The same build with other words, so that code is not certain of all matches.
const reworded = rewordedBuild();
const policySchedule = (own: QuestionSet, needs: ScheduleNeeds): DocumentLayout => makeSchedule(own, needs).layout;
const { sections } = propertyOwners();
const { items, intros, mentions } = readRequests(sections);
const schedule = policySchedule(set, scheduleNeeds(items));
const statement = statementOfFact(set).layout;
const states = (documents: { statement?: DocumentLayout; schedule?: DocumentLayout } = {}) => requestStates(items, { statement, schedule, ...documents });
const other = states({ statement: statementOfFact(reworded).layout, schedule: policySchedule(reworded, scheduleNeeds(items)) });
const find = (text: string, of: readonly RequestedItem[] = states()) => {
  const found = of.filter((item) => item.text === text);
  if (found.length !== 1) throw new Error(`${found.length} items "${text}".`);
  return found[0]!;
};
const outcome = (text: string, of?: readonly RequestedItem[]) => [find(text, of).state, find(text, of).reason];

describe("readRequests", () => {
  it("finds the items of the two documents only", () => {
    expect(items.filter(({ document }) => document === "statement")).toHaveLength(1 + 10 + 1 + 13);
    expect(items.filter(({ kind }) => kind === "production").map(({ text }) => text)).toEqual(["Statement of Fact: Quote and bind", "Policy Schedule: On cover, MTA, and renewal"]);
    expect(items.map(({ text }) => text).join(" ")).not.toMatch(/Bordereau|Debit Note/);
  });

  it("divides a row into the things that it asks for", () => {
    const texts = (row: string) => items.filter(({ group }) => group === row).map(({ text }) => text);
    expect(texts("Policy heading")).toEqual(["Scheme name", "policy number", "insurer", "policy period"]);
    expect(texts("Broker details")).toEqual(["Broker name", "reference"]);
    expect(texts("Endorsements")).toEqual(["All policy-level and property-level endorsements"]);
    expect(texts("Excesses")).toEqual(["Standard excesses", "special excesses"]);
    expect(texts("Important notices")).toEqual(["Duty of fair presentation", "claims notification", "cancellation wording"]);
  });

  it("keeps each unit of these sections as an item or as an introduction", () => {
    expect(intros.map(({ text }) => text)).toEqual(["The Statement of Fact should include the following sections:", "The SOF should show one row per property with:", "The policy schedule should include:"]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
  });

  it("names the other texts that name a document", () => {
    expect(mentions.map(({ text }) => text.slice(0, 30))).toHaveLength(3);
    expect(mentions.every(({ text }) => /statement of fact|sof|policy schedule/i.test(text))).toBe(true);
  });

  it("finds nothing in a specification that names no document", () => {
    expect(readRequests(specSections("# 1. Scope\n\nKennels in the north.\n"))).toEqual({ items: [], intros: [], mentions: [] });
  });
});

describe("scheduleNeeds", () => {
  it("gives the covers, the excesses, and the notices", () => {
    const needs = scheduleNeeds(items);
    expect(needs.covers).toEqual(["Buildings", "contents", "liability", "loss of rent", "accidental damage", "legal expenses", "terrorism"]);
    expect(needs.excesses).toHaveLength(7);
    expect(needs.excesses[2]).toEqual({ cover: "Subsidence, landslip, and heave", excess: "GBP 1,000" });
    expect(needs).toMatchObject({ hasSpecialExcesses: true, notices: ["Duty of fair presentation", "claims notification", "cancellation wording"] });
  });
});

describe("requestStates", () => {
  it.each(["Property address", "Buildings sum insured", "Building works status", "Claims declared", "Flood or subsidence disclosures", "Broker details", "Policy start date and term", "Property schedule", "Cover selections and sums insured", "Date generated", "policy number", "policy period", "reference", "contact details", "liability", "terrorism", "Net premium", "fees", "IPT", "gross premium", "All policy-level and property-level endorsements", "Standard excesses", "Flood: GBP 500 unless varied by endorsement"])("builds %s", (text) => {
    // "Property schedule" is in both documents.
    expect(states().filter((item) => item.text === text).map(({ state }) => state)).not.toEqual([]);
    expect(states().filter((item) => item.text === text && item.state !== "built")).toEqual([]);
  });

  it("names what the item is in the document", () => {
    expect(find("Flood or subsidence disclosures").by).toEqual(["Any history of flood at the premises or within 250 metres?", "Any history of subsidence, landslip, or heave?"]);
    expect(find("policy period").by).toEqual(["Cover starts", "Cover ends"]);
  });

  it("needs a decision for an item that code cannot match", () => {
    expect(outcome("Unoccupancy status", other)).toEqual(["needs-decision", "no-match"]);
    expect(outcome("Material disclosures")).toEqual(["needs-decision", "no-match"]);
  });

  it("does not take a standard excess for a cover", () => {
    const noLiability = withKey(perfectBuild());
    for (const page of noLiability.questionPages) page.questions = page.questions.filter(({ text }) => !/liability required/.test(text ?? ""));
    const own = policySchedule(noLiability, scheduleNeeds(items));
    expect(writeDocument(own)).toContain("Employers liability");
    expect(outcome("liability", states({ schedule: own }))).toEqual(["needs-decision", "no-match"]);
  });

  it("finds a table and a page by its name", () => {
    const named = { ...statement, sections: statement.sections.map((section) => (section.heading === "The claims" ? { ...section, heading: "Claims History" } : section)) };
    expect(find("Claims history", states({ statement: named })).by).toEqual(["Claims History"]);
  });

  it("says that a match by some words only is not certain", () => {
    const certain = (text: string) => find(text).isCertain;
    expect(["Year built", "Broker details", "policy period", "All policy-level and property-level endorsements"].map(certain)).toEqual([true, true, true, true]);
    expect(["Flood or subsidence disclosures", "Cover selections and sums insured", "Claims declared"].map(certain)).toEqual([true, true, true]);
    expect(["terrorism", "Cover selections and sums insured", "Each insured property and selected covers"].map((text) => find(text, other).isCertain)).toEqual([false, false, false]);
  });

  it("does not take a question of the policy for a field of each property", () => {
    const moved = { ...statement, sections: statement.sections.map((section) => ({ ...section, blocks: section.blocks.map((block) => (block.kind === "each" ? { kind: "rows" as const, rows: block.rows } : block)) })) };
    expect(outcome("Year built", states({ statement: moved }))).toEqual(["needs-decision", "no-match"]);
  });

  it("says when only a part of an item matches", () => {
    expect(find("Assumptions and declarations", other)).toMatchObject({ state: "needs-decision", reason: "part-only", by: ["The declarations"] });
  });

  it("needs a decision for each notice with no wording, and builds it when a person gives the wording", () => {
    expect(outcome("cancellation wording")).toEqual(["needs-decision", "wording"]);
    expect(outcome("special excesses")).toEqual(["needs-decision", "wording"]);
    expect(outcome("Policy and section limits")).toEqual(["needs-decision", "wording"]);
    const reliance = items.find(({ kind, document }) => kind === "reliance" && document === "statement")!;
    expect(states().find(({ id }) => id === reliance.id)).toMatchObject({ state: "needs-decision", reason: "wording" });
    expect(states({ statement: statementOfFact(set, { reliance: "Given." }).layout }).find(({ id }) => id === reliance.id)).toMatchObject({ state: "built", reason: null });
  });

  it("says that an item is off, and builds it when a person switches it on", () => {
    expect(outcome("Referral notes where applicable")).toEqual(["not-built", "off"]);
    expect(outcome("commission if shown")).toEqual(["not-built", "off"]);
    const on = { ...statement, sections: statement.sections.map((section) => ({ ...section, isOff: false })) };
    expect(outcome("Referral notes where applicable", states({ statement: on }))).toEqual(["built", null]);
  });

  it("does not count a row that a person switched off", () => {
    const off = { ...statement, sections: statement.sections.map((section) => ({ ...section, blocks: section.blocks.map((block) => (block.kind === "each" ? { ...block, rows: block.rows.map((row) => (row.label === "Year built" ? { ...row, isOff: true } : row)) } : block)) })) };
    expect(outcome("Year built", states({ statement: off }))).toEqual(["not-built", "off"]);
  });

  it("leaves the rules that produce the documents for a later step", () => {
    expect(outcome("Policy Schedule: On cover, MTA, and renewal")).toEqual(["not-built", "rules"]);
  });

  it("gives counts that add up, and counts the matches that are not certain", () => {
    const all = requestCounts(other);
    expect(all.total).toBe(items.length);
    expect(all.built + all.needsDecision + all.notBuilt).toBe(all.total);
    expect(all.uncertain).toBe(other.filter(({ state, isCertain }) => state === "built" && !isCertain).length);
    expect(all.uncertain).toBe(3);
    expect(requestCounts(states()).uncertain).toBe(0);
  });
});

// Short made-up specifications.
const table = (header: string, ...rows: string[]) => `| ${header} |\n|${" --- |".repeat(header.split("|").length)}\n${rows.map((one) => `| ${one} |`).join("\n")}\n`;
const wanted = (...rows: string[]) => `# 11. Policy Schedule Requirements\n\n${table("Section | Required content", ...rows)}`;
const EXCESSES = `\n## 11.1 Standard excesses\n\n${table("Cover | Standard excess", "Fire | GBP 250", "Flood | GBP 500")}`;
function read(text: string, own: QuestionSet = set) {
  const requests = readRequests(specSections(text));
  const needs = scheduleNeeds(requests.items);
  const documents = { statement: statementOfFact(own).layout, schedule: policySchedule(own, needs) };
  return { ...requests, needs, documents, states: requestStates(requests.items, documents) };
}
const brief = (text: string, own?: QuestionSet) => read(text, own).states.map((item) => [item.text, item.state, item.reason, item.isCertain]);

describe("a requested item of another specification", () => {
  const SPECS: Readonly<Record<string, string>> = {
    "an empty second cell": wanted("Cover summary | ", "Important notices | "),
    "a third column of the sections": `# 11. Policy Schedule\n\n${table("Section | Required content | Notes", "Cover summary | Buildings | Show the declared value")}`,
    "a second column of the fields": `# 10. Statement of Fact\n\n${table("Field | Rule", "Year built | Print Unknown when empty")}`,
    "sections of the Statement of Fact": `# 10. Statement of Fact\n\n${table("Section | Required content", "Proposer | Name, VAT number")}`,
    "one title for both": "# 9. Statement of Fact and Policy Schedule\n\n- Proposer name\n- Net premium\n",
    "an introduction with items": "# 10. Statement of Fact\n\nInclude the proposer name, the VAT number, and the following:\n\n- Year built\n",
    "a paragraph": "# 10. Statement of Fact\n\nThe statement must show the premium. The insurer relies on the answers. Print it in Welsh.\n",
    "other excesses": wanted("Excesses | Voluntary excess chosen by the client", "Excesses | Standard excess for flood, compulsory excess for theft") + EXCESSES,
    "three columns of excesses": `# 11. Policy Schedule\n\n## 11.1 Excess\n\n${table("Cover | Standard excess | Unoccupied", "Fire | GBP 250 | GBP 1000")}`,
    "limits with values": wanted("Limits | Buildings limit GBP 5m, loss of rent limit GBP 50k"),
    "endorsements": wanted("Endorsements | Endorsement numbers and dates"),
  };
  const SMALL = new Set(["and", "the", "or"]);

  it.each(Object.entries(SPECS))("keeps each word of each text: %s", (_, text) => {
    const { items: own, intros: starts } = read(text);
    for (const unit of specUnits(specSections(text)).units) {
      const mine = own.filter((item) => item.unit.id === unit.id);
      if (starts.some(({ id }) => id === unit.id)) expect(unit.text).not.toMatch(/,/);
      else {
        expect(mine).not.toEqual([]);
        const kept = new Set(mine.flatMap((item) => wordsOf(`${item.group ?? ""} ${item.text}`)));
        expect(wordsOf(unit.text).filter((word) => !SMALL.has(word) && !kept.has(word))).toEqual([]);
      }
    }
  });

  it("gives an item to each sentence, so that the wording of one does not answer the others", () => {
    expect(read(SPECS["a paragraph"]!).states.map(({ kind, state }) => [kind, state])).toEqual([["part", "needs-decision"], ["reliance", "needs-decision"], ["part", "needs-decision"]]);
  });

  it("names a table of excesses that is outside the sections of the schedule", () => {
    const { mentions: outside, items: own } = read(`# 11. Policy Schedule\n\n- Net premium\n\n# 12. Standard amounts\n\n${table("Cover | Standard excess", "Fire | GBP 250")}`);
    expect(own.map(({ text }) => text)).toEqual(["Net premium"]);
    expect(outside.map(({ cells }) => cells)).toEqual([["Fire", "GBP 250"]]);
  });

  it("gives an item to each document of one row or one title", () => {
    const documents = (text: string) => read(text).items.map(({ document, kind }) => [document, kind]);
    expect(documents(`# 9. Outputs\n\n${table("Document | When", "Statement of Fact and Policy Schedule | On cover")}`)).toEqual([["statement", "production"], ["schedule", "production"]]);
    expect(documents("# 9. Outputs\n\n- Statement of Fact at quote\n- Policy Schedule on cover\n")).toEqual([["statement", "production"], ["schedule", "production"]]);
    expect(documents("# 9. Outputs\n\n- The policy schedule must show the net premium\n")).toEqual([["schedule", "part"]]);
    expect(documents(SPECS["one title for both"]!).map(([document]) => document)).toEqual(["statement", "schedule", "statement", "schedule"]);
  });

  it("prints each amount of an excess, because the client must see the complete excess", () => {
    const { needs, states: own, documents } = read(SPECS["three columns of excesses"]!);
    expect(needs.excesses).toEqual([{ cover: "Fire", excess: "GBP 250; Unoccupied: GBP 1000" }]);
    expect(writeDocument(documents.schedule)).toContain("GBP 250; Unoccupied: GBP 1000</td>");
    expect(own).toMatchObject([{ text: "Fire: GBP 250; Unoccupied: GBP 1000", state: "built" }]);
  });

  it("does not build an excess with another amount or with no amount", () => {
    const { items: own, documents } = read(`# 11. Policy Schedule${EXCESSES}`);
    const other = { ...documents.schedule, sections: documents.schedule.sections.map((section) => ({ ...section, blocks: section.blocks.map((block) => (block.kind === "rows" ? { ...block, rows: block.rows.map((row) => (row.label === "Fire" ? { ...row, value: { kind: "text" as const, text: "GBP 999" } } : row)) } : block)) })) };
    expect(requestStates(own, { ...documents, schedule: other }).map(({ state }) => state)).toEqual(["needs-decision", "built"]);
    expect(brief(`# 11. Policy Schedule\n\n${table("Cover | Excess", "Fire | ")}`)).toEqual([["Fire", "needs-decision", "no-match", true]]);
  });

  it("does not take a standard excess for another kind of excess", () => {
    expect(brief(SPECS["other excesses"]!).slice(0, 3)).toEqual([
      ["Voluntary excess chosen by the client", "needs-decision", "no-match", true],
      ["Standard excess for flood", "built", null, false],
      ["compulsory excess for theft", "needs-decision", "no-match", true],
    ]);
  });

  it("does not say that the endorsements of a property print when the table has no key column", () => {
    const noKey = perfectBuild();
    const row = (text: string) => wanted(`Endorsements | ${text}`);
    expect(brief(row("All policy-level and property-level endorsements"), noKey)).toEqual([["All policy-level and property-level endorsements", "needs-decision", "part-only", false]]);
    expect(brief(row("Endorsements of each property"), noKey)).toEqual([["Endorsements of each property", "needs-decision", "no-match", true]]);
    expect(brief(row("Endorsements of each property"))).toEqual([["Endorsements of each property", "built", null, true]]);
    expect(brief(row("All endorsements"), noKey)).toEqual([["All endorsements", "built", null, true]]);
    expect(brief(SPECS.endorsements!)).toEqual([["Endorsement numbers and dates", "built", null, false]]);
  });

  it("is not certain that a fact of another thing is the fact of this policy", () => {
    expect(brief(wanted("Previous insurance | Insurer, policy number, policy period")).map(([, state, , isCertain]) => [state, isCertain])).toEqual([["built", false], ["built", false], ["built", false]]);
    expect(brief(wanted("Policy heading | Insurer, policy number, policy period")).map(([, , , isCertain]) => isCertain)).toEqual([true, true, true]);
    expect(brief(wanted("Lender details | Proposer name")).map(([, state, , isCertain]) => [state, isCertain])).toEqual([["built", false]]);
  });

  it("builds an item in part when one part is off", () => {
    expect(read(wanted("Premium | ") + "\n- Net premium and commission\n").states.at(-1)).toMatchObject({ state: "needs-decision", reason: "part-only", by: ["Net premium"] });
    expect(read(wanted("Premium | ") + "\n- Commission\n").states.at(-1)).toMatchObject({ state: "not-built", reason: "off", by: ["Commission"] });
  });

  it("is not certain of an item when one part is not certain", () => {
    expect(read("# 10. Statement of Fact\n\n- Year built and flood\n").states[0]).toMatchObject({ state: "built", isCertain: false });
    expect(read("# 10. Statement of Fact\n\n- Declarations\n").states[0]).toMatchObject({ state: "built", isCertain: false, by: ["The declarations"] });
  });

  it("is not certain of a page by some of its words", () => {
    expect(read("# 10. Statement of Fact\n\n- Properties\n").states[0]).toMatchObject({ isCertain: false });
  });

  it("says that a text of another column is not used", () => {
    expect(brief(SPECS["a third column of the sections"]!)).toEqual([["Buildings", "built", null, true], ["Notes: Show the declared value", "needs-decision", "not-used", true]]);
    expect(brief(SPECS["a second column of the fields"]!)[1]).toEqual(["Rule: Print Unknown when empty", "needs-decision", "not-used", true]);
  });

  it("says that a notice is off, and does not ask for its wording", () => {
    const { items: own, documents } = read(wanted("Important notices | Claims notification"));
    const off = { ...documents.schedule, sections: documents.schedule.sections.map((section) => ({ ...section, isOff: section.heading === "Important notices" })) };
    expect(requestStates(own, { ...documents, schedule: off })).toMatchObject([{ state: "not-built", reason: "off" }]);
  });
});
