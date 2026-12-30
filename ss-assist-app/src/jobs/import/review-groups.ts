import { endorsementLabel } from "../../domain/bundle/endorsement-label";
import type { MappingReview, MappingState, ReviewedMapping } from "../../domain/bundle/mapping";
import type { IdKind } from "../../domain/bundle/types";
import { plural } from "../text";
import { BROKEN_GROUP_NOTE, ID_KIND_TEXT } from "./words";

// The mapping review as groups of lines, and the way from a count to the next item (slice 19 Task 8). A real bundle has
// more than 300 mappings. An item that needs the person has a line of its own. Items that need nothing share one line.

// The label of one item by id kind.
const KIND_LABEL: Readonly<Record<IdKind, string>> = {
  scheme: "Scheme",
  insurer: "Insurer",
  "risk-group": "Risk group",
  lookup: "Lookup",
  endorsement: "Endorsement",
  template: "Template",
  "condition-type": "Condition type",
  "action-type": "Action type",
  "primary-category": "Primary category",
  "secondary-category": "Secondary category",
  "question-set": "Question set",
  page: "Page",
  question: "Question",
  rule: "Rule",
  condition: "Condition",
  action: "Action",
  parameter: "Parameter",
};

// The group of the broken state has the items that the names left in that state, of any kind. The other groups leave them out.
type GroupRule = { title: string; kinds: readonly IdKind[]; note?: string; broken?: true };

const GROUPS: readonly GroupRule[] = [
  { title: "Insurers", kinds: ["insurer"], note: "An insurer that is not resolved never becomes any insurer. Insurer 0, any insurer, stays 0." },
  { title: "Lookups", kinds: ["lookup"], note: "Lookups belong to the account. A lookup with the exact name and the same columns is used again, not created again." },
  { title: "Templates", kinds: ["template"], note: "The import creates each template that the bundle holds on the new scheme, with its file. For a template id that the bundle does not hold, pick a template to use in its place, or leave out each unit that needs it." },
  { title: "Endorsements", kinds: ["endorsement"] },
  { title: "Condition and action types", kinds: ["condition-type", "action-type"], note: "The type ids are the same on every environment. Assist checks the name where it knows the type table. It cannot create a type." },
  { title: "Primary category", kinds: ["primary-category"], note: "The category keeps its id. Give another id only to change the scheme type." },
  { title: "Secondary category", kinds: ["secondary-category"], note: "The secondary category keeps its id too. Give another id only to change it." },
  { title: "Risk groups", kinds: ["risk-group"] },
  { title: "Scheme", kinds: ["scheme"] },
  { title: "Set by SchemeServe on create", kinds: ["question-set", "page", "question", "rule", "condition", "action", "parameter"] },
  { title: "Broken on the source too", kinds: ["lookup", "endorsement", "template"], note: BROKEN_GROUP_NOTE, broken: true },
];

// The person knows an insurer, a lookup, and a template by name. So up to this number of them have a line each.
const NAMED_KINDS: ReadonlySet<IdKind> = new Set<IdKind>(["insurer", "lookup", "template"]);
const NAMED_LINES_MAX = 5;
// The most names that a shared line shows in place of a count.
const NAMES_MAX = 6;

export type ReviewRow = { kind: "row"; key: string; mapping: ReviewedMapping };
// Items that share one line. `state` is their state by name, and `open` counts the items that need the person now.
export type ReviewFold = { kind: "fold"; key: string; title: string; label: string; idKind: IdKind; state: MappingState; rows: readonly ReviewedMapping[]; open: number };
export type ReviewLine = ReviewRow | ReviewFold;
export type ReviewGroup = { title: string; count: number; note?: string; lines: ReviewLine[] };

export function isOpen({ state }: Pick<ReviewedMapping, "state">): boolean {
  return state === "choice" || state === "unresolved";
}

// The name of an item. An endorsement shows its identifier and its title (slice 10 Task 2).
export function itemName(idKind: IdKind, item: { name: string; title?: string }): string {
  return idKind === "endorsement" && item.name !== "" ? endorsementLabel(item.name, item.title) : item.name;
}

export function rowLabel(mapping: ReviewedMapping): string {
  if (mapping.count !== undefined) return `${KIND_LABEL[mapping.idKind]} ids`;
  const name = mapping.name !== "" ? itemName(mapping.idKind, mapping) : mapping.sourceId === null ? "with no name" : String(mapping.sourceId);
  return `${KIND_LABEL[mapping.idKind]} ${name}`;
}

// The state of an item with no choice. A match with an item of an existing target scheme changes the state and not byName.
const quietState = ({ state, byName, choice }: ReviewedMapping): MappingState => (choice ? byName : state);

function foldOf(key: string, rows: readonly ReviewedMapping[]): ReviewFold {
  const { idKind, count } = rows[0];
  const state = quietState(rows[0]);
  const isSetByCore = count !== undefined;
  const counted = isSetByCore ? plural(rows.length, "kind of id", "kinds of ids") : plural(rows.length, ...ID_KIND_TEXT[idKind]);
  const names = state === "create" && (idKind === "endorsement" || idKind === "risk-group") && rows.length <= NAMES_MAX && rows.every(({ name }) => name !== "");
  return {
    kind: "fold",
    key,
    title: names ? rows.map(({ name }) => name).join(", ") : counted,
    label: counted,
    idKind,
    state,
    rows,
    open: rows.filter(isOpen).length,
  };
}

// The groups in the order of the page. An item goes to its group and its line by its state before any choice, so a choice
// never moves the line under the hands of the person. A broken lookup keeps its place after a pick. A type that SchemeServe
// renamed has a line of its own, because its two names differ. `apart` has the keys of the items that already had a choice when the review
// opened. Each of these has a line of its own.
export function reviewGroups({ mappings }: Pick<MappingReview, "mappings">, apart: ReadonlySet<string> = new Set()): ReviewGroup[] {
  const groups: ReviewGroup[] = [];
  for (const { title, kinds, note, broken } of GROUPS) {
    const items = mappings.filter((mapping) => kinds.includes(mapping.idKind) && (quietState(mapping) === "broken") === (broken === true));
    if (items.length === 0) continue;
    const quiet = new Map<string, ReviewedMapping[]>();
    const quietKeys = new Set<string>();
    const foldKey = (mapping: ReviewedMapping) => `fold:${broken ? "broken:" : ""}${mapping.count !== undefined ? "set" : mapping.idKind}:${quietState(mapping)}`;
    for (const mapping of items) {
      if (apart.has(mapping.key) || mapping.renamed || quietState(mapping) === "choice" || quietState(mapping) === "unresolved") continue;
      const key = foldKey(mapping);
      const rows = quiet.get(key);
      if (rows) rows.push(mapping);
      else quiet.set(key, [mapping]);
      quietKeys.add(mapping.key);
    }
    const shares = (rows: readonly ReviewedMapping[]) =>
      rows[0].idKind === "endorsement" && quietState(rows[0]) === "create" ? true : rows.length > (NAMED_KINDS.has(rows[0].idKind) ? NAMED_LINES_MAX : 1);
    const lines: ReviewLine[] = [];
    const done = new Set<string>();
    for (const mapping of items) {
      const key = foldKey(mapping);
      const rows = quiet.get(key);
      if (!rows || !quietKeys.has(mapping.key) || !shares(rows)) lines.push({ kind: "row", key: mapping.key, mapping });
      else if (!done.has(key)) {
        done.add(key);
        lines.push(foldOf(key, rows));
      }
    }
    // A broken lookup with a pick keeps its place, and it is not broken now. The count of the state says the same.
    const count = broken ? items.filter(({ state }) => state === "broken").length : items.length;
    groups.push({ title, count, ...(note ? { note } : {}), lines });
  }
  return groups;
}

// A place that a count goes to. `fold` is the line that must open first.
export type ReviewStop = { key: string; fold?: string };

// The import creates each endorsement in the same way, so their line is one place and has no line for each.
const isOneStop = (line: ReviewFold) => line.idKind === "endorsement" && line.state === "create";

function placesOf(groups: readonly ReviewGroup[]): (ReviewStop & { states: ReadonlySet<MappingState> })[] {
  return groups.flatMap(({ lines }) =>
    lines.flatMap((line) => {
      if (line.kind === "row") return [{ key: line.key, states: new Set([line.mapping.state]) }];
      if (isOneStop(line)) return [{ key: line.key, states: new Set(line.rows.map(({ state }) => state)) }];
      return line.rows.map(({ key, state }) => ({ key, fold: line.key, states: new Set([state]) }));
    }),
  );
}

export function stopsOf(groups: readonly ReviewGroup[], state: MappingState): ReviewStop[] {
  return placesOf(groups)
    .filter(({ states }) => states.has(state))
    .map(({ key, fold }) => ({ key, ...(fold ? { fold } : {}) }));
}

// The next item of a state after the item `last`, which the person can have resolved since. After the last item, the first.
export function nextStop(groups: readonly ReviewGroup[], state: MappingState, last: string | undefined): ReviewStop | undefined {
  const stops = stopsOf(groups, state);
  const order = new Map(placesOf(groups).map(({ key }, index) => [key, index]));
  const from = last === undefined ? -1 : (order.get(last) ?? -1);
  return stops.find(({ key }) => (order.get(key) ?? 0) > from) ?? stops[0];
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && sameValue(left[key], right[key]));
}

// True when two mappings have the same content. Each choice reviews every mapping again and gives new objects, so a view
// uses this to draw only the lines that changed. The lists that no choice changes are the same objects.
export function sameMapping(a: ReviewedMapping, b: ReviewedMapping): boolean {
  return sameValue(a, b);
}
