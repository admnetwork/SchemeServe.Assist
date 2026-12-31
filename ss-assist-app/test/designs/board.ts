import type { ReactElement } from "react";
import type { EnvironmentName } from "../../src/domain/environments";
import type { FetchHandler } from "../fake-fetch";

// The V1 state of one artboard. `pnpm designs` opens the real page with these answers, then does the steps.
export type BoardState = {
  environment: EnvironmentName;
  // The artboard beside the picture, when the id of the board is not that of an artboard.
  like?: string;
  // The theme of the picture, when it is not that of the artboard.
  theme?: "light" | "dark";
  // The time that the page shows.
  at: string;
  // The answers of SchemeServe, by method and path, such as "GET /insurers/".
  answers: Record<string, FetchHandler>;
  // A view that no page of the app has yet. The picture shows it alone, in the frame of a panel.
  view?: () => ReactElement;
  // A SchemeServe that stores what the import writes. It answers each call that `answers` does not have. Each show of the
  // board makes a new one.
  target?: () => FetchHandler;
  // True for a board that runs the import of the large bundle, or that draws a PDF. jsdom needs up to a minute for the first, and
  // cannot do the second, so only
  // `pnpm designs` opens it. That command makes the same checks in a browser.
  isLargeRun?: boolean;
  // What the person does before the picture, in order. Each step waits for its result. Boards share the steps, so that a
  // test can open the longest board only (src/ui/designs.test.tsx).
  steps: readonly (() => Promise<void>)[];
};
