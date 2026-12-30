import type { ChatProposal } from "../../domain/chat/tool";
import type { Operation, StepState } from "../../domain/proposal";

// What the chat hears of a proposal after its Confirm. The step that saves the question set decides. With no such step, all steps decide.
export function stateAfterRun(planned: readonly Readonly<{ operation: Operation }>[], steps: readonly Readonly<{ state: StepState }>[]): Exclude<ChatProposal["state"], "open" | "closed"> {
  const save = planned.findIndex(({ operation }) => operation === "question-set.save");
  const states = (save === -1 ? steps : steps.slice(save, save + 1)).map(({ state }) => state);
  if (states.every((state) => state === "done")) return "saved";
  return states.every((state) => state === "done" || state === "held") ? "held" : "not-saved";
}
