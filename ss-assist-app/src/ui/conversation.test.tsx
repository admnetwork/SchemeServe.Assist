// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Conversation } from "./Conversation";
import type { Message } from "./useLoop";

// The history lines of a request. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 7.
// The conversation shows the latest saved line of a request and folds the older lines. The person can open them.

afterEach(cleanup);

const LINES = [
  "Saved change 1 of 3: Flood (FloodYN) on Cover, Type: Yes/No to Text.",
  "Saved change 2 of 3: Theft (TheftYN) on Cover, Type: Yes/No to Text.",
  "Saved change 3 of 3: Fire (FireYN) on Cover, Type: Yes/No to Text.",
];

function messages(): Message[] {
  return [
    { id: 1, speaker: "you", text: "Change all Yes/No questions on Cover to Text" },
    { id: 2, speaker: "assist", text: LINES[0], fold: "request-1" },
    { id: 3, speaker: "assist", text: LINES[1], fold: "request-1" },
    { id: 4, speaker: "assist", text: LINES[2], fold: "request-1" },
    { id: 5, speaker: "you", text: "Add a page Claims" },
    { id: 6, speaker: "assist", text: "Saved change 1 of 2: added page Claims.", fold: "request-2" },
  ];
}

function log() {
  return within(screen.getByRole("log", { name: "Messages" }));
}

describe("Conversation history lines", () => {
  it("shows the latest saved line of a request and folds the older lines", () => {
    render(<Conversation environment="dev" messages={messages()} />);
    expect(log().getByText(LINES[2])).toBeTruthy();
    expect(log().queryByText(LINES[0])).toBeNull();
    expect(log().queryByText(LINES[1])).toBeNull();
    // A request with one saved line has nothing to fold.
    expect(log().getByText("Saved change 1 of 2: added page Claims.")).toBeTruthy();
    expect(log().getAllByRole("button", { name: /earlier saved/ })).toHaveLength(1);
  });

  it("opens the older lines on request, in order, and folds them again", () => {
    render(<Conversation environment="dev" messages={messages()} />);
    const toggle = log().getByRole("button", { name: "Show 2 earlier saved changes" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const shown = [LINES[0], LINES[1], LINES[2]].map((line) => log().getByText(line));
    expect(shown[0].compareDocumentPosition(shown[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(shown[1].compareDocumentPosition(shown[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(log().getByRole("button", { name: "Hide 2 earlier saved changes" }));
    expect(log().queryByText(LINES[0])).toBeNull();
  });

  it("links the button to the older lines, which do not speak again in the live log", () => {
    render(<Conversation environment="dev" messages={messages()} />);
    const toggle = log().getByRole("button", { name: "Show 2 earlier saved changes" });
    fireEvent.click(toggle);
    const older = log().getByRole("list", { name: "Earlier saved changes" });
    expect(older.getAttribute("aria-live")).toBe("off");
    expect(older.id).not.toBe("");
    expect(toggle.getAttribute("aria-controls")).toBe(older.id);
  });

  it("shows the fold button and the older lines below the speaker label", () => {
    render(<Conversation environment="dev" messages={messages()} />);
    const toggle = log().getByRole("button", { name: "Show 2 earlier saved changes" });
    const row = toggle.closest("li") as HTMLElement;
    const speaker = within(row).getByText("Assist");
    expect(speaker.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the focus on the fold button when a new saved line of the request arrives", () => {
    const list = messages().slice(0, 3);
    const { rerender } = render(<Conversation environment="dev" messages={list} />);
    const toggle = log().getByRole("button", { name: "Show 1 earlier saved change" });
    act(() => toggle.focus());
    rerender(<Conversation environment="dev" messages={[...list, messages()[3]]} />);
    const now = log().getByRole("button", { name: "Show 2 earlier saved changes" });
    expect(now).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
  });

  it("keeps the other messages in their places", () => {
    render(<Conversation environment="dev" messages={messages()} />);
    const request = log().getByText("Change all Yes/No questions on Cover to Text");
    const latest = log().getByText(LINES[2]);
    const next = log().getByText("Add a page Claims");
    expect(request.compareDocumentPosition(latest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(latest.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
