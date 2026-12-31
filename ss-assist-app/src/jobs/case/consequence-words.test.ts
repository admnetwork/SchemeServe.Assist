import { describe, expect, it } from "vitest";
import type { ConsequenceLine } from "../../domain/rule-test/consequences";
import { consequenceWords, rulesText, shareReasons } from "./consequence-words";

const line = (over: Partial<ConsequenceLine>, parameters: Record<string, string> = {}): ConsequenceLine => ({
  kind: "document",
  group: "target",
  mark: "at Quotation",
  ruleId: 1,
  actionId: 1,
  actionType: "Generate Document",
  state: "would run",
  notEvaluated: false,
  notes: [],
  ...over,
  parameters: Object.entries(parameters).map(([name, value]) => ({ name, value })),
});

const TEMPLATES = new Map([[501, "Made-up schedule"]]);

describe("consequenceWords", () => {
  it("names a document template only when Assist read its name", () => {
    expect(consequenceWords(line({}, { DocumentTemplate: "501" }), TEMPLATES)).toEqual({ name: "Made-up schedule" });
    expect(consequenceWords(line({}, { DocumentTemplate: "501" }), new Map())).toEqual({ name: "template 501" });
    expect(consequenceWords(line({}, { DocumentTemplate: "502" }), TEMPLATES)).toEqual({ name: "template 502" });
  });

  it.each([
    [line({ actionType: "Generate document and send to client" }, { DocumentName: "Made-up letter" }), { name: "Made-up letter", detail: "to client" }],
    [line({}), { name: "the rule names no document" }],
    [line({ kind: "email", actionType: "Send Email" }, { EmailTemplate: "Made-up email" }), { name: "Made-up email" }],
    [line({ kind: "email", actionType: "Send Email" }, { EmailTemplate: "77" }), { name: "template 77" }],
    [line({ kind: "endorsement-add", actionType: "Include Endorsement" }, { EndorsementValue: "SYN1" }), { name: "SYN1" }],
    [line({ kind: "referral", actionType: "Refer" }, { Reason: "Made-up reason", AuthLevel: "2" }), { name: "Made-up reason", detail: "authority level 2" }],
    [line({ kind: "decline", actionType: "Decline" }), { name: "the rule gives no reason" }],
  ])("gives the plain words of a line", (item, words) => {
    expect(consequenceWords(item, TEMPLATES)).toEqual(words);
  });
});

describe("shareReasons", () => {
  it("shows a reason of two lines one time, with its rules, and keeps the reason of one line on it", () => {
    const lines = [line({ ruleId: 1, reason: "Same." }), line({ ruleId: 2, reason: "Same.", notes: ["Own."] }), line({ ruleId: 3, reason: "Other." })];
    const { shared, own } = shareReasons(lines);
    expect(shared).toEqual([{ text: "Same.", ruleIds: [1, 2] }]);
    expect(lines.map(own)).toEqual([[], ["Own."], ["Other."]]);
  });

  it("names the rules", () => {
    expect([rulesText([1]), rulesText([1, 2]), rulesText([1, 2, 3])]).toEqual(["Rule 1", "Rules 1 and 2", "Rules 1, 2, and 3"]);
  });
});
