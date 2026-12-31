// The version of the question set that a scheme opens at, when the person or the chat names none (Nic, 2026-12-31). The
// Saved version is for a person who looks for it on purpose, and for a change: each change starts from the Saved set.
export const DEFAULT_VERSION = "published" as const;

export const VERSION_TEXT = {
  // Core gives 404 for the Published set of a scheme that nobody published (QuestionSetsController.cs, scheme/{id}/published).
  noPublished: "This scheme has no published question set, so the Saved version is open.",
  openSaved: "Open the Saved version to make a change.",
  openSavedButton: "Open the Saved version",
  // The two sets that Assist read, one after the other.
  differs: "The Saved version is open. It has changes that are not published, and your change starts from them.",
  same: "The Saved version is open. Its question set is the same as the published one.",
} as const;
