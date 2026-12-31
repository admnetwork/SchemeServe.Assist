import { describe, expect, it } from "vitest";
import { documentEmail } from "./document-email";
import { wordsText } from "./words";

// Source: GenerateDocumentWrapper of the rule engine, docs/rule-engine.md, "Actions".
describe("documentEmail", () => {
  const email = (parameters: Record<string, string>) => {
    const { sends, isExpected, words } = documentEmail(Object.entries(parameters).map(([name, value]) => ({ name, value })));
    return [sends, isExpected, wordsText(words)];
  };

  it.each([
    [{ SendEmail: "True", EmailTemplateSystemName: "SynthMail" }, "also sends an email with template SynthMail"],
    [{ SendEmail: "True" }, "also sends an email with the template of policy documents"],
    [{}, "also sends an email, because SendEmail has no value, with the template of policy documents"],
    [{ EmailTemplateSystemName: "SynthMail" }, "also sends an email, because SendEmail has no value, with template SynthMail"],
  ])("sends an email for %j", (parameters, words) => {
    expect(email(parameters as Record<string, string>)).toEqual([true, true, words]);
  });

  it.each(["False", "false"])("sends none for %s", (value) => {
    expect(email({ SendEmail: value, EmailTemplateSystemName: "SynthMail" })).toEqual([false, true, "sends no email"]);
  });

  it.each([
    ["true", "“true”"],
    ["maybe", "“maybe”"],
    ["True ", "“True ”"],
    ["", "an empty text"],
  ])("says why it sends none for the value %j", (value, words) => {
    expect(email({ SendEmail: value })).toEqual([false, false, `sends no email, because SendEmail is ${words} and not “True”`]);
  });
});
