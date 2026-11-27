// The glyph map of the PDF text (slice 5 Task 18b). It tells the state of a tick box from its font and its code point.
// Maintain it here. Add a rule when a broker presentation uses a box that Assist does not know. A page with an unknown
// box is not read (pdf-layout.ts), so a gap in this map never gives a wrong tick.
//
// The code points are those that pdf.js gives in TextItem.str. For a symbol font, the real presentation of the spike
// (2026-11-27) gave the font code plus 0xF000: Wingdings-Regular code 0x6F gave U+F06F, and Wingdings2,Bold code 0x54
// gave U+F054.

export type TickState = "ticked" | "empty";

export type GlyphRule = {
  // The pattern of the font name, without the subset prefix ("ABCDEF+").
  font: RegExp;
  codePoint: number;
  state: TickState;
};

// Wingdings, and not Wingdings 2 or 3.
const WINGDINGS = /^Wingdings(?![-\s]?[23])/i;
const WINGDINGS_2 = /^Wingdings[-\s]?2/i;
const ANY_FONT = /./;

export const TICK_GLYPHS: readonly GlyphRule[] = [
  // The empty box of the real presentation: Wingdings "o".
  { font: WINGDINGS, codePoint: 0xf06f, state: "empty" },
  // The ticked box of the real presentation: Wingdings 2 "T".
  { font: WINGDINGS_2, codePoint: 0xf054, state: "ticked" },
  // The Unicode ballot boxes, in any font.
  { font: ANY_FONT, codePoint: 0x2610, state: "empty" },
  { font: ANY_FONT, codePoint: 0x2611, state: "ticked" },
  { font: ANY_FONT, codePoint: 0x2612, state: "ticked" },
];

// The fonts whose glyphs are symbols. Each glyph of one of them that the map does not know is box-like.
const SYMBOL_FONT = /wingdings|webdings|dingbat/i;

// Unicode boxes and marks that can stand for a tick: the geometric squares, the ballot boxes, the check marks and the
// crosses of the dingbats, and the large squares.
const BOX_LIKE_RANGES: readonly [number, number][] = [
  [0x25a0, 0x25a3],
  [0x25aa, 0x25ab],
  [0x25fb, 0x25fe],
  [0x2610, 0x2612],
  [0x2713, 0x2718],
  [0x274c, 0x274e],
  [0x2b1b, 0x2b1c],
];

// The font name without the subset prefix of an embedded subset: six capital letters and "+".
export function baseFontName(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, "");
}

function boxLikeCodePoint(codePoint: number): boolean {
  return BOX_LIKE_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
}

// The state of one character as a tick box: "ticked" or "empty" from the map, "unknown" for a box-like glyph that the
// map does not know, or null for a character that is not a box. White space is never a box.
export function boxGlyph(font: string, char: string): TickState | "unknown" | null {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined || /\s/u.test(char)) return null;
  const name = baseFontName(font);
  const rule = TICK_GLYPHS.find((entry) => entry.codePoint === codePoint && entry.font.test(name));
  if (rule !== undefined) return rule.state;
  if (SYMBOL_FONT.test(name) || boxLikeCodePoint(codePoint)) return "unknown";
  return null;
}

// "U+F071", the name of a code point in a reason.
export function codePointName(char: string): string {
  return `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}
