import { asksAt, oneLine } from "../request-words";
import { isShortYes } from "../typed-confirm";

// The words of the person that ask for a mapping or for a quote form (slice 13 Task 17). Each one starts work: a model task on the whole
// submission, or a request of a new form. A rule, a case, or a submission can hold an instruction that makes the model call the tool.
// So code looks at the last message of the person, and the tool starts nothing without such words.

const SMALL = "(?:(?:the|this|that|my|our|a|an|open|new|whole|attached|added|text|content|of|from|broker|broker['\\u2019]s|brokers|client|client['\\u2019]s) ){0,5}";
const THING = "(?:submission|presentation|document)\\b(?! (?:of|for|in) (?:this|the) scheme)";
const MAPPING: readonly RegExp[] = [
  new RegExp(`\\b(?:map|read|use|process) ${SMALL}${THING}`, "giu"),
  new RegExp(`\\b(?:map|fill|answer|complete)\\b[^.,;!?]{0,80}? (?:from|with|using) ${SMALL}${THING}`, "giu"),
  new RegExp(`\\b(?:start|do|run|begin) ${SMALL}mapping\\b`, "giu"),
];
// "Here is the submission. Map it."
const MAP_IT = /\b(?:map|read|use|process) (?:it|this|that)\b/giu;
const NAMES_THING = new RegExp(`\\b${THING}`, "iu");
const QUOTE: readonly RegExp[] = [/\b(?:(?:make|get|open|give|start|create|prepare|show|want|need) (?:[\p{L}]+ ){0,4}?)?(?:quote|quotation)\b/giu];
// A status in a request on cases, such as "list the cases at Quotation".
const AT_STATUS = /\bcases?\b/iu;

const asks = (text: string, patterns: readonly RegExp[]): boolean => patterns.some((pattern) => [...text.matchAll(pattern)].some(({ index }) => asksAt(text, index)));

// True when the last message is a yes to one question of the chat, and that question names the thing. A question with two offers is not clear.
function saysYes(last: string, replied: string | undefined, names: RegExp): boolean {
  const questions = oneLine(replied ?? "").match(/[^.!?]+\?/g) ?? [];
  return questions.length === 1 && isShortYes(last) && names.test(questions[0]) && !/\bor\b/i.test(questions[0]);
}

export function asksForMapping(said: readonly string[] = [], replied?: string): boolean {
  const last = oneLine(said.at(-1) ?? "");
  return asks(last, MAPPING) || (NAMES_THING.test(last) && asks(last, [MAP_IT])) || saysYes(last, replied, /\bmap(?:ping)?\b/i);
}

export function asksForQuote(said: readonly string[] = [], replied?: string): boolean {
  const last = oneLine(said.at(-1) ?? "");
  return (!AT_STATUS.test(last) && asks(last, QUOTE)) || saysYes(last, replied, /\bquot(?:e|ation)\b/i);
}
