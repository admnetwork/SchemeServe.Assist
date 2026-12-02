import { expect, test as setup } from "@playwright/test";

// The setup project. The tool's own login keeps its token in browser memory only, so no sign-in state can be saved for
// the specs. Instead, the setup checks that the e2e Worker runs in local dev mode, where the own-login panel shows.

// Expectation Source: src/worker/routes/session.ts gives { mode: "local" } in local dev mode.
setup("When the e2e Worker starts on loopback with DEPLOYMENT_ENV dev, Then it answers in local dev mode", async ({ request }) => {
  const response = await request.get("/apps/assist/api/session");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ mode: "local" });
});
