// The words of a specification that ask a person for a fact (slice 11 Task 35).
//
// There are two checks. canAskIn is broad: it only decides if the text of a section gets a call, and a call too many costs only seconds.
// asksAt is strict: it decides if the words of one question ask for it. Without it, a sentence about a document, a message, or a rule becomes a
// question that the build does not have, and the correction call then invents it.

const ASKS = [
  /\?/,
  /\b(?:ask(?:s|ed|ing)?|whether|confirms?|questions?|yes or no|drop ?-?down|(?:tick|select|choose|enter)s?)\b/i,
  /\b(?:we|you|i)(?: (?!do\b|don|not\b|never\b)\w+){0,2} (?:want|need|require|collect|capture|record)\b/i,
  /\b(?:need(?:s|ed)?|like|wants?|have|has) to know\b/i,
  /\b(?:tell|give|let|show|send) us\b/i,
  /\b(?:must|should|(?:needs?|has|have) to|please)(?: also| then)? (?:state|say|give|tell|provide|declare|enter|answer|supply|disclose)\b/i,
];
// One wrong "no" of the model must not lose a question, so the words are many. A rule such as "refer it if the dog bites" has none of them.
// "We do not want" is about the cover and not about an answer.
export const canAskIn = (text: string): boolean => ASKS.some((words) => words.test(text));

// Words that ask, also in a sentence that has a rule: "Ask whether the gate locks, and refer it if not". "We need to refer it" and "we want to warn the
// broker" ask nothing.
const TO_KNOW = "(?:know|ask|see|have|collect|record|capture|be told|understand|find out)";
const CLEAR = [
  /\?/,
  /\bask(?:s|ed|ing)?\b/i,
  /\b(?:need(?:s|ed)?|like|wants?|have|has) to (?:know|be told)\b/i,
  /\b(?:tell|give|let|send) us\b/i,
  new RegExp(String.raw`\b(?:we|you|i)(?: (?!do\b|don|not\b|never\b)\w+){0,2} (?:want|need|require|collect|capture|record)\b(?! to (?!${TO_KNOW}\b))`, "i"),
];
// Words that ask only when the sentence is no rule and has no document as its subject: "The owner must state the number of runs".
const WEAK = [
  /\b(?:confirms?|questions?|yes or no|drop ?-?down|(?:tick|select|choose|enter)s?)\b/i,
  /\b(?:must|should|(?:needs?|has|have) to|please)(?: also| then)? (?:state|say|give|tell|provide|declare|enter|answer|supply|disclose)\b/i,
  /^\W*(?:state|provide|enter|supply|declare|describe)\b/i,
  // "Whether the dog has a chip matters to us", and not "It should show whether the dog has a chip".
  /^\W*whether\b/i,
];

const DOCUMENT = "(?:statements?|certificates?|schedules?|documents?|letters?|wordings?|polic(?:y|ies)|reports?|summar(?:y|ies)|bordereaux?|invoices?|receipts?|notices?|messages?|warnings?|e-?mails?|pdfs?|notes?)";
const DOCUMENT_WORD = new RegExp(String.raw`\b${DOCUMENT}\b(?! holders?\b)`, "i");
const MESSAGE_WORD = /\b(?:messages?|warnings?)\b/i;
const VERB = /\b(?:must|should|shall|will|wants?|needs?|requires?|collects?|records?|captures?|like|has to|have to|confirms?|shows?|states?|lists?|includes?|contains?|gives?|sets? out|asks?|takes?|opens?|runs?|tells?|selects?|chooses?|enters?|please)\b/i;
const DETERMINER = "(?:the|an?|each|every|our|your|its|this|that)";
const OF_ANOTHER = new RegExp(String.raw`^(.*\S)\s+(?:of|for|to|in|on|by|with|from|at)\s+${DETERMINER}\s+(?:(?!\b${DETERMINER}\b).)*$`, "i");
// The noun of the subject: "schedule" for "The schedule for the owner must state", and "owner" for "For each policy the owner must state".
function subjectOf(words: string): string {
  let subject = (words.split(VERB, 1)[0] ?? "").split(/[,;:]/).at(-1)!.trim();
  for (let next = OF_ANOTHER.exec(subject); next !== null; next = OF_ANOTHER.exec(subject)) subject = next[1]!;
  return subject.split(new RegExp(String.raw`\b${DETERMINER}\s+`, "i")).at(-1)!;
}
const isAboutDocument = (words: string) => VERB.test(words) && DOCUMENT_WORD.test(subjectOf(words));
// "We need one certificate for each boat" asks for a document of Assist.
const WANTS_DOCUMENT = new RegExp(String.raw`\bwe(?: \w+){0,2} (?:want|need|require) (?:an?|one|two|the)(?: [\w-]+){0,2} ${DOCUMENT}\b(?! (?:number|date|name|type|reference|holder))`, "i");

const RULE = /\b(?:refer(?:s|red|rals?)?|declin\w*|endorse\w*|loadings?|discounts?)\b/i;

function asks(words: string): boolean {
  if (/\?/.test(words)) return true;
  if (WANTS_DOCUMENT.test(words)) return false;
  // "The form should ask" asks, but a warning that asks is a message.
  if (isAboutDocument(words)) return !MESSAGE_WORD.test(subjectOf(words)) && /\bask(?:s|ed)?\b/i.test(words);
  return CLEAR.some((one) => one.test(words)) || (!RULE.test(words) && WEAK.some((one) => one.test(words)));
}

const QUOTED = [/"[^"]*"/g, /\u201c[^\u201d]*\u201d/g, /(?<=^|[\s(:,])['\u2018](?=\S)(?:[^'\u2019]|['\u2019](?=\w))*['\u2019](?!\w)/g];
// The text with a space for each character in quotation marks, so that each place stays the same. A mark with no partner in its paragraph has no effect.
function withoutQuoted(text: string): string {
  return text
    .split(/(\n[ \t]*\n)/)
    .map((paragraph) => QUOTED.reduce((so, marks) => so.replace(marks, (found) => " ".repeat(found.length)), paragraph))
    .join("");
}

type Place = { start: number; end: number };
const LIST_LINE = /^[ \t]*(?:[-*\u2022|]|\d+[.)])/;

// The line that introduces the list or the table of the place, such as "We need these facts:". It is empty when there is none.
function leadOf(text: string, start: number): string {
  const lines = text.slice(0, start).split("\n");
  const own = text.slice(start).split("\n", 1)[0]!;
  const line = lines.pop()! + own;
  if (!LIST_LINE.test(line)) return "";
  while (lines.length > 0 && (LIST_LINE.test(lines.at(-1)!) || lines.at(-1)!.trim() === "")) lines.pop();
  const before = lines.join("\n").trimEnd();
  return before.endsWith(":") ? before.split(/(?<=[.!?])\s+|\n[ \t]*\n/).at(-1)! : "";
}

// True when the sentences at the places ask a person for something. Words in quotation marks are the words of a message or of a document, so they
// do not count. sentences has the places of the sentences of one question in the text.
export function asksAt(text: string, sentences: readonly Place[]): boolean {
  const plain = withoutQuoted(text);
  return sentences.some(({ start, end }) => asks(plain.slice(start, end).replace(/\s+/g, " ").trim()) || asks(leadOf(plain, start).replace(/\s+/g, " ").trim()));
}

const IS_CONDITION = /^(?:if|when|where|for|unless|once|after|before)\b/i;
const RULE_FIRST = /^(?:and |but |then |so )?(?:(?:we|it|they|you|assist|the (?:insurer|underwriters?|system|case|quote|risk|policy))\s+)?(?:(?:also|always|then|will|would|must|should|do|does|is|are|be|simply|only|automatically)\s+)*(?:refer(?:s|red)?|declin(?:e|es|ed)|endorse[sd]?)\b/i;
// "A dog that bites is declined."
const RULE_LAST = /\b(?:is|are|be)\s+(?:(?:also|always|then|automatically)\s+)*(?:referred|declined|endorsed)\b/i;

// True when the sentence is only what an underwriter does with an answer: "We decline a dog that bites". A sentence that asks, or that says a fact before the
// rule, is none.
export function isOnlyRule(text: string, sentences: readonly Place[]): boolean {
  if (sentences.length === 0 || asksAt(text, sentences)) return false;
  return sentences.every(({ start, end }) => {
    const clauses = text.slice(start, end).replace(/\s+/g, " ").trim().split(/,(?!\d)\s*|[;:]\s*/);
    const first = clauses.findIndex((clause) => !IS_CONDITION.test(clause));
    return first !== -1 && first <= 1 && (RULE_FIRST.test(clauses[first]!) || RULE_LAST.test(clauses[first]!));
  });
}
