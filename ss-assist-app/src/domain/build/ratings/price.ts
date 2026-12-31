import type { QuestionSet } from "../../question-set/types";
import type { RatingBody, RatingItemBody, RatingRowBody } from "../../change/rating-names";
import type { PriceCase } from "./case";
import { fixed, partOf, percentOf, roundTo, show } from "./fixed-point";

// The price of a case from a built rating, calculated as the SchemeServe engine does (slice 12 Part B Task 18). It is
// "calculated by Assist", not a SchemeServe price. engine-facts.ts lists each fact of the engine that this file relies on,
// and the names such as F1 below are the ids of that list.
//
// It knows only what build-rating.ts writes. It refuses each other action, condition, and value, and gives no price. It
// takes the charges and the loadings from the question set, and nothing from the rating items. expected-price.ts
// calculates the same price from the items. The two files share no calculation.

export type RatingPrice = {
  // For each property, the premium of each risk group after the loadings of the property.
  properties: Record<string, string>[];
  // The net premium of each risk group.
  groups: Record<string, string>;
  // The amount that the policy minimum adds.
  minimumLoad: string;
  net: string;
  ipt: string;
  fee: string;
  total: string;
  insurerCommission: string;
};
export type PriceResult = { ok: true; price: RatingPrice } | { ok: false; reason: string };
// The values that a new case takes from its scheme before the rating runs (F16).
// old: the values of the quote before, on a second quote of a case (F26).
export type SchemeRates = { fee?: string; iptRate?: string; old?: OldQuote };
// Each charge has the cover and the rate, and each loading has a rate or an amount. minimum is the amount of the policy minimum.
export type OldQuote = { cover: string; rate: string; loading: { rate: string } | { amount: string }; minimum: string };

class Refusal extends Error {}
const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

// A rate of undefined means that the result is a fixed amount.
type Cell = { value: bigint; rate: bigint | undefined; result: bigint };
type Line = { name: string; group: string; load: boolean; cells: Cell[] };
// A premium of the policy: a fixed amount (F31), or a rate on a sum insured of the policy (F33).
type Row = { name: string; group: string; cell: Cell };
type GroupLoad = { name: string; cell: Cell };
type Group = { id: number; name: string; loads: GroupLoad[]; commission: bigint };

const cellOf = (): Cell => ({ value: 0n, rate: 0n, result: 0n });
// F6: value x rate / 100.
const calculate = (cell: Cell) => {
  if (cell.rate !== undefined) cell.result = percentOf(cell.value, cell.rate);
};
const sum = (values: readonly bigint[]) => values.reduce((total, value) => total + value, 0n);
// The two formulas of the builder that give an amount (F20): a part of the charge of the same property, also with its loadings, and IPT on
// the premium and the policy fee.
const LOADING_AMOUNT = /^(0-)?(\[[^[\]]+_Result\]|\(\[[^[\]]+_Result\](?:\+\[[^[\]]+_Result\])*\))\*([0-9]+)\/([0-9]+)$/;
// The premium of a sum with a rate for each slice (F35).
const SLICE_AMOUNT = /^\(\[([^[\]]+)_Cover\]\*([0-9]+)(?:([+-])([0-9]+))?\)\/([0-9]+)$/;
const IPT_AMOUNT = /^RoundUp\(\(\[TotalPremiumNet_Result\]\+\[PolicyFee_Result\]\)\*([0-9]+)\/([0-9]+), 2\)$/;
const MINIMUM_LOADS = ["AutoLoad_Total", "AutoLoad_Total_Main", "Z-AutoLoad_Total_Main"];

class Calculator {
  private readonly lines: Line[];
  private readonly rows: Row[];
  private readonly groups: Group[];
  private readonly ipt: Cell;
  private readonly fee: Cell;
  private readonly tables: string[];
  private net = 0n;

  constructor(set: QuestionSet, private readonly priced: PriceCase, scheme: SchemeRates) {
    const count = priced.properties.length;
    const tables = set.questionPages.flatMap(({ questions }) => questions).filter(({ controlType }) => controlType === "MultiPage");
    this.tables = tables.map(({ formName }) => String(formName));
    this.lines = tables.flatMap((table) =>
      [...table.charges.map((item) => ({ item, load: false })), ...table.modifiers.map((item) => ({ item, load: true }))].map(({ item, load }): Line => {
        if (load && (item as { discountOrLoad?: string | null }).discountOrLoad !== "Load") refuse(`Assist cannot calculate ${String(item.formName)}, because it is not a loading.`);
        return { name: `${String(table.formName)}_${String(item.formName)}`, group: String(item.riskGroup), load, cells: Array.from({ length: count }, cellOf) };
      }),
    );
    this.rows = set.questionPages
      .flatMap(({ questions }) => questions)
      .flatMap(({ controlType, group, riskGroup, formName }) => (controlType === "Money" && group === "Calculation" && riskGroup ? [{ name: String(formName), group: riskGroup, cell: cellOf() }] : []));
    this.groups = set.riskGroups.map(({ id, name, modifiers }) => ({
      id: id ?? 0,
      name: String(name),
      loads: modifiers.map((modifier) => (modifier.type === "Load" ? { name: String(modifier.formName), cell: cellOf() } : refuse(`Assist cannot calculate ${String(modifier.formName)}, because it is not a loading.`))),
      commission: 0n,
    }));
    this.ipt = { ...cellOf(), rate: this.number(scheme.iptRate ?? "0") };
    this.fee = { value: 0n, rate: undefined, result: this.number(scheme.fee ?? "0") };
    if (scheme.old) this.startFrom(scheme.old);
  }

  private startFrom({ cover, rate, loading, minimum }: OldQuote): void {
    const change = (cell: Cell) => ("amount" in loading ? this.setAmount(cell, this.number(loading.amount)) : void (cell.rate = this.number(loading.rate)));
    for (const { load, cells } of this.lines) for (const cell of cells) load ? change(cell) : calculate(Object.assign(cell, { value: this.number(cover), rate: this.number(rate) }));
    for (const { cell } of this.rows) this.setAmount(cell, this.number(cover));
    for (const { name, cell } of this.groups.flatMap(({ loads }) => loads)) MINIMUM_LOADS.includes(name) ? this.setAmount(cell, this.number(minimum)) : change(cell);
    this.updateTotals();
  }

  private number(text: string | null): bigint {
    return fixed(text ?? "") ?? refuse(`Assist cannot calculate the value ${String(text)}.`);
  }

  private isColumn(name: string): boolean {
    return this.tables.some((table) => name.startsWith(`${table}_`));
  }

  private answer(name: string, row: number): string {
    const answers = this.isColumn(name) ? this.priced.properties[row] : this.priced.answers;
    return Object.hasOwn(answers ?? {}, name) ? answers[name] : refuse(`The case has no answer for ${name}.`);
  }

  private matches(condition: RatingItemBody, row: number): boolean {
    if (condition.name === "Result") {
      // F21: the net premium after the table before this one.
      if (condition.parameter !== "TotalPremiumNet") return refuse(`Assist cannot calculate the condition Result of ${String(condition.parameter)}.`);
      return this.net >= this.bound(condition.rangeMin) && this.net <= this.bound(condition.rangeMax);
    }
    if (!["Answer", "TableRowCount"].includes(condition.name) || condition.parameter === null) return refuse(`Assist cannot calculate the condition ${condition.name}.`);
    // F36: SchemeServe keeps the number of rows of a table as an answer.
    const given = this.answer(condition.name === "Answer" ? condition.parameter : `${condition.parameter}_RowCount`, row).trim();
    const wanted = (condition.value ?? "").trim();
    // F1, F2.
    if (wanted.toUpperCase() === "NOT_USED" || wanted.toLowerCase() === (given === "" ? "null" : given).toLowerCase()) return true;
    const value = fixed(given);
    // F3, F4: a condition with no range has the range 0 to 0.
    return value !== undefined && value >= this.bound(condition.rangeMin) && value <= this.bound(condition.rangeMax);
  }

  private bound(range: number | undefined): bigint {
    return this.number(String(range ?? 0));
  }

  // F15: the totals update after the table. F5: the rows that match are found before one of them runs. A condition on a property column gives a row for each property.
  runTable(rows: readonly RatingRowBody[]): void {
    const onProperty = rows.some(({ conditions }) => conditions.some(({ parameter }) => parameter !== null && this.isColumn(parameter)));
    const places = onProperty ? this.priced.properties.map((_, index) => index) : [-1];
    for (const place of places) {
      const found = rows.filter(({ conditions }) => conditions.map((condition) => this.matches(condition, place)).every(Boolean));
      for (const { actions } of found) for (const action of actions) this.run(action, place);
    }
    this.updateTotals();
  }

  private run({ name, parameter, value }: RatingItemBody, place: number): void {
    const target = parameter ?? "";
    const line = this.lines.find((one) => one.name === target);
    if ((name === "SetCover" || name === "SetRate" || name === "SetFee") && line) {
      // F7: with no property condition, the action sets each property.
      line.cells.forEach((cell, index) => {
        if (place !== -1 && place !== index) return;
        if (name === "SetRate") cell.rate = this.number(value);
        // F19: an amount has no rate, so a later calculation does not change it.
        else if (name === "SetFee") this.setAmount(cell, line.load ? this.loadingAmount(value, index) : this.sliceAmount(value, index));
        else if (line.load) refuse(`Assist cannot calculate SetCover of ${target}.`);
        else cell.value = this.cover(value, index);
        calculate(cell);
      });
      return;
    }
    if (!["SetCover", "SetRate", "SetFee", "SetMinNet"].includes(name)) refuse(`Assist cannot calculate the action ${name}.`);
    if (place !== -1) refuse(`Assist cannot calculate ${name} of ${target || "the policy"} for one property.`);
    const load = this.groups.flatMap(({ loads }) => loads).find((one) => one.name === target);
    const own = this.rows.find((one) => one.name === target);
    if (name === "SetFee" && own) return this.setAmount(own.cell, this.sliceAmount(value, -1));
    if ((name === "SetCover" || name === "SetRate") && own) {
      if (name === "SetCover") own.cell.value = this.policyCover(value);
      else own.cell.rate = this.number(value);
      return calculate(own.cell);
    }
    if (name === "SetFee" && MINIMUM_LOADS.includes(target)) {
      if (load === undefined) return this.noMinimumLoad();
      return this.setAmount(load.cell, this.number(value));
    }
    const commission = this.groups.find(({ id }) => target === `CommissionFromInsurer_${id}`);
    if (name === "SetFee" && load) this.setAmount(load.cell, this.loadingAmount(value, 0));
    else if (name === "SetRate" && load) load.cell.rate = this.number(value);
    else if (name === "SetRate" && commission) commission.commission = this.number(value);
    else if (name === "SetRate" && target === "IPT") this.ipt.rate = this.number(value);
    else if (name === "SetFee" && target === "IPT") this.setAmount(this.ipt, this.iptAmount(value));
    else if (name === "SetFee" && target === "PolicyFee") this.fee.result = this.number(value);
    else if (name === "SetMinNet" && target === "") this.setMinimum(this.number(value));
    else refuse(`Assist cannot calculate ${name} of ${target}.`);
  }

  // The sum insured is a number or the one formula of the builder: the value of a money column of the same property.
  private cover(value: string | null, row: number): bigint {
    const name = /^\[([^[\]]+)_Cover\]$/.exec(value ?? "")?.[1];
    if (name === undefined || !this.isColumn(name)) return this.number(value);
    const given = this.answer(name, row);
    return given.trim() === "" ? 0n : this.number(given);
  }

  // The same formula for a premium of the policy: the value of a money question of the policy.
  private policyCover(value: string | null): bigint {
    const name = /^\[([^[\]]+)_Cover\]$/.exec(value ?? "")?.[1];
    if (name === undefined || this.isColumn(name)) return this.number(value);
    const given = this.answer(name, -1);
    return given.trim() === "" ? 0n : this.number(given);
  }

  private sliceAmount(value: string | null, row: number): bigint {
    const [, name, rate, sign, plus = "0", bottom] = SLICE_AMOUNT.exec(value ?? "") ?? [];
    if (name === undefined || rate === undefined || bottom === undefined) return this.number(value);
    const given = this.answer(name, row).trim();
    const more = this.number(plus);
    return partOf((given === "" ? 0n : this.number(given)) * BigInt(rate) + (sign === "-" ? -more : more), 1n, BigInt(bottom));
  }

  private setAmount(cell: Cell, amount: bigint): void {
    cell.rate = undefined;
    cell.result = amount;
  }

  private noMinimumLoad(): never {
    return refuse("The question set has no AutoLoad_Total_Main, so SchemeServe cannot set a minimum.");
  }

  private loadingAmount(value: string | null, row: number): bigint {
    const [, minus, names, top, bottom] = LOADING_AMOUNT.exec(value ?? "") ?? [];
    if (names === undefined) return this.number(value);
    const loads = this.groups.flatMap((group) => group.loads);
    const parts = [...names.matchAll(/\[([^[\]]+)_Result\]/g)].map(([, name]) => this.lines.find((line) => line.name === name)?.cells[row] ?? this.rows.find((one) => one.name === name)?.cell ?? loads.find((one) => one.name === name)?.cell);
    const amount = partOf(sum(parts.map((cell) => cell?.result ?? refuse(`Assist cannot calculate the value ${String(value)}.`))), BigInt(top), BigInt(bottom));
    return minus === undefined ? amount : -amount;
  }

  private iptAmount(value: string | null): bigint {
    const [, top, bottom] = IPT_AMOUNT.exec(value ?? "") ?? [];
    return top === undefined ? this.number(value) : roundTo(partOf(this.net + this.fee.result, BigInt(top), BigInt(bottom)), 2);
  }

  // F13: the loading goes to 0, the totals update, and then the loading becomes the amount that is missing.
  private setMinimum(minimum: bigint): void {
    const load = this.groups.flatMap(({ loads }) => loads).find((one) => MINIMUM_LOADS.includes(one.name));
    if (!load) return this.noMinimumLoad();
    this.setAmount(load.cell, 0n);
    this.updateTotals();
    if (this.net < minimum) load.cell.result = minimum - this.net;
    this.updateTotals();
  }

  // F8, F17: the loadings of a property run in order on the running total. Each one is rounded to 4 places.
  private propertyTotal(group: string, row: number): bigint {
    const lines = this.lines.filter((line) => line.group === group);
    let total = sum(lines.filter(({ load }) => !load).map(({ cells }) => cells[row].result));
    for (const { cells } of lines.filter(({ load }) => load)) {
      cells[row].value = total;
      calculate(cells[row]);
      total += roundTo(cells[row].result, 4);
    }
    return total;
  }

  private updateTotals(): void {
    this.net = roundTo(sum(this.groups.map((group) => this.groupNet(group))), 2); // F11
    if (this.ipt.rate !== undefined) this.ipt.result = roundTo(percentOf(this.net, this.ipt.rate), 2); // F12, F22
  }

  private groupNet({ name, loads }: Group): bigint {
    this.priced.properties.forEach((_, row) => this.propertyTotal(name, row));
    // F9, F31: each charge, each loading, and each fixed premium is rounded to 4 places, and their sum to 2.
    const premiums = [...this.lines.filter(({ group }) => group === name).flatMap(({ cells }) => cells), ...this.rows.filter(({ group }) => group === name).map(({ cell }) => cell)];
    let net = roundTo(sum(premiums.map(({ result }) => roundTo(result, 4))), 2);
    // F10: the loadings of the group run in order. Each one is rounded to 6 places, and the net to 2. An amount stays as it is.
    for (const { cell } of loads) {
      if (cell.rate !== undefined) cell.result = roundTo(percentOf(net, cell.rate), 6);
      net += cell.result;
    }
    return roundTo(net, 2);
  }

  price(): RatingPrice {
    this.updateTotals();
    const load = this.groups.flatMap(({ loads }) => loads).find(({ name }) => MINIMUM_LOADS.includes(name));
    const charged = [...new Set(this.lines.map(({ group }) => group))];
    return {
      properties: this.priced.properties.map((_, row) => Object.fromEntries(charged.map((group) => [group, show(this.propertyTotal(group, row), 4)]))),
      groups: Object.fromEntries(this.groups.map((group) => [group.name, show(this.groupNet(group), 2)])),
      minimumLoad: show(load?.cell.result ?? 0n, 2),
      net: show(this.net, 2),
      ipt: show(this.ipt.result, 2),
      fee: show(this.fee.result, 2),
      total: show(roundTo(this.net + this.ipt.result + this.fee.result, 2), 2),
      // F14: the commission does not change the premium.
      insurerCommission: show(sum(this.groups.map((group) => percentOf(this.groupNet(group), group.commission))), 2),
    };
  }
}

// The price of the full term. For an adjustment, SchemeServe then takes the difference for the days that remain (other-prices.ts).
const RECORD_TYPES: readonly string[] = ["First Premium", "Adjustment", "Renewal"];

export function priceRating(body: RatingBody, set: QuestionSet, priced: PriceCase, scheme: SchemeRates = {}): PriceResult {
  if (!RECORD_TYPES.includes(body.recordType) || body.riskGroupId !== 0) return { ok: false, reason: `Assist cannot calculate a ${body.recordType} rating${body.riskGroupId === 0 ? "" : " of one risk group"}.` };
  try {
    const calculator = new Calculator(set, priced, scheme);
    for (const { rows } of body.tables) calculator.runTable(rows);
    return { ok: true, price: calculator.price() };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  }
}
