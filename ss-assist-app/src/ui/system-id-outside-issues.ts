import {
  findSystemIdReferences,
  OUTSIDE_PLACES,
  REMOVED_BY_TASK,
  type OutsidePlace,
  type OutsideReads,
  type SystemIdReference,
} from "../domain/change/system-id-references";
import type { Issue } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";

// The issues of the references outside the question set for a system id change, slice 15 Task 3. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 3. The proposal shows the references by place, with a count.
// In this phase, each reference outside the set blocks the save, and so does each place that Assist could not read.
// Each blocking issue names the slice 15 task that removes it.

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
  referencesLead: (place: OutsidePlace) =>
    `Assist does not change these references yet, so it cannot save this change. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
  notReadTitle: (place: OutsidePlace) => `${PLACE_LABEL[place]}: Assist could not check the references to the old system id`,
  notReadTail: (place: OutsidePlace) => `Assist cannot save this change until it can check this place. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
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

// The issues for the old system ids. set is the set before the changes. outside is undefined when Assist did not read the
// places. The summary comes first, then for each place its references and what Assist could not read.
export function outsideIssues(set: QuestionSet, systemIds: readonly string[], outside: OutsideReads | undefined): Issue[] {
  const found = findSystemIdReferences(set, systemIds, outside ?? notReadReads(OUTSIDE_TEXT.noRead));
  const summary = OUTSIDE_PLACES.map((place) => {
    const read = found.records[place];
    const count = found.references.filter((reference) => reference.place === place).length;
    return read === null ? `${PLACE_LABEL[place]}: not read.` : `${PLACE_LABEL[place]}: ${read} read, ${references(count)}.`;
  });
  const issues: Issue[] = [{ id: "scheme-edit:system-id-outside", title: OUTSIDE_TEXT.summaryTitle(found.references.length), reason: summary.join(" "), blocking: false }];
  for (const place of OUTSIDE_PLACES) {
    const own = found.references.filter((reference) => reference.place === place);
    if (own.length > 0) {
      issues.push({
        id: `scheme-edit:system-id-outside:${place}`,
        title: OUTSIDE_TEXT.referencesTitle(place, own.length),
        reason: [OUTSIDE_TEXT.referencesLead(place), ...referenceLines(own)].join("\n"),
        blocking: true,
      });
    }
    const unread = found.notRead.filter((item) => item.place === place);
    if (unread.length > 0) {
      const lines = unread.map((item) => (item.recordId === undefined ? item.reason : `${RECORD_LABEL[place]} ${item.recordId}: ${item.reason}`));
      issues.push({
        id: `scheme-edit:system-id-not-read:${place}`,
        title: OUTSIDE_TEXT.notReadTitle(place),
        reason: `${lines.join("\n")} ${OUTSIDE_TEXT.notReadTail(place)}`,
        blocking: true,
      });
    }
  }
  return issues;
}
