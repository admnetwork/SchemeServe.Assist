// The lines that env.AI.toMarkdown() adds to the text of a file (slice 5 Task 18). The convert route and the
// specification read (slice 11 Task 19) both use these rules. The captured shapes are in src/worker/routes/convert.ts.
// - A structural heading: the file-name heading, "## Contents", "## Metadata", or "### Page N".
// - The Metadata section: from its heading to the next heading.
// - An image mark, such as "![]()".

export const STRUCTURAL_HEADING = /^#{1,6}[ \t]+(submission\.(pdf|docx)|contents|metadata|page[ \t]+\d+)[ \t]*$/i;
const METADATA_HEADING = /^#{1,6}[ \t]+metadata[ \t]*$/i;
const ANY_HEADING = /^#{1,6}[ \t]/;
export const IMAGE_MARK = /!\[[^\]]*\]\([^)]*\)/g;

// The text with no image mark, as text.replace(IMAGE_MARK, ""). It reads each sign a fixed count of times. The pattern is very slow for a
// text with many "![" and no end.
export function withoutImages(text: string): string {
  let result = "";
  let [from, close, end] = [0, -1, -1];
  for (let at = text.indexOf("!["); at !== -1; at = text.indexOf("![", at)) {
    if (close < at + 2) close = text.indexOf("]", at + 2);
    if (close === -1) break;
    if (text[close + 1] !== "(") {
      at += 2;
      continue;
    }
    if (end < close + 2) end = text.indexOf(")", close + 2);
    if (end === -1) break;
    result += text.slice(from, at);
    from = at = end + 1;
  }
  return result + text.slice(from);
}

// For each line, true when the line is a structural heading or is in the Metadata section.
export function convertMarks(lines: readonly string[]): boolean[] {
  let inMetadata = false;
  return lines.map((line) => {
    if (ANY_HEADING.test(line)) inMetadata = METADATA_HEADING.test(line);
    return inMetadata || STRUCTURAL_HEADING.test(line);
  });
}
