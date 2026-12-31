import type { LeaveQuestion } from "../../jobs/leave";

// The question before Assist adds a suggested question that can repeat one of the build. A rule and a price read the build after this, so the
// person chooses the question for the fact before they do. like is the text from likeFinder (spec-suggest.ts).
export const repeatQuestion = (like: string | null | undefined): LeaveQuestion | undefined =>
  like === null || like === undefined
    ? undefined
    : {
        title: `The build asks "${like}". Does its answer give this fact?`,
        lines: ["If it does, use the question of the build.", "With two questions for one fact, a rule or a price can read the one that the broker did not answer. The rule then does not start, or the price is too low."],
        stay: "Use the question of the build",
        leave: "Add this question too",
      };
