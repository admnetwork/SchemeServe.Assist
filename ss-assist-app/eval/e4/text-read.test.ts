import { expect, it } from "vitest";
import { specChecklist } from "../../src/domain/build/spec-checklist";
import { sectionsToRead } from "../../src/domain/build/spec-checklist-text";
import { loadE4 } from "./build";

// The calls that list the questions in a text (slice 11 Task 35, Part B), for the E4 specification with tables. Code reads each question
// of it, so the sections with questions make no such call.
it("makes no call for the sections that have the questions", () => {
  const { sections } = loadE4();
  const sectionIds = sections.filter(({ title }) => /^5\.\d/.test(title)).map(({ id }) => id);
  expect(sectionIds).toHaveLength(6);
  expect(sectionsToRead(specChecklist(sections), { pages: [{ sectionIds }] })).toEqual([]);
});
