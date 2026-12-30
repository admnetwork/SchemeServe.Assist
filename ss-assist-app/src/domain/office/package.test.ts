// @vitest-environment jsdom
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { officePackage, type OfficePart } from "./package";

const PARTS: OfficePart[] = [
  { path: "word/document.xml", contentType: "application/x-main+xml", xml: "<main/>", relationship: { from: "", type: "http://example.com/main" } },
  { path: "word/styles.xml", contentType: "application/x-styles+xml", xml: "<styles/>", relationship: { from: "word/document.xml", type: "http://example.com/styles" } },
  { path: "word/sheets/one.xml", contentType: "application/x-sheet+xml", xml: "<sheet/>", relationship: { from: "word/document.xml", type: "http://example.com/sheet" } },
];

function parse(xml: string): Element {
  return new DOMParser().parseFromString(xml, "application/xml").documentElement;
}

function relationships(xml: string) {
  return [...parse(xml).children].map((one) => [one.getAttribute("Id"), one.getAttribute("Type"), one.getAttribute("Target")]);
}

afterEach(() => vi.unstubAllEnvs());

describe("officePackage", () => {
  const entries = unzipSync(officePackage(PARTS));

  it("starts with the content types, and names the type of each part", () => {
    expect(Object.keys(entries)[0]).toBe("[Content_Types].xml");
    const types = parse(strFromU8(entries["[Content_Types].xml"]));
    expect([...types.querySelectorAll("Default")].map((one) => one.getAttribute("Extension"))).toEqual(["rels", "xml"]);
    expect([...types.querySelectorAll("Override")].map((one) => [one.getAttribute("PartName"), one.getAttribute("ContentType")])).toEqual(
      PARTS.map((part) => [`/${part.path}`, part.contentType]),
    );
  });

  it("gives the relations of the package and of each part, in the order of the parts", () => {
    expect(relationships(strFromU8(entries["_rels/.rels"]))).toEqual([["rId1", "http://example.com/main", "word/document.xml"]]);
    expect(relationships(strFromU8(entries["word/_rels/document.xml.rels"]))).toEqual([
      ["rId1", "http://example.com/styles", "styles.xml"],
      ["rId2", "http://example.com/sheet", "sheets/one.xml"],
    ]);
    expect(Object.keys(entries)).toHaveLength(PARTS.length + 3);
  });

  it("puts the XML declaration before the XML of each part", () => {
    expect(strFromU8(entries["word/styles.xml"])).toBe('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styles/>');
  });

  // A zip holds the local time. So a fixed time that is made in UTC gives other bytes in another time zone.
  // The module makes its time when it loads, so each zone loads it again.
  it.each([
    ["UTC", 0],
    ["Asia/Tokyo", -540],
    ["America/New_York", 300],
  ])("gives each entry the fixed time 1 January 2000 in the time zone %s", async (zone, offset) => {
    vi.stubEnv("TZ", zone);
    expect(new Date(2000, 0, 1).getTimezoneOffset()).toBe(offset);
    vi.resetModules();
    const bytes = (await import("./package")).officePackage(PARTS);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The time and the date of the first local file header, in the DOS form.
    expect(view.getUint16(10, true)).toBe(0);
    expect(view.getUint16(12, true)).toBe(((2000 - 1980) << 9) | (1 << 5) | 1);
  });
});
