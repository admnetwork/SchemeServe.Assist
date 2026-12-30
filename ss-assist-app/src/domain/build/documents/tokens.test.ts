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
    expect(printed("Policy_Term", "DropDown")).toBe("name");
    expect(printed("RiskGroup_1", "DropDown")).toBe("name");
    expect(printed("Roof]", "DropDown")).toBe("name");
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
    expect(uses).toContainEqual({ name: "Kennels_Value", form: "_Cover", block: "Kennels", source: '[Policy_Kennels_Value_Cover]' });
    expect(uses).toContainEqual({ name: "Claims", form: "plain", block: null, source: "[Claims]" });
    expect(uses).toContainEqual({ name: "Home_County", form: "_Value", block: null, source: "[Home_County_Value]" });
    expect(uses).toContainEqual({ name: "Kennels", form: "_RowNumber", block: "Kennels", source: "[Kennels_RowNumber]" });
  });

  it.each([
    ["a formula with no end", "<p>##[Roof_Value]</p>", "open-formula"],
    ["a formula on two lines", "<p>##IF([Roof_Value]='',\n'a','b')##</p>", "open-formula"],
    ["a formula with a missing bracket", "<p>##IF([Roof_Value]='','a','b'##</p>", "formula"],
    ["a formula with a function that Assist does not write", "<p>##Max([Roof_Value],1)##</p>", "formula"],
    ["a block with no end", '[GroupBy Field="Kennels"]<p></p>', "open-block"],
    ["an end with no block", "<p></p>[/GroupBy]", "open-block"],
    ["a block in a block", '[GroupBy Field="A"][GroupBy Field="B"][/GroupBy][/GroupBy]', "open-block"],
  ])("refuses %s", (_, html, kind) => {
    expect(readTokens(html).faults.map((fault) => fault.kind)).toContain(kind);
  });
});
