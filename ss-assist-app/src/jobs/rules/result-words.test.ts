import { describe, expect, it } from "vitest";
import type { ActionKind, ResultLine } from "../../domain/rule-test/actions";
import type { RuleAction } from "../../domain/rules/types";
import { wordsText } from "../../domain/rules/words";
import { documentEmailLine, plainName, resultWords } from "./result-words";

// Slice 19, row RT6. Synthetic values only.
const NAMES = new Map([["SynthBand", "Risk band"]]);

function words(type: string, kind: ActionKind, parameters: Record<string, string>): string {
  const list = Object.entries(parameters).map(([name, value]) => ({ name, value }));
  const line: ResultLine = { ruleId: 1, actionId: 2, actionType: type, kind, parameters: list };
  const action: RuleAction = { actionId: 2, actionTypeId: 1, actionTypeName: type, parameters: list.map((item, index) => ({ parameterValueId: index, ...item })) };
  return wordsText(resultWords(line, action, NAMES));
}

describe("the words of the combined result", () => {
  it("uses the words of the rules view", () => {
    expect(words("Set Answer", "answer", { QuestionName: "SynthBand", AnswerValue: "Enhanced" })).toBe("Sets “Risk band” to Enhanced");
    expect(words("Include Endorsement", "endorsement-add", { EndorsementValue: "084A" })).toBe("Adds endorsement 084A");
  });

  it("gives the reason of a referral", () => {
    expect(words("Refer", "refer", { Reason: "Synthetic reason", AuthLevel: "2" })).toBe("Refers the case to an underwriter, at authority level 2: “Synthetic reason”");
  });

  it("gives plain names for the values of a type with no words from code", () => {
    expect(words("Set Rate", "rate", { QuestionName: "SynthBand", Rate: "0.185" })).toBe("Set Rate: question “Risk band”, rate 0.185");
    expect(plainName("EmailTemplateSystemName")).toBe("email template system name");
  });
});

// The parameter names of Generate Document: docs/core-contract-questions.md, query D1.
describe("the email of a document", () => {
  const email = (parameters: Record<string, string>, kind: ActionKind = "document") => {
    const found = documentEmailLine({ kind, parameters: Object.entries({ DocumentName: "Synthetic schedule", ...parameters }).map(([name, value]) => ({ name, value })) });
    return found === null ? null : [wordsText(found.words), found.sends];
  };
  const LEAD = "Document Synthetic schedule also sends an email";

  it.each([
    [{ SendEmail: "True", EmailTemplateSystemName: "SynthMail", Visible: "True" }, `${LEAD} with template SynthMail`],
    [{ SendEmail: "True" }, `${LEAD} with the template of policy documents`],
    [{}, `${LEAD}, because SendEmail has no value, with the template of policy documents`],
    [{ EmailTemplateSystemName: "SynthMail" }, `${LEAD}, because SendEmail has no value, with template SynthMail`],
  ])("shows it for %j", (parameters, words) => {
    expect(email(parameters)).toEqual([words, true]);
  });

  it("says why a document sends no email for a value that the engine does not take as True", () => {
    const why = (value: string) => `Document Synthetic schedule sends no email, because SendEmail is ${value} and not “True”`;
    expect(email({ SendEmail: "true", EmailTemplateSystemName: "SynthMail" })).toEqual([why("“true”"), false]);
    expect(email({ SendEmail: "" })).toEqual([why("an empty text"), false]);
  });

  it("gives none for a document that sends no email, and for another action", () => {
    expect(email({ SendEmail: "False", EmailTemplateSystemName: "SynthMail" })).toBeNull();
    expect(email({}, "email")).toBeNull();
  });

  it("shows each stored parameter that the words of the document do not cover", () => {
    expect(words("Generate Document", "document", { DocumentName: "A", SendEmail: "maybe", Visible: "2", Synthetic: "x" })).toBe("Generate Document: document A, send email maybe, visible 2, synthetic x");
    expect(words("Generate Document", "document", { DocumentName: "A", SendEmail: "False", EmailTemplateSystemName: "SynthMail" })).toBe("Generates document A, with email template SynthMail, send email no");
  });
});
