import { describe, expect, it } from "vitest";
import { lookupIds, lookupWords, offeredLookups, shortlistLookups, type DataLookup } from "./lookups";

// The lookup shortlist for the curated context. Spec: docs/specs/done/slice-2-scheme-edit.md,
// "Lookup questions (decided)", point 2. All names are synthetic.

function lookup(dataLookupId: number, displayName: string): DataLookup {
  return { dataLookupId, displayName };
}

// 3,000 synthetic lookups. 30 have "Vehicle makes" in the name, one is "UK Postcodes (2024)", and one is
// "postcode-areas". Each other lookup is "Synthetic table N".
function manyLookups(): DataLookup[] {
  return Array.from({ length: 3000 }, (_item, index) => {
    const id = index + 1;
    if (index % 100 === 7) return lookup(id, `Vehicle makes ${index}`);
    if (index === 1500) return lookup(id, "UK Postcodes (2024)");
    if (index === 2000) return lookup(id, "postcode-areas");
    return lookup(id, `Synthetic table ${index}`);
  });
}

describe("lookupWords", () => {
  it("folds the case, splits on each mark that is not a letter or a digit, and drops words of 1 or 2 characters", () => {
    expect(lookupWords("UK Postcodes (2024), v2 / Vehicle-MAKES")).toEqual(new Set(["postcodes", "2024", "vehicle", "makes"]));
  });

  it("keeps letters with accents and digits", () => {
    expect(lookupWords("Café 123 naïve")).toEqual(new Set(["café", "123", "naïve"]));
  });

  it("drops the common words that name no lookup", () => {
    expect(lookupWords("Add a new question for the lookup list, and use the data from this")).toEqual(new Set());
  });

  it("splits a camelCase name into words before it folds the case", () => {
    expect(lookupWords("VehicleMakes UKPostcodes postCode")).toEqual(new Set(["vehicle", "makes", "postcodes", "post", "code"]));
  });
});

describe("shortlistLookups", () => {
  it("keeps the lookups whose names share a word with the request, out of 3,000, with the counts", () => {
    const lookups = manyLookups();
    const result = shortlistLookups(lookups, "Add a question for the vehicle make, from the Postcodes lookup");
    // "vehicle" and "make" match the 30 "Vehicle makes" lookups. "postcodes" matches "UK Postcodes (2024)", and also
    // "postcode-areas", because the rule folds the final "s".
    expect(result.sent).toBe(32);
    expect(result.total).toBe(3000);
    expect(result.lookups).toHaveLength(32);
    expect(result.lookups.filter((item) => item.displayName.startsWith("Vehicle makes"))).toHaveLength(30);
    expect(result.lookups).toContainEqual(lookup(1501, "UK Postcodes (2024)"));
    expect(result.lookups).toContainEqual(lookup(2001, "postcode-areas"));
  });

  it("matches a singular word with a plural name, and a plural word with a singular name", () => {
    const lookups = [lookup(1, "UK Postcodes"), lookup(2, "Business class"), lookup(3, "Vehicle make")];
    expect(shortlistLookups(lookups, "postcode").lookups.map((item) => item.dataLookupId)).toEqual([1]);
    expect(shortlistLookups(lookups, "classes").lookups.map((item) => item.dataLookupId)).toEqual([2]);
    expect(shortlistLookups(lookups, "makes").lookups.map((item) => item.dataLookupId)).toEqual([3]);
  });

  it("does not remove an es ending that leaves fewer than 4 characters", () => {
    const lookups = [lookup(1, "Rat"), lookup(2, "Not applicable"), lookup(3, "Mak"), lookup(4, "Rate bands")];
    expect(shortlistLookups(lookups, "rates notes makes").lookups.map((item) => item.dataLookupId)).toEqual([4]);
  });

  it("joins each pair of adjacent request words as one more word", () => {
    const lookups = [lookup(1, "Postcode"), lookup(2, "Email domains"), lookup(3, "Post office")];
    expect(shortlistLookups(lookups, "the post code").lookups.map((item) => item.dataLookupId)).toEqual([1, 3]);
    expect(shortlistLookups(lookups, "an e mail").lookups.map((item) => item.dataLookupId)).toEqual([2]);
  });

  it("matches a word in a camelCase name", () => {
    expect(shortlistLookups([lookup(1, "VehicleMakes"), lookup(2, "Occupations")], "vehicle").lookups).toEqual([lookup(1, "VehicleMakes")]);
  });

  it("keeps the order of the loaded list and each id and name unchanged", () => {
    const result = shortlistLookups(manyLookups(), "vehicle");
    const ids = result.lookups.map((item) => item.dataLookupId);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(result.lookups[0]).toEqual(lookup(8, "Vehicle makes 7"));
  });

  it("sends no lookup when no word of the request is in a name", () => {
    expect(shortlistLookups(manyLookups(), "Add a question for the occupation")).toEqual({ lookups: [], sent: 0, total: 3000 });
  });

  it("sends no lookup for an empty request or a request of short and common words only", () => {
    expect(shortlistLookups(manyLookups(), "")).toEqual({ lookups: [], sent: 0, total: 3000 });
    expect(shortlistLookups(manyLookups(), "Add a UK lookup for the question")).toEqual({ lookups: [], sent: 0, total: 3000 });
  });

  it("matches a word with any case and any marks around it", () => {
    const lookups = [lookup(1, "OCCUPATIONS"), lookup(2, "Trade_Occupations"), lookup(3, "Occupation codes"), lookup(4, "Trades")];
    expect(shortlistLookups(lookups, "Use the occupations list.").lookups.map((item) => item.dataLookupId)).toEqual([1, 2, 3]);
  });

  it("never matches a lookup with an empty name", () => {
    expect(shortlistLookups([lookup(1, ""), lookup(2, "Vehicle makes")], "vehicle")).toEqual({ lookups: [lookup(2, "Vehicle makes")], sent: 1, total: 2 });
  });

  it("gives zero of zero for an empty list", () => {
    expect(shortlistLookups([], "vehicle")).toEqual({ lookups: [], sent: 0, total: 0 });
  });
});

describe("offeredLookups", () => {
  it("leaves out the notes lookup of each scheme, and keeps the others in order", () => {
    const [makes, own, notes, other] = [{ dataLookupId: 1, displayName: "Vehicle makes" }, { dataLookupId: 2, displayName: "Assist notes - scheme 55" }, { dataLookupId: 3, displayName: "Notes" }, { dataLookupId: 4, displayName: "Assist notes - scheme 9" }];
    expect(offeredLookups([makes, own, notes, other])).toEqual([makes, notes]);
  });
});

describe("lookupIds", () => {
  it("gives each id as the text that fileLookup holds", () => {
    expect(lookupIds([lookup(12, "A"), lookup(34, "B")])).toEqual(new Set(["12", "34"]));
  });
});
