// The text of a stopped reply that goes back to the model (slice 13). A model that reads its own words many times in a row can start
// to repeat them again. So a repetition at the end of the text goes back one time only. The page still shows the whole text.
//
// The Worker stops a reply after 20 equal blocks (src/worker/repeat-watch.ts), and the page does not get the last piece. A person can also press
// Stop before that. So this rule needs only half of the repetition. It never stops a reply.

const MIN_BLOCK = 200;
const MAX_BLOCK = 4000;
const TIMES = 10;

export function withoutRepeat(given: string): string {
  const text = given.trimEnd();
  if (text.length < MIN_BLOCK * TIMES) return text;
  const end = text.slice(-MIN_BLOCK);
  // The end of the text also stands one block earlier, so each earlier place of the end gives the length of a possible block.
  const near = text.slice(-(MAX_BLOCK + MIN_BLOCK));
  for (let at = near.lastIndexOf(end, near.length - MIN_BLOCK - 1); at !== -1; at = at === 0 ? -1 : near.lastIndexOf(end, at - 1)) {
    const block = near.length - MIN_BLOCK - at;
    const all = Math.max(block, MIN_BLOCK) * TIMES;
    if (text.length < all || text.slice(-all + block) !== text.slice(-all, -block)) continue;
    let start = text.length - all;
    while (start > 0 && text[start - 1] === text[start - 1 + block]) start -= 1;
    return text.slice(0, start + block).trimEnd();
  }
  return text;
}
