import type { EnvironmentName } from "../client/environments";
import { Greeting } from "./EmptyPanels";
import { MethodBadge } from "./parts/MethodBadge";
import type { Message } from "./useLoop";

type ConversationProps = {
  environment: EnvironmentName;
  messages: Message[];
};

// The messages of this session. A proposal shows in the proposal panel, so the conversation has no proposal links.
// The "This session" strip of the proposal panel selects an earlier proposal.
export function Conversation({ environment, messages }: ConversationProps) {
  return (
    <ol className="messages" role="log" aria-live="polite" aria-label="Messages">
      <li>
        <Greeting environment={environment} />
      </li>
      {messages.map((message) => (
        <li key={message.id} className={message.speaker === "you" ? "message-bubble message-bubble--you" : "message-bubble"}>
          <div className="message-bubble__speaker">{message.speaker === "you" ? "You" : "Assist"}</div>
          <p className="message-bubble__text">{message.text}</p>
          {message.quote !== undefined && (
            <blockquote className="message-bubble__model-words" aria-label="The model's words">
              {message.quote}
            </blockquote>
          )}
          {/* A reply to a request that a model read shows the model badge, as in artboard C08. */}
          {message.method && <MethodBadge method={message.method} />}
        </li>
      ))}
    </ol>
  );
}
