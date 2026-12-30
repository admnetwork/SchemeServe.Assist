// The flag of the chat (slice 13 Task 10). The chat is on in local dev and on dev, and off on each other environment
// until Checkpoint B3. Task 20 removes the flag.
// CHAT_ENABLED is a var of the two Workers, in wrangler.toml and in wrangler.api.toml. Keep the two the same.
// - The API Worker serves the chat route and the transcribe route only with the flag. The page alone cannot turn them on.
// - The UI Worker writes the meta tag into the page. The Vite dev server writes it in local dev (vite.config.ts).
// So the deployment decides, and not the environment of the session.
export type ChatFlagEnv = { CHAT_ENABLED?: string };

// Only the text "true" turns the chat on.
export const isChatOn = (env: ChatFlagEnv): boolean => env.CHAT_ENABLED === "true";

export const CHAT_META_NAME = "assist-chat";
export const CHAT_META_ON = "on";
