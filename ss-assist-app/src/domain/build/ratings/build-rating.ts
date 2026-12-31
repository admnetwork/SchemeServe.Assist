import type { RatingBody, RatingItemBody, RatingRowBody, RatingTableBody } from "../../change/rating-names";
import { checkItems } from "./check-items";
import type { Cell, Cover, Match, RatingItem, RatingSpec } from "./items";
import type { PreparedGroup, PreparedSet } from "./prepare-set";
import { RATING_SETTINGS, type RatingSettings } from "./settings";
import { PLAIN_NUMBER } from "./source-numbers";

// The First Premium rating of a built scheme, slice 12 Part B Task 17. Spec: "The steps", step 6. The facts of the engine
// that this file relies on are in engine-facts.ts.
//
// The order of the tables is fixed: reset, cover and rate, loadings, minimum, fee, IPT, commission. Each row that matches
// runs, and a table with no match changes nothing. So the reset comes first, and no two rows of a table that match the
// same case give different numbers (check-items.ts).

// The end of an open band. A range needs two ends, because a missing end is stored as 0.
export const OPEN_END = 9_999_999_999;
export const FIRST_PREMIUM = "First Premium";

export type BuildRatingOptions = {
  // The IPT rate that the person gave, as a percentage. Undefined: the rating does not set IPT.
  iptRate?: string;
  settings?: RatingSettings;
};

// The source of one row: the item and the index of its cell. A row with no item comes from code, such as the reset.
export type BuiltRow = { table: number; row: number; item?: string; cell?: number };
// tables: the label of each table, in order. schemeId is 0: the bundle gives the source id of the scheme.
export type BuiltRating = { body: RatingBody; tables: string[]; rows: BuiltRow[] };
export type BuildRatingResult = { ok: true; built: BuiltRating } | { ok: false; reasons: string[] };

// A rate for each 1,000 as a percentage: the point moves one place to the left. It is text work, so it loses no decimal.
export function per1000ToPercent(rate: string): string {
  const [whole, decimals = ""] = rate.split(".");
  const digits = whole.padStart(2, "0");
  const moved = `${digits.slice(0, -1)}.${digits.slice(-1)}${decimals}`;
  return moved.replace(/^0+(?=[0-9])/, "").replace(/\.?0+$/, "") || "0";
}

type Action = { name: string; parameter: string | null; value: string };
type Row = { when: Omit<RatingItemBody, "columnIndex">[]; actions: Action[]; item?: string; cell?: number };
type Table = { label: string; rows: Row[] };

const set = (name: string, parameter: string, value: string): Action => ({ name, parameter, value });

const answer = (question: string, value: string): Row["when"][number] => ({ name: "Answer", parameter: question, value });

function condition(question: string, match: Exclude<Match, { kind: "answers" }>): Row["when"][number] {
  if (match.kind === "any") return answer(question, "NOT_USED");
  const from = Number(match.from ?? 0);
  const to = match.to === undefined ? OPEN_END : Number(match.to);
  return { ...answer(question, `${from}-${to}`), rangeMin: from, rangeMax: to };
}

// The conditions of each row of a cell: one row for each combination of its answers.
function rowsOf(item: RatingItem, cell: Cell): Row["when"][] {
  return cell.when.reduce<Row["when"][]>((rows, match, index) => {
    const { question } = item.factors[index];
    const conditions = match.kind === "answers" ? match.answers.map((text) => answer(question, text)) : [condition(question, match)];
    return rows.flatMap((row) => conditions.map((one) => [...row, one]));
  }, [[]]);
}

function cellTable(item: RatingItem, actions: (cell: Extract<Cell, { state: "built" }>) => Action[]): Table {
  const rows = item.cells.flatMap((cell, index) => (cell.state === "built" ? rowsOf(item, cell).map((when) => ({ when, actions: actions(cell), item: item.id, cell: index })) : []));
  return { label: item.label, rows };
}

const sumTable = (cover: Cover, group: PreparedGroup): Table => ({
  label: `Sum insured of ${cover.name}`,
  rows: [{ when: cover.selectedBy ? [answer(cover.selectedBy.question, cover.selectedBy.answer)] : [], actions: [set("SetCover", group.charge, `[${cover.sumInsured}_Cover]`)] }],
});

function tablesOf(spec: RatingSpec, prepared: PreparedSet, iptRate: string | undefined): Table[] {
  const { groups, loads } = prepared;
  const of = (basis: RatingItem["basis"]) => spec.items.filter((item) => item.basis === basis);
  const reset: Table = {
    label: "Reset",
    rows: [{ when: [], actions: [...groups.flatMap(({ charge }) => [set("SetCover", charge, "0"), set("SetRate", charge, "0")]), ...loads.map(({ name }) => set("SetRate", name, "0"))] }],
  };
  const covers = spec.covers.flatMap((cover) => {
    const group = groups.find((found) => found.cover === cover.name);
    if (group === undefined) return [];
    const rates = spec.items.filter(({ basis, target }) => (basis === "per-1000" || basis === "percent") && target.kind === "cover" && target.cover === cover.name);
    return [sumTable(cover, group), ...rates.map((item) => cellTable(item, ({ value }) => [set("SetRate", group.charge, item.basis === "per-1000" ? per1000ToPercent(value) : value)]))];
  });
  const loadings = of("loading").map((item) =>
    cellTable(item, ({ value, discount }) => loads.filter((load) => load.item === item.id).map(({ name }) => set("SetRate", name, discount === true && Number(value) !== 0 ? `-${value}` : value))),
  );
  const groupIds = [prepared.mainId, ...groups.map(({ id }) => id)];
  return [
    reset,
    ...covers,
    ...loadings,
    ...of("minimum").map((item) => cellTable(item, ({ value }) => [{ name: "SetMinNet", parameter: null, value }])),
    ...of("fee").map((item) => cellTable(item, ({ value }) => [set("SetFee", "PolicyFee", value)])),
    ...(iptRate === undefined ? [] : [{ label: "IPT", rows: [{ when: [], actions: [set("SetRate", "IPT", iptRate)] }] }]),
    ...of("commission").map((item) => cellTable(item, ({ value }) => groupIds.map((id) => set("SetRate", `CommissionFromInsurer_${id}`, value)))),
    // A loading that changes no cover of the specification has rows with no action. SchemeServe cannot store such a row.
  ].flatMap(({ label, rows }) => {
    const kept = rows.filter(({ actions }) => actions.length > 0);
    return kept.length === 0 ? [] : [{ label, rows: kept }];
  });
}

function refusals(spec: RatingSpec, prepared: PreparedSet, iptRate: string | undefined, settings: RatingSettings): string[] {
  return [
    ...checkItems(spec, prepared.set).faults.map(({ item, message }) => `${item}: ${message}`),
    ...spec.items.filter(({ basis }) => basis === "fixed").map(({ label }) => `${label}: Assist cannot build a fixed premium yet.`),
    ...(settings.loadings === "add" && spec.items.some(({ basis }) => basis === "loading") ? ["SchemeServe multiplies the loadings, so Assist cannot build loadings that add."] : []),
    ...(settings.iptOnFee ? ["SchemeServe calculates IPT on the premium only, so Assist cannot build IPT on the policy fee."] : []),
    ...(iptRate !== undefined && !PLAIN_NUMBER.test(iptRate) ? [`The IPT rate ${iptRate} is not a plain number.`] : []),
  ];
}

// prepared must come from prepareSet with the same items and settings.
export function buildRating(spec: RatingSpec, prepared: PreparedSet, { iptRate, settings = RATING_SETTINGS }: BuildRatingOptions = {}): BuildRatingResult {
  const reasons = refusals(spec, prepared, iptRate, settings);
  if (reasons.length > 0) return { ok: false, reasons };
  const tables = tablesOf(spec, prepared, iptRate);
  const bodyRow = ({ when, actions }: Row): RatingRowBody => ({
    conditions: when.map((item, columnIndex) => ({ ...item, columnIndex })),
    actions: actions.map((item, index) => ({ ...item, columnIndex: when.length + index })),
  });
  const body: RatingBody = {
    schemeId: 0,
    insurerId: prepared.insurerId,
    riskGroupId: 0,
    recordType: FIRST_PREMIUM,
    tables: tables.map(({ rows }): RatingTableBody => ({ rows: rows.map(bodyRow) })),
  };
  const rows = tables.flatMap((table, t) => table.rows.map(({ item, cell }, r): BuiltRow => ({ table: t, row: r, ...(item === undefined ? {} : { item }), ...(cell === undefined ? {} : { cell }) })));
  return { ok: true, built: { body, tables: tables.map(({ label }) => label), rows } };
}
