import type { RepeatWatch } from "./model";

// The rule that stops a model that repeats itself without end (slice 11 Task 35). A recorded call of 2026-12-26 gave
// correct operations, and then " Level." without end in its last text. The rule sees two signs only:
// - The same block again and again, with no other text between. The block must be the same in each character, so a long list whose
//   entries have their own names does not count.
// - A very long run of blank characters.
// It does not limit the length, the time, or the reasoning of a call (Nic). The text stays in memory for the time of the call, and
// nothing logs it.

// The block has at least this length. A shorter phrase counts as a block of a number of phrases.
const MIN_BLOCK = 200;
const MAX_BLOCK = 4000;
const TIMES = 20;
const MAX_BLANKS = 10_000;
// The watch looks at the text again after this number of new characters.
const STEP = 200;
const KEPT = MAX_BLOCK * TIMES;

// True when the end of the text is one block, TIMES times in a row.
function endsInBlocks(text: string): boolean {
  if (text.length < MIN_BLOCK * TIMES) return false;
  const end = text.slice(-MIN_BLOCK);
  // Signs with no word, such as a line of dashes or the empty rows of a table, can be a layout. So they need a longer run.
  const least = /[\p{L}\p{N}]/u.test(end) ? 0 : MAX_BLANKS;
  // The end of the text stands one block earlier too, so each earlier place of the end gives the length of a possible block.
  const near = text.slice(-(MAX_BLOCK + MIN_BLOCK));
  for (let at = near.lastIndexOf(end, near.length - MIN_BLOCK - 1); at !== -1; at = at === 0 ? -1 : near.lastIndexOf(end, at - 1)) {
    const block = near.length - MIN_BLOCK - at;
    const all = Math.max(Math.max(block, MIN_BLOCK) * TIMES, least);
    if (text.length >= all && text.slice(-all + block) === text.slice(-all, -block)) return true;
  }
  return false;
}

export function repeatWatch(): RepeatWatch {
  const states = { thinking: { text: "", fresh: 0, blanks: 0 }, writing: { text: "", fresh: 0, blanks: 0 } };
  return ({ kind, text }) => {
    const state = states[kind];
    const blanksAtEnd = text.length - text.trimEnd().length;
    // A piece can also have a long run inside it.
    const longest = Math.max(state.blanks + (text.length - text.trimStart().length), blanksAtEnd);
    state.blanks = blanksAtEnd === text.length ? state.blanks + text.length : blanksAtEnd;
    if (longest >= MAX_BLANKS) return true;
    state.text += text;
    state.fresh += text.length;
    if (state.fresh < STEP) return false;
    state.fresh = 0;
    if (state.text.length > KEPT * 2) state.text = state.text.slice(-KEPT);
    return endsInBlocks(state.text);
  };
}
