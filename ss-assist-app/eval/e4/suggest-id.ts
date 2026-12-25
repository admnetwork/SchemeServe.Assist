// The case id of the suggestion call of one part (slice 11 Task 34): "suggest~section-1~section-9", with the first and the last
// section of the part. A piece of a long section has its number after a dot: "section-9.2". The eval Worker reads it too.

const SUGGEST_ID = /^suggest~section-\d+(?:\.\d+)?~section-\d+(?:\.\d+)?$/;
export const isSuggestId = (caseId: unknown): caseId is string => typeof caseId === "string" && SUGGEST_ID.test(caseId);
export const suggestIdOf = ({ id }: { id: string }): string => `suggest~${id}`;
