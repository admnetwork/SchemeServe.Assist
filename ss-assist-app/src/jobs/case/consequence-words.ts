import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME, documentFlag } from "../../domain/rules/document-actions";
import { documentEmail } from "../../domain/rules/document-email";
import { wordsText } from "../../domain/rules/words";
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
  visible: "visible",
  notVisible: "not visible",
} as const;

// The parameters of Generate Document (docs/core-contract-questions.md, query D1). Send Email can have the same name of the
// template, or EmailTemplate. No source shows the parameters of Send Email.
const EMAIL_TEMPLATE_NAMES = ["EmailTemplateSystemName", "EmailTemplate"] as const;

// stored has each parameter of the record that the words do not cover, so the line hides no fact.
export type ConsequenceWords = { name: string; details: string[]; stored: ActionParameter[] };

const isId = (value: string) => /^\d+$/.test(value.trim());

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
      const email = documentEmail(parameters);
      email.covered.forEach(use);
      details.push(wordsText(email.words));
      const visible = find("Visible")?.value;
      if (visible !== undefined) {
        const isVisible = documentFlag(visible);
        // Another value, such as "true", stays in the line, because the engine reads it as False.
        if (isVisible || visible.toLowerCase() === "false") use("Visible");
        details.push(isVisible ? CONSEQUENCE_WORDS.visible : CONSEQUENCE_WORDS.notVisible);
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

// True for an email, and for a document that sends one.
export function canSendEmail({ kind, parameters }: ConsequenceLine): boolean {
  return kind === "email" || (kind === "document" && documentEmail(parameters).sends);
}

const textsOf = ({ reason, notes }: ConsequenceLine): string[] => [...(reason === undefined ? [] : [reason]), ...notes];

export type SharedReason = { text: string; ruleIds: number[] };

// A reason that two or more lines have shows one time, with the rules that it is for. own gives the other reasons of a line.
export function shareReasons(lines: readonly ConsequenceLine[]): { shared: SharedReason[]; own: (line: ConsequenceLine) => string[] } {
  const linesOf = new Map<string, ConsequenceLine[]>();
  for (const line of lines) for (const text of new Set(textsOf(line))) linesOf.set(text, [...(linesOf.get(text) ?? []), line]);
  const shared = [...linesOf].filter(([, owners]) => owners.length > 1).map(([text, owners]) => ({ text, ruleIds: [...new Set(owners.map(({ ruleId }) => ruleId))] }));
  const isShared = new Set(shared.map(({ text }) => text));
  return { shared, own: (line) => textsOf(line).filter((text) => !isShared.has(text)) };
}
