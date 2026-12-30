import { describe, expect, it } from "vitest";
import { hasLaterQuote, statusAccess, type AccessRecord } from "./status-access";
import { TARGET_STATUSES, type TargetStatus } from "./statuses";

// The status that each access group can set (slice 13 Task 17). The groups are the names of Core's AccessGroups enum
// (SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:13-26).
const RECORD: AccessRecord = { status: "Quotation", referred: false, laterQuote: false };

const ALL = Object.fromEntries(TARGET_STATUSES.map((status) => [status, "setstatus"]));
const COVER = { "On Cover": "setoncover", Pending: "proceed" };
const ROUTES: Record<string, Partial<Record<TargetStatus, string>>> = {
  AdmSuperUsers: ALL,
  Administrators: ALL,
  Underwriters: COVER,
  PowerUsers: COVER,
  Users: COVER,
  AgentAdministrators: COVER,
  AgentPowerUsers: COVER,
  Clients: { Pending: "proceed" },
  Guests: {},
};
const TABLE = Object.entries(ROUTES).flatMap(([group, routes]) => TARGET_STATUSES.map((status) => [group, status, routes[status]] as const));

describe("statusAccess", () => {
  it("has a row for each of the 9 groups and each of the 10 statuses", () => expect(TABLE).toHaveLength(90));

  it.each(TABLE)("%s, %s: route %s", (group, status, route) => {
    const access = statusAccess(group, RECORD, status);
    if (route === undefined) expect(access).toMatchObject({ ok: false, cause: "group" });
    else expect(access).toEqual({ ok: true, route, schemeServeDecides: route === "setoncover" });
  });

  it.each([undefined, "", " ", "System", "administrators", "Administrator", "64", "Administrators, Made-up", "constructor"])("gives no status to the group %j", (group) => {
    for (const status of TARGET_STATUSES) expect(statusAccess(group, RECORD, status)).toMatchObject({ ok: false, cause: "group" });
  });

  it("takes the highest group of a claim with more than one, as Core does", () => {
    expect(statusAccess("Users, Administrators", RECORD, "Lapsed")).toMatchObject({ ok: true, route: "setstatus" });
    expect(statusAccess("Clients, AgentPowerUsers", RECORD, "On Cover")).toMatchObject({ ok: true, route: "setoncover" });
  });

  it("says who can set the status", () => {
    expect(statusAccess("AgentPowerUsers", RECORD, "Lapsed")).toMatchObject({ reason: "Your access group cannot set the status Lapsed. An administrator can." });
    expect(statusAccess("Clients", RECORD, "On Cover")).toMatchObject({ reason: "Your access group cannot set the status On Cover. An agent user or an administrator can." });
    expect(statusAccess(undefined, RECORD, "Pending")).toMatchObject({ reason: "Assist does not know your access group, so it cannot set a status." });
  });

  it("checks only the group when there is no record yet", () => {
    expect(statusAccess("Users", null, "On Cover")).toMatchObject({ ok: true });
    expect(statusAccess("Clients", null, "Pending")).toMatchObject({ ok: true });
    expect(statusAccess("Users", null, "Lapsed")).toMatchObject({ ok: false, cause: "group" });
  });
});

const BELOW = ["Underwriters", "PowerUsers", "Users", "AgentAdministrators", "AgentPowerUsers"];

// CanGoOnCover, SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2522-2551.
describe("On Cover below Administrators", () => {
  const cover = (record: Partial<AccessRecord>, group = "Users") => statusAccess(group, { ...RECORD, ...record }, "On Cover");

  it.each(["Quotation", "Pending", "User Saved"])("goes from %s", (status) => {
    for (const group of BELOW) expect(cover({ status }, group)).toMatchObject({ ok: true, route: "setoncover" });
  });

  it.each(["On Cover", "Cancelled", "Declined", "Draft", "Lapsed", "More Info", "NTU", "Error", "Imminent", null])("does not go from %s", (status) => {
    for (const group of BELOW) expect(cover({ status }, group)).toMatchObject({ ok: false, cause: "record", reason: expect.stringContaining("Quotation, Pending, or User Saved") });
  });

  it("does not go when the record is referred, or when the case has a later quote", () => {
    expect(cover({ referred: true })).toEqual({ ok: false, cause: "record", reason: "The record is referred, so you cannot put it on cover. An administrator can." });
    expect(cover({ laterQuote: true })).toEqual({ ok: false, cause: "record", reason: "The case has a later quote, so you cannot put this record on cover. An administrator can." });
  });

  it("does not stop an administrator", () => {
    expect(cover({ status: "Lapsed", referred: true, laterQuote: true }, "Administrators")).toMatchObject({ ok: true, route: "setstatus" });
  });
});

// A rule of Assist, not of Core: Core shows no check of the present status at :proceed.
describe("Pending below Administrators", () => {
  const pending = (status: string | null, group: string) => statusAccess(group, { ...RECORD, status }, "Pending");
  const groups = [...BELOW, "Clients"];

  it.each(["Draft", "Quotation", "User Saved", "More Info"])("goes from %s", (status) => {
    for (const group of groups) expect(pending(status, group)).toEqual({ ok: true, route: "proceed", schemeServeDecides: false });
  });

  it.each(["On Cover", "Declined", "NTU", "Lapsed", "Cancelled", "Error", "Imminent", "Made-up"])("does not go from %s", (status) => {
    for (const group of groups) expect(pending(status, group)).toEqual({ ok: false, cause: "record", reason: `This case is ${status}. An administrator can change it.` });
  });

  it("does not go from Pending, or from a status that Assist cannot read", () => {
    for (const group of groups) {
      expect(pending("Pending", group)).toEqual({ ok: false, cause: "record", reason: "This case is Pending already." });
      expect(pending(null, group)).toEqual({ ok: false, cause: "record", reason: "Assist cannot read the status of this case. An administrator can change it." });
    }
  });

  it("does not stop an administrator", () => {
    for (const status of ["On Cover", "Pending", null]) expect(pending(status, "Administrators")).toMatchObject({ ok: true, route: "setstatus" });
  });
});

describe("hasLaterQuote", () => {
  const row = (caseRecordId: number, status: string | null) => ({ caseRecordId, status });
  it("is true only when the last record of the case is later and is not a quotation", () => {
    expect(hasLaterQuote(5, [row(5, "Quotation"), row(4, "On Cover")])).toBe(false);
    expect(hasLaterQuote(5, [row(6, "On Cover"), row(5, "Quotation")])).toBe(true);
    expect(hasLaterQuote(5, [row(7, "Quotation"), row(6, "On Cover"), row(5, "Quotation")])).toBe(false);
    expect(hasLaterQuote(5, [row(6, null), row(5, "Quotation")])).toBe(false);
    expect(hasLaterQuote(5, [])).toBe(false);
  });
});
