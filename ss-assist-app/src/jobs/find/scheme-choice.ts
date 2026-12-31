import type { QuestionSetVersion } from "../../client/schemes";

// The scheme and the version of its question set that a person opens.
export type SchemeChoice = { schemeId: number; name: string; version: QuestionSetVersion };

export const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "published", label: "Published" },
];
