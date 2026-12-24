// The text in one simple form for the search of personal data (slice 13 Task 12): small letters with no accents, one kind of
// space, hyphen, and apostrophe, and no invisible mark. It also reads a JSON escape \uXXXX, a small set of HTML entities, and
// a percent code such as %C3%A2. from and to give the place of each character in the original text, so that code replaces the original characters.

export const OTHER = 0;
export const LETTER = 1;
export const DIGIT = 2;

export type Folded = {
  text: string;
  // LETTER, DIGIT, or OTHER for each character of text.
  classes: Uint8Array;
  // 1 for a character that was a capital letter, or a letter of a script with no capitals.
  upper: Uint8Array;
  // The characters from[i] to to[i] of the original text gave the character i.
  from: Uint32Array;
  to: Uint32Array;
};

const NAMED: Readonly<Record<string, string>> = { amp: "&", nbsp: " ", apos: "'", quot: '"', rsquo: "'", lsquo: "'", ndash: "-", shy: "\u00ad" };
const ENTITY = /&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|(amp|nbsp|apos|quot|rsquo|lsquo|ndash|shy)|([a-z])(?:grave|acute|circ|tilde|uml|ring|cedil|caron|slash)|(szlig|aelig|oelig));/iy;
const LIGATURES: Readonly<Record<string, string>> = { szlig: "ß", aelig: "æ", oelig: "œ" };
const PERCENT = /(?:%[0-9a-f]{2}){1,4}/iy;
const ESCAPE = /\\u([0-9a-f]{4})/iy;
// Letters that the Unicode form NFKD does not take apart.
const PLAIN: Readonly<Record<string, string>> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };

const cache = new Map<string, { text: string; upper: boolean }>();

// The simple form of one character. An empty text is a mark that nobody sees, or an accent.
function foldOne(char: string): { text: string; upper: boolean } {
  const kept = cache.get(char);
  if (kept) return kept;
  let text: string;
  if (/[\s\u0085]/.test(char)) text = " ";
  else if (/['`´‘’‚‛′ʹʻʼ＇]/.test(char)) text = "'";
  else if (/\p{Dash}/u.test(char)) text = "-";
  else if (/[“”„‟″]/.test(char)) text = '"';
  else if (/[\p{M}\p{Cf}]/u.test(char)) text = "";
  else {
    const small = char.toLowerCase();
    text = PLAIN[small] ?? small.normalize("NFKD").replace(/\p{M}/gu, "");
  }
  const result = { text, upper: /[\p{Lu}\p{Lo}]/u.test(char) };
  cache.set(char, result);
  return result;
}

function classOf(char: string): number {
  if (char >= "a" && char <= "z") return LETTER;
  if (char >= "0" && char <= "9") return DIGIT;
  return char > "\u007f" && /\p{L}/u.test(char) ? LETTER : OTHER;
}

// The character of a percent code in a link, such as "%C3%A2". Undefined for a normal "%".
function percentAt(source: string, at: number): string | undefined {
  PERCENT.lastIndex = at;
  const codes = PERCENT.exec(source)?.[0] ?? "";
  const lead = Number.parseInt(codes.slice(1, 3), 16);
  const size = lead < 0x80 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  if (codes.length < size * 3) return undefined;
  try {
    return decodeURIComponent(codes.slice(0, size * 3));
  } catch {
    return undefined;
  }
}

export function fold(source: string): Folded {
  // One character can give three, such as "…". The arrays grow when they must.
  let size = source.length + 16;
  let classes = new Uint8Array(size);
  let upper = new Uint8Array(size);
  let from = new Uint32Array(size);
  let to = new Uint32Array(size);
  const parts: string[] = [];
  let part = "";
  let n = 0;
  const put = (char: string, isUpper: boolean, start: number, end: number) => {
    if (n === size) {
      size *= 2;
      const grow = <T extends Uint8Array | Uint32Array>(old: T, next: T): T => {
        next.set(old);
        return next;
      };
      classes = grow(classes, new Uint8Array(size));
      upper = grow(upper, new Uint8Array(size));
      from = grow(from, new Uint32Array(size));
      to = grow(to, new Uint32Array(size));
    }
    part += char;
    classes[n] = classOf(char);
    upper[n] = isUpper ? 1 : 0;
    from[n] = start;
    to[n] = end;
    n += 1;
    if (part.length >= 4096) {
      parts.push(part);
      part = "";
    }
  };
  let at = 0;
  while (at < source.length) {
    let char = source[at];
    let end = at + 1;
    const code = source.charCodeAt(at);
    if (char === "\\" && source[at + 1] === "u") {
      ESCAPE.lastIndex = at;
      const match = ESCAPE.exec(source);
      if (match) {
        char = String.fromCharCode(Number.parseInt(match[1], 16));
        end = at + 6;
      }
    } else if (char === "&") {
      ENTITY.lastIndex = at;
      const match = ENTITY.exec(source);
      if (match) {
        const [, , , name, letter, ligature] = match;
        const value = match[1] !== undefined ? Number(match[1]) : match[2] !== undefined ? Number.parseInt(match[2], 16) : undefined;
        if (letter !== undefined) char = letter;
        else if (ligature !== undefined) char = LIGATURES[ligature.toLowerCase()];
        else char = value === undefined ? NAMED[name.toLowerCase()] : value > 0 && value <= 0xffff ? String.fromCharCode(value) : " ";
        end = at + match[0].length;
      }
    } else if (char === "%") {
      const read = percentAt(source, at);
      if (read) {
        char = read;
        end = at + 3 * new TextEncoder().encode(read).length;
      }
    }
    if (end === at + 1 && code >= 97 && code <= 122) put(char, false, at, end);
    else {
      const { text, upper: isUpper } = foldOne(char);
      // An accent or an invisible mark belongs to the letter before it.
      if (text === "" && n > 0 && classes[n - 1] !== OTHER) to[n - 1] = end;
      for (let index = 0; index < text.length; index += 1) put(text[index], isUpper, at, end);
    }
    at = end;
  }
  parts.push(part);
  return { text: parts.join(""), classes, upper, from, to };
}

// True when the place comes after a backslash and one letter of a JSON escape, such as "\n". In plain text nobody can say if
// "\nick" is an escape and "ick", or a backslash and "nick". So the search tries both.
export function afterEscape(text: string, at: number): boolean {
  return at >= 2 && text[at - 2] === "\\" && "nrtbf".includes(text[at - 1]);
}
