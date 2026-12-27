import { PAGE_LINES } from "./spec-quote";

// The words of a specification that ask a person for a fact (slice 11 Task 35).
//
// There are two checks. canAskIn is broad: it only decides if the text of a section gets a call, and a call too many costs only seconds.
// tellsOnly needs a positive sign that the words of a question ask for nothing: they describe a document, they are the words of a message, or they are
// a rule. With no such sign the question stays, because a person can remove a wrong question but cannot see a lost one.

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

type Place = { start: number; end: number };
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// Words that ask for a fact, also when the sentence has a document, a message, or a rule.
const CLEAR = [
  /\?/,
  /\bask(?:s|ed|ing)?\b/i,
  /\b(?:need(?:s|ed)?|like|wants?|have|has) to (?:know|be told)\b/i,
  /\b(?:tell|give|let|send) us\b/i,
  /\b(?:we|you|i)(?: (?!do\b|don|not\b|never\b)\w+){0,2} (?:want|need|require|collect|capture|record)\b(?! to (?!(?:know|ask|see|have|collect|record|capture|be told|understand|find out)\b))/i,
];
const isClear = (words: string) => CLEAR.some((one) => one.test(words));

// A document that Assist or the insurer makes. A schedule, a report, and a policy are not here, because "The schedule must list each dog" can ask the
// owner for the dogs.
const DOCUMENT = /^(?:statements?|certificates?|documents?|letters?|wordings?|summar(?:y|ies)|invoices?|receipts?|notices?|e-?mails?|pdfs?)$/i;
const SHOWS = /^(.*?)\s(?:(?:should|must|will|shall|needs? to|has to|have to|always|also|then)\s+)*(?:shows?|sets? out|takes? the reader|lists?|states?|includes?|contains?|says?|displays?|prints?|summari[sz]es?|repeats?)\b/i;
const PRONOUN = /^(?:it|this|they|these)$/i;

// The noun of the subject of a sentence that shows something: "certificate" for "The certificate for the owner must state", "number" for "The statement
// number is", and "owner" for "For each certificate the owner must state". It is null when the sentence shows nothing.
function shownBy(words: string): string | null {
  const before = SHOWS.exec(words)?.[1]?.split(/[,;:]/).at(-1)!.trim();
  if (before === undefined) return null;
  const subject = /^(?:for|in|on|at|with|to|of)\s/i.test(before) ? before.split(/\b(?:the|an?|each|every|our|your|its)\s+/i).at(-1)! : before;
  return subject.split(/\s(?:of|for|to|in|on|by|with|from|at)\s/i, 1)[0]!.split(" ").at(-1)!;
}

// A second request after the words about the document: "The certificate shows the name, and the owner must state the age". "And must state" and "it
// should also give" are about the document.
const REQUEST = /(\S+)\s+(?:(?:must|should|needs? to|has to|have to)\s+)(?:also\s+)?(?:state|give|provide|tell|supply|enter|declare|confirm|say)\b/gi;
const NEEDED = /\bplease\b|\b(?:is|are)\s+(?:also\s+)?(?:required|needed)\b/i;
function asksAfter(words: string): boolean {
  const rest = words.slice(SHOWS.exec(words)?.[0].length ?? 0);
  return NEEDED.test(rest) || [...rest.matchAll(REQUEST)].some(([, noun]) => !/^(?:and|but|or|it|this|they|these|that|which)$/i.test(noun!) && !DOCUMENT.test(noun!));
}

// True for a sentence such as "The certificate should show the name". A pronoun is the subject of the sentence before it.
function describesDocument(plain: string, { start, end }: Place): boolean {
  const own = oneLine(plain.slice(start, end));
  const noun = shownBy(own);
  if (noun === null || isClear(own) || asksAfter(own)) return false;
  if (!PRONOUN.test(noun)) return DOCUMENT.test(noun);
  const before = plain.slice(0, start).trimEnd();
  const from = Math.max(0, ...[...before.matchAll(/[.!?]["'\u2019)]?\s+|\n[ \t]*\n\s*/g)].map((found) => found.index + found[0].length));
  return before !== "" && describesDocument(plain, { start: from, end: before.length });
}

const QUOTED = [/"[^"]*"/g, /\u201c[^\u201d]*\u201d/g, /(?<=^|[\s(:,])['\u2018](?=\S)(?:[^'\u2019]|['\u2019](?=\w))*['\u2019](?!\w)/g];
// The places in quotation marks. A mark with no partner in its paragraph gives none.
function quotedIn(text: string): Place[] {
  let at = 0;
  return text.split(/(\n[ \t]*\n)/).flatMap((paragraph) => {
    const start = at;
    at += paragraph.length;
    return QUOTED.flatMap((marks) => [...paragraph.matchAll(marks)].map((found) => ({ start: start + found.index, end: start + found.index + found[0].length })));
  });
}
const SAYS = /\b(?:says?|shows?|displays?|warns?|message|warning|reads?|prints?)\b[\s:,]*$/i;

// Words in quotation marks that are answers: 'The floor list shows "Wood"' and '"Wood", "Stone", or "Grass"'.
const ANSWERS = /\b(?:lists?|options?|answers?|choices?|drop-?\s?downs?|menus?)\b/i;
const isListOfAnswers = (text: string, span: Place, all: readonly Place[]) =>
  ANSWERS.test(text.slice(0, span.start).split(/[.!?]\s|\n[ \t]*\n/).at(-1)!) || all.some((one) => one.start >= span.end && /^[\s,]*(?:(?:and|or)\s+)?$/i.test(text.slice(span.end, one.start)));

// True when the words of the question are the words of a message: 'say "Please confirm the fence."'. A question in the marks stays.
function isMessage(text: string, quote: Place, sentences: readonly Place[]): boolean {
  const all = quotedIn(text);
  const span = all.find(({ start, end }) => quote.start < end && quote.end > start);
  if (span === undefined || text.slice(span.start, span.end).includes("?") || !SAYS.test(text.slice(Math.max(0, span.start - 60), span.start)) || isListOfAnswers(text, span, all)) return false;
  const isQuoted = (at: number) => all.some(({ start, end }) => at >= start && at < end);
  return !sentences.some(({ start, end }) => isClear(oneLine(text.slice(start, end).split("").map((letter, index) => (isQuoted(start + index) ? " " : letter)).join(""))));
}

const LIST_LINE = /^[ \t]*(?:[-*\u2022|]|\d+[.)])/;
// The place of the line that introduces the list or the table of the place, such as "The certificate shows:". It is null when there is none.
function leadOf(text: string, start: number): Place | null {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  if (!LIST_LINE.test(text.slice(lineStart))) return null;
  const lines = text.slice(0, lineStart).split("\n");
  while (lines.length > 0 && (LIST_LINE.test(lines.at(-1)!) || lines.at(-1)!.trim() === "")) lines.pop();
  const before = lines.join("\n").trimEnd();
  if (!before.endsWith(":")) return null;
  const from = Math.max(0, ...[...before.matchAll(/[.!?]\s+|\n[ \t]*\n\s*/g)].map((found) => found.index + found[0].length));
  return { start: from, end: before.length };
}

// The place with the parts of its sentence that a blank line or a page break cuts off after a comma. The next part must go on with a small letter, and
// the part before it must be no line of a list.
function wholeSentence(text: string, { start, end }: Place): Place {
  const before = text.slice(0, start).trimEnd();
  const goesOn = /^\p{Ll}/u.test(text.slice(start, end).replace(PAGE_LINES, "").trimStart());
  if (!before.endsWith(",") || !goesOn || LIST_LINE.test(before.slice(before.lastIndexOf("\n") + 1))) return { start, end };
  const from = Math.max(0, ...[...before.matchAll(/[.!?]["'\u2019)]?\s+|\n[ \t]*\n\s*/g)].map((found) => found.index + found[0].length));
  return wholeSentence(text, { start: from, end });
}

// True when the sentences of a question tell about a document, a message, or a rule, and ask a person for nothing. quote has the place of the words of
// the question, and sentences has the places of its sentences.
export function tellsOnly(text: string, quote: Place, sentences: readonly Place[]): boolean {
  if (sentences.length === 0) return false;
  if (isMessage(text, quote, sentences) || isOnlyRule(text, sentences)) return true;
  return sentences.every((sentence) => describesDocument(text, leadOf(text, sentence.start) ?? wholeSentence(text, sentence)));
}

const IS_CONDITION = /^(?:if|when|where|unless|once|after|before)\b/i;
const RULE_FIRST = /^(?:and |but |then |so )?(?:(?:we|it|they|you|assist|the (?:insurer|underwriters?|system))\s+)?(?:(?:also|always|then|will|would|must|should|do|does|is|are|be|simply|only|automatically|needs? to|has to|have to)\s+)*(?:refer(?:s|red)?|declin(?:e|es|ed)|endorse[sd]?)\b/i;
// "A dog that bites is declined."
const RULE_LAST = /\b(?:is|are|be)\s+(?:(?:also|always|then|automatically)\s+)*(?:referred|declined|endorsed)\b/i;
// Words for a fact that a person gives: "with their grade noted" and "type and date of each".
const FACT = /\b(?:required?|needs?|needed|noted|given?|gives|stated?|states|recorded|supplied|provided?|entered|selects?|confirm(?:s|ed)?|please|details?|types?|dates?|numbers?|percentages?|names?|ages?|amounts?|years?|values?|grades?|reasons?|how|what|which|whether|each)\b/i;

// True when the sentences are only what an underwriter does with an answer: "We decline a dog that bites". Each clause must be a rule or a condition. The
// clauses after a rule can be the rest of its list, such as "for fights, races, or guard work", and the "or" shows that. Else a fact can follow, and
// the question stays.
export function isOnlyRule(text: string, sentences: readonly Place[]): boolean {
  return (
    sentences.length > 0 &&
    sentences.every(({ start, end }) => {
      const words = oneLine(text.slice(start, end));
      if (FACT.test(words) || isClear(words) || /[;:]|\s[\u2013\u2014-]\s/.test(words)) return false;
      const clauses = words.split(/,(?!\d)\s*/);
      const isRule = (clause: string) => RULE_FIRST.test(clause) || RULE_LAST.test(clause);
      const first = clauses.findIndex(isRule);
      if (first === -1 || !clauses.slice(0, first).every((clause) => IS_CONDITION.test(clause))) return false;
      const rest = clauses.slice(first + 1).filter((clause) => !isRule(clause) && !IS_CONDITION.test(clause) && !/^as\b/i.test(clause));
      return rest.length === 0 || /\bor\b/i.test(rest.at(-1)!);
    })
  );
}
