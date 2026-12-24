import { parseRules } from "../../src/domain/rules/parse";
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
    return `${name}: ${own.length === 0 ? "no rule" : onOff(own)}`;
  }).join(". ");

// The rules that test one roof, or all the rules.
export function ruleFacts(roof?: string): string {
  const list = roof === undefined ? rules : rules.filter(({ conditions }) => conditions.some(({ testValue }) => testValue === roof));
  return `${onOff(list)}. Refer: ${onOff(list.filter(refers))}. Include an endorsement: ${onOff(list.filter((rule) => !refers(rule)))}. ${byInsurer(list)}. Each rule tests RoofType${roof === undefined ? "" : ` for ${roof}`}, at Quotation.`;
}

export function insurerFacts(name: string): string {
  const { insurerId } = INSURERS.find((insurer) => insurer.name === name)!;
  return `${name} has ${onOff(rules.filter((rule) => rule.insurerId === insurerId))}, and ${ENDORSEMENTS.filter((item) => item.insurerId === insurerId).length} endorsements.`;
}
