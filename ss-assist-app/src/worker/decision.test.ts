import { describe, expect, it } from "vitest";
import { FakeAi, clefChoiceReply, platformError } from "../../test/fake-ai";
import { CLEF, CLEF_FLASH, CONTEXT_WINDOW, stateTokenBound, type DecisionRequest } from "./decision";
import { ModelError, workersAiDecider, type ModelErrorKind } from "./model";

const ANSWERS = { Quoted: "The case has a quote.", "On Cover": null, Declined: "The insurer declined the case." };
const PROBABILITIES = { Quoted: 0.1, "On Cover": 0.85, Declined: 0.05 };

function request(overrides: Partial<DecisionRequest> = {}): DecisionRequest {
  return { model: CLEF, state: "Put the case on cover.", instructions: "Which status does the person ask for?", answers: ANSWERS, ...overrides };
}

function clock(...times: number[]): () => number {
  return () => times.shift() ?? 0;
}

async function kindOf(promise: Promise<unknown>): Promise<ModelErrorKind> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ModelError);
    return (error as ModelError).kind;
  }
  throw new Error("The call did not fail.");
}

async function replyKind(reply: unknown): Promise<ModelErrorKind> {
  const ai = new FakeAi([{ reply }]);
  return kindOf(workersAiDecider({ AI: ai }).decide(request()));
}

describe("workersAiDecider", () => {
  it("sends the model selector, the state, and one choice question to Clef", async () => {
    const ai = new FakeAi([{ reply: clefChoiceReply(PROBABILITIES) }]);
    await workersAiDecider({ AI: ai }).decide(request());
    expect(ai.calls).toEqual([
      {
        model: "@cf/cloudflare/clef",
        inputs: {
          model: "clef",
          state: "Put the case on cover.",
          questions: { answer: { type: "choice", instructions: "Which status does the person ask for?", criteria: ANSWERS } },
        },
      },
    ]);
  });

  it("sends the clef-flash selector to Clef-flash", async () => {
    const ai = new FakeAi([{ reply: clefChoiceReply(PROBABILITIES, { model: "clef-flash" }) }]);
    await workersAiDecider({ AI: ai }).decide(request({ model: CLEF_FLASH }));
    expect(ai.calls[0]!.model).toBe("@cf/cloudflare/clef-flash");
    expect(ai.calls[0]!.inputs.model).toBe("clef-flash");
  });

  it("sends a structured state as it is", async () => {
    const ai = new FakeAi([{ reply: clefChoiceReply(PROBABILITIES) }]);
    const state = { text: "Put the case on cover.", currentStatus: "Quoted" };
    await workersAiDecider({ AI: ai }).decide(request({ state }));
    expect(ai.calls[0]!.inputs.state).toEqual(state);
  });

  it("gives each answer with its probability for a valid reply", async () => {
    const ai = new FakeAi([{ reply: clefChoiceReply(PROBABILITIES, { inputTokens: 321 }) }]);
    const reply = await workersAiDecider({ AI: ai }, clock(100, 310)).decide(request());
    expect(reply).toEqual({
      model: CLEF,
      choice: "On Cover",
      probabilities: PROBABILITIES,
      confidence: 0.85,
      durationMs: 210,
      inputTokens: 321,
    });
  });

  it("gives bad-reply when the answer is missing", async () => {
    expect(await replyKind({ ...clefChoiceReply(PROBABILITIES), answers: {} })).toBe("bad-reply");
  });

  it("gives bad-reply when the reply has an extra answer", async () => {
    const reply = clefChoiceReply(PROBABILITIES);
    expect(await replyKind({ ...reply, answers: { ...reply.answers, other: reply.answers.answer } })).toBe("bad-reply");
  });

  it("gives bad-reply when the answer is under another question id", async () => {
    expect(await replyKind(clefChoiceReply(PROBABILITIES, { questionId: "status" }))).toBe("bad-reply");
  });

  it("gives bad-reply when a probability is missing for an answer", async () => {
    expect(await replyKind(clefChoiceReply({ Quoted: 0.15, "On Cover": 0.85 }))).toBe("bad-reply");
  });

  it("gives bad-reply when the probabilities have an unknown answer", async () => {
    expect(await replyKind(clefChoiceReply({ ...PROBABILITIES, Declined: 0.03, Lapsed: 0.02 }))).toBe("bad-reply");
  });

  it("gives bad-reply when the choice is an unknown answer", async () => {
    expect(await replyKind(clefChoiceReply(PROBABILITIES, { choice: "Lapsed" }))).toBe("bad-reply");
  });

  it("gives bad-reply when the choice is not the most probable answer", async () => {
    expect(await replyKind(clefChoiceReply(PROBABILITIES, { choice: "Quoted" }))).toBe("bad-reply");
  });

  it("gives bad-reply when a probability is out of range or the sum is not 1", async () => {
    expect(await replyKind(clefChoiceReply({ Quoted: -0.1, "On Cover": 1.05, Declined: 0.05 }))).toBe("bad-reply");
    expect(await replyKind(clefChoiceReply({ Quoted: 0.1, "On Cover": 0.5, Declined: 0.05 }))).toBe("bad-reply");
    expect(await replyKind(clefChoiceReply({ Quoted: 0.1, "On Cover": Number.NaN, Declined: 0.05 }))).toBe("bad-reply");
  });

  it("gives bad-reply when the confidence is out of range", async () => {
    expect(await replyKind(clefChoiceReply(PROBABILITIES, { confidence: 1.5 }))).toBe("bad-reply");
  });

  it("gives bad-reply when the answer is not a choice answer", async () => {
    expect(await replyKind({ ...clefChoiceReply(PROBABILITIES), answers: { answer: { type: "noul", noul: 0.9 } } })).toBe("bad-reply");
  });

  it("gives bad-reply when the reply has no usage or no model", async () => {
    const reply = clefChoiceReply(PROBABILITIES);
    expect(await replyKind({ model: reply.model, answers: reply.answers })).toBe("bad-reply");
    expect(await replyKind({ answers: reply.answers, usage: reply.usage })).toBe("bad-reply");
    expect(await replyKind("On Cover")).toBe("bad-reply");
  });

  it("refuses a state that does not fit the Clef-flash window before the call", async () => {
    const ai = new FakeAi([]);
    const state = "a".repeat(CONTEXT_WINDOW[CLEF_FLASH]);
    expect(await kindOf(workersAiDecider({ AI: ai }).decide(request({ model: CLEF_FLASH, state })))).toBe("too-large");
    expect(ai.calls).toEqual([]);
  });

  it("sends the same state to Clef, which has the larger window", async () => {
    const ai = new FakeAi([{ reply: clefChoiceReply(PROBABILITIES) }]);
    const state = "a".repeat(CONTEXT_WINDOW[CLEF_FLASH]);
    await workersAiDecider({ AI: ai }).decide(request({ state }));
    expect(ai.calls).toHaveLength(1);
  });

  it("refuses a state that does not fit the Clef window before the call", async () => {
    const ai = new FakeAi([]);
    const state = { notes: "a".repeat(CONTEXT_WINDOW[CLEF]) };
    expect(await kindOf(workersAiDecider({ AI: ai }).decide(request({ state })))).toBe("too-large");
    expect(ai.calls).toEqual([]);
  });

  it("counts the questions in the measure", async () => {
    const ai = new FakeAi([]);
    const state = "a".repeat(CONTEXT_WINDOW[CLEF_FLASH] - 2000);
    const instructions = "b".repeat(2000);
    expect(await kindOf(workersAiDecider({ AI: ai }).decide(request({ model: CLEF_FLASH, state, instructions })))).toBe("too-large");
    expect(ai.calls).toEqual([]);
  });

  it("refuses a request that the input schema does not accept, before the call", async () => {
    const ai = new FakeAi([]);
    const decider = workersAiDecider({ AI: ai });
    const many = Object.fromEntries(Array.from({ length: 256 }, (_, index) => [`L${index}`, null]));
    expect(await kindOf(decider.decide(request({ answers: { Quoted: null } })))).toBe("bad-request");
    expect(await kindOf(decider.decide(request({ answers: many })))).toBe("bad-request");
    expect(await kindOf(decider.decide(request({ answers: { "": null, Quoted: null } })))).toBe("bad-request");
    expect(await kindOf(decider.decide(request({ instructions: " " })))).toBe("bad-request");
    expect(await kindOf(decider.decide(request({ state: "" })))).toBe("bad-request");
    expect(await kindOf(decider.decide(request({ model: "@cf/zai-org/glm-5.3" as never })))).toBe("bad-request");
    expect(ai.calls).toEqual([]);
  });

  it.each([
    [429, "rate-limited"],
    [502, "unavailable"],
    [504, "unavailable"],
  ] as const)("gives %i as the blocking kind %s, with no second call", async (status, kind) => {
    const ai = new FakeAi([{ error: platformError(status) }, { reply: clefChoiceReply(PROBABILITIES) }]);
    expect(await kindOf(workersAiDecider({ AI: ai }).decide(request()))).toBe(kind);
    expect(ai.calls).toHaveLength(1);
  });

  it("gives no-binding when env.AI is absent", async () => {
    expect(await kindOf(workersAiDecider({}).decide(request()))).toBe("no-binding");
  });
});

describe("stateTokenBound", () => {
  it("counts UTF-8 bytes, which is not less than the token count", () => {
    expect(stateTokenBound("abc")).toBe(5);
    expect(stateTokenBound("€")).toBe(5);
    expect(stateTokenBound({ a: 1 })).toBe(7);
  });
});
