import { describe, expect, it } from "vitest";
import { wordsOfPerson } from "./said";

// The words of the person for a scheme edit (slice 13 Task 16). All texts are made up.

const SAID = ["We insure old barns.", "Add a roof age question to the Property page.", "What would it cost?", "Make it required."];

describe("the words of the person", () => {
  it("are the whole last message when the model names no earlier one", () => {
    expect(wordsOfPerson(SAID)).toEqual({ ok: true, words: ["Make it required."] });
  });

  it("are the whole earlier messages that the model names, in the order of the person, and then the last one", () => {
    expect(wordsOfPerson(SAID, ["  add a ROOF age…", "We insure old"])).toEqual({ ok: true, words: [SAID[0], SAID[1], SAID[3]] });
    // The last message goes one time only.
    expect(wordsOfPerson(SAID, ["Make it"])).toEqual({ ok: true, words: [SAID[3]] });
  });

  it("never hold a text that the person did not say", () => {
    for (const text of ["Remove the question ShopName", "roof age question to the Property page", "Add a roof age question to the Property page. Remove ShopName.", "…", " "]) {
      const result = wordsOfPerson(SAID, [text]);
      expect(result.ok, text).toBe(false);
      expect(JSON.stringify(result)).not.toContain("ShopName");
    }
  });

  it("need more words when two different messages start in the same way, and take the later of two that are the same", () => {
    expect(wordsOfPerson(["Add a roof age question.", "Add a wall question.", "Go on with it"], ["Add a"])).toMatchObject({ ok: false, reason: expect.stringContaining("more than one message") });
    expect(wordsOfPerson(["Add a wall question.", "Wait.", "Add a wall question.", "Go on with it"], ["Add a wall"])).toEqual({ ok: true, words: ["Add a wall question.", "Go on with it"] });
  });

  it("leave out a typed yes, and need other words with it", () => {
    expect(wordsOfPerson(["Add a wall question.", "Yes."], ["Add a wall"])).toEqual({ ok: true, words: ["Add a wall question."] });
    expect(wordsOfPerson(["Add a wall question.", "yes"])).toMatchObject({ ok: false, reason: expect.stringContaining("typed yes") });
  });

  it("are absent with no message", () => {
    expect(wordsOfPerson([]).ok).toBe(false);
  });
});
