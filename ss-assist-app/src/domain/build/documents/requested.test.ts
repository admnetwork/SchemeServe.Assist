import { describe, expect, it } from "vitest";
import { loadE4 } from "../../../../eval/e4/build";
import { perfectBuild } from "../../../../eval/e4/perfect-build";
import { specSections } from "../spec-sections";
import type { DocumentLayout } from "./layout";
import { policySchedule } from "./policy-schedule";
import { readRequests, requestCounts, requestStates, scheduleNeeds, type RequestedItem } from "./requested";
import { statementOfFact } from "./statement-of-fact";
import { writeDocument } from "./write";

// The items that a specification asks for, and what the two documents do with each. The specification is synthetic.

const set = perfectBuild();
const { sections } = loadE4();
const { items, intros } = readRequests(sections);
const schedule = policySchedule(set, scheduleNeeds(items));
const statement = statementOfFact(set).layout;
const states = (documents: { statement?: DocumentLayout; schedule?: DocumentLayout } = {}) => requestStates(items, { statement, schedule, ...documents });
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
    expect(texts("Excesses")).toEqual(["Standard excesses", "Special excesses"]);
    expect(texts("Important notices")).toEqual(["Duty of fair presentation", "claims notification", "cancellation wording"]);
  });

  it("keeps each unit of these sections as an item or as an introduction", () => {
    expect(intros.map(({ text }) => text)).toEqual(["The Statement of Fact should include the following sections:", "The SOF should show one row per property with:", "The policy schedule should include:"]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
  });

  it("finds nothing in a specification that names no document", () => {
    expect(readRequests(specSections("# 1. Scope\n\nKennels in the north.\n"))).toEqual({ items: [], intros: [] });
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
    expect(outcome("Unoccupancy status")).toEqual(["needs-decision", "no-match"]);
    expect(outcome("Material disclosures")).toEqual(["needs-decision", "no-match"]);
  });

  it("does not take a standard excess for a cover", () => {
    const noLiability = perfectBuild();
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
    expect(["Flood or subsidence disclosures", "Cover selections and sums insured", "Claims declared"].map(certain)).toEqual([false, false, false]);
  });

  it("does not take a question of the policy for a field of each property", () => {
    const moved = { ...statement, sections: statement.sections.map((section) => ({ ...section, blocks: section.blocks.map((block) => (block.kind === "each" ? { kind: "rows" as const, rows: block.rows } : block)) })) };
    expect(outcome("Year built", states({ statement: moved }))).toEqual(["needs-decision", "no-match"]);
  });

  it("says when only a part of an item matches", () => {
    expect(find("Assumptions and declarations")).toMatchObject({ state: "needs-decision", reason: "part-only", by: ["The declarations"] });
  });

  it("needs a decision for each notice with no wording, and builds it when a person gives the wording", () => {
    expect(outcome("cancellation wording")).toEqual(["needs-decision", "wording"]);
    expect(outcome("Special excesses")).toEqual(["needs-decision", "wording"]);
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

  it("gives counts that add up", () => {
    const all = requestCounts(states());
    expect(all.total).toBe(items.length);
    expect(all.built + all.needsDecision + all.notBuilt).toBe(all.total);
  });
});
