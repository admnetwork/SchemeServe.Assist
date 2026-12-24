// The page flag of the chat (slice 13 Task 10). The chat is on in local dev and on dev, and off on each other environment
// until Checkpoint B3. Task 20 removes the flag.
// The UI Worker writes this meta tag when its environment has CHAT_ENABLED = "true" (wrangler.toml). The Vite dev server
// writes it in local dev (vite.config.ts). So the deployment decides, and not the environment of the session.
export const CHAT_META_NAME = "assist-chat";
export const CHAT_META_ON = "on";
