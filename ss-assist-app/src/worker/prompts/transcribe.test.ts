import { describe, expect, it } from "vitest";
import { MAX_NAMES_CHARACTERS } from "../../domain/voice/transcribe";
import { transcribePrompt } from "./transcribe";

describe("transcribePrompt", () => {
  it("puts the names after the insurance terms, because Whisper keeps the end of a long prompt", () => {
    const prompt = transcribePrompt(["Roof type", "Trade"]);
    expect(prompt).toMatch(/bordereau.*Names: Roof type, Trade\.$/);
  });

  it("has only the terms when the page sends no names", () => {
    expect(transcribePrompt([])).toContain("endorsement");
    expect(transcribePrompt([])).not.toContain("Names");
  });

  // Whisper keeps the last 223 tokens. English text has about 4 characters for each token, and made-up names have fewer.
  it("stays under 223 tokens at 2.5 characters for each token", () => {
    expect(transcribePrompt(["a".repeat(MAX_NAMES_CHARACTERS)]).length / 2.5).toBeLessThan(223);
  });
});
