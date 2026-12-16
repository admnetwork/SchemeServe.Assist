import { newSystemId, oldSystemId, type ChangeSystemId } from "../domain/change/one-change";
import {
  findSystemIdReferences,
  OUTSIDE_PLACES,
  REMOVED_BY_TASK,
  type BlockingPlace,
  type OutsidePlace,
  type OutsideReads,
  type PlaceNotRead,
  type SystemIdReference,
} from "../domain/change/system-id-references";
import type { Issue } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";

// The issues of the references outside the question set for a system id change, slice 15 Task 3. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 3. The proposal shows the references by place, with a count.
// In this phase, each reference outside the set blocks the save, and so does each place that Assist could not read.
// Each blocking issue names the slice 15 task that removes it.
// The document templates are different (Task 11). Assist does not write templates, so a reference in a template never
// blocks. A warning tells the person to change each token by hand, with its new name. A template that Assist could not
// read also gives a warning, for the same reason: the person checks that template by hand.

const PLACE_LABEL: Readonly<Record<OutsidePlace, string>> = {
  rules: "Rules",
  ratings: "Ratings",
  endorsements: "Endorsements",
  "email-templates": "Email templates",
  "document-templates": "Document templates",
};

const RECORD_LABEL: Readonly<Record<OutsidePlace, string>> = {
  rules: "Rule",
  ratings: "Rating",
  endorsements: "Endorsement",
  "email-templates": "Email template",
  "document-templates": "Document template",
};

export const OUTSIDE_TEXT = {
  noRead: "Assist did not read the places outside the question set.",
  summaryTitle: (count: number) => `References outside the question set: ${count}`,
  referencesTitle: (place: OutsidePlace, count: number) => `${PLACE_LABEL[place]}: ${references(count)} to an old system id`,
  referencesLead: (place: BlockingPlace) =>
    `Assist does not change these references yet, so it cannot save this change. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
  notReadTitle: (place: OutsidePlace) => `${PLACE_LABEL[place]}: Assist could not check the references to the old system id`,
  notReadTail: (place: BlockingPlace) => `Assist cannot save this change until it can check this place. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
  templatesLead: "Assist does not change document templates. Change each token below by hand. This warning does not stop the save.",
  templatesNotReadLead: "Assist could not read these templates. Check each template by hand for a token with an old system id. This warning does not stop the save.",
  renames: (pairs: readonly string[]) => `Old system id to new system id: ${pairs.join(", ")}.`,
  changeToken: (token: string, newToken: string, template: string) => `Change the token ${token} to ${newToken} in ${template} by hand.`,
  changeTokenNoName: (token: string, systemId: string, template: string) =>
    `Change the token ${token} in ${template} by hand. The new system id is ${systemId}.`,
} as const;

function references(count: number): string {
  return `${count} ${count === 1 ? "reference" : "references"}`;
}

// One line for each record: each name or token that it holds, with its field and its system id.
function referenceLines(references: readonly SystemIdReference[]): string[] {
  const byRecord = new Map<number, SystemIdReference[]>();
  for (const reference of references) byRecord.set(reference.recordId, [...(byRecord.get(reference.recordId) ?? []), reference]);
  return [...byRecord].map(([recordId, own]) => {
    const names = own.map((reference) => `${reference.text} in ${reference.field} (system id ${reference.systemId})`);
    return `${RECORD_LABEL[own[0].place]} ${recordId}: ${names.join(", ")}`;
  });
}

function notReadReads(reason: string): OutsideReads {
  const notRead = { status: "not-read", reason } as const;
  return { rules: notRead, ratings: notRead, endorsements: notRead, emailTemplates: notRead, documentTemplates: notRead };
}

// "the template "<name>" (document template <id>)", or "the document template <id>" when the template has no name.
function templateLabel(recordId: number, name: string | null | undefined): string {
  return name ? `the template "${name}" (document template ${recordId})` : `the document template ${recordId}`;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The token with the new name, or undefined when Assist cannot make it. A token that starts with the old system id
// gets the new system id in its place. A row cell token <Question>_Row#n_<Column> of a changed column gets the new column
// form name. The match ignores case, as the finder does.
function newToken(token: string, change: ChangeSystemId): string | undefined {
  const name = token.slice(1, -1);
  const from = oldSystemId(change);
  if (name.toUpperCase().startsWith(from.toUpperCase())) return `[${newSystemId(change)}${name.slice(from.length)}]`;
  if (change.column === undefined) return undefined;
  const cell = new RegExp(`^(${escaped(change.formName)}_Row#\\d+_)${escaped(change.column)}(_.*)?$`, "i").exec(name);
  return cell ? `[${cell[1]}${change.newName}${cell[2] ?? ""}]` : undefined;
}

function renameLine(changes: readonly ChangeSystemId[]): string {
  return OUTSIDE_TEXT.renames(changes.map((change) => `${oldSystemId(change)} to ${newSystemId(change)}`));
}

// One line for each token of each template, with its new name.
function templateLines(references: readonly SystemIdReference[], names: ReadonlyMap<number, string | null>, changeOf: (systemId: string) => ChangeSystemId): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const reference of references) {
    const key = JSON.stringify([reference.recordId, reference.text, reference.systemId]);
    if (seen.has(key)) continue;
    seen.add(key);
    const change = changeOf(reference.systemId);
    const template = templateLabel(reference.recordId, names.get(reference.recordId));
    const token = newToken(reference.text, change);
    lines.push(token === undefined ? OUTSIDE_TEXT.changeTokenNoName(reference.text, newSystemId(change), template) : OUTSIDE_TEXT.changeToken(reference.text, token, template));
  }
  return lines;
}

function templateNames(outside: OutsideReads | undefined): Map<number, string | null> {
  const read = outside?.documentTemplates;
  return new Map(read?.status === "read" ? read.records.map((record) => [record.documentTemplateId, record.name]) : []);
}

function notReadLine(place: OutsidePlace, item: PlaceNotRead): string {
  if (item.recordId === undefined) return item.reason;
  if (place === "document-templates") return `${capitalized(templateLabel(item.recordId, item.name))}: ${item.reason}`;
  return `${RECORD_LABEL[place]} ${item.recordId}: ${item.reason}`;
}

// The issues for the system id changes. set is the set before the changes. outside is undefined when Assist did not read
// the places. The summary comes first, then for each place its references and what Assist could not read.
export function outsideIssues(set: QuestionSet, changes: readonly ChangeSystemId[], outside: OutsideReads | undefined): Issue[] {
  const systemIds = changes.map(oldSystemId);
  const changeOf = (systemId: string) => changes[systemIds.indexOf(systemId)];
  const found = findSystemIdReferences(set, systemIds, outside ?? notReadReads(OUTSIDE_TEXT.noRead));
  const summary = OUTSIDE_PLACES.map((place) => {
    const read = found.records[place];
    const count = found.references.filter((reference) => reference.place === place).length;
    return read === null ? `${PLACE_LABEL[place]}: not read.` : `${PLACE_LABEL[place]}: ${read} read, ${references(count)}.`;
  });
  const issues: Issue[] = [{ id: "scheme-edit:system-id-outside", title: OUTSIDE_TEXT.summaryTitle(found.references.length), reason: summary.join(" "), blocking: false }];
  for (const place of OUTSIDE_PLACES) {
    const own = found.references.filter((reference) => reference.place === place);
    const unread = found.notRead.filter((item) => item.place === place);
    const unreadLines = unread.map((item) => notReadLine(place, item));
    if (place === "document-templates") {
      if (own.length > 0) {
        const referenced = changes.filter((change) => own.some((reference) => reference.systemId === oldSystemId(change)));
        issues.push({
          id: `scheme-edit:system-id-outside:${place}`,
          title: OUTSIDE_TEXT.referencesTitle(place, own.length),
          reason: [OUTSIDE_TEXT.templatesLead, renameLine(referenced), ...templateLines(own, templateNames(outside), changeOf)].join("\n"),
          blocking: false,
        });
      }
      if (unread.length > 0) {
        issues.push({
          id: `scheme-edit:system-id-not-read:${place}`,
          title: OUTSIDE_TEXT.notReadTitle(place),
          reason: [OUTSIDE_TEXT.templatesNotReadLead, renameLine(changes), ...unreadLines].join("\n"),
          blocking: false,
        });
      }
      continue;
    }
    if (own.length > 0) {
      issues.push({
        id: `scheme-edit:system-id-outside:${place}`,
        title: OUTSIDE_TEXT.referencesTitle(place, own.length),
        reason: [OUTSIDE_TEXT.referencesLead(place), ...referenceLines(own)].join("\n"),
        blocking: true,
      });
    }
    if (unread.length > 0) {
      issues.push({
        id: `scheme-edit:system-id-not-read:${place}`,
        title: OUTSIDE_TEXT.notReadTitle(place),
        reason: `${unreadLines.join("\n")} ${OUTSIDE_TEXT.notReadTail(place)}`,
        blocking: true,
      });
    }
  }
  return issues;
}
