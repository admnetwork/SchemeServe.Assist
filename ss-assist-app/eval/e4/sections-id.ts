// The case id of the call that finds the sections of a specification with no heading (slice 11 Task 35). The eval Worker reads it too, so
// it is apart from build.ts, which loads the specification.
export const E4_SECTIONS_ID = "sections";
// The case id of the call of one part of a long text, from 1: "sections~2".
export const sectionsId = (index: number, count: number): string => (count === 1 ? E4_SECTIONS_ID : `${E4_SECTIONS_ID}~${index + 1}`);
export const isSectionsId = (caseId: unknown): caseId is string => typeof caseId === "string" && /^sections(~[1-9]\d*)?$/.test(caseId);
