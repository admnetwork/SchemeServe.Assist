import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { rawRule } from "../../../test/chat-reads";
import { endorsement, http, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { itemPlace, LAYER_TEXT, sectionTitle, specification, specificationDocx, specificationMarkdown } from "./document";
import { schemeFacts } from "./facts";
import { buildSummary, summaryInput, summaryUnits, type ModelSummary } from "./summary";
import { coverageTexts, EXCLUSIONS_LEAD, NO_EXCLUSIONS, NOT_SENT, SUMMARY_RULES_TITLE, UNNAMED_LEAD, withSummary } from "./summary-section";
import type { FactReads } from "./types";

// The summary in the Markdown and in the Word file (slice 13 Task 33). Every name and value is made up.

const documentOf = (over: Partial<FactReads> = {}) =>
  specification(schemeFacts(readsWith({ rules: ok([refer(5001), refer(5002)]), notes: notesLookup(noteFor("endorsement", "1", "Made-up reason.")), ...over }), (html) => html.replace(/<[^>]*>/g, "")), new Date("2026-12-27T08:05:30Z"));

type IdOf = (id: string, kind?: string) => string;
function summaryOf(document: ReturnType<typeof documentOf>, make: (idOf: IdOf) => ModelSummary | null, edits?: ReadonlyMap<string, string>) {
  const input = summaryInput(document.facts.facts);
  const idOf: IdOf = (id, kind) => input.items.find((item) => item.source.id === id && (kind === undefined || item.kind === kind))!.id;
  const [unit] = summaryUnits(input.items);
  return buildSummary(input, [{ unit: unit!, answer: make(idOf) }], edits);
}
const usual = (idOf: IdOf): ModelSummary => ({
  sentences: [
    { part: "covers", text: "The product covers synthetic shops.", ids: [idOf("40001")] },
    { part: "audience", text: "An author wrote a reason.", ids: [idOf("1", "note")] },
  ],
  groups: [{ subject: "Trade or occupation", ids: [idOf("5001")] }],
});
const summaryPart = (markdown: string) => markdown.split("\n## Summary\n")[1]!.split("\n## ")[0]!;

describe("the summary in the document", () => {
  it("stands directly after the scheme, with the mark of the model and the named items", () => {
    const document = documentOf();
    const whole = withSummary(document, summaryOf(document, usual));
    expect(whole.sections.map(({ id }) => id).slice(0, 3)).toEqual(["scheme", "summary", "note-list"]);
    const part = summaryPart(specificationMarkdown(whole));
    expect(part).toContain(LAYER_TEXT.summary.what);
    expect(part).toContain("The product covers synthetic shops. (Written by the model from the items named: the scheme.)");
    expect(part).toContain("(Written by the model from the items named: author's note on endorsement 1.)");
    expect(part).toContain("Assist did not check the meaning, such as over or under, yes or no, or a condition that is missing. Read the items before you send this text to a person.");
    const word = strFromU8(unzipSync(specificationDocx(whole))["word/document.xml"]!).replace(/<[^>]*>/g, "");
    expect(word).toContain("Written by the model from the items named: the scheme.");
  });

  it("does not change the rest of the document, and without a summary nothing changes", () => {
    const document = documentOf();
    const before = specificationMarkdown(document);
    const whole = withSummary(document, summaryOf(document, usual));
    expect(before).not.toContain("Summary");
    expect(specificationMarkdown({ ...whole, sections: whole.sections.filter(({ id }) => id !== "summary") })).toBe(before);
    expect(document.sections.map(sectionTitle)).not.toContain("Summary");
  });

  it("gives each rule with its words in one group, with the decision of code", () => {
    const document = documentOf({ rules: ok([refer(5001, 5), refer(5002)]) });
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, usual))));
    expect(part).toContain("### What it refers");
    expect(part).toMatch(/#### Refers: Trade or occupation \(1 rule\)\n\n- Rule 5001: Refers when .*Retail.*\. Insurer: Synthetic Fire\. Record type: All\. Status of the case: Quotation\./);
    expect(part).toMatch(/#### Refers: Other rules \(1 rule\)\n\n- Rule 5002: /);
    expect(part).toContain("The model chose the subject of each rule. Assist did not check that the subject fits.");
    expect(part).toContain("### What it declines\n\nNo rule that Assist read, and that runs, only declines.");
    expect(part).not.toContain("What it refers and also declines");
    expect(part).toContain("2 rules that Assist read, and that run, refer or decline. Each one is in exactly one group.");
    expect(part).toContain("“Other rules” has 1 rule: 1 that the model left out.");
  });

  // Each line of a rule in a group, and never the entry of the section "Rules".
  const ruleLines = (text: string) => [...text.matchAll(/Rule (\d+): Refers when .*?Status of the case: Quotation\./g)].map((match) => match[1]);
  const filesWith = (count: number) => {
    const document = documentOf({ rules: ok(Array.from({ length: count }, (_, index) => refer(5001 + index))) });
    const whole = withSummary(document, summaryOf(document, usual));
    const docx = strFromU8(unzipSync(specificationDocx(whole))["word/document.xml"]!).replace(/<\/w:p>/g, "\n").replace(/<[^>]*>/g, "");
    return { whole, texts: [specificationMarkdown(whole), docx], ids: Array.from({ length: count }, (_, index) => String(5001 + index)) };
  };
  it("gives only the groups near the top for more than 50 rules, and each rule one time at the end of both files", () => {
    const { whole, texts, ids } = filesWith(51);
    expect(whole.sections.at(-1)).toMatchObject({ id: "summary-rules", title: SUMMARY_RULES_TITLE, count: 51 });
    for (const text of texts) {
      const [before, after] = text.split(`${SUMMARY_RULES_TITLE} (51)`);
      expect(ruleLines(before!)).toEqual([]);
      expect(before).toContain("Refers: Trade or occupation (1 rule)");
      expect(before).toContain("Refers: Other rules (50 rules)");
      expect(before).toContain("The full list is in the section “Rules that refer or decline, by subject”, at the end of this document.");
      expect(ruleLines(after!)).toHaveLength(51);
      expect(ruleLines(after!).sort()).toEqual(ids);
    }
  });
  it("keeps the rules near the top for 50 rules or fewer", () => {
    const { whole, texts, ids } = filesWith(50);
    expect(whole.sections.map(({ id }) => id)).not.toContain("summary-rules");
    for (const text of texts) {
      expect(ruleLines(text).sort()).toEqual(ids);
      expect(text).not.toContain("The full list is in the section");
    }
  });

  it("names the first 10 items of a sentence, and the number of the others", () => {
    const sets = Array.from({ length: 12 }, (_, index) => rawRule(6001 + index, [], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }]));
    const document = documentOf({ rules: ok(sets) });
    const partOf = (count: number) => summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, (idOf) => ({ groups: [], sentences: [{ part: "covers", text: "An endorsement applies.", ids: sets.slice(0, count).map((_, index) => idOf(String(6001 + index))) }] })))));
    expect(partOf(12)).toMatch(/rule 6010 \([^)]*\), and 2 more\.\)/);
    expect(partOf(12)).not.toContain("rule 6011");
    expect(partOf(10)).toMatch(/rule 6010 \([^)]*\)\.\)/);
  });

  it("lists the endorsements with an exclusion, and always says that Assist found them by the word only", () => {
    const textOf = (items: Record<string, unknown>[]) => {
      const document = documentOf({ endorsements: ok({ items, reported: items.length }) });
      return summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, usual))));
    };
    expect(textOf([endorsement(1), endorsement(2, 41, { title: "Flood exclusion" })])).toContain(`${EXCLUSIONS_LEAD}\n\n- Endorsement 2: SYN2: Flood exclusion. Insurer: Synthetic Mutual.\n\n${UNNAMED_LEAD}\n\n- Endorsement 1: SYN1: Synthetic wording 1. Insurer: Any insurer.\n\n### Who it is for`);
    expect(textOf([endorsement(1)])).toContain(NO_EXCLUSIONS);
  });

  it("says how many questions, pages, and endorsements no sentence names, and lists the endorsements by title", () => {
    const document = documentOf({ endorsements: ok({ items: [endorsement(1), endorsement(2, 41, { title: "Alarm condition" })], reported: 2 }) });
    const all = summaryInput(document.facts.facts).items;
    const [questions, pages] = ["question", "page"].map((kind) => all.filter((item) => item.kind === kind).length);
    const words = (count: number, one: string) => `${count} of ${count} ${one}${count === 1 ? "" : "s"}`;
    const partOf = (make: (idOf: IdOf) => ModelSummary) => summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, make))));
    const part = partOf((idOf) => ({ groups: [], sentences: [{ part: "covers", text: "An alarm is a condition.", ids: [idOf("1", "endorsement")] }] }));
    expect(UNNAMED_LEAD).toBe("No sentence names these endorsements. An endorsement can limit the cover. Read them.");
    expect(part).toContain(`${UNNAMED_LEAD}\n\n- Endorsement 2: SYN2: Alarm condition. Insurer: Synthetic Mutual.\n\n### Who it is for`);
    expect(part).toContain(`No sentence names ${words(questions!, "question")}, ${words(pages!, "page")}, 1 of 2 endorsements, and 1 of 1 note.`);
    const ids = all.filter(({ kind }) => ["question", "page", "endorsement", "note"].includes(kind)).map(({ id }) => id);
    expect(partOf(() => ({ groups: [], sentences: [{ part: "covers", text: "An author wrote about these things.", ids }] }))).not.toContain("No sentence names");
  });

  it("counts the notes, and the rules that do not refer or decline, that no sentence names", () => {
    const sets = (id: number) => rawRule(id, [], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }]);
    const lineOf = (rules: unknown[], ids: string[]) => {
      const document = documentOf({ rules: ok([refer(5001), ...rules]) });
      return summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, (idOf) => ({ groups: [], sentences: [{ part: "covers", text: "An endorsement applies.", ids: ids.map((id) => idOf(id)) }] }))))).match(/No sentence names \d.*/)![0];
    };
    expect(lineOf([sets(5003), sets(5004)], ["5003"])).toMatch(/, 1 of 2 rules that do not refer or decline, and 1 of 1 note\.$/);
    expect(lineOf([sets(5003)], ["40001"])).toMatch(/, 1 of 1 rule that does not refer or decline, and 1 of 1 note\.$/);
    // A rule that refers has its group, so this line does not count it.
    expect(lineOf([], ["40001"])).not.toContain("rule");
  });

  it("says with how many rules Assist did not compare the sentences", () => {
    const other = (id: number) => rawRule(id, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, operator: "Not_Equal_To", testValue: "Shop" }], [{ type: "Decline", values: {} }]);
    const document = documentOf({ rules: ok([refer(5001), other(5002), other(5003)]) });
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, () => ({ groups: [], sentences: [{ part: "covers", text: "The product is for shops.", ids: ["F1"] }] })))));
    expect(part).toContain("Assist did not compare the sentences with a value in words of 2 rules. Such a rule tests for each other value, or it has a test that Assist does not read.");
    expect(part).not.toContain("Warning on");
  });

  it("puts a warning below a sentence with a value on which a rule refers", () => {
    const document = documentOf();
    const make = (idOf: IdOf): ModelSummary => ({ sentences: [{ part: "audience", text: "The product is for retailers.", ids: [idOf("40001")] }], groups: [] });
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, make))));
    expect(part).toMatch(/- The product is for retailers\. \(.*\)\n- Warning on the sentence above: Rule 5001, rule 5002 refer on Retail\. Check this sentence\./);
    expect(part).toContain("1 sentence has a word on which a rule refers or declines. Each one has a warning.");
  });

  it("gives the words of a rule beside its id", () => {
    const document = documentOf({ rules: ok([rawRule(5003, [], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }])]) });
    const summary = summaryOf(document, (idOf) => ({ sentences: [{ part: "covers", text: "An endorsement applies.", ids: [idOf("5003")] }], groups: [] }));
    expect(summaryPart(specificationMarkdown(withSummary(document, summary)))).toMatch(/from the items named: rule 5003 \(.*SYN1.*\. Insurer: .*\)\.\)/);
  });

  it("gives an edited text its own mark, and leaves out a sentence that the person removed", () => {
    const document = documentOf();
    const edits = new Map([["covers\nThe product covers synthetic shops.", "My own words."], ["audience\nAn author wrote a reason.", ""]]);
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, usual, edits))));
    expect(part).toContain("My own words. (Edited by a person. Assist compared it with the rules, and did not check the rest. The sentence of the model named: the scheme.)");
    expect(part).not.toContain("The product covers synthetic shops.");
    expect(part).not.toContain("An author wrote a reason.");
    expect(part).toContain("A person removed 1 sentence.");
    expect(part).not.toContain("Written by the model from the items named");
  });

  it("says what the summary does not have: the refused sentences, the parts with no sentence, and the kinds that did not go", () => {
    const document = documentOf();
    const refused = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, (idOf) => ({ groups: [], sentences: [...usual(idOf).sentences, { part: "covers", text: "Good.", ids: [] }, { part: "covers", text: "It has 77 shops.", ids: [idOf("40001")] }] })))));
    expect(refused).toContain("Assist refused 2 sentences of the model: 1 named no item; 1 had a number, an amount, a percentage, or a date that its items do not have.");
    expect(refused).toContain(NOT_SENT);
    expect(coverageTexts(summaryOf(document, () => null), true)[0]).toMatch(/^The model gave no answer for 1 part of the scheme, of 1: part 1 \(the scheme to endorsement 2, \d+ items\)\. The summary has no sentence from there\.$/);
    expect(coverageTexts(summaryOf(document, () => null), true)).toContain("“Other rules” has 2 rules: 2 in a part of the scheme with no answer, so the model did not group them.");
    expect(coverageTexts(summaryOf(document, () => ({ sentences: [], groups: [] })), true)[0]).toMatch(/^The model answered, but no sentence shows for 1 part of the scheme, of 1: part 1 .*Read these items yourself\.$/);
  });

  it("says that Assist did not read all the rules, and never that the scheme has none", () => {
    const document = documentOf({ rules: http(500), notes: ok({ lookup: null }) });
    const part = summaryPart(specificationMarkdown(withSummary(document, summaryOf(document, () => ({ sentences: [], groups: [] })))));
    expect(part).toContain("Assist did not read all the rules. So the rules that refer or decline can be more than those here.");
    expect(part).toContain("No rule that Assist read, and that runs, refers or declines.");
    const whole = documentOf();
    expect(summaryPart(specificationMarkdown(withSummary(whole, summaryOf(whole, usual))))).not.toContain("Assist did not read all the rules");
  });

  it("says that the summary can miss a part that Assist did not read", () => {
    const document = documentOf({ endorsements: http(500) });
    const summary = summaryOf(document, (idOf) => ({ ...usual(() => idOf("40001")), groups: [] }));
    expect(summaryPart(specificationMarkdown(withSummary(document, summary)))).toContain("1 part was not read in full: Endorsements. The summary can miss what stands there.");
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
