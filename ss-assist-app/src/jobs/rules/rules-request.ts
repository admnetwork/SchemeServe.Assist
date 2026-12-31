// The curated context of a request in words on the rules view, and the context of the check in the browser.
// Spec: docs/specs/done/slice-3-rules-view.md, "Requests in words". Code only. It never calls the network.
import { filterChoices } from "../../domain/rules/filter";
import type { RulesRequestContext } from "../../domain/rules/request-context";
import type { TestRequest, ViewRequestContext } from "../../domain/rules/view-request";
import { insurerLabel } from "../../domain/rules/insurer-label";
import type { RulesData } from "./useRules";
import type { TestChoices } from "./useRuleTest";

export type RequestData = Pick<RulesData, "scheme" | "rules" | "insurerNames" | "questionTexts">;

// The limits of a label in readRulesRequestContext. A label outside them gives 400 for the whole request.
const MAX_LABEL_CHARS = 200;
const CONTROL = /[\u0000-\u001f\u007f]/;
const CONTROLS = /[\u0000-\u001f\u007f]+/g;

function goodLabel(text: string): boolean {
  return text.trim() !== "" && text.length <= MAX_LABEL_CHARS && !CONTROL.test(text);
}

// An insurer name with each control character as a space, cut to the limit. A name with no text left gives the
// label of the id. The id stays, so that the check accepts it.
function insurerName(id: number, names: RulesData["insurerNames"]): string {
  const cleaned = insurerLabel(id, names).replace(CONTROLS, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_CHARS).trim();
  return cleaned === "" ? insurerLabel(id, new Map()) : cleaned;
}

// The context that goes to the act route. It holds the keys of RULES_REQUEST_CONTEXT_KEYS in their order, and
// nothing else: no rule id, no rule body, no case, and no answer.
// - insurers: any insurer (0) first, then each insurer id of the rules or of the names that Assist read, from low to
//   high, each with its name, or its label when Assist did not read the name.
// - formNames: the form names of the Published set. Empty when Assist did not read the set.
// A record type, a status, or a form name that is not a good label is left out: a cleaned value would not match the
// rules. A request cannot then name it. An insurer name is cleaned instead.
export function rulesRequestContext(data: RequestData): RulesRequestContext {
  const choices = filterChoices(data.rules);
  const ids = [...new Set([...data.rules.map((rule) => rule.insurerId), ...data.insurerNames.keys()])].filter((id) => id !== 0).sort((a, b) => a - b);
  return {
    schemeId: data.scheme.schemeId,
    insurers: [0, ...ids].map((id) => ({ id, name: insurerName(id, data.insurerNames) })),
    recordTypes: choices.recordTypes.filter(goodLabel),
    statuses: choices.statuses.filter(goodLabel),
    formNames: [...data.questionTexts.keys()].filter(goodLabel),
  };
}

// Each whole number of the request text, once, without the open scheme id. Assist has no list of schemes, so the id
// of another scheme must come from the words of the person. Code never invents one.
export function schemeIdsInText(text: string, openSchemeId: number): number[] {
  const ids = (text.match(/\d+/g) ?? []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0 && id !== openSchemeId);
  return [...new Set(ids)];
}

// The context of checkViewRequest. The rule ids stay in the browser.
export function viewRequestContext(data: RequestData, context: RulesRequestContext, text: string): ViewRequestContext {
  return {
    schemeId: context.schemeId,
    otherSchemeIds: schemeIdsInText(text, context.schemeId),
    insurerIds: context.insurers.map((insurer) => insurer.id),
    ruleIds: data.rules.map((rule) => rule.ruleId),
    recordTypes: context.recordTypes,
    statuses: context.statuses,
  };
}

// The choices of the rule test that a test request sets. A field that the request does not hold sets nothing.
export function testChoices(request: TestRequest): Partial<TestChoices> {
  const choices: Partial<TestChoices> = {};
  if (request.status !== undefined) choices.status = request.status;
  if (request.insurer !== undefined) choices.insurerId = request.insurer;
  if (request.includeOff !== undefined) choices.includeSwitchedOff = request.includeOff;
  if (request.includeRuleId !== undefined) choices.includeRuleId = request.includeRuleId;
  return choices;
}
