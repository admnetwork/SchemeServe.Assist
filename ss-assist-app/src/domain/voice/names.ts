import type { QuestionSet } from "../question-set/types";
import { MAX_NAME_CHARACTERS, MAX_NAMES, MAX_NAMES_BYTES } from "./transcribe";

// The names for the prompt of a recording (slice 13 Task 25). They help the model with the spelling. Each name comes from a
// page title or a question text of the set. No system name, option, default, or help text goes in, and no answer, case, or
// client can, because the function gets the question set only.
//
// The prompt has little room, and a long list of names can take the place of the speech (docs/model-results.md). So only
// two kinds go in: first the open question and its page, and then the words that are not plain English. A word is not
// plain English when it has two capitals, a digit and a letter, or one capital in the middle of a sentence. The words of
// the most labels come first.

// Short words that the model knows.
const KNOWN = new Set(["UK", "VAT", "ID", "PDF", "GBP", "EU", "USA", "US", "TV", "OK"]);

const MARKUP = /<[^>]*>|&#?\w+;/g;
const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const CAPITALS = /\p{Lu}/gu;

const plain = (label: string | null): string => (label ?? "").replace(MARKUP, " ").replace(/[\p{Cc}\u2028\u2029\s]+/gu, " ").trim();

function unusualWords(label: string): string[] {
  // An email or a web address is not a name.
  const words = label.split(" ").filter((word) => !/@|:\/\/|www\./i.test(word));
  const capitals = words.filter((word) => /^\P{L}*\p{Lu}/u.test(word)).length;
  // In a label in capitals, or in a title with a capital on most words, a capital says nothing.
  const inCapitals = words.length > 1 && !/\p{Ll}/u.test(label);
  const isTitle = capitals > 1 && capitals * 2 > words.length;
  let starts = true;
  return words.flatMap((given) => {
    const first = starts;
    starts = /[.?!:]$/.test(given);
    const word = given.replace(EDGES, "").replace(/['’]s$/u, "");
    const letters = /\p{L}/u.test(word);
    const count = word.match(CAPITALS)?.length ?? 0;
    const mixed = letters && /\p{N}/u.test(word);
    const unusual = mixed || (!inCapitals && (count > 1 || (count === 1 && word.length > 2 && !first && !isTitle)));
    return letters && unusual && !KNOWN.has(word) ? [word] : [];
  });
}

// nearQuestion is the system name of the question that the person works on, for a box that belongs to one question.
export function namesForSpeech(set: QuestionSet | null | undefined, nearQuestion?: string): string[] {
  if (!set) return [];
  const near: string[] = [];
  const counts = new Map<string, number>();
  for (const page of set.questionPages) {
    const open = nearQuestion === undefined ? undefined : page.questions.find(({ formName }) => formName === nearQuestion);
    if (open) near.push(plain(open.text), plain(page.pageTitle));
    for (const label of [page.pageTitle, ...page.questions.map(({ text }) => text)]) {
      for (const word of new Set(unusualWords(plain(label)))) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const byUse = [...counts].sort(([, a], [, b]) => b - a).map(([word]) => word);

  const names: string[] = [];
  const seen = new Set<string>();
  let room = MAX_NAMES_BYTES;
  for (const name of [...near, ...byUse]) {
    const size = new TextEncoder().encode(name).length;
    if (names.length === MAX_NAMES) break;
    if (name === "" || name.length > MAX_NAME_CHARACTERS || size > room || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
    room -= size;
  }
  return names;
}
