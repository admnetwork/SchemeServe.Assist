// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useForms } from "./useForms";

// When a draft of the chat goes away (slice 13 Task 23). report.test.tsx and chat-privacy.test.tsx test it in the app. All
// texts and ids are made up.

const DRAFT = { wanted: "Open the case.", happened: "Nothing.", expected: "The case." };
const NONE = { wanted: "", happened: "", expected: "" };
type At = { schemeId?: number; caseId?: number; caseShared?: boolean };

afterEach(cleanup);

// The report after each step. A step is a change of what is open. own is true when the person changed the draft.
function after(first: At, steps: At[], own = false) {
  const { result, rerender } = renderHook((at: At) => useForms(() => true, at), { initialProps: first });
  act(() => void result.current.byTool.openReport(DRAFT));
  if (own) act(() => result.current.report.setWords({ ...DRAFT, wanted: "My words" }));
  for (const step of steps) rerender(step);
  return result.current.report;
}

describe("a draft that the person did not change", () => {
  it.each<[string, At, At[]]>([
    ["another case opens", { schemeId: 55, caseId: 1 }, [{ schemeId: 55, caseId: 2 }]],
    ["another case opens after a close", { schemeId: 55, caseId: 1 }, [{ schemeId: 55 }, { schemeId: 55, caseId: 2 }]],
    ["a case closes that the chat could read", { schemeId: 55, caseId: 1, caseShared: true }, [{ schemeId: 55 }]],
    ["a case closes that the chat could read before", { schemeId: 55, caseId: 1, caseShared: true }, [{ schemeId: 55, caseId: 1 }, { schemeId: 55 }]],
    ["the first case opens, and then another one", { schemeId: 55 }, [{ schemeId: 55, caseId: 1 }, { schemeId: 55, caseId: 2 }]],
    ["another scheme opens", { schemeId: 55 }, [{ schemeId: 66 }]],
    ["another scheme opens after a close", { schemeId: 55 }, [{}, { schemeId: 66 }]],
    ["the first scheme opens, and then another one", {}, [{ schemeId: 55 }, { schemeId: 66 }]],
  ])("goes away when %s", (_label, first, steps) => {
    expect(after(first, steps)).toMatchObject({ words: NONE, byChat: false, older: false });
  });

  it.each<[string, At, At[]]>([
    ["the first case opens", { schemeId: 55 }, [{ schemeId: 55, caseId: 1 }]],
    ["a case closes that the chat could not read", { schemeId: 55, caseId: 1 }, [{ schemeId: 55 }]],
    ["the same case opens again", { schemeId: 55, caseId: 1 }, [{ schemeId: 55 }, { schemeId: 55, caseId: 1 }]],
    ["the first scheme opens", {}, [{ schemeId: 55 }]],
    ["the same scheme opens again", { schemeId: 55 }, [{}, { schemeId: 55 }]],
  ])("stays when %s", (_label, first, steps) => {
    expect(after(first, steps)).toMatchObject({ words: DRAFT, byChat: true, older: false });
  });

  it("stays when it is from the time after a close, and a case opens", () => {
    const { result, rerender } = renderHook((at: At) => useForms(() => true, at), { initialProps: { schemeId: 55, caseId: 1 } as At });
    rerender({ schemeId: 55 });
    act(() => void result.current.byTool.openReport(DRAFT));
    rerender({ schemeId: 55, caseId: 2 });
    expect(result.current.report.words).toEqual(DRAFT);
  });
});

it.each<[string, At, At[]]>([
  ["another case opens", { caseId: 1 }, [{ caseId: 2 }]],
  ["a case closes that the chat could read", { caseId: 1, caseShared: true }, [{}]],
])("keeps the words of the person when %s, and marks them", (_label, first, steps) => {
  expect(after(first, steps, true)).toMatchObject({ words: { ...DRAFT, wanted: "My words" }, older: true });
});
