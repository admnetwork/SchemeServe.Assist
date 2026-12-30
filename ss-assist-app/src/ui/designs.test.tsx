// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOARDS } from "../../test/designs";
import { showBoard } from "../../test/designs/page";

// Each state of `pnpm designs` opens with no error, and each read has an answer (slice 19 Task 1). This test also puts
// test/designs/ in the type check.

vi.mock("../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
  document.body.innerHTML = "";
});

describe("The states of the design pictures", () => {
  it.each(Object.keys(BOARDS))("opens %s", { timeout: 30_000 }, async (id) => {
    const root = document.body.appendChild(document.createElement("div"));
    const shown = await showBoard(root, id);
    close = shown.close;
    expect(shown.unanswered).toEqual([]);
    expect(root.querySelector(".app--workspace")).not.toBeNull();
  });
});
