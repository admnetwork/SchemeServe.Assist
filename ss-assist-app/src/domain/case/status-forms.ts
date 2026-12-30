import type { TargetStatus } from "./statuses";

// The normal forms of each status in the words of a person, as the source of a regular expression with the flags i and u.
// A word with another meaning is not here, so code makes no guess.
export const FORMS: Readonly<Record<TargetStatus, string>> = {
  Quotation: "quotations?|quote[ds]?",
  Cancelled: "cancel(?:s|l?ed|l?ing|lations?)?",
  Declined: "declin(?:e[ds]?|ing)",
  Draft: "drafts?",
  Lapsed: "laps(?:e[ds]?|ing)",
  "More Info": "more info(?:rmation)?",
  NTU: "ntu(?:['\\u2019]?d)?|not[ -]taken[ -]up",
  "On Cover": "on[ -]cover(?! (?:page|sheet|letter))",
  Pending: "pending(?: \\(invited\\))?|invit(?:e[ds]?|ing)",
  "User Saved": "user[ -]saved",
};

export const STATUS_FORMS = Object.values(FORMS).join("|");
