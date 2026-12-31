import { screen } from "@testing-library/dom";
import type { BoardState } from "./board";

// The empty workspace.
export const FRAME_BOARDS: Record<string, BoardState> = {
  Main: {
    environment: "dev",
    at: "2026-11-25T09:00:00Z",
    answers: {},
    steps: [
      async () => {
        await screen.findByRole("heading", { name: "What must happen?" });
      },
    ],
  },
};
