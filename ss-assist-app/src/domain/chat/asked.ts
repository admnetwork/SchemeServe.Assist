import { asksAt, oneLine, ownWords, sentenceStart } from "../request-words";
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
// "Map it to the questions" names the mapping, also with no name of the submission.
const MAP_TO_QUESTIONS = /\bmap (?:it|this|that|them) (?:in)?to (?:(?:the|this|my|our|all) ){0,2}(?:questions?|form|answers?|fields?)\b/giu;
// "Here is the submission. Map it."
const MAP_IT = /\b(?:map|read|use|process) (?:it|this|that)\b/giu;
const NAMES_THING = new RegExp(`\\b${THING}`, "iu");
// The words that can stand directly before the verb of a request. After another word, the verb is a statement: "I read the submission".
const REQUEST_BEFORE =
  /(?:^|[^\p{L}\p{N} ] ?|\b(?:and|then|to|so|but|or|ok|okay|yes|hi|hello|me|help|ahead) |\b(?:can|could|will|would) (?:you|we|i) |\blet(?:['\u2019]s| us| me) )(?:(?:please|just|now|first|also|again|kindly) )*$/iu;
// "I opened the mail and read the submission."
const STATEMENT = /^\W*(?:i|we)\b(?! (?:want|need|would)\b|['\u2019]d\b)(?!.*\bplease\b)[^,;]*$/iu;
const QUOTE: readonly RegExp[] = [/\b(?:(?:make|get|open|give|start|create|prepare|show|want|need) (?:[\p{L}]+ ){0,4}?)?(?:quote|quotation)\b/giu];
// A status in a request on cases, such as "list the cases at Quotation".
const AT_STATUS = /\bcases?\b/iu;

// Each match reads its whole sentence. More matches than this come from a pasted text, and then the tool starts nothing.
const MOST_MATCHES = 200;

const asks = (text: string, patterns: readonly RegExp[], isRequest: (before: string) => boolean = () => true): boolean =>
  patterns.some((pattern) => [...text.matchAll(pattern)].slice(0, MOST_MATCHES).some(({ index }) => asksAt(text, index) && isRequest(text.slice(0, index))));

const isRequestVerb = (before: string): boolean => REQUEST_BEFORE.test(before.slice(-80)) && !STATEMENT.test(before.slice(sentenceStart(before, before.length)));

// A question of the chat that names the mapping, or the submission with the verb. "The map of the roof" does not.
const namesMapping = (question: string): boolean =>
  /\bmapping\b/i.test(question) || MAPPING.some((pattern) => question.search(pattern) !== -1) || (NAMES_THING.test(question) && question.search(MAP_IT) !== -1);

// True when the last message is a yes to one question of the chat, and that question names the thing. A question with two offers is not clear.
function saysYes(last: string, replied: string | undefined, names: (question: string) => boolean): boolean {
  const questions = oneLine(replied ?? "").match(/[^.!?]+\?/g) ?? [];
  return questions.length === 1 && isShortYes(last) && names(questions[0]) && !/\bor\b/i.test(questions[0]);
}

export function asksForMapping(said: readonly string[] = [], replied?: string): boolean {
  const last = ownWords(said.at(-1) ?? "");
  return asks(last, [...MAPPING, MAP_TO_QUESTIONS, ...(NAMES_THING.test(last) ? [MAP_IT] : [])], isRequestVerb) || saysYes(last, replied, namesMapping);
}

export function asksForQuote(said: readonly string[] = [], replied?: string): boolean {
  const last = ownWords(said.at(-1) ?? "");
  return (!AT_STATUS.test(last) && asks(last, QUOTE)) || saysYes(last, replied, (question) => /\bquot(?:e|ation)\b/i.test(question));
}
