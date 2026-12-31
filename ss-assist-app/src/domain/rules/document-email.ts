import { documentFlag, SEND_EMAIL } from "./document-actions";
import type { WordPart, Words } from "./words";

// The email that a document action also sends, for the rule test and the case page. The engine rule is in documentFlag. With no
// EmailTemplateSystemName, the engine uses the template of policy documents (GenerateDocumentWrapper.EmailTemplateSystemName).

const EMAIL_TEMPLATE = "EmailTemplateSystemName";

type Parameters = readonly Readonly<{ name: string; value: string }>[];

// words come after the name of the document. isExpected is false for a value such as "true": it looks like yes, and no email goes out.
// covered has the names of the parameters that the words name.
export type DocumentEmail = { sends: boolean; isExpected: boolean; words: Words; covered: readonly string[] };

const text = (value: string): WordPart => ({ kind: "text", text: value });

export function documentEmail(parameters: Parameters): DocumentEmail {
  const valueOf = (name: string) => parameters.find((item) => item.name === name)?.value;
  const [send, template] = [valueOf(SEND_EMAIL), valueOf(EMAIL_TEMPLATE)];
  if (!documentFlag(send)) {
    const isExpected = send?.trim().toLowerCase() === "false";
    const why = send?.trim() === "" ? "an empty text" : `“${send}”`;
    return { sends: false, isExpected, words: [text(isExpected ? "sends no email" : `sends no email, because SendEmail is ${why} and not “True”`)], covered: [SEND_EMAIL] };
  }
  const lead = send === undefined ? "also sends an email, because SendEmail has no value, with" : "also sends an email with";
  const named: Words = template === undefined ? [text(`${lead} the template of policy documents`)] : [text(`${lead} template `), { kind: "name", text: template }];
  return { sends: true, isExpected: true, words: named, covered: [SEND_EMAIL, EMAIL_TEMPLATE] };
}
