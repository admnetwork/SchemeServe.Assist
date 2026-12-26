// combineRows(conditions, hasKeyColumn): the outcome of the conditions of one rule on the rows of multi-row questions.
// The rule engine reads the rows as docs/rule-engine.md says. Reading MULTI_ROW_READINGS in rules/readings.ts.
// The functions here are pure. A reason names tables and row numbers. It never holds a case value.
import type { Comparison } from "./operators";

// One cell that the engine reads, in its order. value is null when Assist does not know it.
// row is null for the deleted rows, whose answers the case read does not give.
export type RowCell = { row: number | null; value: string | null; outcome: Comparison };

// The cells that one condition reads. A row with no stored answer is not in the list.
export type ReadRows = { table: string; cells: readonly RowCell[] };

// True when the table has a key column, false when it has none, and undefined when Assist does not know.
export type HasKeyColumn = (table: string) => boolean | undefined;

type NotEvaluated = Extract<Comparison, { kind: "not evaluated" }>;

// More conditions than this have too many orders to try.
const MAX_ORDERED = 5;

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

const tablesOf = (conditions: readonly ReadRows[]): string[] => [...new Set(conditions.map(({ table }) => table))];

// The rows of a table that match each condition on it.
function commonRows(conditions: readonly ReadRows[], table: string, isOpenTrue: boolean): (number | null)[] {
  const [first = [], ...rest] = conditions
    .filter((item) => item.table === table)
    .map(({ cells }) => cells.filter((cell) => isMatch(cell, isOpenTrue)).map(({ row }) => row));
  return first.filter((row) => rest.every((rows) => rows.includes(row)));
}

// What the engine does, for conditions in one order. It keeps one list of keys for the rule. A condition on a table with
// a key column adds the key of each row that it reads. Then each condition gives its results to the keys by position, also
// when a key is of another row or another table. Null when a result has no key at its position: the engine then fails.
function engineFires(conditions: readonly ReadRows[], isKeyed: (table: string) => boolean, isOpenTrue: boolean): boolean | null {
  const keys: string[] = [];
  const kept = new Map<string, boolean>();
  for (const { table, cells } of conditions) {
    if (cells.length === 0) return false;
    if (isKeyed(table)) {
      for (const { row } of cells) {
        const key = `${row}|${table}`;
        if (!keys.includes(key)) keys.push(key);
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

const and = (names: readonly string[]): string => names.join(" and ");

export type CombinedRows = { outcome: Comparison; reason?: string };

// Works out each reading: the conditions on one table need one row, and what the engine does. The engine reads the conditions
// with no order, so each order counts when the order can change the result. When the readings differ, the result is not
// evaluated. isComplete is false when the rule has another condition on rows that Assist could not read.
export function combineRows(conditions: readonly ReadRows[], hasKeyColumn: HasKeyColumn, isComplete = true): CombinedRows {
  const tables = tablesOf(conditions);
  const unknown = tables.filter((table) => hasKeyColumn(table) === undefined);
  const mayHaveKey = tables.some((table) => hasKeyColumn(table) !== false);
  const rowsOf = ({ cells }: ReadRows) => cells.map(({ row }) => row).join();
  const isAligned = tables.length === 1 && conditions.every((item) => rowsOf(item) === rowsOf(conditions[0]!));
  // A condition with nothing to read, or with one value that does not match, is false in each order.
  const isFalse = conditions.some(({ cells }) => cells.length === 0 || (cells.length === 1 && cells[0]!.outcome.kind === "false"));
  if (isFalse) return { outcome: { kind: "false" } };

  const position = notEvaluated(
    `When a table has a key column, the rule engine compares the rows of the conditions by position. ${tables.length > 1 ? `The conditions are on ${and(tables)}` : `The conditions on ${tables[0]} do not all read the same rows`}, so the engine can compare the wrong rows. Assist does not choose an outcome.`,
  );
  const isOrdered = isAligned || !mayHaveKey;
  // A deleted row can be at any position, and its cell is last in the list here.
  const hasDeleted = conditions.some(({ cells }) => cells.some(({ row }) => row === null));
  if (!isOrdered && (hasDeleted || conditions.length > MAX_ORDERED)) return { outcome: position };
  const orders = isOrdered ? [[...conditions]] : ordersOf(conditions);
  // For the tables with a key column that Assist does not know, each choice.
  const keyChoices = unknown.reduce<string[][]>((choices, table) => choices.flatMap((choice) => [choice, [...choice, table]]), [[]]);
  const readings = (isOpenTrue: boolean): Set<boolean | null> =>
    new Set([
      tables.every((table) => commonRows(conditions, table, isOpenTrue).length > 0),
      ...keyChoices.flatMap((choice) => orders.map((order) => engineFires(order, (table) => hasKeyColumn(table) ?? choice.includes(table), isOpenTrue))),
    ]);
  const [low, high] = [readings(false), readings(true)];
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
    if (!isComplete && mayHaveKey) return { outcome: position };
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
  const unread = shared.filter((table) => unknown.includes(table));
  if (isAligned && unread.length > 0) {
    return {
      outcome: notEvaluated(
        `Different rows of ${and(unread)} match the conditions, and no row matches all of them. Assist did not read if ${and(unread)} has a key column in the Published question set. With a key column, the rule needs one row that matches all the conditions. With no key column, different rows are enough.`,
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
