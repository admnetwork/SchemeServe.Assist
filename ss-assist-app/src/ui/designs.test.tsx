// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOARDS } from "../../test/designs";
import { showBoard } from "../../test/designs/page";

// Each state of `pnpm designs` opens with no error, and each read has an answer (slice 19 Task 1). This test also puts
// test/designs/ in the type check.

vi.mock("../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
  document.body.innerHTML = "";
});

// A board opens on the way to another board when it has the same page and answers, and its steps are the first steps of
// the other one. Each step waits for its result, so the longer board then checks both.
function opensOnTheWayTo(id: string, other: string): boolean {
  const [a, b] = [BOARDS[id], BOARDS[other]];
  return a.environment === b.environment && a.answers === b.answers && a.target === b.target && a.steps.every((step, index) => step === b.steps[index]);
}

// A run of the large bundle is too slow for jsdom. `pnpm designs` opens these boards, with the same checks.
const ALL = Object.keys(BOARDS).filter((id) => !BOARDS[id].isLargeRun);
const LONGEST = ALL.filter((id, index) => !ALL.some((other, at) => other !== id && opensOnTheWayTo(id, other) && (at < index || !opensOnTheWayTo(other, id))));

describe("The states of the design pictures", () => {
  it("open each board, or a longer board that has its steps", () => {
    expect(ALL.filter((id) => !LONGEST.some((other) => opensOnTheWayTo(id, other)))).toEqual([]);
  });

  it.each(LONGEST)("opens %s", { timeout: 30_000 }, async (id) => {
    const root = document.body.appendChild(document.createElement("div"));
    const shown = await showBoard(root, id);
    close = shown.close;
    expect(shown.unanswered).toEqual([]);
    expect(root.querySelector(".app--workspace")).not.toBeNull();
  });
});
