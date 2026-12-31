import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME } from "../../domain/rules/document-actions";
import type { ConsequenceLine } from "../../domain/rule-test/consequences";

// The plain words of a consequence line (CA4 of slice 19, artboards C04 and C05). Each value comes from the rule record. The name
// of a document template comes from the list that the rules read already has. Without that list, the line shows the id only.

export const CONSEQUENCE_WORDS = {
  template: (id: string) => `template ${id}`,
  noDocument: "the rule names no document",
  noEmail: "the rule names no template",
  noEndorsement: "the rule names no endorsement",
  noReason: "the rule gives no reason",
  authority: (level: string) => `authority level ${level}`,
} as const;

export type ConsequenceWords = { name: string; detail?: string };

const isId = (value: string) => /^\d+$/.test(value.trim());

export function consequenceWords({ kind, actionType, parameters }: ConsequenceLine, templates: ReadonlyMap<number, string>): ConsequenceWords {
  const value = (name: string) => parameters.find((item) => item.name === name)?.value;
  switch (kind) {
    case "document": {
      const template = value("DocumentTemplate");
      const read = template !== undefined && isId(template) ? templates.get(Number(template)) : undefined;
      const recipient = DOCUMENT_ACTION_TYPES.get(actionType);
      return {
        name: value(DOCUMENT_NAME) ?? read ?? (template === undefined ? CONSEQUENCE_WORDS.noDocument : isId(template) ? CONSEQUENCE_WORDS.template(template) : template),
        ...(recipient?.startsWith("to ") ? { detail: recipient } : {}),
      };
    }
    case "email": {
      const template = value("EmailTemplate");
      return { name: template === undefined ? CONSEQUENCE_WORDS.noEmail : isId(template) ? CONSEQUENCE_WORDS.template(template) : template };
    }
    case "endorsement-add":
    case "endorsement-remove":
      return { name: value("EndorsementValue") ?? CONSEQUENCE_WORDS.noEndorsement };
    case "referral":
    case "decline": {
      const level = value("AuthLevel");
      return { name: value("Reason") ?? CONSEQUENCE_WORDS.noReason, ...(level === undefined ? {} : { detail: CONSEQUENCE_WORDS.authority(level) }) };
    }
  }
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
