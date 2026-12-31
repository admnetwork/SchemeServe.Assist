import type { QuestionSet } from "../../question-set/types";
import { stepOf, ratedQuestions } from "../ratings/questions";
import type { Cell, Match, RatingItem, RatingSpec } from "../ratings/items";
import { RECORD_TYPE } from "../ratings/quote-types";
import { isLevel, NO_PRICE_RULE_TEXT, refersEachCase, type NoPriceView, type SpecReferrals } from "./no-price-rules";
import type { RuleSource } from "./record";
import { checkResult, MAX_REASON_CHARS, type CheckedResult, type RuleFault, type RuleResultCondition } from "./result";

// The referral of each cell of the rating that refers (slice 12 Part B Task 26c). SchemeServe gives such a case a premium of zero, or a price
// that leaves out the property, and it refers nothing. So Assist makes a rule by default, as for a cover with no price (Nic, 2026-12-31).
//
// A cell is one row of a rate table. A cell with a number and a referral is one of them too. A number that the person gives in place of Refer
// is not, so Assist makes no rule for it. But a rule of the specification can still refer its cases, and the price does not stop that rule.
// A rule of the specification can also refer some answers of a cell only. The cell then has one view for each state, and label names the answers.

// - state: see NoPriceView. source is the rule. Cells that share one rule have the same source.
// - isWider: the rule does not test the cover, because the table has no key column. It then refers a property without the cover too.
// - isPriced: the person gave a price in place of Refer. The state is then refers-already.
// - stillBy: the other tables whose rules refer each case of a cell that the person cleared.
// - key: the switch of the cell (cellsWithoutRule in ratings/settings.ts).
export type ReferCellView = { key: string; item: string; itemLabel: string; cell: number; label: string; isWider?: true; isPriced?: true } & (
  | { state: "refers"; level: number; source: RuleSource }
  | { state: "refers-already"; references: string[] }
  | { state: "without"; stillBy?: string[] }
  | { state: "needs-level" }
  | { state: "no-rule"; reason: string }
);

// read: the items of the specification. spec: the same items with the changes of the person. noPrice: the decisions about the covers.
export type ReferCellsInput = { read: RatingSpec; spec: RatingSpec; set: QuestionSet; rules: SpecReferrals | undefined; noPrice: readonly NoPriceView[]; without: readonly string[]; level: number | undefined };

// label: the name of the cell, with the answers when it is a part of the cell.
type Found = { item: RatingItem; index: number; cell: Cell; label: string; isPriced: boolean };
const list = new Intl.ListFormat("en-GB");

// noRate: the reason of a cell for an option that the rate table does not name.
function referReason(item: string, labels: readonly string[], noRate: string | undefined): string {
  // The text of a question can be long, and the reason must keep the name of the item.
  const end = `: ${noRate !== undefined && noRate.length <= MAX_REASON_CHARS - 60 ? noRate : "the rating refers this case to an underwriter."}`;
  const start = `${item}, ${list.format(labels)}`;
  return `${start.length + end.length > MAX_REASON_CHARS ? `${start.slice(0, MAX_REASON_CHARS - end.length - 3)}...` : start}${end}`;
}

const refers = (cell: Cell) => cell.state === "refer" || (cell.state === "built" && cell.alsoRefers === true);
const isPriced = (cell: Cell, before: Cell | undefined) => cell.state === "built" && cell.alsoRefers !== true && before?.state === "refer";

// table: the table whose rows the question counts (ratings/row-count.ts). The rule engine has a measure of its own for it.
function conditionsOf(question: string, match: Match, table?: string): RuleResultCondition[] {
  const one = (test: RuleResultCondition["test"], answers: string[]): RuleResultCondition => ({ ...(table === undefined ? { question, measure: "answer" } : { question: table, measure: "row-count" }), test, answers });
  if (match.kind === "any") return [];
  if (match.kind === "answers") return [one("is", match.answers)];
  return [...(match.from === undefined ? [] : [one("at-least", [match.from])]), ...(match.to === undefined ? [] : [one("at-most", [match.to])])];
}

type Checked = { result: CheckedResult; isWider: boolean } | { faults: RuleFault[] };

function ruleOf({ item, cell, label }: Found, labels: readonly string[], level: number | undefined, spec: RatingSpec, set: QuestionSet): Checked {
  const chosen = item.target.kind === "cover" ? spec.covers.find(({ name }) => item.target.kind === "cover" && name === item.target.cover)?.selectedBy : undefined;
  const cover = chosen === undefined ? [] : conditionsOf(chosen.question, { kind: "answers", answers: [chosen.answer] });
  const questions = ratedQuestions(set);
  const own = item.factors.flatMap(({ question }, index) => conditionsOf(question, cell.when[index]!, questions.get(question)?.rowsOf));
  const check = (entry: RuleResultCondition[]) =>
    checkResult({ unitId: `refer:${item.id}:${label}`, kind: "refer", anyOf: [entry], reason: referReason(item.label, labels, cell.noRate), authorityLevel: isLevel(level) ? level : null, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  const full = check([...cover, ...own]);
  if (full.ok) return { result: full.result, isWider: false };
  // Without a key, two conditions can match two rows. The conditions of the cell alone still refer each case of the cell.
  const wider = cover.length > 0 && full.faults.every(({ kind }) => kind === "noKey") ? check(own) : full;
  return wider.ok ? { result: wider.result, isWider: true } : { faults: full.faults };
}

// One cell for each answer of the lists.
const eachAnswer = (cell: Cell): Cell[] =>
  cell.when.reduce<Match[][]>((all, match) => all.flatMap((when) => (match.kind === "answers" ? match.answers.map((answer): Match[] => [...when, { kind: "answers", answers: [answer] }]) : [[...when, match]])), [[]]).map((when) => ({ ...cell, when }));

// Joins the cells that differ in the answers of one list only.
function joinAnswers(cells: readonly Cell[]): Cell[] {
  return cells.reduce<Cell[]>((all, cell) => {
    let next = cell;
    for (let index = all.length - 1; index >= 0; index -= 1) {
      const other = all[index]!;
      const [at, more] = other.when.flatMap((match, place) => (JSON.stringify(match) === JSON.stringify(next.when[place]) ? [] : [place]));
      const [first, second] = at === undefined || more !== undefined ? [] : [other.when[at], next.when[at]];
      if (first?.kind !== "answers" || second?.kind !== "answers") continue;
      const both: Match = { kind: "answers", answers: [...first.answers, ...second.answers] };
      next = { ...next, when: next.when.map((match, place) => (place === at ? both : match)) };
      all.splice(index, 1);
    }
    return [...all, next];
  }, []);
}

// The parts of a cell whose answers have different states, in the order of the states. One part when all the answers have the same one.
function partsOf(one: Found, stateOf: (part: Found) => "accepted" | "left-out" | "none" | "never"): Found[] {
  const answers = eachAnswer(one.cell).map((cell) => ({ cell, state: stateOf({ ...one, cell }) })).filter(({ state }) => state !== "never");
  if (new Set(answers.map(({ state }) => state)).size < 2) return [one];
  return (["accepted", "left-out", "none"] as const).flatMap((state) =>
    joinAnswers(answers.filter((answer) => answer.state === state).map(({ cell }) => cell)).map((cell): Found => {
      const own = cell.when.flatMap((match, index) => (match.kind === "answers" && JSON.stringify(match) !== JSON.stringify(one.cell.when[index]) ? [list.format(match.answers)] : []));
      return { ...one, cell, label: `${one.label} (${own.join("; ")})` };
    }),
  );
}

// Two cells with the same conditions, except for one band, when the two bands touch. The joined cell has the band of both.
function joined(a: Cell, b: Cell, steps: readonly number[]): Cell | undefined {
  const other = a.when.flatMap((match, index) => (JSON.stringify(match) === JSON.stringify(b.when[index]) ? [] : [index]));
  const [at] = other;
  if (at === undefined || other.length > 1) return undefined;
  const [first, second] = [a.when[at]!, b.when[at]!];
  if (first.kind !== "range" || second.kind !== "range") return undefined;
  const from = ({ from: low }: { from?: string }) => (low === undefined ? -Infinity : Number(low));
  const [low, high] = from(first) <= from(second) ? [first, second] : [second, first];
  const end = low.to === undefined ? Infinity : Number(low.to);
  if (from(high) - end > steps[at]! + 1e-9) return undefined;
  const to = low.to === undefined || (high.to !== undefined && Number(high.to) <= end) ? low.to : high.to;
  const band: Match = { kind: "range", ...(low.from === undefined ? {} : { from: low.from }), ...(to === undefined ? {} : { to }) };
  return { ...a, when: a.when.map((match, index) => (index === at ? band : match)) };
}

export function referCells({ read, spec, set, rules = {}, noPrice, without, level: given }: ReferCellsInput): ReferCellView[] {
  const levels = rules.levels ?? [];
  const level = given ?? (levels.length === 1 ? levels[0] : undefined);
  const questions = ratedQuestions(set);
  // The rule that each cleared cell would have.
  const cleared = new Map<ReferCellView, RuleSource>();
  // The decision about a cover is for each of its cells. With no rule for the cover, its cells still need theirs.
  const decided = new Set(noPrice.flatMap(({ cover, state }) => (state === "no-rule" ? [] : [cover])));
  const all = spec.items.flatMap((item) => {
    if (item.target.kind === "cover" && decided.has(item.target.cover)) return [];
    const before = read.items.find(({ id }) => id === item.id)?.cells;
    const found = item.cells.map((cell, index): Found => ({ item, index, cell, label: cell.label, isPriced: isPriced(cell, before?.[index]) })).filter((one) => refers(one.cell) || one.isPriced);
    const sameRule = (own: Checked, sources: readonly RuleSource[] | undefined) => ("faults" in own || rules.withoutRules ? undefined : refersEachCase(sources ?? [], own.result));
    const stateOf = (part: Found) => {
      const own = ruleOf(part, [part.label], level, spec, set);
      if ("faults" in own && own.faults.every(({ kind }) => kind === "never")) return "never";
      return sameRule(own, rules.accepted) !== undefined ? "accepted" : sameRule(own, rules.leftOut) !== undefined ? "left-out" : "none";
    };
    const steps = item.factors.map(({ question }) => { const asked = questions.get(question); return (asked && stepOf(asked)) ?? 1; });
    const recordType = item.appliesTo === undefined ? {} : { recordType: RECORD_TYPE[item.appliesTo] };

    // Most cells have no rule of the specification, or one for all of their answers. Only the others need a look at each answer.
    const isMixed = (one: Found) => {
      const own = ruleOf(one, [one.label], level, spec, set);
      if ("faults" in own || own.result.rules.length < 2) return false;
      const states = own.result.rules.map((tests) => [rules.accepted, rules.leftOut].findIndex((sources) => sameRule({ ...own, result: { ...own.result, rules: [tests] } }, sources) !== undefined));
      return new Set(states).size > 1;
    };

    const views = found.flatMap((one) => (isMixed(one) ? partsOf(one, stateOf) : [one])).flatMap((one): { one: Found; view: ReferCellView }[] => {
      const { cell, index, label } = one;
      const key = JSON.stringify([item.id, cell.label, cell.when]);
      const base = { key, item: item.id, itemLabel: item.label, cell: index, label };
      const own = ruleOf(one, [label], level, spec, set);
      // No case has the cell, because the cover needs another answer of the same question.
      if ("faults" in own && own.faults.every(({ kind }) => kind === "never")) return [];
      const already = sameRule(own, rules.accepted);
      if (one.isPriced) return already === undefined ? [] : [{ one, view: { ...base, isPriced: true, state: "refers-already", references: already } }];
      const view = ((): ReferCellView => {
        if (already !== undefined) return { ...base, state: "refers-already", references: already };
        if (without.includes(key)) return { ...base, state: "without" };
        if (rules.withoutRules) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules };
        if (sameRule(own, rules.leftOut) !== undefined) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut };
        if ("faults" in own) return { ...base, state: "no-rule", reason: own.faults.map(({ text }) => text).join(" ") };
        if (!isLevel(level)) return { ...base, state: "needs-level" };
        return { ...base, ...(own.isWider ? { isWider: true as const } : {}), state: "refers", level, source: { result: own.result, reference: null, ...recordType } };
      })();
      if (view.state === "without" && !("faults" in own)) cleared.set(view, { result: own.result, reference: null, ...recordType });
      return [{ one, view }];
    });

    // One rule for the bands that touch. SchemeServe compares one answer with one value, so two answers of a list need two rules.
    const groups: { cell: Cell; members: typeof views }[] = [];
    for (const member of views.filter(({ view }) => view.state === "refers")) {
      let next = { cell: member.one.cell, members: [member] };
      for (let index = groups.length - 1; index >= 0; index -= 1) {
        const both = joined(groups[index]!.cell, next.cell, steps);
        if (both !== undefined) next = { cell: both, members: [...groups.splice(index, 1)[0]!.members, ...next.members] };
      }
      groups.push(next);
    }
    for (const { cell, members } of groups.filter((group) => group.members.length > 1)) {
      const rule = ruleOf({ ...members[0]!.one, cell }, members.map(({ view }) => view.label), level, spec, set);
      if ("faults" in rule) continue;
      const source: RuleSource = { result: rule.result, reference: null, ...recordType };
      for (const { view } of members) if (view.state === "refers") view.source = source;
    }
    return views.map(({ view }) => view);
  });
  shareRules(all);
  for (const [view, own] of cleared) if (view.state === "without") Object.assign(view, stillBy(own, all));
  return all;
}

const covers = (wide: RuleSource, one: RuleSource) => refersEachCase([wide.recordType === one.recordType ? { ...wide, recordType: undefined } : wide], one.result) !== undefined;

// Each case can have the rule of another table, so the check looks at each part of the rule by itself.
function stillBy({ result, ...own }: RuleSource, views: readonly ReferCellView[]): { stillBy?: string[] } {
  const found = result.rules.map((tests) => views.flatMap((view) => (view.state === "refers" && covers(view.source, { ...own, result: { ...result, rules: [tests] } }) ? [view.itemLabel] : [])));
  return found.length > 0 && found.every((labels) => labels.length > 0) ? { stillBy: [...new Set(found.flat())] } : {};
}

// Two tables can refer the same cases, such as an option that no table names. One rule then refers them. A wider rule stays for a narrower one.
function shareRules(views: readonly ReferCellView[]): void {
  const sources = cellReferrals(views);
  const kept = sources.filter((one, at) => !sources.some((other, index) => index !== at && covers(other, one) && (index < at || !covers(one, other))));
  for (const view of views) if (view.state === "refers") view.source = kept.find((one) => one === view.source) ?? kept.find((one) => covers(one, view.source)) ?? view.source;
}

export const cellReferrals = (views: readonly ReferCellView[]): RuleSource[] => [...new Set(views.flatMap((view) => (view.state === "refers" ? [view.source] : [])))];
