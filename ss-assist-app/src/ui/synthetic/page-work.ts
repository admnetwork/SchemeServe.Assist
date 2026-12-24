import { localDate } from "../../domain/quote/quote-answers";

// The clock and the pause for a search that takes some time. The pause ends in a new task, so the page can paint and take a
// click between two tries.
export const pageWork = {
  now: () => performance.now(),
  pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  today: () => localDate(new Date()),
  // The date of a document that Assist makes.
  date: () => new Date(),
} as const;
