// The text of a recording on its way into a box (slice 13 Task 25). Pure functions.

// Two parts of a talk share about 2 seconds of audio, so both texts can hold the same words at the join. In 2 seconds, a
// person says about 5 words. The limit stops a match of words that the overlap cannot hold.
const MAX_SHARED_WORDS = 10;

// Below this share of speech, the page warns. It is an estimate of ours, and no test with a quiet voice set it.
const LITTLE_SPEECH = 0.25;

const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== "");
const same = (a: readonly string[], b: readonly string[]) => a.every((word, at) => bare(word) !== "" && bare(word) === bare(b[at]));

// The text of a part without the words that the part before it also has. It removes two or more words only, and only when the
// text before ends with them. One shared word stays, because the person can say a word again after a pause. The person sees
// a word that is there two times, but not a word that is gone.
// The cut can break the last word before, or the first word after. A match allows for one such word when the broken word is
// the start or the end of the whole word.
export function afterOverlap(before: string, text: string): string {
  const a = wordsOf(before).slice(-MAX_SHARED_WORDS - 1);
  const b = wordsOf(text);
  for (let size = Math.min(MAX_SHARED_WORDS, a.length, b.length); size > 1; size -= 1) {
    if (same(b.slice(0, size), a.slice(-size))) return b.slice(size).join(" ");
    if (a.length > size && b.length > size) {
      const cutEnd = bare(a[a.length - 1]);
      if (cutEnd !== "" && bare(b[size]).startsWith(cutEnd) && same(b.slice(0, size), a.slice(-size - 1, -1))) return b.slice(size).join(" ");
      const cutStart = bare(b[0]);
      if (cutStart !== "" && bare(a[a.length - size - 1]).endsWith(cutStart) && same(b.slice(1, size + 1), a.slice(-size))) return b.slice(size + 1).join(" ");
    }
  }
  return text;
}

// Put the text in the box at a place, with a space where two words would touch. end is the place after the text.
export function insertSpoken(value: string, at: number, text: string): { value: string; end: number } {
  const before = value.slice(0, at);
  const after = value.slice(at);
  const start = before + (before === "" || /[\s([{"“‘]$/.test(before) ? "" : " ") + text;
  return { value: start + (after === "" || /^[\s.,;:!?)\]}"”’]/.test(after) ? "" : " ") + after, end: start.length };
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
