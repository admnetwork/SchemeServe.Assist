// The reader of an email file (.eml) in the browser (slice 5 Task 18f). It reads the headers From, To, Cc, Date, and
// Subject, the body as text, and the attachments with their names and bytes. It stores nothing.
// Sources, read on 2026-11-30:
// - RFC 5322 2.1 and 2.2: header fields, then an empty line, then the body. 2.2.3: unfolding removes each CRLF that a
//   space or a tab follows. https://www.rfc-editor.org/rfc/rfc5322
// - RFC 6532 3.2: a header value can hold UTF-8. https://www.rfc-editor.org/rfc/rfc6532
// - RFC 2045 5.1: Content-Type and its parameters. 6.7: quoted-printable, with "=" at a line end as a soft line break.
//   6.8: base64, where a decoder ignores characters outside the alphabet. https://www.rfc-editor.org/rfc/rfc2045
// - RFC 2046 5.1.1: the boundary delimiter is "--" and the boundary at the start of a line. The CRLF before it belongs to
//   the delimiter. The close delimiter ends with "--". 5.2.1: message/rfc822 holds a whole message.
//   https://www.rfc-editor.org/rfc/rfc2046
// - RFC 2047 2 and 6.2: encoded words =?charset?B|Q?text?=. White space between two adjacent encoded words is ignored.
//   4.2: in the Q encoding, "_" is a space. https://www.rfc-editor.org/rfc/rfc2047
// - RFC 2183 2: Content-Disposition, "attachment" or "inline", with the parameter filename.
//   https://www.rfc-editor.org/rfc/rfc2183
// - RFC 2231 3 and 4: parameter continuations name*0, name*1, and the extended form charset'language'%XX.
//   https://www.rfc-editor.org/rfc/rfc2231
// The decoder of each charset is the TextDecoder of the browser (WHATWG Encoding). An unknown charset gives UTF-8.

export type EmailHeaders = { from?: string; to?: string; cc?: string; date?: string; subject?: string };

// An attachment: a file with its bytes, or an email that an Outlook file holds as an embedded message (msg.ts).
export type EmailAttachment = { name: string; bytes: Uint8Array } | { name: string; message: Email };

export type Email = { headers: EmailHeaders; body: string; attachments: EmailAttachment[] };

// The most levels of multipart parts that code reads. A deeper part is left out.
const MAX_PART_DEPTH = 12;

// The bytes as a string of one character for each byte (code points 0 to 255).
export function binaryString(bytes: Uint8Array): string {
  let out = "";
  for (let at = 0; at < bytes.length; at += 0x8000) out += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return out;
}

function bytesOf(binary: string): Uint8Array {
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index) & 0xff;
  return out;
}

// The text of the bytes in the charset, or null when the browser has no decoder for it.
export function decodeBytes(bytes: Uint8Array, charset: string): string | null {
  try {
    return new TextDecoder(charset.trim() === "" ? "utf-8" : charset.trim()).decode(bytes);
  } catch {
    return null;
  }
}

// A header value of 8-bit bytes: UTF-8 when the bytes are valid UTF-8 (RFC 6532), else one character for each byte.
function headerText(raw: string): string {
  if (!/[\x80-\xff]/.test(raw)) return raw;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytesOf(raw));
  } catch {
    return raw;
  }
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

function decodeWord(charset: string, encoding: string, text: string): string | null {
  let binary: string;
  if (encoding.toUpperCase() === "B") {
    const decoded = base64Binary(text);
    if (decoded === null) return null;
    binary = decoded;
  } else {
    binary = text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
  // RFC 2231 5: a language can follow the charset after "*".
  return decodeBytes(bytesOf(binary), charset.split("*")[0]!);
}

// The text of a header value with each RFC 2047 encoded word decoded. A word that code cannot decode stays as it is.
export function decodeWords(value: string): string {
  let out = "";
  let last = 0;
  let afterWord = false;
  for (const match of value.matchAll(ENCODED_WORD)) {
    const gap = value.slice(last, match.index);
    const decoded = decodeWord(match[1]!, match[2]!, match[3]!);
    if (!(afterWord && decoded !== null && /^[ \t\r\n]*$/.test(gap))) out += gap;
    out += decoded ?? match[0];
    afterWord = decoded !== null;
    last = match.index + match[0].length;
  }
  return out + value.slice(last);
}

// The base64 text as a binary string, or null. Characters outside the alphabet are ignored (RFC 2045 6.8).
function base64Binary(text: string): string | null {
  let clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  if (clean.length % 4 === 1) clean = clean.slice(0, -1);
  try {
    return atob(clean);
  } catch {
    return null;
  }
}

function quotedPrintable(binary: string): string {
  return binary.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

// The header block and the body of a message or a part. The header block ends at the first empty line. A part that
// starts with an empty line has no headers.
function splitHead(binary: string): { head: string; body: string } {
  const match = /\r?\n\r?\n/.exec(binary);
  if (/^\r?\n/.test(binary)) return { head: "", body: binary.replace(/^\r?\n/, "") };
  if (match === null) return { head: binary, body: "" };
  return { head: binary.slice(0, match.index), body: binary.slice(match.index + match[0].length) };
}

// The header fields by lower-case name, unfolded (RFC 5322 2.2.3). The first field of each name counts.
function readHeaders(head: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of head.replace(/\r?\n(?=[ \t])/g, "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!fields.has(name)) fields.set(name, line.slice(colon + 1).trim());
  }
  return fields;
}

// A structured header value: the first token in lower case, and its parameters by lower-case name. Continuations and
// the extended form of RFC 2231 are joined and decoded.
function readParams(value: string): { token: string; params: Map<string, string> } {
  const items: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]!;
    if (char === "\\" && quoted && index + 1 < value.length) {
      current += char + value[index + 1];
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
      current += char;
    } else if (char === ";" && !quoted) {
      items.push(current);
      current = "";
    } else current += char;
  }
  items.push(current);
  const token = (items.shift() ?? "").trim().toLowerCase();
  const plain = new Map<string, string>();
  const segments = new Map<string, { index: number; extended: boolean; value: string }[]>();
  for (const item of items) {
    const equals = item.indexOf("=");
    if (equals <= 0) continue;
    let key = item.slice(0, equals).trim().toLowerCase();
    let raw = item.slice(equals + 1).trim();
    if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) raw = raw.slice(1, -1).replace(/\\(.)/g, "$1");
    const extended = key.endsWith("*");
    if (extended) key = key.slice(0, -1);
    const part = /^(.*)\*(\d+)$/.exec(key);
    const name = part ? part[1]! : key;
    const list = segments.get(name) ?? [];
    list.push({ index: part ? Number(part[2]) : 0, extended, value: raw });
    segments.set(name, list);
  }
  for (const [name, list] of segments) {
    list.sort((left, right) => left.index - right.index);
    if (!list.some((item) => item.extended)) {
      plain.set(name, list.map((item) => item.value).join(""));
      continue;
    }
    let charset = "utf-8";
    let binary = "";
    list.forEach((item, at) => {
      let text = item.value;
      if (item.extended && at === 0) {
        const pieces = text.split("'");
        if (pieces.length >= 3) {
          charset = pieces[0] || "utf-8";
          text = pieces.slice(2).join("'");
        }
      }
      binary += item.extended ? text.replace(/%([0-9A-Fa-f]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16))) : text;
    });
    plain.set(name, decodeBytes(bytesOf(binary), charset) ?? binary);
  }
  return { token, params: plain };
}

type Leaf = { type: string; charset: string; attachment: boolean; name: string | null; body: Uint8Array };

function transferDecoded(body: string, encoding: string): Uint8Array {
  const kind = encoding.trim().toLowerCase();
  if (kind === "base64") return bytesOf(base64Binary(body) ?? "");
  if (kind === "quoted-printable") return bytesOf(quotedPrintable(body));
  return bytesOf(body);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The leaves of a part, in order. A multipart part gives the leaves of its parts.
function leavesOf(binary: string, depth: number, out: Leaf[]): void {
  if (depth > MAX_PART_DEPTH) return;
  const { head, body } = splitHead(binary);
  const fields = readHeaders(head);
  const type = readParams(fields.get("content-type") ?? "text/plain");
  const disposition = readParams(fields.get("content-disposition") ?? "");
  const boundary = type.params.get("boundary");
  if (type.token.startsWith("multipart/") && boundary !== undefined && boundary !== "") {
    const delimiter = new RegExp(`(?:^|\\r?\\n)--${escapeRegExp(boundary)}(--)?[ \\t]*(?=\\r?\\n|$)`, "g");
    let start = -1;
    for (const match of body.matchAll(delimiter)) {
      if (start !== -1) leavesOf(body.slice(start, match.index).replace(/^\r?\n/, ""), depth + 1, out);
      if (match[1] === "--") return;
      start = match.index + match[0].length;
    }
    // No close delimiter: the last part runs to the end.
    if (start !== -1) leavesOf(body.slice(start).replace(/^\r?\n/, ""), depth + 1, out);
    return;
  }
  const rawName = disposition.params.get("filename") ?? type.params.get("name");
  out.push({
    type: type.token === "" ? "text/plain" : type.token,
    charset: type.params.get("charset") ?? "",
    attachment: disposition.token === "attachment",
    name: rawName === undefined ? null : decodeWords(rawName),
    body: transferDecoded(body, fields.get("content-transfer-encoding") ?? ""),
  });
}

// A body text: line ends as LF, NUL characters removed, blank lines at the start and white space at the end removed.
export function bodyText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  pound: "£",
  euro: "€",
  copy: "©",
  reg: "®",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  deg: "°",
  frac12: "½",
  times: "×",
};

const BLOCK = /<\/?(?:p|div|li|ul|ol|tr|table|tbody|thead|h[1-6]|blockquote|section|article|header|footer|pre|hr|title)\b[^>]*>/gi;

// The text of an HTML body. Code removes the comments, the head, the styles, and the scripts. Each block element and each
// line break starts a new line. Each table cell ends with a column gap of two spaces, as the PDF transcript writes
// columns. The entities are decoded after the tags are removed, so that an entity never makes a tag. Empty lines are
// left out.
export function htmlText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/[ \t\r\n\f]+/g, " ")
    .replace(/<br\b[^>]*>/gi, "\n")
    .replace(BLOCK, "\n")
    .replace(/<\/t[dh]\s*>/gi, "  ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, name: string) => {
      if (name[0] === "#") {
        const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[name.toLowerCase()] ?? match;
    })
    .replace(/ /g, " ");
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
}

const EXTENSION: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "text/plain": ".txt",
  "message/rfc822": ".eml",
};

function headersOf(fields: Map<string, string>): EmailHeaders {
  const headers: EmailHeaders = {};
  for (const key of ["from", "to", "cc", "date", "subject"] as const) {
    const value = fields.get(key);
    if (value !== undefined && value.trim() !== "") headers[key] = decodeWords(headerText(value)).replace(/\s+/g, " ").trim();
  }
  return headers;
}

// True when the first line of the text is a header field: a name of printable ASCII other than ":", then ":".
function startsWithHeader(binary: string): boolean {
  return /^[\x21-\x39\x3b-\x7e]+:/.test(binary);
}

// The email of the bytes of a .eml file, or null when the bytes do not start with a header field.
export function readEml(bytes: Uint8Array): Email | null {
  const binary = binaryString(bytes);
  if (!startsWithHeader(binary)) return null;
  const { head } = splitHead(binary);
  const headers = headersOf(readHeaders(head));
  const leaves: Leaf[] = [];
  leavesOf(binary, 0, leaves);
  const textOf = (leaf: Leaf) => decodeBytes(leaf.body, leaf.charset) ?? decodeBytes(leaf.body, "utf-8") ?? "";
  const isBody = (leaf: Leaf) => !leaf.attachment && leaf.name === null && (leaf.type === "text/plain" || leaf.type === "text/html");
  const plain = leaves.filter((leaf) => isBody(leaf) && leaf.type === "text/plain").map((leaf) => bodyText(textOf(leaf)));
  const html = leaves.filter((leaf) => isBody(leaf) && leaf.type === "text/html").map((leaf) => htmlText(textOf(leaf)));
  const chosen = plain.some((text) => text.trim() !== "") ? plain : html;
  const attachments: EmailAttachment[] = [];
  for (const leaf of leaves) {
    if (isBody(leaf)) continue;
    let name = leaf.name ?? "";
    if (leaf.type === "message/rfc822") {
      if (name === "") {
        const inner = headersOf(readHeaders(splitHead(binaryString(leaf.body)).head)).subject;
        name = inner === undefined || inner === "" ? "attached-email" : inner;
      }
      if (!name.toLowerCase().endsWith(".eml")) name += ".eml";
    }
    if (name === "") name = `attachment-${attachments.length + 1}${EXTENSION[leaf.type] ?? ""}`;
    attachments.push({ name, bytes: leaf.body });
  }
  return { headers, body: chosen.filter((text) => text.trim() !== "").join("\n\n"), attachments };
}

// The transcript of an email: the headers that it has, the names of its attachments, a blank line, then the body.
export function emailTranscript(email: Email): string {
  const { headers } = email;
  const lines: string[] = [];
  const add = (label: string, value: string | undefined) => {
    if (value !== undefined && value !== "") lines.push(`${label}: ${value}`);
  };
  add("From", headers.from);
  add("To", headers.to);
  add("Cc", headers.cc);
  add("Date", headers.date);
  add("Subject", headers.subject);
  if (email.attachments.length > 0) lines.push(`Attachments: ${email.attachments.map((item) => item.name.replace(/\s+/g, " ").trim()).join(", ")}`);
  return `${lines.join("\n")}\n\n${email.body}`;
}
