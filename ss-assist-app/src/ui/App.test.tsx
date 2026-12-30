// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../test/leave-work";
import { fakeAccessToken, fakeFetch, header, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import { identityClaims } from "../client/claims";
import { SESSION_ENDED_MESSAGE } from "../client/cookie-session";
import type { Proposal } from "../domain/proposal";
import { App } from "./App";

// Record the proposal count of each top bar render with a signed-in identity. The real TopBar still renders.
const topBarCounts = vi.hoisted(() => [] as (number | undefined)[]);
vi.mock("./TopBar", async (importOriginal) => {
  const real = await importOriginal<typeof import("./TopBar")>();
  return {
    TopBar: (props: Parameters<typeof real.TopBar>[0]) => {
      if (props.identity) topBarCounts.push(props.proposalCount);
      return real.TopBar(props);
    },
  };
});

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";

const USER = { firstname: "Ada", surname: "Lovelace", username: "ada.l" };

// Route each call by URL. An unknown URL gets 404, so a stray call shows in the test.
function routes(table: Record<string, FetchHandler>) {
  return fakeFetch((url, init) => {
    const handler = table[url];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

function cookiePage(hostname: string) {
  return { cookie: `ss_access=${fakeAccessToken()}`, hostname };
}

const LOCAL_PAGE = { cookie: "", hostname: "localhost" };

async function fillSignIn(values: { username?: string; password?: string; accountId?: string } = {}) {
  await screen.findByRole("heading", { name: "Sign in" });
  fireEvent.change(screen.getByLabelText("User name"), { target: { value: values.username ?? "ada.l" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: values.password ?? "synthetic-pass" } });
  fireEvent.change(screen.getByLabelText("Account id"), { target: { value: values.accountId ?? "7" } });
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("App start", () => {
  it("asks the Worker for the session with a same-origin request", async () => {
    const api = routes({ [SESSION_URL]: () => json(200, { mode: "local" }) });
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await screen.findByRole("heading", { name: "Sign in" });
    expect(api.calls[0].url).toBe(SESSION_URL);
    expect(api.calls[0].init.credentials).toBe("same-origin");
    expect(header(api.calls[0].init, "authorization")).toBeUndefined();
  });

  it("shows the sign-in panel in local mode, with dev selected", async () => {
    const api = routes({ [SESSION_URL]: () => json(200, { mode: "local" }) });
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await screen.findByRole("heading", { name: "Sign in" });
    const choice = screen.getByRole("radiogroup", { name: "Environment" });
    const dev = within(choice).getByRole("radio", { name: "DEV" });
    expect(dev.getAttribute("aria-checked")).toBe("true");
    expect(dev.tabIndex).toBe(0);
    for (const name of ["LABS", "BETA", "LIVE"]) {
      const radio = within(choice).getByRole("radio", { name });
      expect(radio.getAttribute("aria-checked")).toBe("false");
      expect(radio.tabIndex).toBe(-1);
    }
    expect((screen.getByLabelText("Account id") as HTMLInputElement).autocomplete).toBe("off");
    expect(screen.getByRole("button", { name: "Sign in to dev" })).toBeTruthy();
    expect(screen.queryByText("Live is read only. Assist can read and answer there, not write.")).toBeNull();
    expect(screen.getByText("Not signed in")).toBeTruthy();
  });

  it.each([
    [401, "Sign in to SchemeServe first."],
    [403, "You do not have access to SchemeServe Assist."],
  ])("shows the access message for %i", async (status, message) => {
    const api = routes({ [SESSION_URL]: () => json(status, { error: "denied" }) });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    expect(api.calls).toHaveLength(1);
  });

  it("shows Checking access in a working line while the Worker answers", async () => {
    const api = fakeFetch(() => new Promise<Response>(() => {}));
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(screen.getByText("Checking access").closest(".working-line")).not.toBeNull();
  });

  it("shows a plain error for another answer", async () => {
    const api = routes({ [SESSION_URL]: () => json(503, { error: "access_unavailable" }) });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Assist could not check your access. Try again later.")).toBeTruthy();
    expect(api.calls).toHaveLength(1);
  });

  it("shows a plain error when the request fails", async () => {
    const api = fakeFetch(() => Promise.reject(new TypeError("offline")));
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    expect(await screen.findByText("Assist could not check your access. Try again later.")).toBeTruthy();
  });
});

describe("cookie mode", () => {
  it("shows the workspace with the greeting for the environment after sign-in", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText(/^You are signed in on dev\. Tell me what must happen/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Replies point to a proposal. Only its Confirm button writes.")).toBeTruthy();
  });

  // The class sets the window height. It replaces a :has() rule (slice 2a, task 14).
  it("marks the app root as a workspace only when the workspace shows", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    const { container } = render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(container.querySelector(".app")?.classList.contains("app--workspace")).toBe(false);
    await screen.findByText(/^You are signed in on dev\./);
    expect(container.querySelector(".app")?.classList.contains("app--workspace")).toBe(true);
  });

  it("shows the environment tag in mono and the name from /users/self", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const tag = screen.getByText("DEV");
    expect(tag.className).toMatch(/\bmono\b/);
    expect(screen.getByRole("button", { name: "History, 0 proposals" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Subject")).toBeTruthy();
    expect(screen.getByText("No subject yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open or find" }).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    const self = api.calls.find((call) => call.url === `${DEV}/users/self`)!;
    expect(header(self.init, "authorization")).toMatch(/^Bearer /);
  });

  it("shows the account name from /agents/{id} in place of the account id", async () => {
    const page = cookiePage("acme.dev.schemeserve.com");
    const accountId = identityClaims(page.cookie.slice("ss_access=".length))!.accountId;
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
      [`${DEV}/agents/${accountId}`]: () => json(200, { agentId: accountId, name: "Synthetic Underwriting" }),
    });
    render(<App fetch={api.fetch} page={page} />);
    expect(await screen.findByText("Synthetic Underwriting")).toBeTruthy();
    expect(screen.queryByText(`acct ${accountId}`)).toBeNull();
  });

  it("keeps the account id and shows no error when the read of the account fails", async () => {
    const page = cookiePage("acme.dev.schemeserve.com");
    const accountId = identityClaims(page.cookie.slice("ss_access=".length))!.accountId;
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={page} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    await waitFor(() => expect(api.calls.some((call) => call.url === `${DEV}/agents/${accountId}`)).toBe(true));
    expect(screen.getByText(`acct ${accountId}`)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the user name when the record has no first name or surname", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, { Firstname: "", Surname: null, Username: "ada.l" }),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("ada.l")).toBeTruthy();
  });

  it("shows LIVE without read only on a live host, where the session can write", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "live", accessGroup: "Administrators", userId: 42 }),
      [`${LIVE}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("LIVE").closest(".mono")).not.toBeNull();
    expect(screen.queryByText("LIVE, read only")).toBeNull();
  });

  it("shows the session-ended message when /users/self answers 401", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(401, {}),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
  });

  it("shows a mismatch message when the Worker and the page differ on the environment", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "labs", accessGroup: "Administrators", userId: 42 }),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("This address and the session environment do not match.")).toBeTruthy();
    expect(api.calls).toHaveLength(1);
  });

  it("sends no API call when the page has no ss_access cookie", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    });
    render(<App fetch={api.fetch} page={{ cookie: "", hostname: "acme.dev.schemeserve.com" }} />);
    expect(await screen.findByText("Sign in to SchemeServe first.")).toBeTruthy();
    expect(api.calls).toHaveLength(1);
  });
});

describe("cookie session time", () => {
  const START = Date.UTC(2026, 11, 4, 9, 0, 0);
  const WARNING = "Your SchemeServe session ends in 5 min. To keep the session, use SchemeServe in the other tab.";

  function api() {
    return routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the time left in the top bar and warns 5 minutes before the end", async () => {
    const exp = Math.floor(START / 1000) + 7 * 60;
    const page = { cookie: `ss_access=${fakeAccessToken({ exp })}`, hostname: "acme.dev.schemeserve.com" };
    render(<App fetch={api().fetch} page={page} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const header = screen.getByRole("banner");
    expect(within(header).getByText("Session: 7 min left")).toBeTruthy();
    expect(screen.queryByText(WARNING)).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });
    expect(within(header).getByText("Session: 5 min left")).toBeTruthy();
    expect(screen.getByText(WARNING).getAttribute("role")).toBe("alert");
  });

  // A page with a cookie that a test can change, as another SchemeServe tab does.
  function changingPage(cookie: string) {
    const jar = { cookie };
    return {
      jar,
      page: {
        get cookie() {
          return jar.cookie;
        },
        hostname: "acme.dev.schemeserve.com",
      },
    };
  }

  it("swaps in a new token from the cookie at a check, and shows its time left", async () => {
    const first = fakeAccessToken({ exp: Math.floor(START / 1000) + 6 * 60 });
    const second = fakeAccessToken({ exp: Math.floor(START / 1000) + 30 * 60 });
    const { jar, page } = changingPage(`ss_access=${first}`);
    render(<App fetch={api().fetch} page={page} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const header = screen.getByRole("banner");
    expect(within(header).getByText("Session: 6 min left")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(screen.getByText(WARNING)).toBeTruthy();

    jar.cookie = `theme=dark; ss_access=${second}`;
    await act(async () => {
      vi.advanceTimersByTime(30 * 1000);
    });
    expect(within(header).getByText("Session: 29 min left")).toBeTruthy();
    expect(screen.queryByText(/To keep the session/)).toBeNull();
  });

  it("keeps the checks after the end, and a new token after the end shows the new time left", async () => {
    const first = fakeAccessToken({ exp: Math.floor(START / 1000) + 60 });
    const { jar, page } = changingPage(`ss_access=${first}`);
    render(<App fetch={api().fetch} page={page} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const header = screen.getByRole("banner");

    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });
    expect(within(header).getByText("Session: ended")).toBeTruthy();

    jar.cookie = `ss_access=${fakeAccessToken({ exp: Math.floor(Date.now() / 1000) + 20 * 60 })}`;
    await act(async () => {
      vi.advanceTimersByTime(30 * 1000);
    });
    expect(within(header).getByText("Session: 20 min left")).toBeTruthy();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE)).toBeNull();
  });

  it.each([
    ["another user", { UserId: "43" }],
    ["another account", { MasterAccountId: "8" }],
  ])("ends the session when the cookie holds a token of %s", async (_name, claims) => {
    const { jar, page } = changingPage(`ss_access=${fakeAccessToken({ exp: Math.floor(START / 1000) + 30 * 60 })}`);
    render(<App fetch={api().fetch} page={page} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();

    jar.cookie = `ss_access=${fakeAccessToken({ exp: Math.floor(START / 1000) + 60 * 60, ...claims })}`;
    await act(async () => {
      vi.advanceTimersByTime(30 * 1000);
    });
    expect(screen.getByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
  });

  it("shows no time left and no warning when the token has no exp claim", async () => {
    render(<App fetch={api().fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(screen.queryByText(/^Session:/)).toBeNull();
    expect(screen.queryByText(/To keep the session/)).toBeNull();
  });
});

describe("own login", () => {
  function ownRoutes(base: string, extra: Record<string, FetchHandler> = {}) {
    return routes({
      [SESSION_URL]: () => json(200, { mode: "local" }),
      [`${base}/auth/token`]: () => tokenResponse(),
      [`${base}/users/self`]: () => json(200, USER),
      ...extra,
    });
  }

  it("signs in to dev and shows the name and the tag", async () => {
    const api = ownRoutes(DEV);
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("DEV")).toBeTruthy();
    const token = api.calls.find((call) => call.url === `${DEV}/auth/token`)!;
    expect(JSON.parse(String(token.init.body))).toEqual({
      MasterAccountId: 7,
      Username: "ada.l",
      Password: "synthetic-pass",
    });
  });

  it("shows the read-only note for live and signs in with the live tag", async () => {
    const api = ownRoutes(LIVE);
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("radio", { name: "LIVE" }));
    const note = screen.getByText("Live is read only. Assist can read and answer there, not write.");
    const group = screen.getByRole("radiogroup", { name: "Environment" });
    expect(group.getAttribute("aria-describedby")).toBe(note.id);
    fireEvent.click(screen.getByRole("button", { name: "Sign in to live" }));
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("LIVE, read only")).toBeTruthy();
  });

  it("moves the environment choice with the arrow keys", async () => {
    const api = ownRoutes(DEV);
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await screen.findByRole("heading", { name: "Sign in" });
    const dev = screen.getByRole("radio", { name: "DEV" });
    fireEvent.keyDown(dev, { key: "ArrowRight" });
    const labs = screen.getByRole("radio", { name: "LABS" });
    expect(labs.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(labs);
    expect(screen.getByRole("button", { name: "Sign in to labs" })).toBeTruthy();
    fireEvent.keyDown(labs, { key: "ArrowLeft" });
    fireEvent.keyDown(screen.getByRole("radio", { name: "DEV" }), { key: "ArrowLeft" });
    const live = screen.getByRole("radio", { name: "LIVE" });
    expect(live.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(live);
  });

  it("shows the failure in plain words and empties the password field", async () => {
    const api = ownRoutes(DEV, { [`${DEV}/auth/token`]: () => json(401, {}) });
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("The user name, password, or account id is not correct.")).toBeTruthy();
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(screen.getByLabelText("Password"));
    expect((screen.getByLabelText("User name") as HTMLInputElement).value).toBe("ada.l");
  });

  it("refuses an account id that is not a whole number and sends no call", async () => {
    const api = ownRoutes(DEV);
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn({ accountId: "7a" });
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("Enter the account id as a whole number.")).toBeTruthy();
    expect(api.calls.map((call) => call.url)).toEqual([SESSION_URL]);
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("returns to the sign-in panel when the session ends", async () => {
    const api = ownRoutes(DEV, {
      [`${DEV}/users/self`]: () => json(401, {}),
      [`${DEV}/auth/refresh`]: () => json(401, {}),
    });
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("Your session has ended. Sign in again.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE)).toBeNull();
  });

  it("signs out and returns to the sign-in panel", async () => {
    const api = ownRoutes(DEV);
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("starts with no proposal and no draft after a new sign-in", async () => {
    render(<App fetch={ownRoutes(DEV).fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "A synthetic draft" } });

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    leaveWork();
    await fillSignIn();
    topBarCounts.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    expect(topBarCounts[0]).toBe(0);
    expect(screen.getByRole("button", { name: "History, 0 proposals" })).toBeTruthy();
    expect((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value).toBe("");
  });

  it("writes nothing to browser storage or cookies", async () => {
    const api = ownRoutes(DEV);
    const cookieBefore = document.cookie;
    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    await screen.findByText("Ada Lovelace");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "Sign in" });
    await waitFor(() => expect(setItem).not.toHaveBeenCalled());
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe(cookieBefore);
  });
});

describe("Debug switch", () => {
  it("shows for an Administrators user on a deployed host, and starts off", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Debug" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("does not show when the session names no group that may open Assist", async () => {
    localStorage.setItem("ss-assist.debug", "true");
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Brokers", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Debug" })).toBeNull();
  });

  it("shows for an AdmSuperUsers user on a deployed host", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const debug = screen.getByRole("button", { name: "Debug" });
    expect(debug.getAttribute("aria-pressed")).toBe("false");
  });

  it("shows in local dev mode and keeps its state across a reload", async () => {
    const api = routes({
      [SESSION_URL]: () => json(200, { mode: "local" }),
      [`${DEV}/auth/token`]: () => tokenResponse(),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    const first = render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(screen.getByRole("button", { name: "Debug" }).getAttribute("aria-pressed")).toBe("true");
    first.unmount();

    render(<App fetch={api.fetch} page={LOCAL_PAGE} />);
    await fillSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Debug" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("works and stays off when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setItem.mockImplementation(() => {
      throw new Error("blocked");
    });
    const api = routes({
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, USER),
    });
    render(<App fetch={api.fetch} page={cookiePage("acme.dev.schemeserve.com")} />);
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    const debug = screen.getByRole("button", { name: "Debug" });
    expect(debug.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(debug);
    expect(debug.getAttribute("aria-pressed")).toBe("true");
  });
});
