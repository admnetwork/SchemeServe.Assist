// The use of personal data that the person chose (slice 13 Task 11). The chat keeps the choice, and the submission reads it.

// The data choices that this version has. A stored value that is not in this list is no choice, so the chat asks again. Such a
// value thus never turns into real data.
export const DATA_CHOICES = ["real", "hide"] as const;

export type DataChoice = (typeof DATA_CHOICES)[number];
