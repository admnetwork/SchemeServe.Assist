import { tagsOf } from "./tag";

// The wording view of an endorsement body, for the load review (plan Task 3, the note from the Task 1 review).
// The repo has no HTML sanitiser, and the plan allows no new dependency. So the UI never renders the HTML of a file as
// HTML. This module turns the body into a tree of the allowed tags and plain text, and the UI makes a React element for
// each node. React escapes the text.
// - The allowed tags are the tags that the converter writes as Markdown: p, br, strong, b, em, ol, ul, and li. Also
//   div and span, which the real bodies use, with no attribute.
// - The allowed attributes are type and start on ol, and value on li, with valid values only.
// - Each other tag and attribute is dropped. The text inside it stays as text.
// The exact HTML that the write saves shows beside the view as text.

export const WORDING_TAGS = ["p", "br", "strong", "b", "em", "ol", "ul", "li", "div", "span"] as const;
export type WordingTag = (typeof WORDING_TAGS)[number];

export type WordingAttributes = { type?: "1" | "a" | "A" | "i" | "I"; start?: number; value?: number };

export type WordingNode = { kind: "text"; text: string } | { kind: "element"; tag: WordingTag; attributes: WordingAttributes; children: WordingNode[] };

type Element = Extract<WordingNode, { kind: "element" }>;

const ALLOWED: ReadonlySet<string> = new Set(WORDING_TAGS);
const LIST_TYPES: ReadonlySet<string> = new Set(["1", "a", "A", "i", "I"]);
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function charOf(code: number): string {
  if (!Number.isSafeInteger(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
  return String.fromCodePoint(code);
}

// The common character references. Another named reference stays as it is.
function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex: string | undefined, digits: string | undefined, name: string | undefined) => {
    if (hex !== undefined) return charOf(Number.parseInt(hex, 16));
    if (digits !== undefined) return charOf(Number(digits));
    return NAMED[(name ?? "").toLowerCase()] ?? all;
  });
}

function integer(value: string): number | undefined {
  return /^-?\d{1,9}$/.test(value.trim()) ? Number(value.trim()) : undefined;
}

function attributesOf(tag: WordingTag, attributes: readonly { name: string; value: string }[]): WordingAttributes {
  const result: WordingAttributes = {};
  for (const { name, value } of attributes) {
    if (tag === "ol" && name === "type" && LIST_TYPES.has(value)) result.type = value as WordingAttributes["type"];
    if (tag === "ol" && name === "start" && integer(value) !== undefined) result.start = integer(value);
    if (tag === "li" && name === "value" && integer(value) !== undefined) result.value = integer(value);
  }
  return result;
}

export function wordingNodes(html: string): WordingNode[] {
  const root: WordingNode[] = [];
  const open: Element[] = [];
  const children = () => (open.length === 0 ? root : open[open.length - 1].children);
  const addText = (text: string) => {
    if (text !== "") children().push({ kind: "text", text: decode(text) });
  };
  let at = 0;
  for (const tag of tagsOf(html)) {
    addText(html.slice(at, tag.start));
    at = tag.end;
    if (tag.kind === "comment" || !ALLOWED.has(tag.name)) continue;
    const name = tag.name as WordingTag;
    if (tag.kind === "start") {
      const element: Element = { kind: "element", tag: name, attributes: attributesOf(name, tag.attributes), children: [] };
      children().push(element);
      if (name !== "br" && !tag.selfClosing) open.push(element);
      continue;
    }
    // An end tag closes its element and each element inside it. An end tag with no open element is dropped.
    const index = open.map((element) => element.tag).lastIndexOf(name);
    if (index >= 0) open.length = index;
  }
  addText(html.slice(at));
  return root;
}
