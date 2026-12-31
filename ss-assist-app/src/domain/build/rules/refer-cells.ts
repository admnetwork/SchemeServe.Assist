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
// A cell is one row of a rate table. A cell of the specification with a number and a referral is one of them too. A number that the person
// gives in place of Refer is not.

// - state: see NoPriceView. source is the rule. Cells that share one rule have the same source.
// - isWider: the rule does not test the cover, because the table has no key column. It then refers a property without the cover too.
// - key: the switch of the cell (cellsWithoutRule in ratings/settings.ts).
export type ReferCellView = { key: string; item: string; itemLabel: string; cell: number; label: string; isWider?: true } & (
  | { state: "refers"; level: number; source: RuleSource }
  | { state: "refers-already"; references: string[] }
  | { state: "without" }
  | { state: "needs-level" }
  | { state: "no-rule"; reason: string }
);

// read: the items of the specification. spec: the same items with the changes of the person. noPrice: the decisions about the covers.
export type ReferCellsInput = { read: RatingSpec; spec: RatingSpec; set: QuestionSet; rules: SpecReferrals | undefined; noPrice: readonly NoPriceView[]; without: readonly string[]; level: number | undefined };

type Found = { item: RatingItem; index: number; cell: Cell };
const list = new Intl.ListFormat("en-GB");

function referReason(item: string, labels: readonly string[]): string {
  const end = ": the rating refers this case to an underwriter.";
  const start = `${item}, ${list.format(labels)}`;
  return `${start.length + end.length > MAX_REASON_CHARS ? `${start.slice(0, MAX_REASON_CHARS - end.length - 3)}...` : start}${end}`;
}

function refers({ item, index, cell }: Found, read: RatingSpec): boolean {
  if (cell.state === "refer") return true;
  const before = read.items.find(({ id }) => id === item.id)?.cells[index];
  return cell.state === "built" && cell.alsoRefers === true && before?.state === "built" && before.alsoRefers === true;
}

function conditionsOf(question: string, match: Match): RuleResultCondition[] {
  const one = (test: RuleResultCondition["test"], answers: string[]): RuleResultCondition => ({ question, measure: "answer", test, answers });
  if (match.kind === "any") return [];
  if (match.kind === "answers") return [one("is", match.answers)];
  return [...(match.from === undefined ? [] : [one("at-least", [match.from])]), ...(match.to === undefined ? [] : [one("at-most", [match.to])])];
}

type Checked = { result: CheckedResult; isWider: boolean } | { faults: RuleFault[] };

function ruleOf({ item, cell }: Found, labels: readonly string[], level: number | undefined, spec: RatingSpec, set: QuestionSet): Checked {
  const chosen = item.target.kind === "cover" ? spec.covers.find(({ name }) => item.target.kind === "cover" && name === item.target.cover)?.selectedBy : undefined;
  const cover = chosen === undefined ? [] : conditionsOf(chosen.question, { kind: "answers", answers: [chosen.answer] });
  const own = item.factors.flatMap(({ question }, index) => conditionsOf(question, cell.when[index]!));
  const check = (entry: RuleResultCondition[]) =>
    checkResult({ unitId: `refer:${item.id}:${cell.label}`, kind: "refer", anyOf: [entry], reason: referReason(item.label, labels), authorityLevel: isLevel(level) ? level : null, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  const full = check([...cover, ...own]);
  if (full.ok) return { result: full.result, isWider: false };
  // Without a key, two conditions can match two rows. The conditions of the cell alone still refer each case of the cell.
  const wider = cover.length > 0 && full.faults.every(({ kind }) => kind === "noKey") ? check(own) : full;
  return wider.ok ? { result: wider.result, isWider: true } : { faults: full.faults };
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
  // The decision about a cover is for each of its cells. With no rule for the cover, its cells still need theirs.
  const decided = new Set(noPrice.flatMap(({ cover, state }) => (state === "no-rule" ? [] : [cover])));
  return spec.items.flatMap((item) => {
    if (item.target.kind === "cover" && decided.has(item.target.cover)) return [];
    const found = item.cells.map((cell, index): Found => ({ item, index, cell })).filter((one) => refers(one, read));
    const steps = item.factors.map(({ question }) => { const asked = questions.get(question); return (asked && stepOf(asked)) ?? 1; });
    const recordType = item.appliesTo === undefined ? {} : { recordType: RECORD_TYPE[item.appliesTo] };

    const views = found.flatMap((one): { one: Found; view: ReferCellView }[] => {
      const { cell, index } = one;
      const key = JSON.stringify([item.id, cell.label, cell.when]);
      const base = { key, item: item.id, itemLabel: item.label, cell: index, label: cell.label };
      const own = ruleOf(one, [cell.label], level, spec, set);
      // No case has the cell, because the cover needs another answer of the same question.
      if ("faults" in own && own.faults.every(({ kind }) => kind === "never")) return [];
      const same = (sources: readonly RuleSource[] | undefined) => ("faults" in own || rules.withoutRules ? undefined : refersEachCase(sources ?? [], own.result));
      const view = ((): ReferCellView => {
        const already = same(rules.accepted);
        if (already !== undefined) return { ...base, state: "refers-already", references: already };
        if (without.includes(key)) return { ...base, state: "without" };
        if (rules.withoutRules) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules };
        if (same(rules.leftOut) !== undefined) return { ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut };
        if ("faults" in own) return { ...base, state: "no-rule", reason: own.faults.map(({ text }) => text).join(" ") };
        if (!isLevel(level)) return { ...base, state: "needs-level" };
        return { ...base, ...(own.isWider ? { isWider: true as const } : {}), state: "refers", level, source: { result: own.result, reference: null, ...recordType } };
      })();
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
}

export const cellReferrals = (views: readonly ReferCellView[]): RuleSource[] => [...new Set(views.flatMap((view) => (view.state === "refers" ? [view.source] : [])))];
