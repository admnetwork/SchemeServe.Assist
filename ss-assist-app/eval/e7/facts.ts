import { parseRules } from "../../src/domain/rules/parse";
import { pairRules, switchedOnRulesOf } from "../../src/domain/rules/compare";
import { ENDORSEMENTS, INSURERS, RULES } from "./scheme";

// The right facts of the made-up scheme, for the reader of a reply (slice 13 Task 18). Code counts them from the scheme.

const { rules } = parseRules(RULES);
type MadeRule = (typeof rules)[number];
const number = (count: number): string => count.toLocaleString("en-GB");
const onOff = (list: readonly MadeRule[]): string => {
  const on = list.filter(({ enabled }) => enabled).length;
  return `${number(list.length)} rules: ${number(on)} on and ${number(list.length - on)} off`;
};
const refers = ({ actions }: MadeRule): boolean => actions.some(({ actionTypeName }) => actionTypeName === "Refer");
const byInsurer = (list: readonly MadeRule[]): string =>
  [{ insurerId: 0, name: "Any insurer" }, ...INSURERS].map(({ insurerId, name }) => {
    const own = list.filter((rule) => rule.insurerId === insurerId);
    return `${name}: ${own.length === 0 ? "no rule of its own" : onOff(own)}`;
  }).join(". ");

// The rules engine runs a rule for any insurer for each named insurer too.
function alsoRun(list: readonly MadeRule[]): string {
  const any = list.filter(({ insurerId, enabled }) => insurerId === 0 && enabled);
  return `The ${number(any.length)} rules for Any insurer that are on also run for each named insurer. ${number(any.filter(refers).length)} of them refer.`;
}

function codesOf(list: readonly MadeRule[]): string {
  const codes = [...new Set(list.flatMap(({ actions }) => actions.flatMap(({ parameters }) => parameters.flatMap(({ name, value }) => (name === "EndorsementValue" && value !== null ? [value] : [])))))].sort();
  return `The rules include ${number(codes.length)} different endorsements, from ${codes[0]} to ${codes.at(-1)}.`;
}

// The rules that test one roof, or all the rules.
export function ruleFacts(roof?: string): string {
  const list = roof === undefined ? rules : rules.filter(({ conditions }) => conditions.some(({ testValue }) => testValue === roof));
  return `${onOff(list)}. Refer: ${onOff(list.filter(refers))}. Include an endorsement: ${onOff(list.filter((rule) => !refers(rule)))}. ${byInsurer(list)}. ${alsoRun(list)} ${codesOf(list)} Each rule tests RoofType${roof === undefined ? "" : ` for ${roof}`}, at Quotation.`;
}

export function insurerFacts(name: string): string {
  const { insurerId } = INSURERS.find((insurer) => insurer.name === name)!;
  return `${name} has ${onOff(rules.filter((rule) => rule.insurerId === insurerId))}, and ${ENDORSEMENTS.filter((item) => item.insurerId === insurerId).length} endorsements. ${alsoRun(rules)}`;
}

// The rules that refer when the roof has this value, for a test with this insurer. The rules for any insurer run too.
export function referCount(insurer: number, roof: string): number {
  return rules.filter((rule) => rule.enabled && (rule.insurerId === 0 || rule.insurerId === insurer) && refers(rule) && rule.conditions.some(({ testValue }) => testValue === roof)).length;
}

// The own rules of two insurers that are on, with the roofs that they test, and how many have the same rule on the other side.
export function pairFacts(left: string, right: string): string {
  const own = [left, right].map((name) => switchedOnRulesOf(rules, INSURERS.find((insurer) => insurer.name === name)!.insurerId));
  const about = [left, right].map((name, side) => `The ${number(own[side]!.length)} rules of ${name} that are on test ${[...new Set(own[side]!.flatMap(({ conditions }) => conditions.map(({ testValue }) => testValue)))].sort().join(", ")}.`);
  return `${about.join(" ")} ${number(pairRules(own[0]!, own[1]!).sameLeft.length)} of them are the same rule under both insurers. The comparison pairs rules on the same question, also when they test other roofs. So each of these rules of ${left} is a rule that ${right} does not have.`;
}
