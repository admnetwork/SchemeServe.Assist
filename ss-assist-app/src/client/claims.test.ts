import { describe, expect, it } from "vitest";
import { fakeAccessToken } from "../../test/fake-fetch";
import { identityClaims, isAdmSuperUser } from "./claims";

// Task 10a: the access group of the token decides the settings warning of the export panel. Synthetic tokens only.
describe("identityClaims", () => {
  it("gives the access group of the token with the ids", () => {
    expect(identityClaims(fakeAccessToken({ AccessGroup: "AdmSuperUsers" }))).toEqual({ userId: 42, accountId: 7, accessGroup: "AdmSuperUsers" });
  });

  it("gives no access group when the token has none, or one that is not text", () => {
    expect(identityClaims(fakeAccessToken({ AccessGroup: undefined }))).toEqual({ userId: 42, accountId: 7 });
    expect(identityClaims(fakeAccessToken({ AccessGroup: 5 }))).toEqual({ userId: 42, accountId: 7 });
  });
});

describe("isAdmSuperUser", () => {
  it("is true only when the access group names AdmSuperUsers", () => {
    expect(isAdmSuperUser("AdmSuperUsers")).toBe(true);
    expect(isAdmSuperUser("Administrators, AdmSuperUsers")).toBe(true);
    expect(isAdmSuperUser("Administrators")).toBe(false);
    expect(isAdmSuperUser("admsuperusers")).toBe(false);
    expect(isAdmSuperUser(undefined)).toBe(false);
  });
});
