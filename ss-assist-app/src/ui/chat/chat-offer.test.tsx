// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Composer } from "../Composer";
import { Conversation } from "../Conversation";
import { Workspace } from "../Workspace";
import { createReply } from "./chat-reply";
import type { ChatOffer } from "./useChat";

// The offer after a reply that stopped early, such as "Send again" (slice 19 Task 21). All texts are made up.

afterEach(cleanup);

function show(width: number, { isOff = false }: { isOff?: boolean } = {}) {
  const failed = createReply();
  failed.set({ open: false, note: "The model is busy.", isProblem: true });
  const offer: ChatOffer = { label: "Send again", take: vi.fn() };
  const box = createRef<HTMLTextAreaElement>();
  const messages = [{ id: 1, speaker: "you", text: "Go", chat: "you" }, { id: 2, speaker: "assist", text: "", chat: failed }, { id: 3, speaker: "assist", text: "Assist opened a scheme." }] as unknown as Parameters<typeof Conversation>[0]["messages"];
  render(
    <Workspace
      width={width}
      storage={null}
      messageCount={3}
      conversation={<Conversation environment="dev" messages={messages} chat offer={{ ...offer, isOff, input: box }} />}
      composer={<Composer box={box} draft="" busy={false} onDraft={() => {}} onSend={() => {}} chat={{ busy: false, offer, offerOff: isOff }} />}
      proposal={<p>Made-up proposal</p>}
    />,
  );
  return offer;
}
const again = () => screen.getByRole("button", { name: "Send again" }) as HTMLButtonElement;
const log = () => within(screen.getByRole("log"));

it("stands below the text of the problem, also when a later message is not of the chat", () => {
  const offer = show(1440);
  expect(log().getByText("The model is busy.").nextElementSibling).toBe(again());
  fireEvent.click(again());
  expect(offer.take).toHaveBeenCalledTimes(1);
});

it("stands in the message box while a narrow page does not show the conversation", () => {
  show(1000);
  expect(again().closest("form")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Conversation/ }));
  expect(log().getByText("The model is busy.").nextElementSibling).toBe(again());
});

it.each([1440, 1000])("is off while other work runs, at %i", (width) => {
  show(width, { isOff: true });
  expect(again().disabled).toBe(true);
});
