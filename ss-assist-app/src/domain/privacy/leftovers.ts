import { fold, OTHER } from "./fold";
import type { PersonalKind } from "./find";
import { activePlaces, isWordOfText, plainOf, type Choices, type CleanCopy, type ReviewValue, type SourceText } from "./replace";

// The search of a clean copy for each original value and its parts (slice 13 Task 43). Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Removal of personal data", point 5.
// It has no regard to case, accents, spaces, line ends, hyphens, or punctuation. A match blocks the download.

// start and end are places in the original. inNew: the new text of the value holds the match, so only another new text helps.
// isWord: the match is a normal word, such as "May", or a short number. The person can keep it at that place.
export type Leftover = { id: string; start: number; end: number; line: number; text: string; value: string; kind: PersonalKind; isWord: boolean; isSmall: boolean; inNew: boolean };

type Needle = { plain: string; value: ReviewValue; kind: PersonalKind; isWord: boolean; isAnywhere: boolean };

// Parts of an email or a web address that name no person and no firm.
const NET_WORDS = new Set(
  "info sales admin office hello enquiries enquiry accounts account contact mail email support post reception team help www http https com org net co uk ltd gov ac gmail googlemail hotmail outlook yahoo icloud btinternet aol sky live msn virginmedia talktalk example".split(" "),
);
const TITLE = /^(?:(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)\b\.?\s*(?:(?:and|&)\s*)?)+/i;

function needlesOf(values: readonly ReviewValue[], choices: Choices, source: SourceText, copy: CleanCopy): Needle[] {
  const needles = new Map<string, Needle>();
  const add = (plain: string, value: ReviewValue, kind: PersonalKind, isWord: boolean, isAnywhere = false) => {
    if (plain.length > 1 && !needles.has(plain)) needles.set(plain, { plain, value, kind, isWord, isAnywhere });
  };
  // A name or a word stays a question for the person. A number of six digits or fewer can also be a sum.
  const isNormal = (plain: string) => isWordOfText(plain) || /^\d{1,6}$/.test(plain);
  const byKey = new Map(values.map((value) => [value.key, value]));
  for (const { word, value } of copy.parts) {
    const from = byKey.get(value)!;
    add(word, from, from.kind, isNormal(word));
  }
  for (const value of values) {
    const texts = new Set(activePlaces(value, choices.get(value.key)).map(({ start, end }) => source.text.slice(start, end)));
    for (const text of texts) {
      const bare = value.kind === "Person" ? text.replace(TITLE, "") : text;
      const plain = plainOf(bare);
      add(plain, value, value.kind, !/[^\p{L}\p{M}\d]/u.test(bare.trim()) && isNormal(plain));
      // "O'Mockley" also gives "Mockley".
      if (value.kind === "Person") for (const [, tail] of fold(bare).text.matchAll(/'(\p{L}{3,})/gu)) add(tail!, value, value.kind, isNormal(tail!));
      if (value.kind === "Phone") add(plain.replace(/^(?:00)?44/, "").replace(/^0+/, ""), value, value.kind, false, true);
      if (value.kind === "Email" || value.kind === "Website") {
        const [local = "", domain = ""] = value.kind === "Email" ? fold(text).text.split("@") : ["", fold(text).text.replace(/^(?:https?:\/\/)?(?:www\.)?/, "").split("/")[0]];
        const labels = domain.split(".").filter((label) => !NET_WORDS.has(label));
        for (const part of [...local.split(/[._+-]/), ...labels.map(plainOf), ...labels.flatMap((label) => label.split("-"))]) {
          if (part.length > 2 && !NET_WORDS.has(part) && !/^\d+$/.test(part)) add(part, value, "Other", isNormal(part));
        }
      }
      // The first part of a postcode shows the town. It can also be the name of a unit.
      if (value.kind === "Postcode" && plain.length > 5) add(plain.slice(0, -3), value, "Other", true);
    }
  }
  return [...needles.values()];
}

export function findLeftovers(source: SourceText, copy: CleanCopy, values: readonly ReviewValue[], choices: Choices): Leftover[] {
  const folded = fold(copy.text);
  // The letters and digits of the copy, with the place of each one in the folded text.
  const places = new Uint32Array(folded.text.length);
  const chars: string[] = [];
  for (let at = 0; at < folded.text.length; at += 1) {
    if (folded.classes[at] === OTHER) continue;
    places[chars.length] = at;
    chars.push(folded.text[at]!);
  }
  const plain = chars.join("");
  const isEdge = (at: number) => at < 0 || at >= folded.text.length || folded.classes[at] === OTHER;

  // The edits with their places in the copy.
  let moved = 0;
  const edits = copy.edits.map((edit) => {
    const start = edit.start + moved;
    moved += edit.out.length - (edit.end - edit.start);
    return { ...edit, copyStart: start, copyEnd: start + edit.out.length, after: moved };
  });
  const editBefore = (at: number) => {
    let low = 0;
    let high = edits.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (edits[middle]!.copyStart <= at) low = middle + 1;
      else high = middle;
    }
    return edits[low - 1];
  };
  // Each place that the person left as it is.
  const left = values.flatMap((value) => {
    const active = new Set(activePlaces(value, choices.get(value.key)));
    return value.places.filter((place) => !active.has(place));
  });

  const found: (Leftover & { copyStart: number; copyEnd: number })[] = [];
  for (const { plain: needle, value, kind, isWord, isAnywhere } of needlesOf(values, choices, source, copy)) {
    const isLong = needle.length > 5;
    for (let at = plain.indexOf(needle); at !== -1; at = plain.indexOf(needle, at + 1)) {
      const first = places[at]!;
      const last = places[at + needle.length - 1]!;
      let gaps = 0;
      let isNear = true;
      for (let index = at + 1; index < at + needle.length; index += 1) {
        const gap = folded.text.slice(places[index - 1]! + 1, places[index]!);
        if (gap === "") continue;
        gaps += 1;
        // Two words next to each other are not a short name, such as "to may" for "Tomay".
        if (gap.length > 6 || (!isLong && !/^(?:[.'_-]|- +)$/.test(gap))) isNear = false;
      }
      if (!isNear) continue;
      const isWhole = isEdge(first - 1) && isEdge(last + 1);
      if (!isWhole && !isAnywhere && (isWord || !isLong || gaps > 0 || /^\d+$/.test(needle))) continue;
      const copyStart = folded.from[first]!;
      const copyEnd = folded.to[last]!;
      const from = editBefore(copyStart);
      const to = editBefore(copyEnd - 1);
      const isIn = (edit: typeof from) => edit !== undefined && edit.out !== "" && edit.key !== null;
      const inNew = (isIn(from) && copyStart < from!.copyEnd) || (isIn(to) && to!.copyEnd > copyStart);
      const start = copyStart - (from?.after ?? 0);
      const end = copyEnd - (to?.after ?? 0);
      if (!inNew && left.some((place) => place.start <= start && end <= place.end)) continue;
      const text = copy.text.slice(copyStart, copyEnd);
      const holder = inNew ? values.find(({ key }) => key === ((isIn(to) && to!.copyEnd > copyStart ? to : from) as { key: string | null }).key) : undefined;
      found.push({ id: `${start}:${needle}`, start, end, line: 0, text, value: (holder ?? value).key, kind, isWord: isWord && !inNew, isSmall: text === text.toLowerCase() && /\p{L}/u.test(text), inNew, copyStart, copyEnd });
    }
  }
  // A whole value comes before its parts at the same place.
  found.sort((a, b) => b.copyEnd - b.copyStart - (a.copyEnd - a.copyStart) || a.copyStart - b.copyStart);
  const taken = new Uint8Array(copy.text.length);
  const kept = found.filter(({ copyStart, copyEnd }) => {
    if (taken.subarray(copyStart, copyEnd).includes(1)) return false;
    taken.fill(1, copyStart, copyEnd);
    return true;
  });
  kept.sort((a, b) => a.copyStart - b.copyStart);
  let line = 1;
  let at = 0;
  return kept.map(({ copyStart, copyEnd: _, ...one }) => {
    for (let next = copy.text.indexOf("\n", at); next !== -1 && next < copyStart; next = copy.text.indexOf("\n", at)) {
      line += 1;
      at = next + 1;
    }
    return { ...one, line };
  });
}
