import { fakeAccessToken } from "../../test/fake-fetch";
import type { MockFile, NamedMock } from "../helpers/mocks";

// The sign-in of the e2e tests: the tool's own login on dev, with made-up credentials. A mock answers the token request
// with an unsigned fake token that code builds for each run. No real token exists, and no token is written to disk.

export const signInData = {
  environment: "dev",
  username: "e2e.synthetic.user",
  password: "synthetic-password",
  accountId: 7,
  displayName: "Synthetic Tester",
  accountName: "Synthetic Underwriting",
} as const;

// The token answer of Core (src/client/auth.ts, requestToken). The claims match the account id of the sign-in.
// Core: SchemeServe.AuthApi/Controllers/AuthorisationController.cs:64 (POST token).
function tokenMock(): MockFile {
  return {
    openapi: { api: "AuthApi", method: "POST", route: "/auth/token", tag: "Authorisation" },
    data: {
      expiry: "2099-01-01T00:00:00Z",
      accessToken: fakeAccessToken({ MasterAccountId: String(signInData.accountId) }),
      refreshToken: "synthetic-refresh",
    },
  };
}

// The user record of the top bar. Core: SchemeServe.UsersApi/Controllers/UsersController.cs:130 (GET self).
function userMock(): MockFile {
  const [firstname, surname] = signInData.displayName.split(" ");
  return { openapi: { api: "UsersApi", method: "GET", route: "/users/self", tag: "Users" }, data: { firstname, surname, username: signInData.username } };
}

// The account of the top bar. Core: SchemeServe.AgentsApi/Controllers/AgentsController.cs:57 (GET {id}).
function accountMock(): MockFile {
  return { openapi: { api: "AgentsApi", method: "GET", route: `/agents/${signInData.accountId}`, tag: "Agents" }, data: { agentId: signInData.accountId, name: signInData.accountName } };
}

export function signInMocks(): NamedMock[] {
  return [
    { name: "sign-in: POST /auth/token", file: tokenMock() },
    { name: "sign-in: GET /users/self", file: userMock() },
    { name: "sign-in: GET /agents/{id}", file: accountMock() },
  ];
}
