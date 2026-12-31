import type { RatingBody, RatingItemBody, RatingRowBody, RatingTableBody } from "../../change/rating-names";
import { checkItems, type OpenDecision } from "./check-items";
import type { Cell, Cover, Match, RatingItem, RatingSpec } from "./items";
import { MINIMUM_LOAD, type PreparedGroup, type PreparedSet } from "./prepare-set";
import { itemsFor, RECORD_TYPE, type QuoteType } from "./quote-types";
import { RATING_SETTINGS, type RatingSettings } from "./settings";
import { ratedQuestions } from "./questions";
import { sliceFormula } from "./slices";
import { PLAIN_NUMBER } from "./source-numbers";

// The rating of a built scheme for one type of quote, slice 12 Part B Task 17. Spec: "The steps", step 6. The facts of the engine
// that this file relies on are in engine-facts.ts.
//
// The order of the tables is fixed: reset, cover and rate, loadings, minimum, fee, IPT, commission. Each row that matches
// runs, and a table with no match changes nothing. So the reset comes first, and no two rows of a table that match the
// same case give different numbers (check-items.ts).

// The end of an open band. A range needs two ends, because a missing end is stored as 0.
export const OPEN_END = 9_999_999_999;

export type BuildRatingOptions = {
  // The IPT rate that the person gave, as a percentage. Undefined: the rating does not set IPT.
  iptRate?: string;
  settings?: RatingSettings;
  // The rating to build. Undefined: the First Premium rating.
  type?: QuoteType;
};

// The source of one row: the item and the index of its cell. A row with no item comes from code, such as the reset.
export type BuiltRow = { table: number; row: number; item?: string; cell?: number };
// tables: the label of each table, in order. schemeId is 0: the bundle gives the source id of the scheme.
export type BuiltRating = { body: RatingBody; tables: string[]; rows: BuiltRow[] };
// decisions: what the specification leaves open. noRow: each number of an item that the rating does not have, with the reason.
export type BuildRatingResult = { ok: true; built: BuiltRating; decisions: OpenDecision[]; noRow: OpenDecision[] } | { ok: false; reasons: string[] };

// A rate for each 1,000 as a percentage: the point moves one place to the left. It is text work, so it loses no decimal.
export function per1000ToPercent(rate: string): string {
  const [whole, decimals = ""] = rate.split(".");
  const digits = whole.padStart(2, "0");
  const moved = `${digits.slice(0, -1)}.${digits.slice(-1)}${decimals}`;
  return moved.replace(/^0+(?=[0-9])/, "").replace(/\.?0+$/, "") || "0";
}

// An amount for each thing as a rate: value x rate / 100 gives number x amount (F34). It is text work, so it loses no decimal.
export function asRate(amount: string): string {
  const [whole, decimals = ""] = amount.split(".");
  const digits = decimals.padEnd(2, "0");
  return `${whole}${digits.slice(0, 2)}.${digits.slice(2)}`.replace(/^0+(?=[0-9])/, "").replace(/\.?0*$/, (end) => (end.startsWith(".") ? "" : end));
}

// A percentage as a fraction for a formula: "7.5" gives "75/1000". The engine reads a decimal number in a formula as a
// binary one, so 0.1 is not exact there. A whole number is exact.
export function asFraction(percent: string): string {
  const [whole, decimals = ""] = percent.split(".");
  return `${`${whole}${decimals}`.replace(/^0+(?=[0-9])/, "")}/100${"0".repeat(decimals.length)}`;
}

type Action = { name: string; parameter: string | null; value: string };
type Row = { when: Omit<RatingItemBody, "columnIndex">[]; actions: Action[]; item?: string; cell?: number };
type Table = { label: string; rows: Row[] };

const set = (name: string, parameter: string, value: string): Action => ({ name, parameter, value });

const answer = (question: string, value: string): Row["when"][number] => ({ name: "Answer", parameter: question, value });
// The number of rows of a table has a condition of its own (F36). tables: the tables by the name of their count.
const onRows = (when: Row["when"], tables: ReadonlyMap<string, string>): Row["when"] => when.map((one) => { const table = one.name === "Answer" ? tables.get(one.parameter ?? "") : undefined; return table === undefined ? one : { ...one, name: "TableRowCount", parameter: table }; });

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

function cellTable(item: RatingItem, actions: (cell: Extract<Cell, { state: "built" }>, index: number) => Action[], first: Row["when"] = []): Table {
  const rows = item.cells.flatMap((cell, index) => (cell.state === "built" ? rowsOf(item, cell).map((when) => ({ when: [...first, ...when], actions: actions(cell, index), item: item.id, cell: index })) : []));
  return { label: item.label, rows };
}

const chosen = ({ selectedBy }: Cover): Row["when"] => (selectedBy ? [answer(selectedBy.question, selectedBy.answer)] : []);
const testsChoice = ({ factors }: RatingItem, { selectedBy }: Cover) => factors.some(({ question }) => question === selectedBy?.question);
// The item with only the cells of a client who takes the cover, when the item itself has the question of that choice. The other cells keep
// their place, and they give no row.
function forChosen(item: RatingItem, cover: Cover): RatingItem {
  const { selectedBy } = cover;
  if (selectedBy === undefined || !testsChoice(item, cover)) return item;
  const wanted = selectedBy.answer.toLowerCase();
  const at = item.factors.findIndex(({ question }) => question === selectedBy.question);
  return {
    ...item,
    cells: item.cells.map((cell): Cell => {
      const match = cell.when[at];
      if (match?.kind === "answers" && !match.answers.some((one) => one.toLowerCase() === wanted)) return { label: cell.label, when: cell.when, state: "refer" };
      return { ...cell, when: cell.when.map((one, index) => (index === at ? { kind: "answers", answers: [selectedBy.answer] } : one)) };
    }),
  };
}
const sumTable = (cover: Cover, group: PreparedGroup): Table => ({
  label: `Sum insured of ${cover.name}`,
  rows: [{ when: chosen(cover), actions: [set("SetCover", group.charge, `[${cover.sumInsured}_Cover]`)] }],
});

// Only a policy with a premium has a minimum. SetMinNet also raises a premium of zero (F13), and a case that only refers has
// a premium of zero.
const HAS_PREMIUM: Row["when"][number] = { name: "Result", parameter: "TotalPremiumNet", value: `0.01-${OPEN_END}`, rangeMin: 0.01, rangeMax: OPEN_END };

function tablesOf(spec: RatingSpec, prepared: PreparedSet, iptRate: string | undefined, settings: RatingSettings, type: QuoteType): Table[] {
  const { groups, loads } = prepared;
  // An adjustment starts from the answers of the policy. A policy that had a renewal has its uplift in them. So the Adjustment rating does
  // not reset it: the difference of the premium would then give the uplift back.
  const resets = type === "adjustment" ? loads.filter((load) => spec.items.some(({ id }) => id === load.item)) : loads;
  // For an adjustment, Core calculates IPT again from the difference of the premium only when IPT has a rate. An amount stays the IPT of the
  // full term (Endorsement.SetDiffValuesForTotalAnswers of the engine). So the Adjustment rating always sets the rate.
  const isIptAmount = settings.iptOnFee && type !== "adjustment";
  const of = (basis: RatingItem["basis"]) => spec.items.filter((item) => item.basis === basis);
  const minimums = of("minimum").map((item) => cellTable(item, ({ value }) => [{ name: "SetMinNet", parameter: null, value }]));
  // The loading of the minimum starts at 0, because the minimum does not run for a premium of zero.
  const noMinimum = minimums.some(({ rows }) => rows.length > 0) ? [set("SetFee", MINIMUM_LOAD.formName, "0")] : [];
  const reset: Table = {
    label: "Reset",
    rows: [{ when: [], actions: [...groups.flatMap(({ charge, isFixed }) => (isFixed ? [set("SetFee", charge, "0")] : [set("SetCover", charge, "0"), set("SetRate", charge, "0")])), ...resets.map(({ name }) => set("SetRate", name, "0")), ...noMinimum] }],
  };
  const covers = spec.covers.flatMap((cover) => {
    const group = groups.find((found) => found.cover === cover.name);
    if (group === undefined) return [];
    // The rating tests the choice of the client here, because a fixed premium has no sum insured that can be 0.
    if (group.isFixed) return spec.items.filter(({ basis, target }) => basis === "fixed" && target.kind === "cover" && target.cover === cover.name).map((item) => cellTable(item, ({ value }) => (item.each === undefined ? [set("SetFee", group.charge, value)] : [set("SetCover", group.charge, `[${item.each}_Cover]`), set("SetRate", group.charge, asRate(value))]), chosen(cover)));
    const rates = spec.items.filter(({ basis, target }) => (basis === "per-1000" || basis === "percent") && target.kind === "cover" && target.cover === cover.name);
    return [sumTable(cover, group), ...rates.map((item) => cellTable(item.bands?.used === "slices" ? forChosen(item, cover) : item, ({ value }, index) => {
      // checkItems refuses slices with no formula.
      const formula = item.bands?.used === "slices" && cover.sumInsured !== undefined ? sliceFormula(item, index, cover.sumInsured) : undefined;
      return [formula !== undefined ? set("SetFee", group.charge, formula) : set("SetRate", group.charge, item.basis === "per-1000" ? per1000ToPercent(value) : value)];
      // A formula reads the sum of the client also when the client does not take the cover. A rate does not, because its value is then 0.
    }, item.bands?.used === "slices" && !testsChoice(item, cover) ? chosen(cover) : []))];
  });
  // A percentage of the premium of other covers can use the amounts of the other loadings, so its table comes after them.
  // The amounts of a section of loadings that add can also use the amounts of the section before it, so these tables have the order of prepare-set.ts.
  const isLate = (item: RatingItem) => loads.some((load) => load.item === item.id && load.isAmount && load.on !== undefined);
  const plain = of("loading").filter(({ share }) => share === undefined);
  const placeOf = (item: RatingItem) => loads.findIndex((load) => load.item === item.id);
  const ordered = [...plain.filter((item) => !isLate(item)), ...plain.filter(isLate).sort((a, b) => placeOf(a) - placeOf(b)), ...of("loading").filter(({ share }) => share !== undefined)];
  const loadings = ordered.map((item) =>
    cellTable(item, ({ value, discount }) =>
      loads.filter((load) => load.item === item.id).map(({ name, cover, isAmount, on = [] }) => {
        // With loadings that add, only the uplift is a rate. So it also works at the next adjustment.
        if (!isAmount) return set("SetRate", name, discount === true && Number(value) !== 0 ? `-${value}` : value);
        const charge = groups.find((group) => group.cover === cover)?.charge;
        const premium = [charge, ...on].map((one) => `[${one}_Result]`).join("+");
        return set("SetFee", name, `${discount === true ? "0-" : ""}${on.length === 0 ? premium : `(${premium})`}*${asFraction(value)}`);
      }),
    ),
  );
  const groupIds = [prepared.mainId, ...groups.map(({ id }) => id)];
  return [
    reset,
    ...covers,
    ...loadings,
    ...minimums.map(({ label, rows }) => ({ label, rows: rows.map((row) => ({ ...row, when: [HAS_PREMIUM, ...row.when] })) })),
    ...of("fee").map((item) => cellTable(item, ({ value }) => [set("SetFee", "PolicyFee", value)])),
    ...(iptRate === undefined ? [] : [{ label: "IPT", rows: [{ when: [], actions: [isIptAmount ? set("SetFee", "IPT", `RoundUp(([TotalPremiumNet_Result]+[PolicyFee_Result])*${asFraction(iptRate)}, 2)`) : set("SetRate", "IPT", iptRate)] }] }]),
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
    ...(settings.iptOnFee && iptRate === undefined ? ["Give the IPT rate. Without it, Assist cannot put IPT on the policy fee."] : []),
    ...(iptRate !== undefined && !PLAIN_NUMBER.test(iptRate) ? [`The IPT rate ${iptRate} is not a plain number.`] : []),
  ];
}

// Each built cell with no row. The IPT comes from the person, so the tax cell must agree with it.
function withoutRow(spec: RatingSpec, rows: readonly BuiltRow[], iptRate: string | undefined): OpenDecision[] {
  const reasonOf = (item: RatingItem, value: string): string | undefined => {
    if (item.basis !== "tax") return item.basis === "loading" ? "The loading changes no cover of the rating." : "The rating has no row for this number.";
    if (iptRate === undefined) return "The rating does not set IPT. Give the IPT rate.";
    return Number(iptRate) === Number(value) ? undefined : `The rating sets IPT of ${iptRate}%, and the specification gives ${value}%.`;
  };
  return spec.items.flatMap((item) =>
    item.cells.flatMap((cell, index) => {
      if (cell.state !== "built" || rows.some((row) => row.item === item.id && row.cell === index)) return [];
      const reason = reasonOf(item, cell.value);
      return reason === undefined ? [] : [{ item: item.id, label: cell.label, reason }];
    }),
  );
}

// prepared must come from prepareSet with the same items and settings.
export function buildRating(all: RatingSpec, prepared: PreparedSet, { iptRate, settings = RATING_SETTINGS, type = "new-business" }: BuildRatingOptions = {}): BuildRatingResult {
  const reasons = refusals(all, prepared, iptRate, settings);
  if (reasons.length > 0) return { ok: false, reasons };
  const spec = itemsFor(all, type);
  const tables = tablesOf(spec, prepared, iptRate, settings, type);
  const counts = new Map([...ratedQuestions(prepared.set).values()].flatMap(({ name, rowsOf: table }) => (table === undefined ? [] : [[name, table] as const])));
  const bodyRow = ({ when, actions }: Row): RatingRowBody => ({
    conditions: onRows(when, counts).map((item, columnIndex) => ({ ...item, columnIndex })),
    actions: actions.map((item, index) => ({ ...item, columnIndex: when.length + index })),
  });
  const body: RatingBody = {
    schemeId: 0,
    insurerId: prepared.insurerId,
    riskGroupId: 0,
    recordType: RECORD_TYPE[type],
    tables: tables.map(({ rows }): RatingTableBody => ({ rows: rows.map(bodyRow) })),
  };
  const rows = tables.flatMap((table, t) => table.rows.map(({ item, cell }, r): BuiltRow => ({ table: t, row: r, ...(item === undefined ? {} : { item }), ...(cell === undefined ? {} : { cell }) })));
  return { ok: true, built: { body, tables: tables.map(({ label }) => label), rows }, decisions: checkItems(spec, prepared.set).decisions, noRow: withoutRow(spec, rows, iptRate) };
}
