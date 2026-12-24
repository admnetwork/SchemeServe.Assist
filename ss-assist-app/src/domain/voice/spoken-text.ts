// The text of a recording on its way into a box (slice 13 Task 25). Pure functions.

// Two parts of a talk share this much audio (src/ui/voice/recording.ts).
export const OVERLAP_MS = 2000;

// So both texts can hold the same words at the join. In 2 seconds, a
// person says about 5 words. The limit stops a match of words that the overlap cannot hold.
const MAX_SHARED_WORDS = 10;

// Below this share of speech, the page warns. It is an estimate of ours, and no test with a quiet voice set it.
const LITTLE_SPEECH = 0.25;

// The form of a word to compare. Two words are the same only when they are equal without the letter case and without the marks
// at the ends. The other marks stay, because 1/12 and 11/2, 1.5 and 15, or 50% and 50 are different. Only the comma between
// thousands goes away. A mark alone gives "", but a sign such as % does not.
function formOf(raw: string): string {
  const word = raw.toLowerCase();
  if (!/[\p{L}\p{N}]/u.test(word)) return word.replace(/[^%&\p{S}]/gu, "");
  return word
    .replace(/^(?:(?![\p{Sc}+\-.]*\d)[^\p{L}\p{N}])+/u, "")
    .replace(/(?!(?<=\d)[%\p{Sc}+])[^\p{L}\p{N}]+$/u, "")
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, "");
}
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== "");

// The model writes these in one of the two texts only.
const FILLERS = ["", "erm", "um", "uh"];

// The count of the words of a reply that start in the overlap, from the times that the model gives. The times are those of the
// recording, also when the voice filter removed a pause (docs/model-results.md). null when the times do not fit the text.
export function wordsInOverlap(segments: unknown): number | null {
  if (!Array.isArray(segments)) return null;
  let early = "";
  for (const segment of segments as ({ text?: unknown; words?: unknown } | null)[]) {
    if (typeof segment?.text !== "string") return null;
    const words = (Array.isArray(segment.words) ? segment.words : []) as ({ word?: unknown; start?: unknown } | null)[];
    let all = "";
    for (const item of words) {
      if (typeof item?.word !== "string" || typeof item.start !== "number") return null;
      all += item.word;
      if (item.start * 1000 < OVERLAP_MS) early += item.word;
    }
    if (all.replace(/\s/g, "") !== segment.text.replace(/\s/g, "")) return null;
  }
  return wordsOf(early).length;
}

// The text of a part without the words that the part before it also has, and broken: the end of the text before that the
// text replaces. broken is empty when nothing goes away. One shared word stays, because the person can say a word again after
// a pause. A word that is there two times is a smaller fault than a word that goes away with no sign, so in doubt both stay.
//
// The text before ends with a run of words, and the next text starts with the same words. The one exception is a word that the
// cut broke. The last word before can go when it is the start of the full word in the next text, as "1" for "100,000". The
// first word after can go when it is the end of the full word in the text before.
//
// inOverlap is wordsInOverlap of the text. At most one more word goes away, because the time of a word is not exact. After a
// pause at the cut, the overlap has no words, so nothing goes away. With null, the time sets no limit.
export function afterOverlap(before: string, text: string, inOverlap: number | null = null): { text: string; broken: string } {
  const rawA = wordsOf(before);
  const rawB = wordsOf(text);
  const compared = (raw: readonly string[]) => raw.map((word, at) => ({ at, form: formOf(word) })).filter(({ form }) => !FILLERS.includes(form));
  const a = compared(rawA).slice(-MAX_SHARED_WORDS - 1);
  const b = compared(rawB).slice(0, MAX_SHARED_WORDS + 2);

  // tail is 1 when the last word before is broken, and head is 1 when the first word after is broken.
  const lastShared = (size: number, tail: number, head: number) => {
    const from = a.length - tail - size;
    if (from < head || head + size + tail > b.length) return undefined;
    for (let at = 0; at < size; at += 1) if (a[from + at].form !== b[head + at].form) return undefined;
    if (tail === 1 && !isPart(b[head + size].form, a[a.length - 1].form, "start")) return undefined;
    if (head === 1 && !isPart(a[from - 1].form, b[0].form, "end")) return undefined;
    const [inA, inB] = [a[from + size - 1].at, b[head + size - 1].at];
    return inOverlap === null || inB <= inOverlap ? { inA, inB, tail } : undefined;
  };
  const longest = () => {
    for (let size = MAX_SHARED_WORDS; size > 1; size -= 1) {
      for (const [tail, head] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const found = lastShared(size, tail, head);
        if (found) return found;
      }
    }
    return undefined;
  };
  const shared = longest();
  if (shared === undefined) return { text, broken: "" };

  // The next text gives the last shared word when the cut put an end mark on it.
  const { inA, inB, tail } = shared;
  const hasFalseEnd = /[.!?\u2026-]$/.test(rawA[inA]) && !/[.!?\u2026-]$/.test(rawB[inB]) && inB < rawB.length - 1;
  const again = tail === 0 && hasFalseEnd ? 0 : 1;
  return { text: rawB.slice(inB + again).join(" "), broken: rawA.slice(inA + again).join(" ") };
}

// True when part is the start or the end of a longer word.
const isPart = (whole: string, part: string, side: "start" | "end") => part.length < whole.length && (side === "start" ? whole.startsWith(part) : whole.endsWith(part));

// Put the text in the box at a place, with a space where two words would touch. The text takes the place of the broken words
// when the box still has them there. start and end are the places around the text.
export function insertSpoken(value: string, at: number, text: string, broken = ""): { value: string; start: number; end: number } {
  const whole = value.slice(0, at);
  const kept = whole.slice(0, whole.length - broken.length);
  const isThere = broken !== "" && whole.endsWith(broken) && (kept === "" || /\s$/.test(kept));
  const before = isThere ? kept : whole;
  const after = value.slice(at);
  const start = before + (before === "" || /[\s([{"“‘]$/.test(before) ? "" : " ") + text;
  return { value: start + (after === "" || /^[\s.,;:!?)\]}"”’]/.test(after) ? "" : " ") + after, start: before.length, end: start.length };
}

// The place of the next text after the person changed the box. A change at the place leaves the place after the change.
export function movePlace(before: string, after: string, place: number): number {
  const shorter = Math.min(before.length, after.length);
  let tail = 0;
  while (tail < shorter && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  // The place is after the change.
  if (place >= before.length - tail) return place + after.length - before.length;
  let head = 0;
  while (head < shorter - tail && before[head] === after[head]) head += 1;
  return place < head ? place : after.length - tail;
}

// True when the voice filter of the model kept only a small part of the recording. Both numbers come from the route.
export function isLittleSpeech(audioMs: number | null, speechMs: number | null): boolean {
  return audioMs !== null && speechMs !== null && audioMs > 0 && speechMs / audioMs < LITTLE_SPEECH;
}
