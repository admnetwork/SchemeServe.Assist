// Repair of model text with broken encoding (2026-12-02). One mapping run got replies where each "£" was "Â£": the
// UTF-8 bytes C2 A3 read as Latin-1. The transcript was correct, so the quote check dropped each fact whose quote held
// "Â£". Code cannot prevent it, so it repairs the text of the model's reply before any check, and counts the repairs.
// Apply it only to text from the model, never to the transcript.

// The byte of each windows-1252 character in the range 80 to 9F. A code point from 80 to FF is its own byte (Latin-1).
const WINDOWS_1252: ReadonlyMap<string, number> = new Map([
  ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85], ["†", 0x86], ["‡", 0x87],
  ["ˆ", 0x88], ["‰", 0x89], ["Š", 0x8a], ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91],
  ["’", 0x92], ["“", 0x93], ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97], ["˜", 0x98],
  ["™", 0x99], ["š", 0x9a], ["›", 0x9b], ["œ", 0x9c], ["ž", 0x9e], ["Ÿ", 0x9f],
]);

const CONTINUATION = `\\u0080-\\u00BF${[...WINDOWS_1252.keys()].join("")}`;

// A lead character (C2 to F4 as Latin-1) and the 1 to 3 continuation characters after it.
const SEQUENCE = new RegExp(`[\\u00C2-\\u00F4][${CONTINUATION}]{1,3}`, "gu");

const DECODER = new TextDecoder("utf-8", { fatal: true });

function byteOf(character: string): number {
  return WINDOWS_1252.get(character) ?? character.charCodeAt(0);
}

// The count of bytes of the UTF-8 sequence that starts with this lead byte.
function sequenceLength(lead: number): number {
  if (lead <= 0xdf) return 2;
  if (lead <= 0xef) return 3;
  return 4;
}

// One run of SEQUENCE as UTF-8, with the continuation characters after the sequence as they are. The run stays as it
// is when it holds too few continuation characters, or when its bytes are not valid UTF-8.
function decodeRun(run: string): string {
  const characters = [...run];
  const length = sequenceLength(byteOf(characters[0] ?? ""));
  if (characters.length < length) return run;
  try {
    const decoded = DECODER.decode(new Uint8Array(characters.slice(0, length).map(byteOf)));
    return decoded + characters.slice(length).join("");
  } catch {
    return run;
  }
}

// The text with each UTF-8 sequence that was read as Latin-1 or windows-1252 decoded again, such as "Â£" to "£" and
// "â€¦" to "…". repaired is true when the text changed. Any other text stays as it is.
export function repairMojibake(text: string): { text: string; repaired: boolean } {
  const repairedText = text.replace(SEQUENCE, decodeRun);
  return { text: repairedText, repaired: repairedText !== text };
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
