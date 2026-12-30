import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { Question, QuestionSet } from "../question-set/types";
import { namesForSpeech } from "./names";
import { MAX_NAME_CHARACTERS, MAX_NAMES, MAX_NAMES_BYTES, readTranscribeRequest } from "./transcribe";

// Every name is made up.
const ask = (formName: string, text: string | null, more: Partial<Question> = {}): Question => ({ ...question(formName), text, ...more });
function pages(...list: [string, ...Question[]][]): QuestionSet {
  const set = setWithPages(...list.map(([, ...questions]) => questions));
  return { ...set, questionPages: set.questionPages.map((page, at) => ({ ...page, pageTitle: list[at][0] })) };
}
const bytes = (names: readonly string[]) => new TextEncoder().encode(names.join("")).length;

describe("namesForSpeech", () => {
  it("gives the words that are not plain English, the most used first", () => {
    const set = pages(
      ["Buildings", ask("A", "Is the Zebworth survey complete?"), ask("B", "What is the EML of the building?")],
      ["Cover", ask("C", "Does the EML include the QuixPanel cladding?")],
    );
    expect(namesForSpeech(set)).toEqual(["EML", "Zebworth", "QuixPanel"]);
  });

  it("gives nothing for plain words, a title in capitals, and a title with a capital on each word", () => {
    expect(namesForSpeech(pages(["Your Business Details", ask("A", "WHAT IS THE AGE OF THE ROOF"), ask("B", "How old is the roof? Is it flat?")]))).toEqual([]);
  });

  it("puts the open question and its page first", () => {
    const set = pages(["Roof", ask("RoofAge", "Age of the thatch")], ["Cover", ask("C", "Does the EML apply?")]);
    expect(namesForSpeech(set, "RoofAge")).toEqual(["Age of the thatch", "Roof", "EML"]);
    expect(namesForSpeech(set, "Unknown")).toEqual(["EML"]);
  });

  it("uses no answer, option, default, system name, or address", () => {
    const set = pages(["Cover", ask("SysZETA", 'Send it to help@Zetafirm.example or https://Zetaweb.example, see <b title="ZETAtag">the guide</b>', {
      defaultValue: "ZETAdefault", helpText: "ZETAhelp", tag: "ZETA", options: [{ key: "ZETAkey", value: "ZETAvalue" }],
    })]);
    expect(namesForSpeech(set)).toEqual([]);
  });

  it("obeys each limit of the request, in bytes", () => {
    const words = Array.from({ length: 60 }, (_, at) => `The Ωμέγ${String.fromCharCode(65 + (at % 26))}${String.fromCharCode(65 + Math.floor(at / 26))} part`);
    const set = pages(["Cover", ask("Long", "x".repeat(MAX_NAME_CHARACTERS + 1)), ...words.map((text, at) => ask(`Q${at}`, text))]);
    const names = namesForSpeech(set, "Long");
    expect(names.length).toBeGreaterThan(5);
    expect(names.length).toBeLessThanOrEqual(MAX_NAMES);
    expect(bytes(names)).toBeLessThanOrEqual(MAX_NAMES_BYTES);
    expect(readTranscribeRequest({ audio: "GkXfow==", type: "audio/webm", language: "en", names })).toMatchObject({ ok: true });
  });

  it("gives at most 20 names", () => {
    const set = pages(["Cover", ...Array.from({ length: 40 }, (_, at) => ask(`Q${at}`, `The ${String.fromCharCode(65 + (at % 26))}${at < 26 ? "Q" : "Z"} part`))]);
    expect(namesForSpeech(set)).toHaveLength(MAX_NAMES);
  });

  it("gives nothing with no set", () => {
    expect(namesForSpeech(undefined)).toEqual([]);
  });
});
