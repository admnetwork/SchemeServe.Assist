import { cutsIn, specOutline } from "./spec-rule-text";
import { MAX_FAILED_CALLS } from "./spec-correct-loop";
import type { SpecSection } from "./spec-sections";

// The parts of a specification for the calls that suggest questions (slice 11 Task 34), and the order of these calls. The
// browser and E4 use the same parts and the same calls in flight.
//
// Each part has whole sections, in order, and each character of the specification is in exactly one part.

// The size of a part sets how long the person waits. Most of the time of a call goes into the thinking about each rule, so
// smaller parts that run at the same time give the suggestions sooner. One failed call then also loses only its own part. A much
// smaller part would hide more of the specification from each call.
export const MAX_PART_CHARS = 6000;

// A section a little over the limit stays whole, because a rule can need the text around it. A longer one splits at a
// paragraph, an item of a list, or a row of a table.
export const LONG_SECTION_CHARS = 1.5 * MAX_PART_CHARS;

// The calls in flight at one time. The account has about 20 calls of the model in a minute, and other work uses them too.
export const PARTS_IN_FLIGHT = 3;

// A section, or a piece of a long one. text is the text of the specification. lead is a repeat of the text that
// the piece needs before it: the first paragraph of the section, and the header of its table or the line that introduces its
// list. above has the titles and the texts above the section (spec-rule-text.ts).
export type PartPiece = { key: string; title: string; above: string[]; text: string; lead: string };
// start and end are the place of the part in the text of all the sections. id names the first and the last piece.
export type SuggestPart = { id: string; start: number; end: number; pieces: PartPiece[] };

function piecesOf({ id, title, text }: SpecSection, above: string[], leadOf: (start: number) => string): PartPiece[] {
  if (text.length <= LONG_SECTION_CHARS) return [{ key: id, title, above, text, lead: "" }];
  const cuts = cutsIn(text, title, MAX_PART_CHARS);
  const starts = [0];
  for (let from = 0; text.length - from > MAX_PART_CHARS; from = starts.at(-1)!) {
    const next = cuts.filter((cut) => cut > from);
    const cut = next.filter((place) => place <= from + MAX_PART_CHARS).at(-1) ?? next[0];
    if (cut === undefined) break;
    starts.push(cut);
  }
  return starts.map((start, index) => ({ key: `${id}.${index + 1}`, title, above, text: text.slice(start, starts[index + 1]), lead: index === 0 ? "" : leadOf(start) }));
}

const sizeOf = (pieces: readonly PartPiece[]) => pieces.reduce((sum, { text }) => sum + text.length, 0);
const partOf = (pieces: PartPiece[], start: number): SuggestPart => ({ id: `${pieces[0]!.key}~${pieces.at(-1)!.key}`, start, end: start + sizeOf(pieces), pieces });

export function specParts(sections: readonly SpecSection[]): SuggestPart[] {
  const groups: PartPiece[][] = [];
  const outline = specOutline(sections);
  let after = 0;
  const all = sections.flatMap((section, index) => {
    const from = after;
    after += section.text.length;
    return piecesOf(section, outline.above(index), (start) => outline.before(from + start));
  });
  for (const piece of all) {
    const last = groups.at(-1);
    if (last !== undefined && sizeOf(last) + piece.text.length <= MAX_PART_CHARS) last.push(piece);
    else groups.push([piece]);
  }
  let start = 0;
  return groups.map((pieces) => {
    const part = partOf(pieces, start);
    start = part.end;
    return part;
  });
}

// Makes the call of each part in order, at most PARTS_IN_FLIGHT at one time. "stop" starts no other call, for example after a stop
// of the person or at the end of the session. After MAX_FAILED_CALLS failed calls in a row it also
// starts no other call, and there is no automatic new try, as for the other calls of the build. The function when no call is in flight.
export async function runParts(parts: readonly SuggestPart[], call: (part: SuggestPart) => Promise<"next" | "failed" | "stop">): Promise<void> {
  const queue = [...parts];
  let failed = 0;
  const work = async () => {
    for (let part = queue.shift(); part !== undefined; part = queue.shift()) {
      const end = await call(part);
      failed = end === "failed" ? failed + 1 : 0;
      if (end === "stop" || failed >= MAX_FAILED_CALLS) queue.length = 0;
    }
  };
  await Promise.all(Array.from({ length: PARTS_IN_FLIGHT }, work));
}
