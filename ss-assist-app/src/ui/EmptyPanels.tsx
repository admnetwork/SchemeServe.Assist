import { useState } from "react";
import type { EnvironmentName } from "../client/environments";
import { clockTime } from "./clock";

// Panel content before the first message.

export function greetingText(environment: EnvironmentName): string {
  return `You are signed in on ${environment}. Tell me what must happen to a scheme or a case. I will load what I need, work out the change and show it as a proposal.`;
}

// The greeting of a page with the chat (slice 13 Task 10).
export function chatGreetingText(environment: EnvironmentName): string {
  return `You are signed in on ${environment}. Ask me about a scheme. I can find it, open it, and read its questions. I write nothing in the chat.`;
}

// The name above a message, and its time.
export function Speaker({ name, at }: { name: string; at?: string }) {
  return (
    <div className="message-bubble__speaker">
      <span>{name}</span>
      {at !== undefined && <time className="message-bubble__time">{at}</time>}
    </div>
  );
}

// The page keeps the time of the first greeting, because the panel of the conversation can close and open again.
let greetedAt: string | undefined;

export function Greeting({ environment, chat = false }: { environment: EnvironmentName; chat?: boolean }) {
  const [at] = useState(() => (greetedAt ??= clockTime()));
  return (
    <div className="message-bubble">
      <Speaker name="Assist" at={at} />
      <p className="message-bubble__text">{chat ? chatGreetingText(environment) : greetingText(environment)}</p>
    </div>
  );
}

export function NothingRead() {
  return <p className="panel__empty">Nothing read yet.</p>;
}
