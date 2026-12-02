import type { AiBinding } from "../src/worker/model";

// The env.AI of the e2e Worker in Task 26. It refuses each model call with NO_RECORDING. It has no toMarkdown, so a DOCX
// conversion gets 503 and never reaches Workers AI. A Worker module may export only handlers, so this lives here.

export const NO_RECORDING = "no-recording";

export function refusingAi(): AiBinding {
  return {
    run: async () => {
      throw new Error(NO_RECORDING);
    },
  };
}
