import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME } from "../../domain/rules/document-actions";
import type { ActionParameter } from "../../domain/rule-test/actions";
import type { ConsequenceLine } from "../../domain/rule-test/consequences";

// The plain words of a consequence line (CA4 of slice 19, artboards C04 and C05). Each value comes from the rule record. The name
// of a document template comes from the list that the rules read already has. Without that list, the line shows the id only.

export const CONSEQUENCE_WORDS = {
  template: (id: string) => `template ${id}`,
  noDocument: "Assist cannot read the document name",
  noEmail: "Assist cannot read the template",
  noEndorsement: "the rule names no endorsement",
  noReason: "the rule gives no reason",
  authority: (level: string) => `authority level ${level}`,
  sends: (template: string | undefined) => (template === undefined ? "also sends an email, and Assist cannot read its template" : `also sends an email with template ${template}`),
  sendsNoValue: (template: string | undefined) => `also sends an email, because SendEmail has no value${template === undefined ? "" : `, with template ${template}`}`,
  sendsNone: "sends no email",
  visible: "visible",
  notVisible: "not visible",
} as const;

// The parameters of Generate Document (docs/core-contract-questions.md, query D1). Send Email can have the same name of the
// template, or EmailTemplate. No source shows the parameters of Send Email.
const GENERATE_DOCUMENT = "Generate Document";
const SEND_EMAIL = "SendEmail";
const EMAIL_TEMPLATE_NAMES = ["EmailTemplateSystemName", "EmailTemplate"] as const;

// stored has each parameter of the record that the words do not cover, so the line hides no fact.
export type ConsequenceWords = { name: string; details: string[]; stored: ActionParameter[] };

const isId = (value: string) => /^\d+$/.test(value.trim());

// "True" or "False" in any case. Another value, or none, gives undefined.
function yesNo(value: string | undefined): boolean | undefined {
  const lower = value?.trim().toLowerCase();
  return lower === "true" ? true : lower === "false" ? false : undefined;
}

export function consequenceWords({ kind, actionType, parameters }: ConsequenceLine, templates: ReadonlyMap<number, string>): ConsequenceWords {
  const covered = new Set<ActionParameter>();
  const find = (name: string) => parameters.find((item) => item.name === name);
  const use = (name: string) => {
    const item = find(name);
    if (item) covered.add(item);
    return item?.value;
  };
  const words = (name: string, details: readonly string[] = []): ConsequenceWords => ({ name, details: [...details], stored: parameters.filter((item) => !covered.has(item)) });
  switch (kind) {
    case "document": {
      const recipient = DOCUMENT_ACTION_TYPES.get(actionType);
      const details = recipient?.startsWith("to ") ? [recipient] : [];
      const name = use(DOCUMENT_NAME) ?? documentTemplate(use("DocumentTemplate"), templates);
      const send = find(SEND_EMAIL);
      const sends = yesNo(send?.value);
      if (sends !== undefined) use(SEND_EMAIL);
      if (sends === true) details.push(CONSEQUENCE_WORDS.sends(use("EmailTemplateSystemName")));
      if (sends === false) details.push(CONSEQUENCE_WORDS.sendsNone);
      // Generate Document sends an email when the rule has no SendEmail value (GenerateDocumentWrapper.SendEmail, as in documentRules
      // of src/domain/build/rules/record.ts). No source says this of the other types.
      if (send === undefined && actionType === GENERATE_DOCUMENT) details.push(CONSEQUENCE_WORDS.sendsNoValue(use("EmailTemplateSystemName")));
      const visible = yesNo(find("Visible")?.value);
      if (visible !== undefined) {
        use("Visible");
        details.push(visible ? CONSEQUENCE_WORDS.visible : CONSEQUENCE_WORDS.notVisible);
      }
      return words(name, details);
    }
    case "email": {
      const key = EMAIL_TEMPLATE_NAMES.find((name) => find(name) !== undefined);
      const template = key === undefined ? undefined : use(key);
      return words(template === undefined ? CONSEQUENCE_WORDS.noEmail : isId(template) ? CONSEQUENCE_WORDS.template(template) : template);
    }
    case "endorsement-add":
    case "endorsement-remove":
      return words(use("EndorsementValue") ?? CONSEQUENCE_WORDS.noEndorsement);
    case "referral":
    case "decline": {
      const level = use("AuthLevel");
      return words(use("Reason") ?? CONSEQUENCE_WORDS.noReason, level === undefined ? [] : [CONSEQUENCE_WORDS.authority(level)]);
    }
  }
}

function documentTemplate(template: string | undefined, templates: ReadonlyMap<number, string>): string {
  if (template === undefined) return CONSEQUENCE_WORDS.noDocument;
  return isId(template) ? (templates.get(Number(template)) ?? CONSEQUENCE_WORDS.template(template)) : template;
}

// True for an email, and for a document that sends one or can send one. Only SendEmail False says that a document sends none.
export function canSendEmail({ kind, parameters }: ConsequenceLine): boolean {
  if (kind === "email") return true;
  return kind === "document" && yesNo(parameters.find(({ name }) => name === SEND_EMAIL)?.value) !== false;
}

const textsOf = ({ reason, notes }: ConsequenceLine): string[] => [...(reason === undefined ? [] : [reason]), ...notes];

export type SharedReason = { text: string; ruleIds: number[] };

// "Rule 402", "Rules 402 and 403", "Rules 1, 2, and 3".
export function rulesText(ids: readonly number[]): string {
  const [first, second] = ids;
  if (ids.length < 2) return `Rule ${first}`;
  return ids.length === 2 ? `Rules ${first} and ${second}` : `Rules ${ids.slice(0, -1).join(", ")}, and ${ids.at(-1)}`;
}

// A reason that two or more lines have shows one time, with the rules that it is for. own gives the other reasons of a line.
export function shareReasons(lines: readonly ConsequenceLine[]): { shared: SharedReason[]; own: (line: ConsequenceLine) => string[] } {
  const linesOf = new Map<string, ConsequenceLine[]>();
  for (const line of lines) for (const text of new Set(textsOf(line))) linesOf.set(text, [...(linesOf.get(text) ?? []), line]);
  const shared = [...linesOf].filter(([, owners]) => owners.length > 1).map(([text, owners]) => ({ text, ruleIds: [...new Set(owners.map(({ ruleId }) => ruleId))] }));
  const isShared = new Set(shared.map(({ text }) => text));
  return { shared, own: (line) => textsOf(line).filter((text) => !isShared.has(text)) };
}
