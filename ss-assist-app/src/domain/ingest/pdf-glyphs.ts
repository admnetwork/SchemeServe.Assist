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

// Unicode boxes and marks that can stand for a tick: the white squares, the ballot boxes, the check marks and the
// crosses of the dingbats, and the large squares. The black square and the small black square are bullets (BULLETS).
const BOX_LIKE_RANGES: readonly [number, number][] = [
  [0x25a1, 0x25a3],
  [0x25ab, 0x25ab],
  [0x25fb, 0x25fe],
  [0x2610, 0x2612],
  [0x2713, 0x2718],
  [0x274c, 0x274e],
  [0x2b1b, 0x2b1c],
];

// Squares that Word and other tools use as list bullets: U+25AA and U+25A0. The transcript keeps them as text.
const BULLETS: ReadonlySet<number> = new Set([0x25aa, 0x25a0]);

// The space character of a symbol font: font code 0x20 plus 0xF000. A broker presentation (2026-11-29) gave a
// Wingdings 2 tick and this space in one text item. It shows nothing, so the transcript writes a space.
const SYMBOL_SPACE = 0xf020;

// The private use area. pdf.js gives a code point here for a symbol font with no Unicode map.
const PRIVATE_USE: readonly [number, number] = [0xe000, 0xf8ff];

// The font name without the subset prefix of an embedded subset: six capital letters and "+".
export function baseFontName(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, "");
}

function boxLikeCodePoint(codePoint: number): boolean {
  return BOX_LIKE_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
}

// The state of one character as a tick box: "ticked" or "empty" from the map, "unknown" for a box-like glyph that the
// map does not know, "bullet" for a square bullet, "space" for the space character of a symbol font, or null for a character that is not a box. White space is never a
// box. A private-use character of a font with no name is unknown, because no font tells what it shows.
// "space" for the space character of a symbol font.
export function boxGlyph(font: string, char: string): TickState | "unknown" | "bullet" | "space" | null {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined || /\s/u.test(char)) return null;
  const name = baseFontName(font);
  const rule = TICK_GLYPHS.find((entry) => entry.codePoint === codePoint && entry.font.test(name));
  if (rule !== undefined) return rule.state;
  if (codePoint === SYMBOL_SPACE && SYMBOL_FONT.test(name)) return "space";
  if (SYMBOL_FONT.test(name) || boxLikeCodePoint(codePoint)) return "unknown";
  if (name.trim() === "" && codePoint >= PRIVATE_USE[0] && codePoint <= PRIVATE_USE[1]) return "unknown";
  if (BULLETS.has(codePoint)) return "bullet";
  return null;
}

// The font name as a reason shows it: at most 40 characters of letters, digits, space, comma, plus, and hyphen. The
// name comes from the file, so nothing else of it shows. Null for a font with no name.
export function safeFontName(font: string): string | null {
  const name = baseFontName(font).replace(/[^A-Za-z0-9 ,+-]/g, "").trim().slice(0, 40).trim();
  return name === "" ? null : name;
}

// "U+F071", the name of a code point in a reason.
export function codePointName(char: string): string {
  return `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

// The state of a box of a symbol font for a drawing of the page (slice 19 Task 26). With no Unicode map in the file, pdf.js gives
// the font code itself, such as "o", so this adds 0xF000 to it. Null for another font and for a glyph that the map does not know.
export function symbolBox(font: string, char: string): TickState | null {
  if (!SYMBOL_FONT.test(baseFontName(font))) return null;
  const code = char.codePointAt(0) ?? 0;
  const state = boxGlyph(font, code > 0x20 && code <= 0xff ? String.fromCodePoint(0xf000 + code) : char);
  return state === "ticked" || state === "empty" ? state : null;
}
