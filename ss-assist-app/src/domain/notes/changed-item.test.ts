import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/chat-reads";
import type { OneChange } from "../change/one-change";
import { parseQuestionSet } from "../question-set/parse";
import { changedItem } from "./changed-item";

// The item of "Why this change?" after a save (slice 13 Task 29). set is the set that the save wrote.

const parsed = parseQuestionSet(validSet());
if (!parsed.ok) throw new Error("The fixture does not parse.");
const { set } = parsed;
const [page] = set.questionPages;
const SCHEME = { item: { kind: "scheme", id: "55" }, name: "Synthetic cargo" };
const rename = (formName: string, newName: string, column?: string) => ({ op: "change-system-id" as const, formName, newName, ...(column ? { column } : {}) });
const group = (...changes: ReturnType<typeof rename>[]): OneChange => ({ op: "change-system-ids", items: changes.map((change, index) => ({ item: index + 1, change })) });

describe("changedItem", () => {
  it.each<[string, OneChange, { kind: string; id: string }]>([
    ["a changed question", { op: "update-question", formName: "ShopName", field: "required", value: true }, { kind: "question", id: "ShopName" }],
    ["the new system id of one question", group(rename("OldName", "ShopName")), { kind: "question", id: "ShopName" }],
    ["the question of a renamed column", group(rename("ShopName", "New", "Old")), { kind: "question", id: "ShopName" }],
    ["a new page", { op: "add-page", page: { questionPageId: page.questionPageId!, pageTitle: "Made-up", stubTitle: "" }, after: null }, { kind: "page", id: page.questionPageId! }],
    ["the scheme for more than one system id", group(rename("A", "ShopName"), rename("B", "ShopType")), SCHEME.item],
    ["the scheme for a removed question", { op: "remove-question", formName: "Gone" }, SCHEME.item],
    ["the scheme for a question that the set does not have", { op: "update-question", formName: "Gone", field: "required", value: true }, SCHEME.item],
    ["the scheme for an insurer", { op: "scheme.add-insurer", insurerName: "Made-up" }, SCHEME.item],
  ])("is %s", (_, change, item) => {
    expect(changedItem(change, set, { schemeId: 55, name: "Synthetic cargo" }).item).toEqual(item);
  });
});
