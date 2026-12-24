import { describe, expect, it } from "vitest";
import { itemKey, parseItemKey, savedAtText, validSavedAt } from "./note";

describe("the key of an item", () => {
  it.each([
    [{ kind: "scheme", id: "410" }, "scheme:410"],
    [{ kind: "page", id: "PageBuildings" }, "page:PageBuildings"],
    [{ kind: "question", id: "RoofAge" }, "question:RoofAge"],
    [{ kind: "question", id: "Roof:Age (years)" }, "question:Roof:Age (years)"],
    [{ kind: "rule", id: "1234" }, "rule:1234"],
    [{ kind: "endorsement", id: "77" }, "endorsement:77"],
  ] as const)("goes from %j to %s and back", (item, key) => {
    expect(itemKey(item)).toBe(key);
    expect(parseItemKey(key)).toEqual(item);
  });

  it.each(["", "rule", "rule:", "rule:0", "rule:12a", "rule:01", "Rule:12", "option:3", "question:", "question: ", "question:\u4e2d", `question:${"a".repeat(892)}`, " rule:12"])(
    "refuses %j",
    (key) => expect(parseItemKey(key)).toBeUndefined(),
  );

  it("takes a key of 900 characters", () => {
    expect(parseItemKey(`question:${"a".repeat(891)}`)).toEqual({ kind: "question", id: "a".repeat(891) });
  });
});

describe("the time of a save", () => {
  it("is ISO text to the minute, in UTC", () => {
    expect(savedAtText(new Date("2026-12-24T10:15:59.999Z"))).toBe("2026-12-24T10:15Z");
    expect(validSavedAt("2026-12-24T10:15Z")).toBe(true);
  });

  it.each(["", "2026-12-24T10:15:30Z", "24/12/2026 10:15:30", "2026-02-30T10:15Z", "2026-12-24T25:15Z", "2026-12-24T10:15"])("refuses %j", (text) =>
    expect(validSavedAt(text)).toBe(false),
  );
});
