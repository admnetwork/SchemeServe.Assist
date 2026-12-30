// The limits of the names and titles in the name index of a specification build (specNameIndex in spec-build.ts). The
// body of a section call holds the index, and the act route refuses a body that breaks a limit (readBuildPageInput in
// src/worker/prompts/build-page.ts). So the build refuses such a name before it goes in the set. Without that check, the
// call of each later section would get a 400, and the build could not go on.

export const MAX_INDEX_NAME_CHARS = 200;
export const MAX_PAGE_TITLE_CHARS = 200;
// The limit of a section title in the body of a plan call and of a section call.
export const MAX_SECTION_TITLE_CHARS = 500;
// The highest count of sections of a plan call. It is also the size of the enum of section ids in the strict schema. The only
// proof that Workers AI accepts a strict enum is E3 runs 6 and 7, with 9 to 86 ids in each enum (docs/model-results.md, "E3 runs
// 4 to 7, the silent drops"). 300 is a provisional limit. The E4 run of Task 23 sets the final value.
export const MAX_PLAN_SECTIONS = 300;

const CONTROL = /[\u0000-\u001f\u007f]/;

// A form name or a page id: text that is not blank, with no control character.
export function isIndexName(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= MAX_INDEX_NAME_CHARS && !CONTROL.test(value);
}

// The title of a page. It may be empty, because a page of the set can have no title.
export function isIndexTitle(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_PAGE_TITLE_CHARS && !CONTROL.test(value);
}
