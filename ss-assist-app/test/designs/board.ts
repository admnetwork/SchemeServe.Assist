import type { EnvironmentName } from "../../src/domain/environments";
import type { FetchHandler } from "../fake-fetch";

// The V1 state of one artboard. `pnpm designs` opens the real page with these answers, then does the steps.
export type BoardState = {
  environment: EnvironmentName;
  // The time that the page shows.
  at: string;
  // The answers of SchemeServe, by method and path, such as "GET /insurers/".
  answers: Record<string, FetchHandler>;
  // What the person does before the picture, in order. Each step waits for its result. Boards share the steps, so that a
  // test can open the longest board only (src/ui/designs.test.tsx).
  steps: readonly (() => Promise<void>)[];
};
