import { describe, expect, it } from "vitest";
import { repairMojibake, repairModelText } from "./mojibake";

// A model reply of 2026-12-02 gave each "£" as "Â£": the UTF-8 bytes C2 A3 read as Latin-1. The quote check then
// dropped each fact whose quote held "Â£". Code repairs such text in the model's reply. All texts are synthetic.

describe("repairMojibake", () => {
  it("repairs a pound sign inside a longer text", () => {
    expect(repairMojibake("Sum insured Â£250,000 for buildings")).toEqual({ text: "Sum insured £250,000 for buildings", repaired: true });
  });

  it("repairs a two-byte letter", () => {
    expect(repairMojibake("CafÃ© on the high street")).toEqual({ text: "Café on the high street", repaired: true });
  });

  it("repairs a three-byte character with a windows-1252 continuation", () => {
    expect(repairMojibake("See notesâ€¦")).toEqual({ text: "See notes…", repaired: true });
    expect(repairMojibake("The ownerâ€™s house")).toEqual({ text: "The owner’s house", repaired: true });
  });

  it("repairs each sequence of a text", () => {
    expect(repairMojibake("Â£10 and Â£20")).toEqual({ text: "£10 and £20", repaired: true });
  });

  it("changes nothing in a text with no broken encoding", () => {
    expect(repairMojibake("Sum insured £250,000. Café… The owner’s house.")).toEqual({ text: "Sum insured £250,000. Café… The owner’s house.", repaired: false });
  });

  it("keeps a real Â or Ã that forms no valid sequence", () => {
    expect(repairMojibake("Â la carte")).toEqual({ text: "Â la carte", repaired: false });
    expect(repairMojibake("SÃO PAULO")).toEqual({ text: "SÃO PAULO", repaired: false });
    // A lead with too few continuation characters.
    expect(repairMojibake("â€ alone")).toEqual({ text: "â€ alone", repaired: false });
    // E0 80 80 is an overlong form, so it is not valid UTF-8.
    expect(repairMojibake("à\u0080\u0080")).toEqual({ text: "à\u0080\u0080", repaired: false });
  });

  // Review R1 (2026-12-02): a wider set of leads changed real text. A lead from C4 to DF, such as "É" or "×", with
  // one continuation character is valid UTF-8 too, so the rule takes only "Â", "Ã", and "â" as leads.
  it.each([
    ["CAFÉ\u2019S BAR"],
    ["\u201CCAFÉ\u201D"],
    ["CAFÉ\u00A0LTD"],
    ["3×£500"],
    ["Café\u00A0£3.50"],
    ["Société\u00A0€"],
    ["MÜLLER\u2019S"],
    ["Zoë, São Paulo, naïve"],
    ["«É»"],
  ])("keeps real text %j as it is", (text) => {
    expect(repairMojibake(text)).toEqual({ text, repaired: false });
  });

  // Review O2: text that was broken twice is not repaired, and not counted.
  it.each([["Ã\u201AÂ£500"], ["ÂÂ£"]])("refuses to repair text that was broken twice, %j", (text) => {
    expect(repairMojibake(text)).toEqual({ text, repaired: false });
  });

  it("changes nothing in an empty text", () => {
    expect(repairMojibake("")).toEqual({ text: "", repaired: false });
  });
});

describe("repairModelText", () => {
  it("repairs each string value of a reply and counts the repaired strings", () => {
    const reply = { facts: [{ quote: "Limit Â£5m", value: "Â£5m", label: null }, { quote: "Roof: slate", value: "slate" }], other: 3 };
    expect(repairModelText(reply)).toEqual({
      value: { facts: [{ quote: "Limit £5m", value: "£5m", label: null }, { quote: "Roof: slate", value: "slate" }], other: 3 },
      repaired: 2,
    });
  });

  it("gives a reply with no broken encoding as it is, with a count of 0", () => {
    const reply = { facts: [{ quote: "Limit £5m", value: "£5m" }] };
    expect(repairModelText(reply)).toEqual({ value: reply, repaired: 0 });
  });
});
