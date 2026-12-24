// The text of a recording on its way into a box (slice 13 Task 25). Pure functions.

// Two parts of a talk share this much audio (src/ui/voice/recording.ts).
export const OVERLAP_MS = 2000;

// So both texts can hold the same words at the join. In 2 seconds, a
// person says about 5 words. The limit stops a match of words that the overlap cannot hold.
const MAX_SHARED_WORDS = 10;

// The model can read the words at a cut in two ways. So a match can leave out this many words after the shared words in the
// text before, and before them in the next text. Each such word needs one more shared word, because a match by chance would
// remove a word that the person said.
const MAX_OTHER_WORDS = 3;
const SHARED_WITH_OTHERS = 4;

// Below this share of speech, the page warns. It is an estimate of ours, and no test with a quiet voice set it.
const LITTLE_SPEECH = 0.25;

// The mark in 1.5 stays, because 1.5 and 15 are different figures.
const bare = (word: string) => word.toLowerCase().replace(/(\d)[.](?=\d)/g, "$1_").replace(/[^\p{L}\p{N}_]/gu, "");
const wordsOf = (text: string) => text.split(/\s+/).filter((word) => word !== "");

const NUMBER = /\d|^(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(thir|four|fif|six|seven|eigh|nine)teen|(twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|billion|half)$/;
const NEGATION = /^(no|not|none|nor|nil|never|neither|nobody|nothing|nowhere|without|cannot)$|n['\u2019]t$/;
// A change of such a word changes the meaning, and the person cannot see it.
function kindOf(raw: string | undefined): "number" | "negation" | undefined {
  const word = raw?.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") ?? "";
  return NUMBER.test(word) ? "number" : NEGATION.test(word) ? "negation" : undefined;
}

// A run of the same words in the two texts. from is the place of its first word in each text. tail counts the words after it
// in the text before, and head counts the words before it in the next text.
type Shared = { size: number; from: [number, number]; tail: number; head: number };

function sharedRuns(a: readonly string[], b: readonly string[]): Shared[] {
  const runs: Shared[] = [];
  for (let tail = 0; tail <= MAX_OTHER_WORDS; tail += 1) {
    for (let head = 0; head <= MAX_OTHER_WORDS; head += 1) {
      const end = a.length - tail;
      for (let size = Math.min(MAX_SHARED_WORDS, end, b.length - head); size > 1; size -= 1) {
        if (a.slice(end - size, end).every((word, at) => word === b[head + at])) runs.push({ size, from: [end - size, head], tail, head });
      }
    }
  }
  return runs.sort((one, other) => other.size - one.size || one.tail + one.head - other.tail - other.head);
}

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
// - The text before ends with the shared words, and the next text starts with them. The cut can also break the first word
//   after, or the last word before, as "1" for "100,000".
// - Or the model read some words at the cut in another way. The next text has the sound after the cut too, so its words stay.
//   When a number or a negation differs, both texts stay.
// inOverlap is wordsInOverlap of the text. At most one more word goes away, because the time of a word is not exact. After a
// pause at the cut, the overlap has no words, so nothing goes away. With null, only the first rule applies.
export function afterOverlap(before: string, text: string, inOverlap: number | null = null): { text: string; broken: string } {
  const rawA = wordsOf(before);
  const rawB = wordsOf(text);
  // The places of the words. A mark alone, such as "...", is no word, and a filler can be in one of the two texts only.
  const placesOf = (raw: readonly string[]) => raw.flatMap((word, at) => (["", "erm", "um", "uh"].includes(bare(word)) ? [] : [at]));
  const atA = placesOf(rawA).slice(-MAX_SHARED_WORDS - MAX_OTHER_WORDS);
  const atB = placesOf(rawB).slice(0, MAX_SHARED_WORDS + 2 * MAX_OTHER_WORDS);
  const a = atA.map((at) => bare(rawA[at]));
  const b = atB.map((at) => bare(rawB[at]));
  const kindA = atA.map((at) => kindOf(rawA[at]));
  const kindB = atB.map((at) => kindOf(rawB[at]));

  const fits = ({ size, from: [, inB], tail }: Shared) => inOverlap === null || atB[inB + size - 1] + tail <= inOverlap + (tail > 0 ? 1 : 0);
  const isCut = ({ size, from: [inA], tail, head }: Shared) => {
    const sameKind = (part: string | undefined, whole: string | undefined) => part === undefined || part === whole;
    if (tail === 0 && head === 0) return true;
    if (tail === 1 && head === 0) return b[size]?.startsWith(a[a.length - 1]) === true && sameKind(kindA[a.length - 1], kindB[size]);
    return tail === 0 && head === 1 && inA > 0 && a[inA - 1].endsWith(b[0]) && sameKind(kindB[0], kindA[inA - 1]);
  };
  const hasOtherReading = ({ size, from: [inA, inB], tail, head }: Shared) => {
    if (inOverlap === null || size < SHARED_WITH_OTHERS + tail + head) return false;
    // The words that differ, side by side.
    const sides = [
      [Math.max(0, inA - head), inA, 0, head],
      [inA + size, a.length, inB + size, inB + size + tail],
    ];
    return sides.every(([fromA, toA, fromB, toB]) => {
      const inOne = a.slice(fromA, toA);
      const inOther = b.slice(fromB, toB);
      return inOne.every((word, at) => kindA[fromA + at] === undefined || inOther.includes(word)) && inOther.every((word, at) => kindB[fromB + at] === undefined || inOne.includes(word));
    });
  };
  const runs = sharedRuns(a, b).filter(fits);
  const run = runs.find(isCut) ?? runs.find(hasOtherReading);
  if (run === undefined) return { text, broken: "" };

  // The first word that goes away in each text. The next text gives the last shared word when the cut put an end mark on it, or
  // when a sign of its figure differs, as "50" and "50%".
  const inA = atA[run.from[0] + run.size - 1];
  const inB = atB[run.from[1] + run.size - 1];
  const [last, same] = [rawA[inA], rawB[inB]];
  const hasFalseEnd = /[.!?\u2026-]$/.test(last) && !/[.!?\u2026-]$/.test(same) && inB < rawB.length - 1;
  const hasOtherSign = /\d/.test(last) && last.replace(/[.,;:!?\u2026-]+$/, "") !== same.replace(/[.,;:!?\u2026-]+$/, "");
  const again = run.tail === 0 && (hasFalseEnd || hasOtherSign) ? 0 : 1;
  return { text: rawB.slice(inB + again).join(" "), broken: rawA.slice(inA + again).join(" ") };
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
