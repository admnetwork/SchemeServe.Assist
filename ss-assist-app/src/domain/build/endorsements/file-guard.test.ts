import { describe, expect, it, vi } from "vitest";

// The guard of readEndorsementFile: an unexpected error in one section gives a failed section, and the read goes on.
// Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 1, review finding R5.

vi.mock("./markdown", async (importOriginal) => {
  const original = await importOriginal<typeof import("./markdown")>();
  return {
    ...original,
    markdownToHtml: (markdown: string) => {
      if (markdown.includes("THROW")) throw new RangeError("synthetic");
      return original.markdownToHtml(markdown);
    },
  };
});

const { READ_TEXT, readEndorsementFile } = await import("./file");

describe("readEndorsementFile guard", () => {
  it("gives a failed section for a section that throws, and reads the other sections", () => {
    const section = (id: string, wording: string) => `## ${id}: Title\n\n- Type: Memorandum\n- Insurer: Any insurer\n\n${wording}\n\n`;
    const file = readEndorsementFile(section("A1", "Good") + section("B2", "THROW") + section("C3", "Good"));
    expect(file.sections).toMatchObject([
      { ok: true, identifier: "A1" },
      { ok: false, line: 8, reason: READ_TEXT.unexpected },
      { ok: true, identifier: "C3" },
    ]);
  });
});
