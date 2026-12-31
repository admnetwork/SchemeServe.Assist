import { applyChange } from "../../domain/change/apply";
import { diffRename, diffSets } from "../../domain/change/diff";
import { addedInsurer } from "../../domain/change/insurers";
import { lookupIds } from "../../domain/change/lookups";
import type { OneChange } from "../../domain/change/one-change";
import type { QuestionSet } from "../../domain/question-set/types";
import { problemText } from "./change-problems";
import { describeChange, type PlainChange, type PlainItem } from "./plain-change";
import type { EditBase } from "./scheme-edit-proposal";

// The list of planned changes. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 6.
// When a request gives more than one change, each proposal of the request shows all its changes, grouped by page. The
// list is read-only. Each change keeps its own proposal and its own Confirm.
//
// Each before and after value comes from a set, never from model text:
// - A planned change (not yet its turn) gets its values from code. Code applies the changes in order to a copy of the
//   set that the request read, and diffs each step. This is the same apply that its proposal uses later.
// - An insurer change needs the insurer reads. The request reads them only when change 1 needs them, so a later
//   insurer change can come before its reads. Code applies nothing for it and calculates the changes after it.
// - The current change gets the values of its own proposal, from the set that the proposal applies to.
// - A saved change, or a change that needed no save, keeps the values of its own proposal.

export const PLANNED_TEXT = {
  title: "Planned changes",
  // The one line of the closed list.
  line: (n: number | undefined, of: number, notApplied: number) =>
    `${n === undefined ? `${of} changes` : `this is change ${n} of ${of}`}.${notApplied === 0 ? "" : ` Assist cannot apply ${notApplied} of them.`}`,
  intro: (of: number) => `Your request gives ${of} changes. Each change has its own proposal. Assist saves only the current change, below.`,
  planNote:
    "Assist calculated the values of each planned change from the set that your request read, with the changes before it applied. " +
    "The proposal of each change shows its values from its own set.",
  noChange: "No change to the question set",
  addInsurer: "Add an insurer to the scheme",
  cannotApply: "Assist cannot apply this change",
  notCalculated: "Assist cannot calculate this change",
  afterFailed: "A change before it does not apply, so Assist cannot calculate its values.",
  insurersLater: "Assist reads the insurers when this change is next.",
  noValues: "This change has no values to show.",
  other: "Other changes",
  scheme: "The scheme",
} as const;

// planned: not yet its turn. current: the change of this proposal. saved: its save passed the read-back.
// no-save: it needed no save, such as a duplicate. cannot-apply: it does not apply to the calculated set, or a change
// before it does not apply. insurers-later: an insurer change whose insurer reads did not run yet.
export type PlannedState = "planned" | "current" | "saved" | "no-save" | "cannot-apply" | "insurers-later";

export const PLANNED_STATE_LABEL: Readonly<Record<PlannedState, string>> = {
  planned: "Planned",
  current: "Current change",
  saved: "Saved",
  "no-save": "No save needed",
  "cannot-apply": "Cannot apply",
  "insurers-later": "Insurers not read yet",
};

// The problems that mean only that a read of insurers did not run yet.
const INSURER_READ_PROBLEMS: ReadonlySet<string> = new Set(["insurers-not-read", "account-insurers-not-read", "scheme-insurers-not-read"]);

// The name of a change that code could not apply, from its op and the names that it gives. The names are identifiers
// that the change gives, not values of the record.
export function changeName(change: OneChange): string {
  switch (change.op) {
    case "add-question":
      return `Add question ${change.question.formName}`;
    case "update-question":
    case "add-option":
    case "update-option":
      return `Change question ${change.formName}`;
    case "remove-question":
      return `Remove question ${change.formName}`;
    case "update-column":
      return `Change column ${change.column} of ${change.formName}`;
    case "duplicate":
      return `Question ${change.formName}`;
    case "add-page":
      return `Add page ${change.page.questionPageId}`;
    case "risk-group.set-insurer":
    case "risk-group.clear-insurer":
      return `Change risk group ${change.riskGroup}`;
    case "scheme.add-insurer":
      return PLANNED_TEXT.addInsurer;
    case "change-system-id":
      return `Change system id ${change.column === undefined ? change.formName : `${change.formName}_${change.column}`}`;
    case "change-system-ids":
      return `Change ${change.items.length} ${change.items.length === 1 ? "system id" : "system ids"}`;
    default:
      return "Change";
  }
}

// One change of the list. pageId places the change in the order of the pages. It is null for a change with no page,
// such as a risk group change. page is the plain name of its group. items are the change cards of the change.
export type PlannedChange = {
  n: number;
  pageId: string | null;
  page: string;
  summary: string;
  items: PlainItem[];
  note?: string;
  state: PlannedState;
};

// All changes of one request, in order. pageOrder holds the page ids in the order of the set after the planned
// changes, then each page of the set that the request read that is not in it.
export type PlannedChanges = { of: number; changes: PlannedChange[]; pageOrder: string[] };

export type PlannedGroup = { page: string; changes: PlannedChange[] };

// "Add page Claims", or "Add page Claims, and 1 more change" for a change with more than one card.
function summaryOf(items: readonly PlainItem[]): string {
  const [first, ...more] = items;
  if (!first) return PLANNED_TEXT.noChange;
  const head = `${first.action} ${first.subject}`;
  if (more.length === 0) return head;
  return `${head}, and ${more.length} more ${more.length === 1 ? "change" : "changes"}`;
}

function itemsOf(plain: PlainChange): PlainItem[] {
  return plain.groups.flatMap((group) => group.items);
}

// The plain parts of one change from its plain words.
function fromPlain(plain: PlainChange, change: OneChange | undefined): Pick<PlannedChange, "page" | "summary" | "items"> {
  const items = itemsOf(plain);
  if (items.length === 0 && change?.op === "scheme.add-insurer") return { page: PLANNED_TEXT.scheme, summary: PLANNED_TEXT.addInsurer, items };
  return { page: plain.groups[0]?.page ?? PLANNED_TEXT.other, summary: summaryOf(items), items };
}

type PlanBase = Pick<EditBase, "set" | "lookups" | "insurers" | "accountInsurers">;

// The list for the changes of one request, from the set that the request read. Undefined for one change or none.
// It never calls the network, and it reads no model text as a value.
export function planChanges(base: PlanBase, changes: readonly OneChange[]): PlannedChanges | undefined {
  if (changes.length <= 1) return undefined;
  const lookups = base.lookups ? lookupIds(base.lookups) : undefined;
  const rows: PlannedChange[] = [];
  let set: QuestionSet | undefined = base.set;
  let last: QuestionSet = base.set;
  changes.forEach((change, index) => {
    const n = index + 1;
    const state: PlannedState = "planned";
    const name = changeName(change);
    if (set === undefined) {
      const summary = `${name}: ${PLANNED_TEXT.notCalculated}`;
      rows.push({ n, pageId: null, page: PLANNED_TEXT.other, summary, items: [], note: PLANNED_TEXT.afterFailed, state: "cannot-apply" });
      return;
    }
    const applied = applyChange(set, change, lookups, base.insurers, base.accountInsurers);
    if (!applied.ok) {
      if (applied.problems.length > 0 && applied.problems.every((problem) => INSURER_READ_PROBLEMS.has(problem.kind))) {
        // Its proposal reads the insurers first. Code applies nothing for it, and the set stays as it is.
        const page = change.op === "scheme.add-insurer" ? PLANNED_TEXT.scheme : PLANNED_TEXT.other;
        rows.push({ n, pageId: null, page, summary: name, items: [], note: PLANNED_TEXT.insurersLater, state: "insurers-later" });
        return;
      }
      const first = applied.problems[0];
      const summary = `${name}: ${PLANNED_TEXT.cannotApply}`;
      rows.push({ n, pageId: null, page: PLANNED_TEXT.other, summary, items: [], ...(first ? { note: problemText(first) } : {}), state: "cannot-apply" });
      set = undefined;
      return;
    }
    if (change.op === "scheme.add-insurer") {
      // The add writes the scheme, not the set. The name comes from the account's insurer list, never from the model.
      const insurer = addedInsurer(change.insurerName, base.accountInsurers);
      const summary = insurer ? `Add insurer ${insurer.name}` : PLANNED_TEXT.addInsurer;
      rows.push({ n, pageId: null, page: PLANNED_TEXT.scheme, summary, items: [], state });
      return;
    }
    const entries = diffSets(set, applied.set, diffRename(change));
    const plain = describeChange({ entries, before: set, after: applied.set, lookups: base.lookups, insurers: base.insurers });
    const pageId = entries.find((entry) => entry.path.page !== null)?.path.page ?? null;
    rows.push({ n, pageId, ...fromPlain(plain, change), state });
    set = applied.set;
    last = applied.set;
  });
  const ids = (from: QuestionSet) => from.questionPages.map((page) => page.questionPageId ?? "");
  const pageOrder = [...new Set([...ids(last), ...ids(base.set)])];
  return { of: changes.length, changes: rows, pageOrder };
}

// The list with change n in a new state. For the current change, plain is the plain words of its own proposal, when
// it has them. They take the place of the planned values. A proposal with no plain words keeps the planned values.
export function markChange(list: PlannedChanges, n: number, state: PlannedState, plain?: PlainChange, change?: OneChange): PlannedChanges {
  return {
    ...list,
    changes: list.changes.map((row) => {
      if (row.n !== n) return row;
      if (!plain) return { ...row, state };
      const { note: _note, ...rest } = row;
      return { ...rest, ...fromPlain(plain, change), state };
    }),
  };
}

// The list with the current change marked as saved, after its save passed the read-back.
export function markCurrentSaved(list: PlannedChanges): PlannedChanges {
  const current = list.changes.find((row) => row.state === "current");
  return current ? markChange(list, current.n, "saved") : list;
}

// The groups of the list: one for each page, in the order of the pages in the set, then each group with no page, in
// the order of its first change. The changes of a group keep their order.
export function plannedGroups(list: PlannedChanges): PlannedGroup[] {
  const groups = new Map<string, PlannedGroup & { rank: number }>();
  const rank = (row: PlannedChange): number => {
    const index = row.pageId === null ? -1 : list.pageOrder.indexOf(row.pageId);
    return index === -1 ? list.pageOrder.length + row.n : index;
  };
  for (const row of list.changes) {
    const key = row.pageId === null ? `name:${row.page}` : `page:${row.pageId}`;
    let group = groups.get(key);
    if (!group) {
      group = { page: row.page, changes: [], rank: rank(row) };
      groups.set(key, group);
    }
    group.changes.push(row);
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank).map(({ page, changes }) => ({ page, changes }));
}
