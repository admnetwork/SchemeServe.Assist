// One turn of Assist in the conversation: its text, its tool calls, and its state (slice 13 Task 10). useLoop holds the replies,
// and src/ui/chat/chat-reply.ts makes them.

export type ToolPart = {
  kind: "tool";
  id: number;
  // The name and the arguments as the model gave them, for the open line.
  name: string;
  args: string;
  state: "waiting" | "running" | "done" | "refused" | "failed" | "not-run";
  // The line that the person sees, and the text that went to the model.
  line: string;
  result: string;
  // True when the model got labels in place of personal data. args and result have the real values, for the person.
  hidden?: boolean;
};

export type ReplyPart = { kind: "text"; id: number; text: string } | ToolPart;

export type ReplyState = {
  parts: readonly ReplyPart[];
  // Assist waits for the model since this time, in epoch milliseconds, and no text is ready.
  thinkingSince?: number;
  // True while more can come.
  open: boolean;
  // The reason of an end that is not a complete reply, or of a pause. A fixed text.
  note?: string;
  // The note says that the reply failed, or that it stopped before its end.
  isProblem?: boolean;
};

export type ChatReply = {
  get(): ReplyState;
  subscribe(listener: () => void): () => void;
  set(change: Partial<Omit<ReplyState, "parts">>): void;
  addText(text: string): void;
  // Remove the text at the end, when the model answers the same message again.
  dropText(): void;
  // Give the id of the new part.
  addTool(name: string, args: string): number;
  setTool(id: number, change: Partial<Pick<ToolPart, "state" | "line" | "result" | "hidden">>): void;
};
