// The lines that env.AI.toMarkdown() adds to the text of a file (slice 5 Task 18). The convert route and the
// specification read (slice 11 Task 19) both use these rules. The captured shapes are in src/worker/routes/convert.ts.
// - A structural heading: the file-name heading, "## Contents", "## Metadata", or "### Page N".
// - The Metadata section: from its heading to the next heading.
// - An image mark, such as "![]()".

export const STRUCTURAL_HEADING = /^#{1,6}[ \t]+(submission\.(pdf|docx)|contents|metadata|page[ \t]+\d+)[ \t]*$/i;
const METADATA_HEADING = /^#{1,6}[ \t]+metadata[ \t]*$/i;
const ANY_HEADING = /^#{1,6}[ \t]/;
export const IMAGE_MARK = /!\[[^\]]*\]\([^)]*\)/g;

// For each line, true when the line is a structural heading or is in the Metadata section.
export function convertMarks(lines: readonly string[]): boolean[] {
  let inMetadata = false;
  return lines.map((line) => {
    if (ANY_HEADING.test(line)) inMetadata = METADATA_HEADING.test(line);
    return inMetadata || STRUCTURAL_HEADING.test(line);
  });
}
