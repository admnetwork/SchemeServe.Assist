// Repair of model text with broken encoding (2026-12-02). One mapping run got replies where each "£" was "Â£": the
// UTF-8 bytes C2 A3 read as Latin-1. The transcript was correct, so the quote check dropped each fact whose quote held
// "Â£". Code cannot prevent it, so it repairs the text of the model replies and counts the repairs. A fact uses the
// repair only when its quote fails and the repaired quote passes (factsFromExtraction). A unit reply has no transcript
// check, so it uses the narrow rule alone. Apply it only to text from the model, never to the transcript.

// The byte of each windows-1252 character in the range 80 to 9F. A code point from 80 to FF is its own byte (Latin-1).
const WINDOWS_1252: ReadonlyMap<string, number> = new Map([
  ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85], ["†", 0x86], ["‡", 0x87],
  ["ˆ", 0x88], ["‰", 0x89], ["Š", 0x8a], ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91],
  ["’", 0x92], ["“", 0x93], ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97], ["˜", 0x98],
  ["™", 0x99], ["š", 0x9a], ["›", 0x9b], ["œ", 0x9c], ["ž", 0x9e], ["Ÿ", 0x9f],
]);

const CONTINUATION = `[\\u0080-\\u00BF${[...WINDOWS_1252.keys()].join("")}]`;

// The narrow rule (review R1, 2026-12-02): "Â" or "Ã" (C2, C3) with one continuation character, or "â" (E2) with two.
// These leads give "£", "é", "’", "…", and the like. A wider set of leads also matched real text, such as "É’" in
// "CAFÉ’S" or "×£" in "3×£500".
const SEQUENCE = new RegExp(`[\\u00C2\\u00C3]${CONTINUATION}|\\u00E2${CONTINUATION}{2}`, "u");
const SEQUENCES = new RegExp(SEQUENCE.source, "gu");

// A C1 control character. A repair that gives one had text that was broken twice, such as "Ã‚" in "Ã‚Â£".
const C1_CONTROL = /[\u0080-\u009F]/u;

const DECODER = new TextDecoder("utf-8", { fatal: true });

function byteOf(character: string): number {
  return WINDOWS_1252.get(character) ?? character.charCodeAt(0);
}

// One sequence as UTF-8. Null when its bytes are not valid UTF-8.
function decodeSequence(sequence: string): string | null {
  try {
    return DECODER.decode(new Uint8Array([...sequence].map(byteOf)));
  } catch {
    return null;
  }
}

// The text with each UTF-8 sequence that was read as Latin-1 or windows-1252 decoded again, such as "Â£" to "£" and
// "â€¦" to "…". repaired is true when the text changed. The text stays as it is when a sequence is not valid UTF-8,
// when a repair gives a control character, or when the result still holds a sequence (text that was broken twice).
export function repairMojibake(text: string): { text: string; repaired: boolean } {
  let refused = false;
  const repairedText = text.replace(SEQUENCES, (sequence) => {
    const decoded = decodeSequence(sequence);
    if (decoded === null || C1_CONTROL.test(decoded)) refused = true;
    return decoded ?? sequence;
  });
  if (refused || repairedText === text || SEQUENCE.test(repairedText)) return { text, repaired: false };
  return { text: repairedText, repaired: true };
}

// The reply with each string value repaired by repairMojibake, and the count of the strings that changed. Keys stay as
// they are. A value that is not a string, a list, or an object stays as it is.
export function repairModelText(value: unknown): { value: unknown; repaired: number } {
  let repaired = 0;
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") {
      const result = repairMojibake(item);
      if (result.repaired) repaired += 1;
      return result.text;
    }
    if (Array.isArray(item)) return item.map(walk);
    if (typeof item === "object" && item !== null) return Object.fromEntries(Object.entries(item).map(([key, field]) => [key, walk(field)]));
    return item;
  };
  const repairedValue = walk(value);
  return { value: repairedValue, repaired };
}
