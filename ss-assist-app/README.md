# ss-assist-app

The SchemeServe Assist Worker and its UI.

## Local dev

1. Select Node 22: `nvm use 22`.
2. Install the packages: `pnpm install --frozen-lockfile`.
3. Start the servers: `pnpm dev`. This runs `wrangler dev` on `127.0.0.1:8787` and Vite on `127.0.0.1:5173`.
4. Open `http://127.0.0.1:5173/apps/assist/`. Do not use `localhost`, because it may resolve to `::1`.

Vite sends `/apps/assist/api/*` to `wrangler dev`. The Worker sees a loopback `http:` request, so it applies local dev mode and the page shows the sign-in panel.

`wrangler dev` runs with `--local`. It needs no Cloudflare login, but the `AI` binding is not available. So the model is not available in local dev yet.
