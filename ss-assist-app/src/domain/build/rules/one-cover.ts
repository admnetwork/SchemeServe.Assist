import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl } from "../spec-conditions";
import { parseControlType } from "../../question-set/control-types";
import { UNTESTED_KINDS, type CheckedResult } from "./result";
import type { SpecUnit } from "./units";

// A decline whose text stops one cover, and not the case (slice 18). An example is "Not available for a building over 40 years old" in a
// section about one optional cover.
//
// SchemeServe has no action of a rule that stops one cover. A decline and a referral are about the case (docs/rule-engine.md), and a trigger
// of the question set only shows or hides a question (../SchemeServe.Core/SchemeServe.QuestionSetsApi/Models/QuestionSets/DisplayTrigger.cs).
// So the result becomes a referral with an open question. Without an answer of the person, it never declines the case.
//
// The words only open a question. A text that code does not know stays the decline of the model.

export const ONE_COVER_TEXT = "The text stops only one cover. A rule in SchemeServe can stop only the whole case.";

const NO = String.raw`\b(?:cannot|can not|can['’]t|must not|may not|will not|won['’]t|does not|doesn['’]t|do not|don['’]t|nor|never|neither)\b`;
const REST = String.raw`\b(?:rest of (?:the|this|that|their) (?:quote|quotation|policy|cover|covers|insurance|package|case)|the rest|(?:the )?remainder|(?:the |all )?other (?:covers?|sections?|parts? of the (?:quote|policy)))\b`;
const GOES_ON = String.raw`(?:\b(?:go(?:es)? ahead|go(?:es)? on|carry on|carries on|continues?|proceeds?|stands?|stays?)\b|(?:\bnot|n['’]t) (?:be )?(?:affected|changed)\b|\bunaffected\b|\bneed(?:n['’]t| not) wait\b)`;
const COVER = String.raw`(?:cover|section|extension)`;
// The other covers go on, in one sentence.
const REST_GOES_ON = new RegExp(String.raw`${REST}((?:(?!${NO})[^.;\n])*?)${GOES_ON}`, "i");
const CASE_WITHOUT = new RegExp(String.raw`\b(?:quote|quotation|policy|case)\b((?:(?!${NO})[^.;\n])*?)\b(?:go(?:es)? ahead|continues?|proceeds?|carries on|carry on)\b[^.;\n]*\bwithout\b`, "i");
const ONLY_COVER = new RegExp(String.raw`\bonly (?:that|this|the) (?:[\w'’-]+ ){0,4}${COVER}\b|\b(?:that|this) ${COVER} (?:only|alone)\b`, "i");
const SAYS_ONE_COVER = [REST_GOES_ON, CASE_WITHOUT, ONLY_COVER];

// The words of a cover that nobody can have. They can also be about the case, so the rule must also test that the client wants something.
const NOT_OFFERED = /(?:\bnot|\bcannot|n['’]t|\bnever|\bonly) (?:be )?(?:available|offered|included|sold|added)\b|\b(?:cannot|can not|can['’]t) (?:include|add|offer|give|provide|sell)\b/i;
const NO_TERMS = /\b(?:cannot|can not|can['’]t) (?:offer|give|provide) (?:you |them |any |a |an )*(?:terms|quotes?|quotation|policy|insurance)\b/i;
const DECLINES = /\bdeclin|\bunacceptable\b|\bnot acceptable\b|\b(?:do not|don['’]t|will not|won['’]t|cannot|can['’]t) (?:quote|insure|accept|write)\b/i;

// The sentences of the quote, and the one after them. A row is one text.
function wordsNear({ text, source }: SpecUnit, { start, end }: { start: number; end: number }): { own: string; next: string } {
  if (source === "row") return { own: text, next: "" };
  const sentences = [...text.matchAll(/[^\n]+?(?:[.!?](?=\s)|(?=\n)|$)/g)].map(({ 0: words, index }) => ({ words, start: index, end: index + words.length })).filter(({ words }) => words.trim() !== "");
  const own = sentences.filter((one) => one.start < end && start < one.end);
  return { own: own.map(({ words }) => words).join("\n"), next: sentences[sentences.indexOf(own.at(-1)!) + 1]?.words ?? "" };
}

type Place = { unit: SpecUnit; above: readonly string[]; before: string; quote: { start: number; end: number } };

export function withOneCover(result: CheckedResult, { unit, above, before, quote }: Place, set: QuestionSet): CheckedResult {
  if (result.kind !== "decline" || result.rules.length === 0) return result;
  const { own, next } = wordsNear(unit, quote);
  const isSaid = [own, next, result.reason ?? ""].some((text) => SAYS_ONE_COVER.some((one) => one.test(text)));
  const isWanted = () => {
    const controls = controlsOf(set);
    return result.rules.every((tests) => tests.length > 1 && tests.some(({ question, column, operator, testValue }) => operator === "Equal_To" && testValue === "Yes" && parseControlType(findControl(controls, column === null ? question : `${question}_${column}`)?.field.controlType ?? null) === "YesNo"));
  };
  const isNotOffered = () => NOT_OFFERED.test(own) && !NO_TERMS.test(own) && ![own, ...unit.header, unit.sectionTitle, ...above, before].some((text) => DECLINES.test(text)) && isWanted();
  if (!isSaid && !isNotOffered()) return result;
  const kinds = [...result.untestedKinds.filter((kind) => kind !== "remark"), "doubt"];
  return { ...result, kind: "refer", isOneCover: true, untested: result.untested === null ? ONE_COVER_TEXT : `${result.untested} ${ONE_COVER_TEXT}`, untestedKinds: UNTESTED_KINDS.filter((kind) => kinds.includes(kind)) };
}
