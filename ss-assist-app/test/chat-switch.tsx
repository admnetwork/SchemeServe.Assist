import { useState } from "react";
import type { FetchLike } from "../src/client/auth";
import { openCookieSession } from "../src/client/cookie-session";
import { LoopWorkspace } from "../src/ui/LoopWorkspace";
import { fakeAccessToken } from "./fake-fetch";

// The workspace with a button that turns the chat on. A test can then make a proposal with the old composer, and talk to
// the chat beside it (slice 13 Task 10).
export function ChatFlagSwitch({ fetch }: { fetch: FetchLike }) {
  const [chat, setChat] = useState(false);
  const [session] = useState(() => {
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    return opened.session;
  });
  return (
    <>
      <button type="button" onClick={() => setChat(true)}>
        Turn the chat on
      </button>
      <LoopWorkspace session={session} fetch={fetch} onSessionEnded={() => {}} chat={chat} />
    </>
  );
}
