import { describe, expect, it } from "vitest";
import { checkPeriod, daysOfPeriod, defaultPeriod, MAX_PERIOD_DAYS, shiftDay } from "./usage-period";

describe("the period of the usage page", () => {
  it("starts with the last 7 UTC days, today included", () => {
    expect(defaultPeriod(new Date("2026-12-24T23:30:00.000Z"))).toEqual({ from: "2026-12-18", to: "2026-12-24" });
  });

  it("moves a day over the end of a month and a year", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("lists each day, the first and the last included", () => {
    expect(daysOfPeriod({ from: "2026-12-30", to: "2027-01-01" })).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("gives the query of a good period, with a site or without one", () => {
    expect(checkPeriod({ from: "2026-12-01", to: "2026-12-31", site: " " })).toEqual({ ok: true, query: { from: "2026-12-01", to: "2026-12-31" } });
    expect(checkPeriod({ from: "2026-12-01", to: "2026-12-01", site: " 100 " })).toEqual({ ok: true, query: { from: "2026-12-01", to: "2026-12-01", siteId: 100 } });
  });

  it.each([
    [{ from: "", to: "2026-12-01", site: "" }, "period"],
    [{ from: "2026-02-30", to: "2026-03-01", site: "" }, "period"],
    [{ from: "2026-12-02", to: "2026-12-01", site: "" }, "period"],
    [{ from: "2026-12-01", to: "2027-01-01", site: "" }, "period"],
    [{ from: "0002-01-01", to: "2026-12-01", site: "" }, "period"],
    [{ from: "2026-12-01", to: "2026-12-01", site: "0" }, "site"],
    [{ from: "2026-12-01", to: "2026-12-01", site: "1.5" }, "site"],
    [{ from: "2026-12-01", to: "2026-12-01", site: "2147483648" }, "site"],
  ] as const)("refuses %o", (fields, field) => {
    expect(checkPeriod(fields)).toMatchObject({ ok: false, field });
  });

  it("names the limit in the reason of a long period", () => {
    const check = checkPeriod({ from: "2026-12-01", to: "2027-01-01", site: "" });
    expect(!check.ok && check.reason).toContain(String(MAX_PERIOD_DAYS));
  });
});
