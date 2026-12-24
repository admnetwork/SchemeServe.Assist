import { describe, expect, it } from "vitest";
import { MAX_NAMES, MAX_NAMES_BYTES } from "../../domain/voice/transcribe";
import { transcribePrompt } from "./transcribe";

describe("transcribePrompt", () => {
  it("puts the names after the insurance terms, because Whisper keeps the end of a long prompt", () => {
    const prompt = transcribePrompt(["Roof type", "Trade"]);
    expect(prompt).toMatch(/bordereau.*Names: Roof type, Trade\.$/);
  });

  it("holds every name when the page sends the most names", () => {
    const names = Array.from({ length: MAX_NAMES }, (_, index) => `N${index}`);
    expect(transcribePrompt(names).endsWith(`Names: ${names.join(", ")}.`)).toBe(true);
  });

  it("has only the terms when the page sends no names", () => {
    expect(transcribePrompt([])).toContain("endorsement");
    expect(transcribePrompt([])).not.toContain("Names");
  });

  // Whisper keeps the last 223 tokens, and a token has at least one byte. The terms have 43 tokens in the tokenizer of
  // Whisper (multilingual.tiktoken, measured on 2026-12-24). So the rest can have at most 180 bytes, in any script.
  it("keeps the terms with the most names that the request can hold", () => {
    const bytes = (names: readonly string[]) => new TextEncoder().encode(transcribePrompt(names)).length;
    const most = ["a".repeat(MAX_NAMES_BYTES - MAX_NAMES + 1), ...Array.from({ length: MAX_NAMES - 1 }, () => "a")];
    expect(bytes(most) - bytes([])).toBeLessThanOrEqual(180);
    // A change of the terms needs a new count of the tokens.
    expect(bytes([])).toBe(167);
  });
});
