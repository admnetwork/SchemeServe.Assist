import type { LeaveQuestion } from "../../jobs/leave";

// The question before Assist adds a question that can repeat one of the build. A rule and a price read the build after this, so the person
// chooses the question for the fact before they do. like is the text of the question of the build (nearFinder in spec-suggest.ts), and text is
// the one of the new question. reasons: what the reading of the rules says about the fact, for example that the question of the build is hidden.
export const repeatQuestion = (like: string | null | undefined, text: string, reasons: readonly string[] = []): LeaveQuestion | undefined =>
  like === null || like === undefined
    ? undefined
    : {
        title: `The build asks "${like}". Does its answer give this fact?`,
        lines: [
          `The new question is: "${text}"`,
          ...reasons.map((reason) => `Assist says about the rule: ${reason}`),
          "If the question of the build gives the fact, use it.",
          "With two questions for one fact, a rule or a price can read the one that the broker did not answer. The rule then does not start, or the price is too low.",
        ],
        stay: "Use the question of the build",
        leave: "Add this question too",
      };
