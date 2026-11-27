import { describe, expect, it } from "vitest";
import { MODEL_WINDOW_TOKENS as WORKER_WINDOW } from "../../worker/routes/act";
import { MODEL_WINDOW_TOKENS } from "./mapping-run";

describe("the model window of the browser slicer", () => {
  it("is the window that the act route checks", () => {
    expect(MODEL_WINDOW_TOKENS).toBe(WORKER_WINDOW);
  });
});
