import { describe, expect, it } from "vitest";
import { isOnlyRule, tellsOnly } from "./spec-asks";

// The sentences that ask a person for nothing (slice 11 Task 35). Code leaves out a question only with a positive sign: a document that is
// described, a message in quotation marks, or a rule. Synthetic values only.

const whole = (text: string) => [{ start: 0, end: text.length }];
const placeOf = (text: string, words: string) => ({ start: text.indexOf(words), end: text.indexOf(words) + words.length });
// sentence has the sentence of the question, and quote has the words of the question in it.
const tells = (text: string, quote = text, sentence = text) => tellsOnly(text, placeOf(text, quote), [placeOf(text, sentence)]);

describe("tellsOnly", () => {
  it.each([
    "Is there a dog?",
    "Ask whether the gate is in good order, and refer it when it is not.",
    "Any walks go in a table.",
    "How old the dog is matters to us.",
    "Breed, size, and colour please.",
    "Also the postcode.",
    "We would like the date of the last visit.",
    "The last visit date is required.",
    "Owner to provide the number of dogs.",
    "Give the year of birth.",
    "We need the policy start date.",
    "The report date must be entered.",
    "The statement number must be given.",
    "We need a schedule of the dogs.",
    "The schedule must list each dog with its age.",
    "We need one certificate for each dog.",
    "The certificate must state the name, and we need the age of each dog.",
    "For each certificate the owner must state the number of runs.",
    "The certificate shows the kennel name, and the owner must state the number of runs.",
    "The certificate shows the kennel name, and the vet should also provide the age of each dog.",
    "The certificate shows the kennel name, and please give the age of each dog.",
    "The certificate shows the kennel name, and the age of each dog is needed.",
    'The floor list shows "Wood" and "Stone".',
    'The answers of the drop-down read "Wood".',
    'For the floor we show "Wood", "Stone", or "Grass".',
    "The policy holder must state the number of runs.",
    "The rate is 2% for a big dog.",
    "Refer it when the owner selects a wooden floor.",
    'Ask "Does the dog bark?"',
    'The question should say "How old is the dog?"',
    "Give the \u201cusual value\u201d of the dog.",
  ])("is false with no positive sign: %s", (text) => {
    expect(tells(text)).toBe(false);
  });

  it.each([
    "The certificate must state the name of the owner.",
    "The Letter of Welcome should take the reader through the owner, the dogs, and the date.",
    "The certificate shows whether the dog barks.",
    "The certificate shows the name, and must state the age of each dog.",
    "The certificate shows the name, and it should also give the age of each dog.",
    "We refer a kennel over 20 dogs.",
  ])("is true for a document that is described, or a rule: %s", (text) => {
    expect(tells(text)).toBe(true);
  });

  it.each(['say "Please confirm that the dogs are safe."', "show \u201cPlease confirm that the dogs are safe.\u201d", "say 'Please confirm that the owner's dogs are safe.'"])("is true for the words of a message: %s", (message) => {
    const text = `For a kennel with no fence, ${message}`;
    expect(tells(text, "Please confirm that the")).toBe(true);
    expect(tells(text)).toBe(true);
    // The words before the message are a fact of their own.
    expect(tells(text, "a kennel with no fence")).toBe(false);
  });

  it("knows that a pronoun is the document of the sentence before it", () => {
    const text = "The certificate should take the reader through the dogs. It should show one row for each dog, with its breed. It lists the vet.";
    expect(tells(text, "its breed", "It should show one row for each dog, with its breed.")).toBe(true);
    expect(tells(text, "the vet", "It lists the vet.")).toBe(true);
    const other = "The owner has a book. It should show one row for each dog.";
    expect(tells(other, "each dog", "It should show one row for each dog.")).toBe(false);
  });

  it("joins a sentence that a page break cuts after a comma, and no other parts", () => {
    const text = "The certificate shows the name, the breed,\n\nPage 6\nthe age, and the vet.";
    const [first, second] = ["The certificate shows the name, the breed,", "Page 6\nthe age, and the vet."];
    expect(tellsOnly(text, placeOf(text, "the age"), [placeOf(text, second!)])).toBe(true);
    expect(tellsOnly(text, placeOf(text, text), [placeOf(text, first!), placeOf(text, second!)])).toBe(true);
    // A new part after a full stop is no part of the sentence.
    const other = "The certificate shows the name.\n\nPage 6\nAlso the age.";
    expect(tells(other, "the age", "Page 6\nAlso the age.")).toBe(false);
  });

  it("does not join a new sentence, or the text after a list", () => {
    const list = "The certificate shows:\n- the name,\n- the breed,\n\nThe owner must state the number of runs.";
    expect(tells(list, "the number of runs", "The owner must state the number of runs.")).toBe(false);
    const small = "The certificate shows:\n- the name,\n- the breed,\n\nthe number of runs of the kennel";
    expect(tells(small, "the number of runs", "the number of runs of the kennel")).toBe(false);
    const capital = "The certificate shows the name, the breed,\n\nPage 6\nNumber of runs in the kennel";
    expect(tells(capital, "Number of runs", "Page 6\nNumber of runs in the kennel")).toBe(false);
  });

  it("reads the line that introduces a list", () => {
    const text = "We need these facts:\n\n- the breed\n- the age\n\nThe certificate shows:\n\n- the name\n";
    expect(tells(text, "the age", "- the age")).toBe(false);
    expect(tells(text, "the name", "- the name")).toBe(true);
  });

  it("knows a sentence in the middle of a message, and no message in marks with no partner", () => {
    const text = 'When there is no fence, say "The dogs can leave. Please confirm the fence. Then go on." The rate stays.';
    expect(tells(text, "Please confirm the fence", "Please confirm the fence.")).toBe(true);
    const open = 'We say the gate is 40" high.\n\nPlease confirm the fence.\n\nThe door is 80" high.';
    expect(tells(open, "Please confirm the fence", "Please confirm the fence.")).toBe(false);
  });
});

describe("isOnlyRule", () => {
  const rule = (text: string) => isOnlyRule(text, whole(text));
  it.each([
    "We also decline any dog used for fights, races, or guard work, as a banned use.",
    "If the dog bites, we refer the case.",
    "Refer a kennel over 20 dogs.",
    "A dog that bites is declined.",
    "We refer a big dog, and decline it if it bites.",
  ])("is true when each clause is a rule or a condition: %s", (text) => {
    expect(rule(text)).toBe(true);
  });
  it.each([
    "Ask whether the dog bites, and refer it if so.",
    "The owner gives the number of dogs, and we refer more than 20.",
    "Each dog needs a breed.",
    "We decline any dog with bites; type and date of each.",
    "We decline any with more than half of the fence down, percentage of the fence required.",
    "Old kennels are referred with their grade noted.",
    "We refer a wet kennel, state of the roof and walls.",
    "We decline big dogs: breed, weight.",
  ])("is false when a fact can follow: %s", (text) => {
    expect(rule(text)).toBe(false);
  });
});
