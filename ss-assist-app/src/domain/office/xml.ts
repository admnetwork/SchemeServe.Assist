// Text as XML for the Office writers (slice 13 Tasks 31 and 45).

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// The marks of XML, the characters that a parser changes, and the characters that XML 1.0 does not permit.
// With the u flag, \p{Cs} matches a lone surrogate only, and not a pair.
const CHANGED = /[&<>"\u0000-\u001F\uFFFE\uFFFF]|\p{Cs}/gu;

const REFERENCES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\t": "&#9;", "\n": "&#10;", "\r": "&#13;" };

// The text for the content of an element, or for an attribute value in double quotes. A parser gives the same text back.
// One exception: XML 1.0 has no form for some characters (https://www.w3.org/TR/xml/#charsets). These are the control
// characters below U+0020 other than tab, line feed, and carriage return, a lone surrogate, U+FFFE, and U+FFFF. Each one
// becomes U+FFFD, the replacement character, so the reader sees that a character is not there.
export function xmlText(text: string): string {
  return text.replace(CHANGED, (character) => REFERENCES[character] ?? "\uFFFD");
}
