import { describe, expect, it } from "vitest";
import { answerToken, caseToken, eachRow, escapeText, readTokens, rowNumber, showUnless, wholeTable, type AnswerField } from "./tokens";

// The token syntax of a SchemeServe document. All names are synthetic.

const field = (name: string, controlType: AnswerField["controlType"], table: string | null = null): AnswerField => ({ name, controlType, table });
const printed = (name: string, controlType: AnswerField["controlType"], table: string | null = null) => {
  const token = answerToken(field(name, controlType, table));
  return token.ok ? token.print : token.reason;
};

describe("the token of an answer", () => {
  it.each([
    ["DropDown", "##[Roof_Value]##"],
    ["YesNo", "##[Roof_Value]##"],
    ["Number", "##[Roof_Value]##"],
    ["Radio", "##[Roof_Value]##"],
    ["YesNoDropDown", "##[Roof_Value]##"],
    ["FileLookup", "##[Roof_Value]##"],
    ["Postcode", "##[Roof_Value]##"],
    ["Client.CompanyName", "[Roof]"],
    ["Client.Phone", "[Roof]"],
    // The answer is "1-Year", and only the plain token prints "1 Year".
    ["TermChoice", "[Roof]"],
    ["Percentage", "##[Roof_Value]##%"],
    ["Money", '##[Policy_Roof_Cover].ToString("C2")##'],
    ["DatePicker", '##[Roof_DateValue].ToString("dd MMMM yyyy")##'],
    ["CheckBox", "##IF([Roof_Value]='checked','Yes',[Roof_Value])##"],
  ] as const)("prints %s in its own form", (controlType, token) => {
    expect(printed("Roof", controlType)).toBe(token);
  });

  it("prints free text with a plain token, because SchemeServe drops the words in brackets after a formula", () => {
    expect(printed("Notes", "Text")).toBe("[Notes]");
    expect(printed("Notes", "TextArea")).toBe("[Notes]");
    expect(printed("Notes", "Text", "Kennels")).toBe("##[Kennels_Notes_Value]##");
  });

  it("leaves out the empty parts of an address", () => {
    const token = answerToken(field("Site", "Address", "Kennels"));
    expect(token).toMatchObject({ ok: true, emptyWhen: "[Kennels_Site_AddressLine1_Value]='' AND [Kennels_Site_AddressLine2_Value]='' AND [Kennels_Site_TownCity_Value]='' AND [Kennels_Site_County_Value]='' AND [Kennels_Site_Postcode_Value]=''" });
    expect(printed("Site", "Address", "Kennels")).toBe(
      "##[Kennels_Site_AddressLine1_Value]####IF([Kennels_Site_AddressLine2_Value]='','','<br />'+[Kennels_Site_AddressLine2_Value])##" +
        "##IF([Kennels_Site_TownCity_Value]='','','<br />'+[Kennels_Site_TownCity_Value])####IF([Kennels_Site_County_Value]='','','<br />'+[Kennels_Site_County_Value])##" +
        "##IF([Kennels_Site_Postcode_Value]='','','<br />'+[Kennels_Site_Postcode_Value])##",
    );
  });

  it.each(["Client.ContactName", "Standard.ContactName"] as const)("puts a space between the parts of %s", (controlType) => {
    expect(printed("Who", controlType)).toMatch(/^##\[Who_\w+_Value\]##(##IF\(\[Who_\w+_Value\]='','',' '\+\[Who_\w+_Value\]\)##)+$/);
  });

  it("does not hide the email address, because it comes from the client and not from an answer", () => {
    expect(answerToken(field("Email", "Client.Email"))).toEqual({ ok: true, print: "[Email]", emptyWhen: null });
  });

  it.each(["Title", "Spacer", "Hidden", "DownloadDocument", "FileUpload"] as const)("refuses %s, because it holds no answer", (controlType) => {
    expect(printed("Roof", controlType)).toBe("no-answer");
  });

  it.each(["DvlaLookup", "Total", "ApiCallback", "MultiPage"] as const)("refuses %s, because no form is known", (controlType) => {
    expect(printed("Roof", controlType)).toBe("type");
  });

  it("refuses a column that the block of SchemeServe cannot find", () => {
    expect(printed("Flood_Risk", "YesNo", "Kennels")).toBe("##[Kennels_Flood_Risk_Value]##");
    expect(printed("Flood_Risk_YN", "YesNo", "Kennels")).toBe("name");
    expect(printed("Flood_Rates", "YesNo", "Kennels")).toBe("name");
    expect(printed("Old_Site", "Address", "Kennels")).toBe("name");
    expect(printed("Flood_Risk_YN", "YesNo")).toBe("##[Flood_Risk_YN_Value]##");
  });

  it("refuses a name that SchemeServe reads as another thing", () => {
    for (const prefix of ["Policy", "Case", "MtaDiff", "PreviousAnswer", "RiskGroup"]) {
      expect(printed(`${prefix}_Term`, "DropDown")).toBe("name");
      expect(printed("Term", "DropDown", `${prefix}_Kennels`)).toBe("name");
    }
    expect(printed("Roof]", "DropDown")).toBe("name");
  });
});

describe("a name that gives a wrong value", () => {
  it("refuses money when SchemeServe takes Policy_ out of the name", () => {
    expect(printed("Limit", "Money", "ExistingPolicy")).toBe("name");
    expect(printed("OldPolicy_Limit", "Money")).toBe("name");
    // The token is "[Policy_OldPolicy_Cover]", so the name loses its end.
    expect(printed("OldPolicy", "Money")).toBe("name");
    // Only a token that starts with "Policy_" loses it, and only money has such a token.
    expect(printed("Insurer", "Text", "ExistingPolicy")).toBe("##[ExistingPolicy_Insurer_Value]##");
    expect(printed("OldPolicy", "YesNo")).toBe("##[OldPolicy_Value]##");
  });

  it("refuses a name that is a claim excess", () => {
    expect(printed("Excess_1", "Money")).toBe("name");
    expect(printed("Excess_1_Fire", "Text")).toBe("name");
    expect(printed("MyExcess_2", "DropDown")).toBe("name");
    expect(printed("1", "Money", "Excess")).toBe("name");
    expect(printed("Excess", "Money")).toBe('##[Policy_Excess_Cover].ToString("C2")##');
  });
});

describe("the facts of the case", () => {
  it.each([
    ["scheme", "[SchemeName]"],
    ["reference", "[PolicyReference]"],
    ["insurer", "[InsurerFullName]"],
    ["broker", "##[Agent.Name]##"],
    ["broker-reference", "##[Agent.AccountRef]##"],
    ["start", '##[Policy.InceptionDate].ToString("dd MMMM yyyy")##'],
    ["effective", "[InceptionDate]"],
    ["end", "[ExpiryDate]"],
    ["today", "[CurrentDate]"],
  ] as const)("prints %s", (item, token) => {
    expect(caseToken(item)).toBe(token);
  });
});

describe("the text around the tokens", () => {
  it("hides text from the token engine and from HTML", () => {
    expect(escapeText('Cover [A] ## 4 < 5 & "b"')).toBe("Cover &#91;A&#93; &#35;&#35; 4 &lt; 5 &amp; &quot;b&quot;");
    expect(escapeText("One\nTwo\r\nThree")).toBe("One<br />Two<br />Three");
  });

  it("puts the block of a table around the HTML", () => {
    expect(eachRow("Kennels", "<p>x</p>")).toBe('[GroupBy Field="Kennels"]\n<p>x</p>\n[/GroupBy]');
    expect(rowNumber("Kennels")).toBe("##[Kennels_RowNumber]##");
    expect(wholeTable("Claims")).toBe("[Claims]");
    expect(showUnless("[Roof_Value]=''")).toBe("display:##IF([Roof_Value]='','none','')##");
  });
});

describe("the reader of a file", () => {
  it("reads each token that the writer makes", () => {
    const money = answerToken(field("Value", "Money", "Kennels"));
    const address = answerToken(field("Home", "Address"));
    if (!money.ok || !address.ok) throw new Error("No token.");
    const html = `<p style="${showUnless(address.emptyWhen!)}">${address.print}</p>\n${eachRow("Kennels", `${rowNumber("Kennels")} ${money.print}`)}\n${wholeTable("Claims")} ${caseToken("broker")} ${escapeText("[a] ## b ##")}`;
    const { uses, faults } = readTokens(html);
    expect(faults).toEqual([]);
    expect(uses).toContainEqual({ name: "Kennels_Value", form: "_Cover", block: "Kennels", source: "[Policy_Kennels_Value_Cover]", whole: '##[Policy_Kennels_Value_Cover].ToString("C2")##' });
    expect(uses).toContainEqual({ name: "Claims", form: "plain", block: null, source: "[Claims]", whole: "[Claims]" });
    expect(uses).toContainEqual(expect.objectContaining({ name: "Home_County", form: "_Value", block: null, source: "[Home_County_Value]" }));
    expect(uses).toContainEqual({ name: "Kennels", form: "_RowNumber", block: "Kennels", source: "[Kennels_RowNumber]", whole: "##[Kennels_RowNumber]##" });
  });

  it.each([
    ["a formula with no end", "<p>##[Roof_Value]</p>", "open-formula"],
    ["a formula on two lines", "<p>##IF([Roof_Value]='',\n'a','b')##</p>", "open-formula"],
    ["a formula with a missing bracket", "<p>##IF([Roof_Value]='','a','b'##</p>", "formula"],
    ["a formula with a function that Assist does not write", "<p>##Max([Roof_Value],1)##</p>", "formula"],
    ["a block with no end", '[GroupBy Field="Kennels"]<p></p>', "open-block"],
    ["an end with no block", "<p></p>[/GroupBy]", "open-block"],
    ["a token with no end", "<p>[Roof</p>", "bracket"],
    ["a token with no start", "<p>Roof]</p>", "bracket"],
    ["a token with no end before another", "<p>[Roof</p>\n<p>[Name]</p>", "bracket"],
    ["a bracket around a formula", "<p>[##[Roof_Value]##</p>", "bracket"],
    ["a block in angle brackets", '<GroupBy Field="Kennels"><p></p></GroupBy>', "angle-mark"],
    ["a condition in angle brackets", '<displayif formula="1">', "angle-mark"],
    ["a block in a block", '[GroupBy Field="A"][GroupBy Field="B"][/GroupBy][/GroupBy]', "open-block"],
  ])("refuses %s", (_, html, kind) => {
    expect(readTokens(html).faults.map((fault) => fault.kind)).toContain(kind);
  });
});
