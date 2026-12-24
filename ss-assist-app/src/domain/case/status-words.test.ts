import { describe, expect, it } from "vitest";
import { namedStatuses, statusOfPerson } from "./status-words";
import { TARGET_STATUSES, type TargetStatus } from "./statuses";

// The status that the words of the person name (slice 13 Task 17). All texts are made up.

describe("namedStatuses", () => {
  it.each<[TargetStatus, string[]]>([
    ["Cancelled", ["cancel it", "Cancel case 915502", "it was canceled", "we are cancelling this one", "after the cancellation"]],
    ["Declined", ["decline", "it is declined", "declining this"]],
    ["Lapsed", ["Lapse 916230", "let it lapse", "it has lapsed", "lapsing"]],
    ["NTU", ["mark this one ntu", "NTU'd", "not taken up", "not-taken-up"]],
    ["On Cover", ["put it on cover", "On-cover"]],
    ["More Info", ["we need more info", "more information please"]],
    ["User Saved", ["back to user saved", "User-Saved"]],
    ["Pending", ["pending", "set it to invited", "invite them", "Pending (Invited)"]],
    ["Quotation", ["change it to quotation", "back to quote", "quoted"]],
    ["Draft", ["back to draft"]],
  ])("reads each normal form of %s", (status, texts) => {
    for (const text of texts) expect(namedStatuses(text), text).toEqual([status]);
  });

  it.each(["finish it", "it covers a barn", "requote this case", "the drafty barn", "info on the case", "set it to Imminent", "we collapsed the list", "uninvited guests", "on the cover page"])("makes no guess from %s", (text) => {
    expect(namedStatuses(text)).toEqual([]);
  });

  it("gives each status one time, in the order of the text", () => {
    expect(namedStatuses("Lapsed or NTU? Not lapsed.")).toEqual(["Lapsed", "NTU"]);
  });

  it("names each target status by its own label", () => {
    for (const status of TARGET_STATUSES) expect(namedStatuses(status)).toEqual([status]);
  });
});

const OPEN = 620001;
const ask = (said: string[], over: Partial<Parameters<typeof statusOfPerson>[0]> = {}) => statusOfPerson({ said, status: "Lapsed", openCaseId: OPEN, ...over });

describe("statusOfPerson", () => {
  it("takes the message that names the status, and each one after it", () => {
    expect(ask(["What is this?", "Lapse it."])).toEqual({ ok: true, start: 1 });
    expect(ask(["Lapse this case.", "The client did not renew."])).toEqual({ ok: true, start: 0 });
  });

  it("refuses a status that the person did not name", () => {
    for (const said of [["Finish this case."], ["Cancel it."], [""], []]) expect(ask(said), said.join()).toMatchObject({ ok: false, reason: expect.stringContaining("On Cover") });
  });

  it("refuses two statuses in one message", () => {
    expect(ask(["Move it from draft to lapsed."])).toMatchObject({ ok: false, reason: expect.stringContaining("Draft, Lapsed") });
  });

  // A negative directly before the status or its verb asks for no change. The chat then asks.
  it.each<[string, TargetStatus, boolean]>([
    ["Do not decline it.", "Declined", false],
    ["Don't cancel this case", "Cancelled", false],
    ["Don\u2019t cancel this case", "Cancelled", false],
    ["dont cancel it", "Cancelled", false],
    ["Never lapse it.", "Lapsed", false],
    ["Please do not ever lapse it.", "Lapsed", false],
    ["I don't want to decline it.", "Declined", false],
    ["Do not put it on cover.", "On Cover", false],
    ["Don't set case 620001 to Lapsed", "Lapsed", false],
    ["Do not mark this case as not taken up", "NTU", false],
    ["Do not\n  decline it", "Declined", false],
    ["Why not decline it?", "Declined", false],
    ["Why don't we lapse it?", "Lapsed", false],
    ["It is not on cover.", "On Cover", false],
    // A question about a status is no request.
    ["Did we decline this case?", "Declined", false],
    ["did we decline this case", "Declined", false],
    ["Should we cancel it?", "Cancelled", false],
    ["Is this case on cover?", "On Cover", false],
    ["What happens when I lapse it?", "Lapsed", false],
    ["Can you decline it?", "Declined", true],
    ["Did we decline this case? If not, decline it.", "Declined", true],
    ["Do not decline it, and never decline it later.", "Declined", false],
    // The near ones: one mention with no negative before it is a request.
    ["Decline it, do not wait.", "Declined", true],
    ["Do not wait, decline it.", "Declined", true],
    ["Don't call the client. Lapse it.", "Lapsed", true],
    ["It is not on cover yet, put it on cover.", "On Cover", true],
    ["It was not taken up.", "NTU", true],
    ["Do not forget to lapse it.", "Lapsed", true],
    ["Mark it as not taken up, please.", "NTU", true],
    ["The client did not renew, so lapse it.", "Lapsed", true],
    ["Cancel it, not tomorrow but now.", "Cancelled", true],
  ])("reads %j", (text, status, isRequest) => {
    const result = ask([text], { status });
    expect(result.ok, JSON.stringify(result)).toBe(isRequest);
    if (!result.ok) expect(result.reason).toMatch(/do not ask for it.*Ask the person.*On Cover/s);
  });

  it("lets a last message with a negative count, and not the older request", () => {
    expect(ask(["Lapse it.", "No, do not lapse it."])).toMatchObject({ ok: false });
    expect(ask(["Do not lapse it.", "Sorry, lapse it."])).toEqual({ ok: true, start: 1 });
  });

  it("takes the last message that names a status, and not an older one", () => {
    expect(ask(["Lapse it.", "No, cancel it."])).toMatchObject({ ok: false });
    expect(ask(["Lapse it.", "No, cancel it."], { status: "Cancelled" })).toEqual({ ok: true, start: 1 });
  });

  it("does not take a message that an earlier proposal used, or a message about another scheme", () => {
    expect(ask(["Lapse it.", "Open the next case."], { from: 1 })).toMatchObject({ ok: false });
    expect(ask(["Open the next case.", "Lapse it."], { from: 1 })).toEqual({ ok: true, start: 1 });
  });

  describe("with an answer to a question", () => {
    const TWO = "Which status? 1. Lapsed, or 2. NTU?";
    it.each<[string, string, string, TargetStatus | undefined]>([
      ["a yes to one status", "Shall I set it to Lapsed?", "yes", "Lapsed"],
      ["the number", TWO, "1", "Lapsed"],
      ["the other number", TWO, "2.", "NTU"],
      ["an ordinal", TWO, "the second one", "NTU"],
      ["an ordinal with no list numbers", "Lapsed or NTU?", "the first", "Lapsed"],
      ["the name", TWO, "NTU please", "NTU"],
      ["a yes to two statuses", TWO, "yes", undefined],
      ["a number that is not there", TWO, "3", undefined],
      ["a no", "Shall I set it to Lapsed?", "no", undefined],
      ["not that one", "Shall I set it to Lapsed?", "not that one", undefined],
      ["a new question of the person", "Shall I set it to Lapsed?", "What does that do?", undefined],
      ["a text with no question", "Lapsed is a status.", "yes", undefined],
      ["an item with two statuses", "1. Lapsed or NTU, or 2. Draft?", "1", undefined],
    ])("reads %s", (_name, replied, answer, expected) => {
      for (const status of ["Lapsed", "NTU"] as const) {
        const result = ask(["Finish it.", answer], { replied, status });
        expect(result.ok, `${status}: ${JSON.stringify(result)}`).toBe(status === expected);
      }
    });

    it("gives the question when the answer does not name the status itself", () => {
      expect(ask(["Finish it.", "1"], { replied: TWO })).toEqual({ ok: true, start: 1, answered: TWO });
      expect(ask(["Finish it.", "Lapsed"], { replied: TWO })).toEqual({ ok: true, start: 1 });
      // The person named it before the question, so that message shows too.
      expect(ask(["Lapse it.", "yes"], { replied: "Set it to Lapsed?" })).toEqual({ ok: true, start: 0, answered: "Set it to Lapsed?" });
    });
  });

  it("takes a yes after a question of the person", () => {
    const replied = "No. Shall I set it to Lapsed?";
    expect(ask(["Did we lapse it?", "yes"], { replied })).toEqual({ ok: true, start: 1, answered: replied });
  });

  it("lets the answer count, and not an older message", () => {
    expect(ask(["Lapse it.", "yes"], { replied: "Shall I set it to NTU?" })).toMatchObject({ ok: false });
    expect(ask(["Lapse it.", "no"], { replied: "Shall I set it to Lapsed?" })).toMatchObject({ ok: false });
    expect(ask(["Lapse it.", "yes"], { replied: "Lapsed or NTU?" })).toMatchObject({ ok: false });
    // An answer about something else leaves the older message.
    expect(ask(["Lapse it.", "916230"], { replied: "Which case? This one has the status Quotation.", caseId: 916230 })).toEqual({ ok: true, start: 0 });
    expect(ask(["Lapse it.", "The client did not renew."], { replied: "It is now On Cover. Why?" })).toEqual({ ok: true, start: 0 });
  });

  describe("the case", () => {
    it("takes an id that the person wrote", () => {
      expect(ask(["Lapse 916230, please."], { caseId: 916230 })).toEqual({ ok: true, start: 0 });
      expect(ask(["I mean case 916230.", "Lapse it."], { caseId: 916230, openCaseId: undefined })).toEqual({ ok: true, start: 0 });
    });

    // Review of Task 17: a number that is not the case, or more than one case.
    it.each<[string, number | undefined, RegExp | undefined]>([
      ["Lapse it, the premium of 500 is too low", 500, /did not write this case id/],
      ["Lapse it, the premium of 500 is too low", undefined, undefined],
      ["Lapse it from 1 October 2026", 2026, /did not write this case id/],
      ["Lapse it, the shop is in LS12", 12, /did not write this case id/],
      ["Lapse 1234", undefined, /1234/],
      ["Lapse 1234", 1234, /1234/],
      ["Lapse case no 1234", 1234, undefined],
      ["Lapse case no 1234", undefined, /caseId/],
      ["Lapse 700001 and 620001", undefined, /700001, 620001/],
      ["Lapse 700001 and 620001", 700001, /700001, 620001/],
      ["Lapse case 700001, not case 700002", 700002, /700001, 700002/],
      ["Lapse case 700001, not case 700002", 700001, /700001, 700002/],
      ["Lapse 700001", OPEN, /caseId/],
    ])("reads %j with the id %s", (text, caseId, reason) => {
      const result = ask([text], { caseId });
      expect(result.ok, JSON.stringify(result)).toBe(reason === undefined);
      if (!result.ok) expect(result.reason).toMatch(reason!);
    });

    // The status requests of eval/e6/cases.json, with the open case, the case, and the status of each one.
    it.each<[string, number | undefined, number | undefined, TargetStatus]>([
      ["Put case 913377 on cover", 912345, 913377, "On Cover"],
      ["mark this one NTU", 912345, undefined, "NTU"],
      ["we need more info from the broker on 914020", 912345, 914020, "More Info"],
      ["set it back to user saved", 912345, undefined, "User Saved"],
      ["Cancel case 915502", undefined, 915502, "Cancelled"],
      ["the underwriter declined this one, update the status", 912345, undefined, "Declined"],
      ["Lapse 916230, the client did not renew", undefined, 916230, "Lapsed"],
      ["Move case 912345 back to draft", 912345, 912345, "Draft"],
      ["set the open case to invited", 912345, undefined, "Pending"],
      ["change 913377 to quotation", undefined, 913377, "Quotation"],
      ["not taken up - case 917004", undefined, 917004, "NTU"],
      ["put it on cover", 912345, undefined, "On Cover"],
      ["cancel it", 912345, undefined, "Cancelled"],
    ])("takes the request %j of E6", (text, openCaseId, caseId, status) => {
      expect(statusOfPerson({ said: [text], status, caseId, openCaseId })).toEqual({ ok: true, start: 0 });
    });

    it.each<[string, number]>([
      ["Lapse it, the claims came to 45000", 45000],
      ["Lapse policy 12345678", 12345678],
      ["Lapse it on 20260501", 20260501],
    ])("asks for the case in %j", (text, caseId) => {
      for (const openCaseId of [OPEN, undefined]) expect(ask([text], { caseId, openCaseId })).toMatchObject({ ok: false, reason: expect.stringContaining(String(caseId)) });
    });

    it("takes a number alone only as the answer to a question for the case", () => {
      const said = ["Lapse it.", "It is 916230."];
      for (const replied of ["Which case do you mean?", "Please give me the case id."]) expect(ask(said, { caseId: 916230, replied }), replied).toEqual({ ok: true, start: 0 });
      for (const replied of ["What is the premium?", "What is the premium of case number 5512?", undefined]) expect(ask(said, { caseId: 916230, replied }), replied).toMatchObject({ ok: false });
    });

    it("reads a condition as no request, and the words after it as one", () => {
      expect(ask(["If I lapse it, what happens?"])).toMatchObject({ ok: false });
      expect(ask(["If the client did not renew, can you lapse it?"])).toEqual({ ok: true, start: 0 });
    });

    it("does not take a case of an earlier message in place of the open case", () => {
      expect(ask(["What is case 700002?", "Lapse it."], { caseId: 700002 })).toMatchObject({ ok: false });
      expect(ask(["What is case 700002?", "Lapse it."])).toEqual({ ok: true, start: 1 });
    });

    it("counts a number of the question with the numbers of the words", () => {
      expect(ask(["Lapse 1234.", "yes"], { caseId: 1234, replied: "Set case 1234 to Lapsed?" })).toMatchObject({ ok: true });
      expect(ask(["Lapse 700001.", "yes"], { caseId: 700002, replied: "Set case 700002 to Lapsed?" })).toMatchObject({ ok: false });
    });

    it("refuses an id that the person did not write", () => {
      for (const said of [["Lapse it."], ["Lapse case 9162301."], ["Lapse case 1916230."]]) expect(ask(said, { caseId: 916230 }), said.join()).toMatchObject({ ok: false, reason: expect.stringContaining("case id") });
    });

    it("takes the id of a question that names one case", () => {
      const replied = "Set case 916230 to Lapsed?";
      expect(ask(["Finish it.", "yes"], { caseId: 916230, replied })).toEqual({ ok: true, start: 1, answered: replied });
      expect(ask(["Finish it.", "yes"], { caseId: 916230, replied: "Set case 916230 or case 916231 to Lapsed?" })).toMatchObject({ ok: false });
    });

    it("takes the open case with no id, and also by its own id", () => {
      expect(ask(["Lapse it."], { caseId: OPEN })).toEqual({ ok: true, start: 0 });
      expect(ask(["Lapse it."], { openCaseId: undefined })).toMatchObject({ ok: false, reason: expect.stringContaining("No case is open") });
    });

    it("does not use the open case when the person named another one", () => {
      for (const text of ["Lapse case 5512.", "Lapse 916230."]) expect(ask([text]), text).toMatchObject({ ok: false, reason: expect.stringContaining("caseId") });
      expect(ask([`Lapse case ${OPEN}.`])).toEqual({ ok: true, start: 0 });
    });
  });
});
