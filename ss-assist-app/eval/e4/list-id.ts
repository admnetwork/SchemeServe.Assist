// The case id of the call that lists the questions in the text of a section (slice 11 Task 35, Part B): "list~section-7". The eval Worker
// reads it too, so it is apart from build.ts, which loads the specification.
const LIST_ID = /^list~(section-[1-9]\d*)$/;

export const listId = (sectionId: string): string => `list~${sectionId}`;
// The section of the call, or null for another id.
export const listedSection = (caseId: unknown): string | null => (typeof caseId === "string" ? (LIST_ID.exec(caseId)?.[1] ?? null) : null);
