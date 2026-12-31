import { describe, expect, it } from "vitest";
import type { ConsequenceLine } from "../../domain/rule-test/consequences";
import { canSendEmail, consequenceWords, shareReasons } from "./consequence-words";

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

const NO_VALUE = "also sends an email, because SendEmail has no value, with";
const NOT_TRUE = "sends no email, because SendEmail is “true” and not “True”";

describe("consequenceWords", () => {
  it("names a document template only when Assist read its name", () => {
    const name = (id: string, templates: ReadonlyMap<number, string>) => consequenceWords(line({}, { DocumentTemplate: id }), templates).name;
    expect(name("501", TEMPLATES)).toBe("Made-up schedule");
    expect(name("501", new Map())).toBe("template 501");
    expect(name("502", TEMPLATES)).toBe("template 502");
  });

  // The parameter names of Generate Document: docs/core-contract-questions.md, query D1.
  it.each([
    [{ SendEmail: "True", EmailTemplateSystemName: "SynthMail", Visible: "True" }, ["also sends an email with template SynthMail", "visible"]],
    [{ SendEmail: "True" }, ["also sends an email with the template of policy documents"]],
    [{ SendEmail: "true" }, [NOT_TRUE]],
    [{ SendEmail: "False", Visible: "False" }, ["sends no email", "not visible"]],
    [{}, [`${NO_VALUE} the template of policy documents`]],
    [{ EmailTemplateSystemName: "SynthMail" }, [`${NO_VALUE} template SynthMail`]],
  ])("says if a document with %j also sends an email, and if it is visible", (parameters, details) => {
    expect(consequenceWords(line({}, { DocumentName: "Made-up letter", ...parameters }), TEMPLATES)).toEqual({ name: "Made-up letter", details, stored: [] });
  });

  it("shows each stored parameter that the words do not cover", () => {
    const stored = (item: ConsequenceLine) => consequenceWords(item, TEMPLATES).stored;
    expect(stored(line({}, { DocumentName: "A", SendEmail: "maybe", Visible: "2", Synthetic: "x" }))).toEqual([
      { name: "Visible", value: "2" },
      { name: "Synthetic", value: "x" },
    ]);
    // A template of an email that does not go out.
    expect(stored(line({}, { DocumentName: "A", SendEmail: "False", EmailTemplateSystemName: "SynthMail" }))).toEqual([{ name: "EmailTemplateSystemName", value: "SynthMail" }]);
    expect(stored(line({}, { DocumentName: "A", SendEmail: "False", DocumentTemplate: "501" }))).toEqual([{ name: "DocumentTemplate", value: "501" }]);
    expect(stored(line({ kind: "email", actionType: "Send Email" }, { EmailTemplate: "A", Recipient: "Made-up" }))).toEqual([{ name: "Recipient", value: "Made-up" }]);
    expect(stored(line({ kind: "referral", actionType: "Refer" }, { Reason: "R", AuthLevel: "2", Fee: "10" }))).toEqual([{ name: "Fee", value: "10" }]);
    expect(stored(line({ kind: "decline", actionType: "Decline" }, { QuestionName: "Q" }))).toEqual([{ name: "QuestionName", value: "Q" }]);
    expect(stored(line({ kind: "endorsement-remove", actionType: "Remove Endorsement" }, { EndorsementValue: "SYN1", Reason: "R" }))).toEqual([{ name: "Reason", value: "R" }]);
  });

  it.each([
    ["Generate document and send to agent", "to agent"],
    ["Generate document and send to client", "to client"],
    ["Generate document and send to client and agent", "to client and agent"],
  ])("says that %s with no SendEmail value also sends an email", (actionType, recipient) => {
    const words = consequenceWords(line({ actionType }, { DocumentName: "Made-up letter" }), TEMPLATES);
    expect(words).toEqual({ name: "Made-up letter", details: [recipient, `${NO_VALUE} the template of policy documents`], stored: [] });
  });

  it("says that a document is not visible for a value that the engine does not take as True, and shows the value", () => {
    const words = consequenceWords(line({}, { DocumentName: "A", SendEmail: "False", Visible: "true" }), TEMPLATES);
    expect(words).toEqual({ name: "A", details: ["sends no email", "not visible"], stored: [{ name: "Visible", value: "true" }] });
  });

  it.each([
    [{ EmailTemplateSystemName: "SynthMail" }, "SynthMail", []],
    [{ EmailTemplate: "Made-up email" }, "Made-up email", []],
    [{ EmailTemplate: "77" }, "template 77", []],
    [{ EmailTemplateSystemName: "SynthMail", EmailTemplate: "77" }, "SynthMail", [{ name: "EmailTemplate", value: "77" }]],
    [{ Other: "x" }, "Assist cannot read the template", [{ name: "Other", value: "x" }]],
  ])("names the template of an email with %j", (parameters, name, stored) => {
    expect(consequenceWords(line({ kind: "email", actionType: "Send Email" }, parameters as Record<string, string>), TEMPLATES)).toEqual({ name, details: [], stored });
  });

  it.each([
    [line({ kind: "endorsement-add", actionType: "Include Endorsement" }, { EndorsementValue: "SYN1" }), { name: "SYN1", details: [], stored: [] }],
    [line({ kind: "referral", actionType: "Refer" }, { Reason: "Made-up reason", AuthLevel: "2" }), { name: "Made-up reason", details: ["authority level 2"], stored: [] }],
    [line({ kind: "decline", actionType: "Decline" }), { name: "the rule gives no reason", details: [], stored: [] }],
  ])("gives the plain words of a line", (item, words) => {
    expect(consequenceWords(item, TEMPLATES)).toEqual(words);
  });

  it("does not say that the rule names no document when Assist cannot read it", () => {
    expect(consequenceWords(line({}, { SendEmail: "False" }), TEMPLATES).name).toBe("Assist cannot read the document name");
  });
});

describe("canSendEmail", () => {
  it.each([
    [line({ kind: "email", actionType: "Send Email" }), true],
    [line({}, { SendEmail: "True" }), true],
    [line({}, { SendEmail: "maybe" }), false],
    [line({}, { SendEmail: "true" }), false],
    [line({}, { SendEmail: "" }), false],
    [line({}), true],
    [line({}, { SendEmail: "false" }), false],
    [line({ actionType: "Generate document and send to agent" }), true],
    [line({ kind: "referral", actionType: "Refer" }), false],
  ])("counts a line that sends an email: %j", (item, sends) => {
    expect(canSendEmail(item)).toBe(sends);
  });
});

describe("shareReasons", () => {
  it("shows a reason of two lines one time, with its rules, and keeps the reason of one line on it", () => {
    const lines = [line({ ruleId: 1, reason: "Same." }), line({ ruleId: 2, reason: "Same.", notes: ["Own."] }), line({ ruleId: 3, reason: "Other." })];
    const { shared, own } = shareReasons(lines);
    expect(shared).toEqual([{ text: "Same.", ruleIds: [1, 2] }]);
    expect(lines.map(own)).toEqual([[], ["Own."], ["Other."]]);
  });
});
