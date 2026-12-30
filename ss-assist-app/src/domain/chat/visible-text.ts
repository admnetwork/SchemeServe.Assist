// A text with no character that a person cannot see (slice 13 Task 16). A pasted text can hold hidden words in such characters, such as
// Unicode tags, and a model can read them. The page shows the text above Confirm, so the text must be all that the scheme edit gets.

// A line end, or a control character that is no tab and no new line.
const LINE_END = /\r\n?/g;
const CONTROL = /[^\P{Cc}\n\t]/gu;
// The flags of England, Scotland, and Wales use tags. No other tag is a part of a normal text.
const HARD = /(\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})|[\u{AD}\u{34F}\u{180E}\u{200B}\u{202A}-\u{202E}\u{2060}-\u{206F}\u{FEFF}\u{FFF9}-\u{FFFB}\u{E0000}-\u{E00FF}\u{E01F0}-\u{E0FFF}]/gu;
// A selector for a form of a Chinese or Japanese character. After another character it can only hide something.
const FORM = /(?<!\p{Script=Han})[\u{FE00}-\u{FE0D}\u{E0100}-\u{E01EF}]/gu;
// Joiners, direction marks, and variation selectors. Emoji and some languages need one of them, or a selector and then a joiner.
// More of them in a row can only hide something.
const SOFT = /[\u{61C}\u{200C}-\u{200F}\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]+/gu;
const NORMAL = /^(?:.|\u{FE0F}\u{200D})$/u;

export function visibleText(text: string): string {
  return text
    .replace(LINE_END, "\n")
    .replace(CONTROL, "")
    .replace(HARD, (_all, flag: string | undefined) => flag ?? "")
    .replace(FORM, "")
    .replace(SOFT, (run) => (NORMAL.test(run) ? run : ""));
}
