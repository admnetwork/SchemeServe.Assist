// The score of a dictation against its source text (the dictation probe, eval/run-dictation-probe.mjs). Pure functions.

// The words that a person says only to fill a pause. Whisper leaves them out, and that is right.
const FILLERS = new Set(["erm", "um", "uh", "er"]);

export function wordsToScore(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && !FILLERS.has(word));
}

// A stretch has words with no run of this many right words in a row, so a chance match does not end it.
const RIGHT_RUN = 3;

export type DictationScore = { source: number; wrong: number; lost: number; added: number; longestAdded: number; longestLost: number };

// wrong, lost, and added are the changes of the shortest edit from the source to the text. longestAdded is the longest
// stretch of the text that the source does not have, and longestLost is the longest stretch of the source that the text does
// not have.
export function scoreDictation(source: string, text: string): DictationScore {
  const a = wordsToScore(source);
  const b = wordsToScore(text);
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) cost[i]![j] = Math.min(cost[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1);
  }
  const steps: ("right" | "wrong" | "lost" | "added")[] = [];
  let [i, j] = [a.length, b.length];
  while (i > 0 || j > 0) {
    const now = cost[i]![j]!;
    const isRight = i > 0 && j > 0 && a[i - 1] === b[j - 1];
    if (i > 0 && j > 0 && cost[i - 1]![j - 1]! + (isRight ? 0 : 1) === now) {
      steps.unshift(isRight ? "right" : "wrong");
      i -= 1;
      j -= 1;
    } else if (i > 0 && cost[i - 1]![j]! + 1 === now) {
      steps.unshift("lost");
      i -= 1;
    } else {
      steps.unshift("added");
      j -= 1;
    }
  }
  const count = (step: string) => steps.filter((other) => other === step).length;
  const longest = (skip: string) => {
    let [best, length, right] = [0, 0, 0];
    for (const step of steps) {
      right = step === "right" ? right + 1 : 0;
      // A stretch starts and ends with a word that is not right.
      if (step === skip) continue;
      if (right === 0 || length > 0) length += 1;
      if (right === 0) best = Math.max(best, length);
      if (right >= RIGHT_RUN) length = 0;
    }
    return best;
  };
  return { source: a.length, wrong: count("wrong"), lost: count("lost"), added: count("added"), longestAdded: longest("lost"), longestLost: longest("added") };
}
