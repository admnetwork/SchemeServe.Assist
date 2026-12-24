// The text of a recording on its way into a box (slice 13 Task 25). Pure functions.

// Two parts of a talk share about 2 seconds of audio, so both texts can hold the same words at the join. In 2 seconds, a
// person says about 5 words. The limit stops a match of words that the overlap cannot hold.
const MAX_SHARED_WORDS = 10;

// The model can read the words at a cut in two ways. So a match can leave out this many words after the shared words in the
// text before, and before them in the next text. It can also have one other word between them. Each such word needs one more shared word, because a match by chance would
// remove a word that the person said.
const MAX_OTHER_WORDS = 3;
const SHARED_WITH_OTHERS = 4;

// Below this share of speech, the page warns. It is an estimate of ours, and no test with a quiet voice set it.
const LITTLE_SPEECH = 0.25;

const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== "");

// A run of the same words in the two texts. other counts the words in it that differ, at most one. from is the place of its first word in each text. tail counts the words after it
// in the text before, and head counts the words before it in the next text.
type Shared = { size: number; other: number; from: [number, number]; tail: number; head: number };

function sharedRuns(a: readonly string[], b: readonly string[]): Shared[] {
  const runs: Shared[] = [];
  for (let tail = 0; tail <= MAX_OTHER_WORDS; tail += 1) {
    for (let head = 0; head <= MAX_OTHER_WORDS; head += 1) {
      const end = a.length - tail;
      for (let size = Math.min(MAX_SHARED_WORDS, end, b.length - head); size > 1; size -= 1) {
        const words = a.slice(end - size, end);
        const other = words.filter((word, at) => word !== b[head + at]).length;
        if (other === 0 || (other === 1 && words[0] === b[head] && words[size - 1] === b[head + size - 1])) runs.push({ size, other, from: [end - size, head], tail, head });
      }
    }
  }
  return runs.sort((one, other) => other.size - one.size || one.other + one.tail + one.head - other.other - other.tail - other.head);
}

// The text of a part without the words that the part before it also has, and broken: the end of the text before that the
// text replaces. broken is empty when nothing goes away. One shared word stays, because the person can say a word again after
// a pause. The person sees a word that is there two times, but not a word that is gone.
// - The text before ends with the shared words, and the next text starts with them. The cut can also break the first word
//   after, or the last word before, as "1" for "100,000".
// - Or the model read some words at the cut in another way. The next text has the sound after the cut too, so its words stay.
export function afterOverlap(before: string, text: string): { text: string; broken: string } {
  const rawA = wordsOf(before);
  const rawB = wordsOf(text);
  // The places of the words. A mark alone, such as "...", is no word, and a filler can be in one of the two texts only.
  const placesOf = (raw: readonly string[]) => raw.flatMap((word, at) => (["", "erm", "um", "uh"].includes(bare(word)) ? [] : [at]));
  const atA = placesOf(rawA).slice(-MAX_SHARED_WORDS - MAX_OTHER_WORDS);
  const atB = placesOf(rawB).slice(0, MAX_SHARED_WORDS + MAX_OTHER_WORDS + 1);
  const a = atA.map((at) => bare(rawA[at]));
  const b = atB.map((at) => bare(rawB[at]));

  const runs = sharedRuns(a, b);
  const isCut = ({ size, other, from: [inA], tail, head }: Shared) =>
    other === 0 &&
    ((tail === 0 && head === 0) ||
      (tail === 1 && head === 0 && b[size]?.startsWith(a[a.length - 1]) === true) ||
      (tail === 0 && head === 1 && inA > 0 && a[inA - 1].endsWith(b[0])));
  const run = runs.find(isCut) ?? runs.find(({ size, other, tail, head }) => size - other >= SHARED_WITH_OTHERS + other + tail + head);
  if (run === undefined) return { text, broken: "" };

  // The first word that goes away in each text. The next text gives the last shared word when the cut put an end mark on it.
  const last = rawA[atA[run.from[0] + run.size - 1]];
  const inB = atB[run.from[1] + run.size - 1];
  const hasFalseEnd = run.tail === 0 && /[.!?\u2026-]$/.test(last) && !/[.!?\u2026-]$/.test(rawB[inB]) && inB < rawB.length - 1;
  const keep = atA[run.from[0] + run.size - 1] + (hasFalseEnd ? 0 : 1);
  return { text: rawB.slice(inB + (hasFalseEnd ? 0 : 1)).join(" "), broken: rawA.slice(keep).join(" ") };
}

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
