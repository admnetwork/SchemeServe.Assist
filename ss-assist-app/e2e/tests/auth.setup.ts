import { test as setup } from "@playwright/test";

// The setup project. The tool's own login keeps its token in browser memory only, so no sign-in state can be saved for
// the specs. Instead, the setup checks that the e2e Worker runs in local dev mode, where the own-login panel shows.
// It throws an error, not an expect, because the Mono rule keeps expect in spec files only.

// Expectation Source: src/worker/routes/session.ts gives { mode: "local" } in local dev mode.
setup("When the e2e Worker starts on loopback with DEPLOYMENT_ENV dev, Then it answers in local dev mode", async ({ request }) => {
  const response = await request.get("/apps/assist/api/session");
  const body = response.status() === 200 ? ((await response.json()) as unknown) : null;
  if (typeof body !== "object" || body === null || (body as Record<string, unknown>).mode !== "local") {
    throw new Error(`The e2e Worker is not in local dev mode. GET /apps/assist/api/session gave ${response.status()} ${JSON.stringify(body)}.`);
  }
});
