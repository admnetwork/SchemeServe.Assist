// combineRows(conditions, hasKeyColumn): the outcome of the conditions of one rule on the rows of multi-row questions.
// The rule engine reads the rows as docs/rule-engine.md says. Reading MULTI_ROW_READINGS in rules/readings.ts.
// The functions here are pure. A reason names tables and row numbers. It never holds a case value.
import type { Comparison } from "./operators";

// One cell that the engine reads, in its order. value is null when Assist does not know it.
export type RowCell = { row: number; value: string | null; outcome: Comparison };

// What one condition reads. A row with no stored answer is not in a list.
// - cells: the cells that Assist read.
// - variants: each list of cells that the engine can read. There is more than one only when the table has a deleted row,
//   because the case read does not say which answers a deleted row has. Null when there are too many lists to try.
// - outcome: the outcome of the condition alone.
export type ReadRows = { table: string; cells: readonly RowCell[]; variants: readonly (readonly RowCell[])[] | null; outcome: Comparison };

// A condition that marks rows and that Assist could not read. table is null when Assist does not know the table.
// isOneValue is true for a condition that gives one value, so it marks the first key only.
export type UnreadRows = { table: string | null; isOneValue: boolean };

// One condition with one of its lists of cells.
type OneRead = { table: string; cells: readonly RowCell[] };

// True when the table has a key column, false when it has none, and undefined when Assist does not know.
export type HasKeyColumn = (table: string) => boolean | undefined;

type NotEvaluated = Extract<Comparison, { kind: "not evaluated" }>;

// More conditions than this have too many orders to try.
const MAX_ORDERED = 5;
// The most cells to read for one rule when it has more than one order, list, or choice of keys to try. The test of a scheme
// runs in the browser, and this keeps 150 rules on a table of 100 rows below 1 s. One order of one list has no limit.
const MAX_CELLS = 20_000;

const notEvaluated = (reason: string): NotEvaluated => ({ kind: "not evaluated", reason });
const openCell = (cells: readonly RowCell[]): NotEvaluated | undefined =>
  cells.map(({ outcome }) => outcome).find((outcome): outcome is NotEvaluated => outcome.kind === "not evaluated");

// One condition is true when one or more rows match. With no cell to read, it is false.
export function anyRow(cells: readonly RowCell[]): Comparison {
  if (cells.some(({ outcome }) => outcome.kind === "true")) return { kind: "true" };
  return openCell(cells) ?? { kind: "false" };
}

// isOpenTrue says how to read a cell with no outcome. No reading is false for a match and true for no match, so the two
// values give the two ends of what can happen.
const isMatch = ({ outcome }: RowCell, isOpenTrue: boolean): boolean => outcome.kind === "true" || (outcome.kind === "not evaluated" && isOpenTrue);

const tablesOf = (conditions: readonly OneRead[]): string[] => [...new Set(conditions.map(({ table }) => table))];

// The rows of a table that match each condition on it.
function commonRows(conditions: readonly OneRead[], table: string, isOpenTrue: boolean): number[] {
  const [first = [], ...rest] = conditions
    .filter((item) => item.table === table)
    .map(({ cells }) => cells.filter((cell) => isMatch(cell, isOpenTrue)).map(({ row }) => row));
  const others = rest.map((rows) => new Set(rows));
  return first.filter((row) => others.every((rows) => rows.has(row)));
}

// What the engine does, for conditions in one order. It keeps one list of keys for the rule. A condition on a table with
// a key column adds the key of each row that it reads. Then each condition gives its results to the keys by position, also
// when a key is of another row or another table. Null when a result has no key at its position: the engine then fails.
function engineFires(conditions: readonly OneRead[], isKeyed: (table: string) => boolean, isOpenTrue: boolean): boolean | null {
  const keys: string[] = [];
  const known = new Set<string>();
  const kept = new Map<string, boolean>();
  for (const { table, cells } of conditions) {
    if (cells.length === 0) return false;
    if (isKeyed(table)) {
      for (const { row } of cells) {
        const key = `${row}|${table}`;
        if (known.has(key)) continue;
        known.add(key);
        keys.push(key);
      }
    }
    const results = cells.map((cell) => isMatch(cell, isOpenTrue));
    const hasKeys = keys.length > 0;
    if (hasKeys) {
      if (results.length > keys.length) return null;
      results.forEach((result, position) => kept.set(keys[position]!, result && (kept.get(keys[position]!) ?? true)));
    }
    // One value decides by itself. With more values and a key, a key that is still kept decides.
    if (!(hasKeys && results.length > 1 ? [...kept.values()] : results).some(Boolean)) return false;
  }
  return true;
}

function ordersOf<T>(items: readonly T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, index) => ordersOf(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]));
}

// Each choice of one item from each list.
function choicesOf<T>(lists: readonly (readonly T[])[]): T[][] {
  return lists.reduce<T[][]>((choices, list) => choices.flatMap((choice) => list.map((item) => [...choice, item])), [[]]);
}

// The different items, up to two of them. Two different readings already make a rule not evaluated.
function upToTwo<T>(items: Iterable<T>): Set<T> {
  const found = new Set<T>();
  for (const item of items) {
    found.add(item);
    if (found.size > 1) break;
  }
  return found;
}

const and = (names: readonly string[]): string => names.join(" and ");

export type CombinedRows = { outcome: Comparison; reason?: string };

// Works out each reading: the conditions on one table need one row, and what the engine does. The engine reads the conditions
// with no order, so each order counts when the order can change the result. Each list of cells that a deleted row makes possible
// counts too. When the readings differ, the result is not evaluated.
export function combineRows(conditions: readonly ReadRows[], hasKeyColumn: HasKeyColumn, unread: readonly UnreadRows[] = []): CombinedRows {
  // One condition alone reads its keys and its values from the same rows. A condition with one value beside it marks the first
  // key only, and a condition with no match takes that key out again.
  if (conditions.length === 1 && unread.every(({ isOneValue }) => isOneValue)) return { outcome: conditions[0]!.outcome };
  // A condition with nothing to read, or with one value that does not match, is false in each order.
  const isFalse = ({ variants }: ReadRows) => variants !== null && variants.every((cells) => cells.length === 0 || (cells.length === 1 && cells[0]!.outcome.kind === "false"));
  if (conditions.some(isFalse)) return { outcome: { kind: "false" } };

  const tables = tablesOf(conditions);
  const unknown = tables.filter((table) => hasKeyColumn(table) === undefined);
  const mayHaveKey = [...tables, ...unread.map(({ table }) => table)].some((table) => table === null || hasKeyColumn(table) !== false);
  const rowsOf = ({ cells }: OneRead) => cells.map(({ row }) => row).join();
  const isAligned = tables.length === 1 && conditions.every((item) => item.variants?.length === 1 && rowsOf(item) === rowsOf(conditions[0]!));
  const hasDeleted = conditions.some(({ variants }) => variants?.length !== 1);
  const cause =
    tables.length > 1
      ? `The conditions are on ${and(tables)}`
      : hasDeleted
        ? `${tables[0]} has a deleted row, and the case read does not give its answers`
        : `The conditions on ${tables[0]} do not all read the same rows`;
  const position = notEvaluated(
    `When a table has a key column, the rule engine compares the rows of the conditions by position. ${cause}, so the engine can compare the wrong rows. Assist does not choose an outcome.`,
  );
  const unreadCause = notEvaluated(
    `No row matches the conditions on ${and(tables)}. But the rule has another condition on rows that Assist could not read, and the rule engine compares the rows by position. So Assist does not know if the rule fires.`,
  );
  const isOrdered = isAligned || !mayHaveKey;
  if (!isOrdered && conditions.length > MAX_ORDERED) return { outcome: position };
  const lists: (readonly OneRead[])[] = [];
  for (const { table, variants } of conditions) {
    if (variants === null) return { outcome: position };
    lists.push(variants.map((cells) => ({ table, cells })));
  }
  const orderCount = isOrdered ? 1 : conditions.reduce((count, _, index) => count * (index + 1), 1);
  const cellCount = lists.reduce((count, list) => count + Math.max(...list.map(({ cells }) => cells.length)), 0);
  const listCount = lists.reduce((count, list) => count * list.length, 1);
  // For the tables with a key column that Assist does not know, each choice.
  const keyChoices = unknown.reduce<string[][]>((found, table) => found.flatMap((choice) => [choice, [...choice, table]]), [[]]);
  const tries = listCount * orderCount * keyChoices.length;
  if (tries > 1 && tries * cellCount > MAX_CELLS) {
    return { outcome: notEvaluated(`The conditions on ${and(tables)} give too many rows and orders to try. Assist stops here, so that the test does not block the page.`) };
  }
  function* readings(isOpenTrue: boolean): Generator<boolean | null> {
    for (const choice of choicesOf(lists)) {
      yield tables.every((table) => commonRows(choice, table, isOpenTrue).length > 0);
      for (const order of isOrdered ? [choice] : ordersOf(choice)) {
        for (const keyed of keyChoices) yield engineFires(order, (table) => hasKeyColumn(table) ?? keyed.includes(table), isOpenTrue);
      }
    }
  }
  const low = upToTwo(readings(false));
  // With no open cell, both ends are the same.
  const isOpen = lists.some((list) => list.some(({ cells }) => openCell(cells) !== undefined));
  const high = isOpen && low.size === 1 ? upToTwo(readings(true)) : low;
  const all = new Set([...low, ...high]);

  const shared = tables.filter((table) => conditions.filter((item) => item.table === table).length > 1);
  if (all.size === 1 && !all.has(null)) {
    if (all.has(true)) {
      const reasons = shared.map((table) => {
        const rows = commonRows(conditions, table, false);
        return `${rows.length === 1 ? "Row" : "Rows"} ${rows.join(", ")} of ${table} ${rows.length === 1 ? "matches" : "match"} all the conditions on ${table}.`;
      });
      return { outcome: { kind: "true" }, ...(reasons.length > 0 ? { reason: reasons.join(" ") } : {}) };
    }
    // A condition that Assist could not read can keep the key of a row that no condition here marks.
    if (unread.length > 0 && mayHaveKey) return { outcome: unreadCause };
    const apart = shared.filter((table) => commonRows(conditions, table, false).length === 0);
    const isEachTrue = conditions.every(({ cells }) => anyRow(cells).kind === "true");
    return {
      outcome: { kind: "false" },
      ...(isEachTrue && apart.length > 0 ? { reason: apart.map((table) => `Each condition on ${table} matches a row, but no row of ${table} matches all of them.`).join(" ") } : {}),
    };
  }

  // The two readings agree at each end, so only the cells with no outcome stop the condition.
  const open = conditions.map(({ cells }) => openCell(cells)).find((item) => item !== undefined);
  if (low.size === 1 && high.size === 1 && !all.has(null) && open) return { outcome: open };
  const unknownShared = shared.filter((table) => unknown.includes(table));
  if (isAligned && unknownShared.length > 0) {
    return {
      outcome: notEvaluated(
        `Different rows of ${and(unknownShared)} match the conditions, and no row matches all of them. Assist did not read if ${and(unknownShared)} has a key column in the Published question set. With a key column, the rule needs one row that matches all the conditions. With no key column, different rows are enough.`,
      ),
    };
  }
  if (mayHaveKey) return { outcome: position };
  return {
    outcome: notEvaluated(
      shared
        .filter((table) => commonRows(conditions, table, false).length === 0)
        .map((table) => `Different rows of ${table} match the conditions, and no row matches all of them. ${table} has no key column, so the rule engine accepts different rows.`)
        .concat("No test on dev has proved this, so Assist does not choose an outcome.")
        .join(" "),
    ),
  };
}
