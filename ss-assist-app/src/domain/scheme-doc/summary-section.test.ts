import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { http, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { itemPlace, LAYER_TEXT, sectionTitle, specification, specificationDocx, specificationMarkdown } from "./document";
import { schemeFacts } from "./facts";
import { buildSummary, summaryInput, summaryUnits, type ModelSentence } from "./summary";
import { coverageTexts, withSummary } from "./summary-section";
import type { FactReads } from "./types";

// The summary in the Markdown and in the Word file (slice 13 Task 33). Every name and value is made up.

const documentOf = (over: Partial<FactReads> = {}) =>
  specification(schemeFacts(readsWith({ rules: ok([refer(5001), refer(5002)]), notes: notesLookup(noteFor("rule", "5001", "Made-up reason.")), ...over }), (html) => html.replace(/<[^>]*>/g, "")), new Date("2026-12-27T08:05:30Z"));

function summaryOf(document: ReturnType<typeof documentOf>, make: (idOf: (kind: string, id: string) => string) => ModelSentence[] | null, edits?: ReadonlyMap<string, string>) {
  const input = summaryInput(document.facts.facts);
  const idOf = (kind: string, id: string) => input.items.find((item) => item.kind === kind && item.source.id === id)!.id;
  const [unit] = summaryUnits(input.items);
  return buildSummary(input, [{ unit: unit!, sentences: make(idOf) }], edits);
}
const covers = (idOf: (kind: string, id: string) => string): ModelSentence[] => [
  { part: "covers", text: "The product covers synthetic shops.", ids: [idOf("scheme", "40001")] },
  { part: "refers", text: "It refers a retail shop. An author wrote a reason for it.", ids: [idOf("rule", "5001"), idOf("note", "5001")] },
];
const summaryPart = (markdown: string) => markdown.split("\n## Summary\n")[1]!.split("\n## ")[0]!;

describe("the summary in the document", () => {
  it("stands directly after the scheme, with the mark of the model and the named items", () => {
    const document = documentOf();
    const whole = withSummary(document, summaryOf(document, covers));
    expect(whole.sections.map(({ id }) => id).slice(0, 3)).toEqual(["scheme", "summary", "note-list"]);
    const part = summaryPart(specificationMarkdown(whole));
    expect(part).toContain(LAYER_TEXT.summary.what);
    expect(part).toContain("The product covers synthetic shops. (Written by the model from the items named: the scheme.)");
    expect(part).toContain("(Written by the model from the items named: rule 5001, author's note on rule 5001.)");
    expect(part).toContain("### What it declines\n\nThe summary has no sentence here. That does not prove that the scheme has nothing here.");
    const word = strFromU8(unzipSync(specificationDocx(whole))["word/document.xml"]!).replace(/<[^>]*>/g, "");
    expect(word).toContain("Written by the model from the items named: the scheme.");
  });

  it("does not change the rest of the document, and without a summary nothing changes", () => {
    const document = documentOf();
    const before = specificationMarkdown(document);
    const whole = withSummary(document, summaryOf(document, covers));
    expect(before).not.toContain("Summary");
    expect(specificationMarkdown({ ...whole, sections: whole.sections.filter(({ id }) => id !== "summary") })).toBe(before);
    expect(document.sections.map(sectionTitle)).not.toContain("Summary");
  });

  it("gives an edited sentence its own mark, and leaves out a sentence that the person removed", () => {
    const document = documentOf();
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, covers, new Map([["1/1", "My own words."], ["1/2", ""]])))));
    expect(part).toContain("My own words. (Edited by a person, and not checked. The sentence of the model named: the scheme.)");
    expect(part).not.toContain("The product covers synthetic shops.");
    expect(part).not.toContain("It refers a retail shop");
    expect(part).toContain("A person removed 1 sentence.");
    expect(part).not.toContain("Written by the model from the items named");
  });

  it("says what the summary does not have: the refused sentences, the units, and the rules in no sentence", () => {
    const document = documentOf();
    const refused = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, (idOf) => [...covers(idOf), { part: "covers", text: "Good.", ids: [] }, { part: "covers", text: "It has 77 shops.", ids: [idOf("scheme", "40001")] }]))));
    expect(refused).toContain("Assist refused 2 sentences of the model: 1 named no item; 1 had a number, an amount, a percentage, or a date that its items do not have.");
    expect(refused).toContain("1 of 2 rules that refer or decline are in no sentence.");
    expect(refused).toContain("The rules in no sentence: rule 5002.");
    expect(coverageTexts(summaryOf(document, () => null))[0]).toMatch(/^The model gave no answer for 1 unit of 1: unit 1 \(the scheme to endorsement 2, \d+ items\)\. The summary has nothing from there\.$/);
    expect(coverageTexts(summaryOf(document, () => []))[0]).toMatch(/^The model answered, but no sentence shows for 1 unit of 1: unit 1 .*Read these items yourself\.$/);
  });

  it("says that the summary can miss a part that Assist did not read", () => {
    const document = documentOf({ endorsements: http(500) });
    expect(summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, covers))))).toContain("1 part was not read in full: Endorsements. The summary can miss what stands there.");
  });
});

describe("itemPlace", () => {
  it("gives the section and the entry of an item, and the section of an insurer", () => {
    const { sections } = documentOf();
    const place = itemPlace({ sections }, { kind: "rule", id: "5002" })!;
    expect(place.section).toBe("rules");
    expect(sections.find(({ id }) => id === "rules")!.entries[place.entry!]!.source).toEqual({ kind: "rule", id: "5002" });
    expect(itemPlace({ sections }, { kind: "insurer", id: "5" })).toEqual({ section: "insurers" });
    expect(itemPlace({ sections }, { kind: "rule", id: "9" })).toBeUndefined();
  });
});
