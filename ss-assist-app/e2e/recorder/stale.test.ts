import { describe, expect, it } from "vitest";
import { callKey, partHashes, type ModelCall } from "./key";
import { staleReport, type RecordedCall } from "./stale";
import { extractFactsBody, FACTS, mapSubmissionBody, misfitBody, modelCallOf, OTHER_PNG, readPageBody } from "./sample-requests";

// The stale report of a replay miss (slice 5 Task 28). It compares the parts of the request with the nearest recording of
// the same call kind, and names each part that changed. All requests are synthetic and come from the real act route.

async function recorded(call: ModelCall, file = "recording.json"): Promise<RecordedCall> {
  return { file, key: await callKey(call), parts: await partHashes(call) };
}

async function reportFor(miss: ModelCall, recordings: ModelCall[]): Promise<string> {
  return staleReport({ key: await callKey(miss), parts: await partHashes(miss) }, await Promise.all(recordings.map((call, index) => recorded(call, `recording-${index + 1}.json`))));
}

function withSystem(call: ModelCall, text: string): ModelCall {
  const copy = structuredClone(call);
  (copy.inputs.messages as { content: unknown }[])[0]!.content = text;
  return copy;
}

function withEffort(call: ModelCall, effort: string): ModelCall {
  const copy = structuredClone(call);
  copy.inputs.reasoning_effort = effort;
  return copy;
}

describe("staleReport", () => {
  describe("extract-facts", () => {
    it("names the system prompt", async () => {
      const call = await modelCallOf(extractFactsBody());
      const report = await reportFor(withSystem(call, "A changed synthetic rule."), [call]);
      expect(report).toMatch(/^stale recording: /);
      expect(report).toContain("extract-facts");
      expect(report).toContain("the system prompt");
      expect(report).not.toContain("the transcript");
      expect(report).not.toContain("the settings");
    });

    it("names the transcript", async () => {
      const call = await modelCallOf(extractFactsBody());
      const report = await reportFor(await modelCallOf(extractFactsBody("A changed synthetic submission.")), [call]);
      expect(report).toContain("the transcript");
      expect(report).not.toContain("the system prompt");
    });

    it("names the settings for a change to the effort", async () => {
      const call = await modelCallOf(extractFactsBody());
      const report = await reportFor(withEffort(call, "max"), [call]);
      expect(report).toContain("the settings");
      expect(report).not.toContain("the transcript");
      expect(report).not.toContain("the system prompt");
    });
  });

  describe("map-submission", () => {
    it("names the system prompt", async () => {
      const call = await modelCallOf(mapSubmissionBody());
      const report = await reportFor(withSystem(call, "A changed synthetic rule."), [call]);
      expect(report).toContain("map-submission");
      expect(report).toContain("the system prompt");
      expect(report).not.toContain("the curated context");
    });

    it("names the transcript", async () => {
      const call = await modelCallOf(mapSubmissionBody());
      const report = await reportFor(await modelCallOf(mapSubmissionBody({ submission: "A changed synthetic submission. Cover starts on 1 June 2026. The property is a detached house." })), [call]);
      expect(report).toContain("the transcript");
      expect(report).not.toContain("the curated context");
      expect(report).not.toContain("the system prompt");
    });

    it("names the curated context for a change to the facts", async () => {
      const call = await modelCallOf(mapSubmissionBody());
      const facts = FACTS.map((fact) => (fact.id === "fact-2" ? { ...fact, label: "Type of property" } : fact));
      const report = await reportFor(await modelCallOf(mapSubmissionBody({ facts })), [call]);
      expect(report).toContain("the curated context");
      expect(report).not.toContain("the transcript");
    });

    it("names the settings for a change to the schema", async () => {
      const call = await modelCallOf(mapSubmissionBody());
      const other = structuredClone(call);
      (other.inputs.response_format as { json_schema: { strict: boolean } }).json_schema.strict = false;
      const report = await reportFor(other, [call]);
      expect(report).toContain("the settings");
      expect(report).not.toContain("the curated context");
    });

    it("names the unit, and compares with the recording of the same unit first", async () => {
      const call = await modelCallOf(mapSubmissionBody());
      const key = await callKey(call);
      const report = await reportFor(withSystem(call, "A changed synthetic rule."), [await modelCallOf(extractFactsBody()), call]);
      expect(report).toContain(`unit ${key.unit}`);
      expect(report).toContain("recording-2.json");
    });
  });

  describe("choose-option", () => {
    it("names the instructions as the system prompt, the evidence as the transcript, and the options as the context", async () => {
      const call = await modelCallOf(misfitBody());
      const instructions = structuredClone(call);
      (instructions.inputs.questions as { answer: { instructions: string } }).answer.instructions = "Changed synthetic instructions.";
      expect(await reportFor(instructions, [call])).toContain("the system prompt");
      const evidence = await reportFor(await modelCallOf(misfitBody({ evidence: "Main roof | Changed synthetic evidence" })), [call]);
      expect(evidence).toContain("the transcript");
      expect(evidence).not.toContain("the curated context");
      const options = await reportFor(await modelCallOf(misfitBody({ options: ["Slate", "Thatch - Reed", "Tile"] })), [call]);
      expect(options).toContain("the curated context");
      expect(options).not.toContain("the transcript");
    });
  });

  describe("read-page", () => {
    it("names the system prompt, the page image, and the option words as the context", async () => {
      const call = await modelCallOf(readPageBody());
      expect(await reportFor(withSystem(call, "A changed synthetic rule."), [call])).toContain("the system prompt");
      const image = await reportFor(await modelCallOf(readPageBody({ image: OTHER_PNG })), [call]);
      expect(image).toContain("the page image");
      expect(image).not.toContain("the curated context");
      const options = await reportFor(await modelCallOf(readPageBody({ options: ["Monitored", "None"] })), [call]);
      expect(options).toContain("the curated context");
    });
  });

  it("names the settings for a change to a message field other than role and content", async () => {
    const call = await modelCallOf(extractFactsBody());
    const other = structuredClone(call);
    (other.inputs.messages as Record<string, unknown>[])[1]!.name = "synthetic-name";
    const report = await reportFor(other, [call]);
    expect(report).toContain("the settings");
    expect(report).not.toContain("no part that the key splits");
  });

  it("says so when no recording has the same call kind", async () => {
    const report = await reportFor(await modelCallOf(readPageBody()), [await modelCallOf(extractFactsBody())]);
    expect(report).toMatch(/^stale recording: /);
    expect(report).toContain("no recording of the call kind read-page");
  });

  it("names the nearest recording when two recordings have the same kind", async () => {
    const call = await modelCallOf(extractFactsBody());
    const far = await modelCallOf(extractFactsBody("A far synthetic submission."));
    const report = await reportFor(withSystem(call, "A changed synthetic rule."), [withEffort(far, "max"), call]);
    expect(report).toContain("recording-2.json");
    expect(report).not.toContain("the transcript");
  });
});
