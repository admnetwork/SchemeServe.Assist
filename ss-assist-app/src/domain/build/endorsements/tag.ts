// One reader of HTML tags for the endorsement converter and the body checks, so that both see the same tags as a
// browser does. It follows the tag states of the HTML tokenizer (WHATWG HTML, section 13.2.5):
// - A start tag is "<" and a letter, and an end tag is "</" and a letter.
// - The tag ends at the first ">" outside a quoted attribute value.
// - An attribute name can follow a closing quote with no space between.
// - "<!--" starts a comment that ends at "-->". "<!-->" and "<!--->" are empty comments.
// - Other "<!", "<?", and "</" with no letter start a bogus comment that ends at the next ">".
// Character references in the text are not decoded here.

export type TagAttribute = { name: string; value: string };

export type Tag = {
  start: number;
  end: number;
  kind: "start" | "end" | "comment";
  // Lower case. Empty for a comment.
  name: string;
  selfClosing: boolean;
  attributes: TagAttribute[];
};

// The result at a "<" that starts a tag or a comment that the text does not close.
export const UNCLOSED = "unclosed";

const SPACE = /[\t\n\f\r ]/;
const LETTER = /[a-zA-Z]/;

function isSpace(char: string | undefined): boolean {
  return char !== undefined && SPACE.test(char);
}

function comment(start: number, end: number): Tag {
  return { start, end, kind: "comment", name: "", selfClosing: false, attributes: [] };
}

function bogusComment(text: string, start: number, from: number): Tag | typeof UNCLOSED {
  const close = text.indexOf(">", from);
  return close < 0 ? UNCLOSED : comment(start, close + 1);
}

// The tag or comment that starts at `at`, UNCLOSED when it has no end, or undefined when "<" at `at` is text.
export function readTagAt(text: string, at: number): Tag | typeof UNCLOSED | undefined {
  if (text[at] !== "<") return undefined;
  const next = text[at + 1];
  if (next === "!") {
    if (!text.startsWith("<!--", at)) return bogusComment(text, at, at + 2);
    if (text.startsWith("<!-->", at)) return comment(at, at + 5);
    if (text.startsWith("<!--->", at)) return comment(at, at + 6);
    const close = text.indexOf("-->", at + 4);
    return close < 0 ? UNCLOSED : comment(at, close + 3);
  }
  if (next === "?") return bogusComment(text, at, at + 2);
  let index = at + 1;
  let kind: Tag["kind"] = "start";
  if (next === "/") {
    const after = text[at + 2];
    if (after === undefined) return UNCLOSED;
    if (after === ">") return comment(at, at + 3);
    if (!LETTER.test(after)) return bogusComment(text, at, at + 2);
    kind = "end";
    index = at + 2;
  } else if (next === undefined || !LETTER.test(next)) {
    return undefined;
  }

  let name = "";
  while (index < text.length && !isSpace(text[index]) && text[index] !== "/" && text[index] !== ">") {
    name += text[index];
    index += 1;
  }
  const attributes: TagAttribute[] = [];
  let selfClosing = false;
  for (;;) {
    const char = text[index];
    if (char === undefined) return UNCLOSED;
    if (isSpace(char)) {
      index += 1;
      continue;
    }
    if (char === "/") {
      selfClosing = text[index + 1] === ">";
      index += 1;
      continue;
    }
    if (char === ">") return { start: at, end: index + 1, kind, name: name.toLowerCase(), selfClosing, attributes };
    selfClosing = false;
    // The first character of a name can be "=".
    let attributeName = char;
    index += 1;
    while (index < text.length && !isSpace(text[index]) && !"/>=".includes(text[index])) {
      attributeName += text[index];
      index += 1;
    }
    while (isSpace(text[index])) index += 1;
    let value = "";
    if (text[index] === "=") {
      index += 1;
      while (isSpace(text[index])) index += 1;
      const quote = text[index];
      if (quote === '"' || quote === "'") {
        const close = text.indexOf(quote, index + 1);
        if (close < 0) return UNCLOSED;
        value = text.slice(index + 1, close);
        index = close + 1;
      } else {
        while (index < text.length && !isSpace(text[index]) && text[index] !== ">") {
          value += text[index];
          index += 1;
        }
      }
    }
    attributes.push({ name: attributeName.toLowerCase(), value });
  }
}

// The next tag or comment at or after `from`. A "<" that does not start one, or that starts one with no end, is text.
export function nextTag(text: string, from: number): Tag | undefined {
  for (let at = text.indexOf("<", from); at >= 0; at = text.indexOf("<", at + 1)) {
    const tag = readTagAt(text, at);
    if (tag !== undefined && tag !== UNCLOSED) return tag;
  }
  return undefined;
}

// Each tag and comment of the text in order, as a browser reads them.
export function* tagsOf(text: string, from = 0): Generator<Tag> {
  for (let tag = nextTag(text, from); tag; tag = nextTag(text, tag.end)) yield tag;
}
