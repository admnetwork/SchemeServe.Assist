import { describe, expect, it, vi } from "vitest";
import { FakeAi } from "../test/fake-ai";
import worker from "./worker";

// Review O-b of 2026-11-28: the eval Worker refuses a page request with no room for the output, as the act route does
// (413). The option limits keep the room above zero, so this test gives readPageRequest no room.
vi.mock("../src/worker/prompts/read-page", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/worker/prompts/read-page")>();
  return { ...actual, readPageRequest: (image: string, options: readonly string[]) => ({ ...actual.readPageRequest(image, options), maxTokens: 0 }) };
});

const PNG = `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4))}`;

describe("eval worker, POST /read-page with no room for the output", () => {
  it("gives 413, and calls no model", async () => {
    const ai = new FakeAi([]);
    const request = new Request("http://localhost:8790/read-page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caseId: "vision~page-1", image: PNG, options: [] }),
    });
    const response = await worker.fetch(request, { AI: ai, AI_MODEL: "@cf/zai-org/glm-5.3" });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too_large_for_model" });
    expect(ai.calls).toEqual([]);
  });
});
