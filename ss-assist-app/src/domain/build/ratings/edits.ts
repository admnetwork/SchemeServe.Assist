import type { Basis, Cell, CellState, Match, RatingItem, RatingSpec } from "./items";
import { hasRangeOf, PRICE_AMOUNTS, type AmountPart } from "./rate-base";
import { followRows } from "./rate-points";
import { withoutCovers } from "./slice-sums";
import { PLAIN_NUMBER } from "./source-numbers";

// The changes of a person to the rating items, slice 12 Part B Task 20. Spec: "The editor". The changes are a list apart from
// the items that Assist read. Each one holds the value of the specification, so the person can go back to it, and a new read
// cannot drop a change with no word.

// The cell as the specification gives it, also after a change of its band. The row of the cell can move in a new read.
export type CellRef = { label: string; when: Match[] };
export type SumOf = "each" | "total";
export type BandEnd = "from" | "to";
// itemLabel: the name of the item, for the text of a change whose item is gone.
export type RatingEdit = { itemLabel?: string } & (
  | { kind: "result"; item: string; cell: CellRef; was: CellState; to: CellState }
  // null: the band is open at that end.
  | { kind: "band"; item: string; cell: CellRef; factor: number; end: BandEnd; was: string | null; to: string | null }
  // was is null when the specification names no covers. The settings then give them.
  | { kind: "covers"; item: string; was: string[] | null; to: string[] }
  // The row of a fixed price that the rating uses (choice.ts). null: each case refers.
  | { kind: "choice"; item: string; was: string | null; to: string | null }
  // What the rate of a band is on (slices.ts). null: the specification does not say it.
  | { kind: "bands"; item: string; was: "full" | "slices" | null; to: "full" | "slices" }
  // What the limits of the slices are for (slice-sums.ts).
  | { kind: "sum-of"; item: string; was: "each" | null; to: SumOf }
  // Another question for the amount of a price (rate-base.ts). item: the name of the cover, or the id of the item for a count.
  // limitsStay: the limits of the rate, such as "up to £50,000", stay on the question before the change. By default they move with the amount.
  | { kind: "amount"; item: string; was: string; to: string; limitsStay?: true }
  | { kind: "count"; item: string; was: string; to: string }
  // The parts of a cover are alternatives, so the rating has only one of them (cover-parts.ts). item: the cover. to: the name of the part. null: each part.
  | { kind: "one-part"; item: string; was: null; to: string }
  // refers: each case with the cover of the item refers, so each other price of the cover goes too.
  | { kind: "leave-out"; item: string; refers?: true }
  // The person accepts what Assist does about an open question of the checks.
  // label: the row of the question, because two rows can have one reason.
  | { kind: "agree"; item: string; reason: string; label?: string }
);

// - applied: the change is in the items.
// - spec-changed: the change is in the items, and a new read gives another value than `was`, or other answers for the row. now is the value,
//   and whenNow is the answers when they are different.
// - gone: the items have no place for the change now, so it does nothing.
// row: the row of the item that a change of a cell is in now.
export type EditPlace = { key: string; edit: RatingEdit; row?: number } & ({ state: "applied" } | { state: "spec-changed"; now: CellState | string | string[] | null; whenNow?: Match[] } | { state: "gone" });
export type AppliedEdits = { spec: RatingSpec; places: EditPlace[] };

const LEFT_OUT = "You left it out.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The name of the place of a change. Two changes of one place replace each other.
export function placeOf(edit: RatingEdit): string {
  const cell = "cell" in edit ? [edit.cell.label, edit.cell.when] : [];
  return JSON.stringify([edit.kind, edit.item, ...cell, ...(edit.kind === "band" ? [edit.factor, edit.end] : []), ...(edit.kind === "agree" ? [edit.reason, edit.label ?? null] : [])]);
}

// One cell with the label is the cell. When two cells have it, the answers must be the same too.
function cellIndex(item: RatingItem, { label, when }: CellRef): number {
  const named = item.cells.flatMap((cell, index) => (cell.label === label ? [index] : []));
  return named.length === 1 ? named[0] : (named.find((index) => same(item.cells[index].when, when)) ?? -1);
}

export function stateOf({ label: _label, when: _when, source: _source, edited: _edited, noRate: _noRate, above: _above, toCome: _toCome, plus: _plus, ...state }: Cell): CellState {
  return state;
}

const endOf = (match: Match | undefined, end: BandEnd): string | null | undefined => (match?.kind === "range" ? (match[end] ?? null) : match?.kind === "any" ? null : undefined);

// The answers of the row now, when a new read gives it other ones. The end of a band that the person changed does not count here.
function movedWhen(edit: Extract<RatingEdit, { cell: CellRef }>, now: Match[]): Match[] | undefined {
  const answers = (when: Match[]) => (edit.kind === "band" ? when.map((match, index) => (index === edit.factor ? endOf(match, edit.end === "from" ? "to" : "from") : match)) : when);
  return same(answers(edit.cell.when), answers(now)) ? undefined : now;
}

// The value that the items give now at the place of a change. Undefined: the items have no such place.
function valueAt(spec: RatingSpec, edit: RatingEdit): CellState | string | string[] | null | undefined {
  if (edit.kind === "amount") return spec.covers.find(({ name }) => name === edit.item)?.sumInsured;
  if (edit.kind === "one-part") return spec.covers.some(({ name, partOf }) => partOf === edit.item && name === edit.to) ? null : undefined;
  // A question about a cover has the name of the cover, and not the id of an item.
  if (edit.kind === "agree" && spec.covers.some(({ name }) => name === edit.item)) return null;
  const item = spec.items.find(({ id }) => id === edit.item);
  if (item === undefined) return undefined;
  if (edit.kind === "covers") return item.basis === "loading" ? (item.covers ?? null) : undefined;
  if (edit.kind === "count") return item.each;
  if (edit.kind === "choice") return item.choice === undefined || (edit.to !== null && !item.cells.some(({ label }) => label === edit.to)) ? undefined : item.choice.used;
  if (edit.kind === "bands") return item.bands?.used;
  if (edit.kind === "sum-of") return item.bands?.sum?.of;
  if (edit.kind === "leave-out" || edit.kind === "agree") return null;
  const cell = item.cells[cellIndex(item, edit.cell)];
  if (cell === undefined) return undefined;
  return edit.kind === "result" ? stateOf(cell) : item.factors[edit.factor]?.kind === "range" ? endOf(cell.when[edit.factor], edit.end) : undefined;
}

// A new read can change the band of a row. The row is then still the same one, so its place comes from the items and not from the key.
function isOnePlace(read: RatingSpec, a: RatingEdit, b: RatingEdit): boolean {
  if (placeOf(a) === placeOf(b)) return true;
  if (!("cell" in a) || !("cell" in b) || a.kind !== b.kind || a.item !== b.item) return false;
  if (a.kind === "band" && b.kind === "band" && (a.factor !== b.factor || a.end !== b.end)) return false;
  const item = read.items.find(({ id }) => id === a.item);
  const row = item === undefined ? -1 : cellIndex(item, a.cell);
  return item !== undefined && row !== -1 && row === cellIndex(item, b.cell);
}

// Puts the change in its place, or removes the change when it is what the specification says.
function place(read: RatingSpec, edits: readonly RatingEdit[], edit: RatingEdit, isSame: boolean): RatingEdit[] {
  const at = edits.findIndex((one) => isOnePlace(read, one, edit));
  const others = edits.filter((_, index) => index !== at);
  if (isSame) return others;
  return at === -1 ? [...edits, edit] : edits.map((one, index) => (index === at ? edit : one));
}

function nameOf(read: RatingSpec, item: string): { item: string; itemLabel?: string } {
  const label = read.items.find(({ id }) => id === item)?.label;
  return { item, ...(label === undefined ? {} : { itemLabel: label }) };
}

// read is what Assist read from the specification, and index is the row in it.
export function changeResult(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, index: number, to: CellState): RatingEdit[] {
  const cell = read.items.find(({ id }) => id === itemId)?.cells[index];
  if (cell === undefined) return [...edits];
  const was = stateOf(cell);
  return place(read, edits, { kind: "result", ...nameOf(read, itemId), cell: { label: cell.label, when: cell.when }, was, to }, same(ordered(was), ordered(to)));
}

// The change of one column goes, and the change of the other one stays. A referral is one change, because it has no number and no direction.
export function undoPart(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, index: number, part: "value" | "direction"): RatingEdit[] {
  const cell = read.items.find(({ id }) => id === itemId)?.cells[index];
  if (cell === undefined) return [...edits];
  const was = stateOf(cell);
  const wanted: RatingEdit = { kind: "result", item: itemId, cell: { label: cell.label, when: cell.when }, was, to: was };
  const own = edits.find((one) => isOnePlace(read, one, wanted));
  if (own?.kind !== "result" || own.to.state !== "built" || was.state !== "built") return place(read, edits, wanted, true);
  const [value, direction] = part === "value" ? [was, own.to] : [own.to, was];
  const { discount: _, ...state } = value;
  return changeResult(read, edits, itemId, index, direction.discount ? { ...state, discount: true } : state);
}

const sameEnd = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Number(a) === Number(b));
const sameCovers = (a: readonly string[] | null, b: readonly string[]) => a !== null && same([...a].sort(), [...b].sort());
const ordered = (state: CellState) => (state.state === "built" ? [Number(state.value), state.discount === true, state.alsoRefers === true] : state);

export function changeBand(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, index: number, factor: number, end: BandEnd, to: string | null): RatingEdit[] {
  const cell = read.items.find(({ id }) => id === itemId)?.cells[index];
  const was = endOf(cell?.when[factor], end);
  if (cell === undefined || was === undefined) return [...edits];
  return place(read, edits, { kind: "band", ...nameOf(read, itemId), cell: { label: cell.label, when: cell.when }, factor, end, was, to }, sameEnd(was, to));
}

// defaults: the covers of the settings, for an item with no covers in the specification.
export function changeCovers(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, to: string[], defaults?: readonly string[]): RatingEdit[] {
  const item = read.items.find(({ id }) => id === itemId);
  if (item === undefined) return [...edits];
  const was = item.covers ?? null;
  return place(read, edits, { kind: "covers", ...nameOf(read, itemId), was, to }, sameCovers(was ?? defaults ?? null, to));
}

export function changeChoice(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, to: string | null): RatingEdit[] {
  const choice = read.items.find(({ id }) => id === itemId)?.choice;
  return choice === undefined ? [...edits] : place(read, edits, { kind: "choice", ...nameOf(read, itemId), was: choice.used, to }, choice.used === to);
}

export function changeBands(read: RatingSpec, edits: readonly RatingEdit[], itemId: string, to: "full" | "slices"): RatingEdit[] {
  const bands = read.items.find(({ id }) => id === itemId)?.bands;
  return bands === undefined ? [...edits] : place(read, edits, { kind: "bands", ...nameOf(read, itemId), was: bands.used, to }, bands.used === to);
}

// The case with this cover refers. An item for one type of quote comes in place of the item of a new policy, so with no such item the rate of a
// new policy gives the price. Its cells refer then, and each rule is for that type of quote only (rules/refer-cells.ts).
export function referCover(read: RatingSpec, edits: readonly RatingEdit[], itemId: string): RatingEdit[] {
  const item = read.items.find(({ id }) => id === itemId);
  if (item === undefined) return [...edits];
  if (item.appliesTo === undefined) return place(read, edits, { kind: "leave-out", ...nameOf(read, itemId), refers: true }, false);
  const own = read.items.filter((other) => other === item || (other.appliesTo === item.appliesTo && item.target.kind === "cover" && other.target.kind === "cover" && other.target.cover === item.target.cover));
  return own.reduce<RatingEdit[]>((every, { id, cells }) => cells.reduce<RatingEdit[]>((all, _, index) => changeResult(read, all, id, index, { state: "refer" }), every), [...edits]);
}

// One answer can be for more than one item. Assist cannot use the total, so the cover refers.
export function changeSumOf(read: RatingSpec, edits: readonly RatingEdit[], itemIds: readonly string[], to: SumOf): RatingEdit[] {
  return itemIds.reduce<RatingEdit[]>((all, id) => {
    const { appliesTo, bands: { sum } = {} } = read.items.find((item) => item.id === id) ?? {};
    if (sum !== undefined && to === "total" && appliesTo !== undefined) return referCover(read, all, id);
    return sum === undefined ? all : place(read, all, { kind: "sum-of", ...nameOf(read, id), was: sum.of, to }, sum.of === to);
  }, [...edits]);
}

export function changeAmount(read: RatingSpec, edits: readonly RatingEdit[], { kind, item }: Pick<AmountPart, "kind" | "item">, to: string): RatingEdit[] {
  const was = kind === "amount" ? read.covers.find(({ name }) => name === item)?.sumInsured : read.items.find(({ id }) => id === item)?.each;
  if (was === undefined) return [...edits];
  if (kind === "count") return place(read, edits, { kind, ...nameOf(read, item), was, to }, was === to);
  const stays = edits.some((one) => one.kind === "amount" && one.item === item && one.limitsStay);
  return place(read, edits, { kind, item, was, to, ...(stays ? { limitsStay: true } : {}) }, was === to);
}

// Only the person can know if a limit is on the amount of the rate or on another question.
export const changeLimits = (edits: readonly RatingEdit[], cover: string, stay: boolean): RatingEdit[] =>
  edits.map((edit) => {
    if (edit.kind !== "amount" || edit.item !== cover) return edit;
    const { limitsStay: _, ...other } = edit;
    return stay ? { ...other, limitsStay: true } : other;
  });

// part: the name of the cover that code made for the part.
export const onlyPart = (read: RatingSpec, edits: readonly RatingEdit[], cover: string, part: string): RatingEdit[] =>
  read.covers.some(({ name, partOf }) => partOf === cover && name === part) ? place(read, edits, { kind: "one-part", item: cover, was: null, to: part }, false) : [...edits];

export const leaveOut = (read: RatingSpec, edits: readonly RatingEdit[], itemId: string): RatingEdit[] => (read.items.some(({ id }) => id === itemId) ? place(read, edits, { kind: "leave-out", ...nameOf(read, itemId) }, false) : [...edits]);
export function agree(edits: readonly RatingEdit[], itemId: string, reason: string, label?: string): RatingEdit[] {
  const edit: RatingEdit = { kind: "agree", item: itemId, reason, ...(label === undefined ? {} : { label }) };
  // The last answer about the amounts is the only one, because each one is for all the amounts.
  const others = itemId === PRICE_AMOUNTS ? edits.filter((one) => one.kind !== "agree" || one.item !== itemId) : edits;
  return [...undoEdit(others, placeOf(edit)), edit];
}
export const undoEdit = (edits: readonly RatingEdit[], key: string): RatingEdit[] => edits.filter((edit) => placeOf(edit) !== key);

// "Keep my change" after a new read: the change now holds the new value and the new answers of the specification.
export function keepEdit(read: RatingSpec, edits: readonly RatingEdit[], key: string): RatingEdit[] {
  return edits.map((edit): RatingEdit => {
    const now = placeOf(edit) === key ? valueAt(read, edit) : undefined;
    if (now === undefined || !("was" in edit)) return edit;
    const item = read.items.find(({ id }) => id === edit.item);
    const cell = "cell" in edit && item !== undefined ? { cell: { label: edit.cell.label, when: item.cells[cellIndex(item, edit.cell)].when } } : {};
    return { ...edit, ...cell, was: now } as RatingEdit;
  });
}

// The number that the person gave in place of a number of the source text. The checks do not look for it there.
const numberOf = (edit: RatingEdit): string[] => (edit.kind === "result" && edit.to.state === "built" ? [edit.to.value] : edit.kind === "band" && edit.to !== null ? [edit.to] : []);

function change(item: RatingItem, at: number, edit: Extract<RatingEdit, { cell: CellRef }>): void {
  const cell = item.cells[at];
  if (edit.kind === "result") {
    // With no value of the person, the note still says what the case above the last band gets.
    const gap = cell.above === undefined || cell.noRate === undefined || edit.to.state === "built" ? {} : { noRate: cell.noRate, above: cell.above };
    item.cells[at] = { label: cell.label, when: cell.when, ...(cell.source === undefined ? {} : { source: cell.source }), ...(cell.plus === undefined ? {} : { plus: cell.plus }), edited: true, ...gap, ...edit.to };
    return;
  }
  cell.edited = true;
  const match = cell.when[edit.factor];
  const { [edit.end]: _, ...other } = match.kind === "range" ? match : { kind: "range" as const, from: undefined, to: undefined };
  const band: Match = { ...other, kind: "range", ...(edit.to === null ? {} : { [edit.end]: edit.to }) };
  cell.when = cell.when.map((one, index) => (index === edit.factor ? (band.from === undefined && band.to === undefined ? { kind: "any" } : band) : one));
}

// The specification can come to the value of the person with a new read. Then there is no change, and nothing to ask.
function isNow(edit: RatingEdit, now: ReturnType<typeof valueAt>): boolean {
  if (edit.kind === "result") return now !== null && typeof now === "object" && !Array.isArray(now) && same(ordered(now), ordered(edit.to));
  if (edit.kind === "band") return (now === null || typeof now === "string") && sameEnd(now, edit.to);
  if (edit.kind === "choice" || edit.kind === "bands" || edit.kind === "sum-of" || edit.kind === "amount" || edit.kind === "count") return now === edit.to;
  return edit.kind === "covers" && Array.isArray(now) && sameCovers(now, edit.to);
}

// A copied rate (cover-parts.ts) follows the changes of the rate that it comes from. A cell that the person changed in the copy keeps its own
// value. The question of the copy then says what occurred, so an earlier "yes" does not answer it.
function followSources(spec: RatingSpec, left: ReadonlySet<string>): void {
  for (const item of spec.items) {
    const { copyOf } = item;
    const source = spec.items.find(({ id }) => id === copyOf?.item);
    if (copyOf === undefined || source === undefined) continue;
    const isOwn = item.cells.some(({ edited }) => edited) || item.bands?.byPerson === true;
    const isChanged = source.cells.some(({ edited }) => edited) || source.bands?.byPerson === true;
    if (isChanged && !left.has(source.id)) {
      item.cells = item.cells.map((cell, index) => { const now = source.cells[index]; return cell.edited || !now?.edited ? cell : structuredClone(now); });
      if (item.bands !== undefined && !item.bands.byPerson && source.bands?.byPerson) item.bands = { ...item.bands, used: source.bands.used, byPerson: true };
      if (source.given !== undefined) item.given = [...(item.given ?? []), ...source.given];
    }
    const words = left.has(source.id) ? `You left out the rate of ${copyOf.cover}. This rate stays as the specification gives it.`
      : isOwn ? `You gave this cover a number of its own, and that number does not change with the rate of ${copyOf.cover}.`
      : isChanged ? `You changed the rate of ${copyOf.cover}, and this rate changed with it.` : undefined;
    if (words !== undefined) item.asks = item.asks?.map((ask) => ({ ...ask, reason: `${ask.reason} ${words}` }));
  }
}

// The cover gets another amount. The bands and the limits of a rate on its own sum are on that amount too, unless the person says that the limits
// are on the question before the change. A slice is a part of the amount, so it always moves.
function changeBase(spec: RatingSpec, name: string, to: string, stay = false): void {
  const cover = spec.covers.find((one) => one.name === name);
  if (cover === undefined) return;
  const was = cover.sumInsured;
  cover.sumInsured = to;
  for (const item of spec.items) {
    if (item.target.kind !== "cover" || item.target.cover !== name) continue;
    const isLimited = was !== undefined && hasRangeOf(item, was);
    const canStay = isLimited && item.bands?.used !== "slices";
    if (canStay) cover.limits = { was, stay };
    // A limit on another question has one rate for the full amount.
    if (canStay && stay) delete item.bands;
    else if (isLimited) item.factors = item.factors.map((factor) => (factor.question === was ? { ...factor, question: to } : factor));
    if (item.copyOf !== undefined) item.asks = item.asks?.map((ask) => ({ ...ask, reason: `${ask.reason} You then changed the amount of this cover.` }));
  }
}

function keepOneParts(spec: RatingSpec, parts: ReadonlyMap<string, string>): void {
  const gone = new Set(spec.covers.flatMap(({ name, partOf }) => (partOf !== undefined && parts.has(partOf) && parts.get(partOf) !== name ? [name] : [])));
  if (gone.size === 0) return;
  spec.covers = spec.covers.filter(({ name }) => !gone.has(name));
  spec.items = spec.items.flatMap((item) => {
    if (item.target.kind === "cover" && gone.has(item.target.cover)) return [];
    const covers = item.covers?.filter((name) => !gone.has(name));
    return covers === undefined ? [item] : covers.length === 0 && item.covers!.length > 0 ? [] : [{ ...item, covers }];
  });
}

// The items with the changes in them. read stays the same.
export function applyEdits(read: RatingSpec, edits: readonly RatingEdit[]): AppliedEdits {
  const spec = structuredClone(read);
  const left = new Set<string>();
  const totals = new Set<string>();
  const referred = new Set<string>();
  const parts = new Map<string, string>();
  const places = edits.flatMap((edit): EditPlace[] => {
    const key = placeOf(edit);
    const now = valueAt(read, edit);
    const at = spec.items.findIndex(({ id }) => id === edit.item);
    const item = spec.items[at];
    if (edit.kind === "agree") return now === undefined ? [] : [{ key, edit, state: "applied" }];
    if (now !== undefined && (edit.kind === "amount" || edit.kind === "one-part")) {
      if (isNow(edit, now)) return [];
      if (edit.kind === "one-part") parts.set(edit.item, edit.to);
      else changeBase(spec, edit.item, edit.to, edit.limitsStay);
      return [same(now, edit.was) ? { key, edit, state: "applied" } : { key, edit, state: "spec-changed", now }];
    }
    if (now === undefined || item === undefined) return [{ key, edit, state: "gone" }];
    if (isNow(edit, now)) return [];
    let row: { row?: number } = {};
    let whenNow: Match[] | undefined;
    if (edit.kind === "leave-out") left.add(edit.item);
    if (edit.kind === "leave-out" && edit.refers) referred.add(edit.item);
    if (edit.kind === "count") item.each = edit.to;
    if (edit.kind === "covers") item.covers = [...edit.to];
    if (edit.kind === "choice" && item.choice !== undefined) item.choice = { fact: item.choice.fact, used: edit.to, byPerson: true };
    if (edit.kind === "bands" && item.bands !== undefined) item.bands = { ...item.bands, used: edit.to, byPerson: true };
    if (edit.kind === "sum-of" && edit.to === "total") totals.add(edit.item);
    if (edit.kind === "sum-of" && edit.to === "each" && item.bands?.sum !== undefined) item.bands = { ...item.bands, sum: { ...item.bands.sum, of: "each" } };
    if (edit.kind === "result" || edit.kind === "band") {
      // The rows of read and spec have the same order, so the row of the specification is the row of the change.
      const index = cellIndex(read.items[at], edit.cell);
      row = { row: index };
      whenNow = movedWhen(edit, read.items[at].cells[index].when);
      change(item, index, edit);
      const numbers = numberOf(edit);
      if (numbers.length > 0) item.given = [...(item.given ?? []), ...numbers];
    }
    return ["was" in edit && (whenNow !== undefined || !same(now, edit.was)) ? { key, edit, ...row, state: "spec-changed", now, ...(whenNow === undefined ? {} : { whenNow }) } : { key, edit, ...row, state: "applied" }];
  });
  spec.items.forEach(followRows);
  followSources(spec, left);
  keepOneParts(spec, parts);
  // A cover refers when the person chose it, when its limits are for the total, or when the person left out its only price.
  const isPrice = ({ appliesTo }: RatingItem) => appliesTo === undefined;
  const coverOf = ({ target }: RatingItem) => (target.kind === "cover" ? target.cover : undefined);
  const removed = spec.items.filter((item) => isPrice(item) && (left.has(item.id) || totals.has(item.id)));
  const names = new Set(removed.flatMap((item) => { const name = coverOf(item); return name === undefined || (!referred.has(item.id) && !totals.has(item.id) && spec.items.some((other) => !removed.includes(other) && isPrice(other) && coverOf(other) === name)) ? [] : [name]; }));
  if (left.size > 0) {
    // A price without the item names it.
    spec.notBuilt = [...(spec.notBuilt ?? []), ...spec.items.filter(({ id }) => left.has(id)).map(({ id, label }) => ({ label, reason: LEFT_OUT, item: id }))];
    // The cover of a percentage has no price then, so its case refers.
    const open = spec.items.flatMap(({ id, share, factors, cells }) => {
      const [match] = cells.find(({ state }) => state !== "not-built")?.when ?? [];
      return left.has(id) && share !== undefined ? [{ name: share.cover, chosenBy: match?.kind === "answers" ? match.answers.map((answer) => ({ question: factors[0]!.question, answer })) : [] }] : [];
    });
    if (open.length > 0) spec.noPrice = [...(spec.noPrice ?? []), ...open];
    spec.items = spec.items.filter(({ id }) => !left.has(id));
  }
  return { spec: withoutCovers(spec, names, totals), places };
}

export type ReadText<T> = { ok: true; to: T } | { ok: false; message: string };

const IS_PERCENT: readonly Basis[] = ["percent", "loading", "commission", "tax"];
const CAN_REFER: readonly Basis[] = ["per-1000", "percent", "fixed", "loading"];

// The number of a typed text, with no pound sign, percent sign, or comma of thousands.
const plain = (text: string) => {
  const number = text.replace(/^(?:£|GBP\s?)/i, "").replace(/\s?%$/, "").trim();
  return (THOUSANDS.test(number) ? number.replaceAll(",", "") : number).replace(/^\./, "0.");
};
// "0,850" is not a number with a comma of thousands. It can be 0.850 or 850, so Assist does not take it.
const THOUSANDS = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
const COMMA_TEXT = "Use a comma for thousands only, such as 1,250, and a point for a part of 1.";

// What a typed text means in a cell. now is the state of the cell, and it gives what the text does not say. After a referral of the
// person it says nothing, so read, which is the cell of the specification, gives it.
export function resultFromText(typed: string, basis: Basis, state: CellState, read?: CellState): ReadText<CellState> {
  const now = state.state === "refer" && read !== undefined ? read : state;
  // A word processor makes a long line from a minus.
  const text = typed.trim().replace(/^[\u2212\u2013]/, "-");
  const canRefer = CAN_REFER.includes(basis);
  if (canRefer && /^refer$/i.test(text)) return { ok: true, to: { state: "refer" } };
  const isLoading = basis === "loading";
  const sign = isLoading ? /^[+-]/.exec(text)?.[0] : undefined;
  const amount = sign === undefined ? text : text.slice(1).trim();
  const isPercent = IS_PERCENT.includes(basis);
  if (isPercent && /^(?:£|GBP)/i.test(amount)) return { ok: false, message: "This cell has a percentage, not an amount in pounds." };
  if (!isPercent && /%$/.test(amount)) return { ok: false, message: `This cell has ${basis === "per-1000" ? "a rate for each £1,000" : "an amount in pounds"}, not a percentage.` };
  const value = plain(amount);
  if (!PLAIN_NUMBER.test(value)) return { ok: false, message: value.includes(",") ? COMMA_TEXT : canRefer ? "Enter a number, or Refer." : "Enter a number." };
  const isDiscount = isLoading && (sign === undefined ? now.state === "built" && now.discount === true : sign === "-");
  if (isDiscount && Number(value) > 100) return { ok: false, message: "A discount cannot be more than 100%." };
  // A price in place of Refer does not refer. A cell with a number and a referral still does, with another number.
  const alsoRefers = now.state === "built" && now.alsoRefers === true;
  return { ok: true, to: { state: "built", value, ...(isDiscount ? { discount: true as const } : {}), ...(alsoRefers ? { alsoRefers: true as const } : {}) } };
}

export function bandFromText(typed: string): ReadText<string | null> {
  const value = plain(typed.trim());
  if (value === "") return { ok: true, to: null };
  return PLAIN_NUMBER.test(value) ? { ok: true, to: value } : { ok: false, message: value.includes(",") ? COMMA_TEXT : "Enter a number, or leave the cell empty for a band with no end." };
}
