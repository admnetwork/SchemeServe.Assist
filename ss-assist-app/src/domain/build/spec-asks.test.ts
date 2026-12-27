import { describe, expect, it } from "vitest";
import { asksAt, isOnlyRule } from "./spec-asks";

// The words that ask a person for a fact (slice 11 Task 35). Synthetic values only.

const whole = (text: string) => [{ start: 0, end: text.length }];
const asks = (text: string) => asksAt(text, whole(text));
const partOf = (text: string, words: string) => [{ start: text.indexOf(words), end: text.indexOf(words) + words.length }];

describe("asksAt", () => {
  it.each([
    "Is there a dog?",
    "Ask whether the gate is in good order, and refer it when it is not.",
    "Ask the owner to state the policy number.",
    "Whether the dog has a chip matters to us.",
    "We also need the name of the vet.",
    "We need to know how the dog sleeps, because a kennel with no heating is declined.",
    "We need the policy number of the owner.",
    "Tell us about the fence.",
    "The owner must state the number of runs.",
    "For each policy the owner must state the number of runs.",
    "The policy holder must state the number of runs.",
    "The form should ask whether the dog barks.",
    "Please give the date of the last visit.",
    "The owner selects the kind of floor.",
    "Ask \"Does the dog bark?\"",
    "Ask for the \u201cusual value\u201d of the dog.",
  ])("is true for words that ask: %s", (text) => {
    expect(asks(text)).toBe(true);
  });

  it.each([
    "For a kennel with no fence, say \"Please confirm that the dogs are safe.\"",
    "For a kennel with no fence, show \u201cPlease confirm that the dogs are safe.\u201d",
    "For a kennel with no fence, show 'Please confirm the owner's fence.'",
    "The kennel card should take the reader through the owner, the dogs, and the date.",
    "It should show one row for each dog, with its breed, its age, and whether it barks.",
    "The certificate must state the name of the owner.",
    "The schedule for the owner must state each dog.",
    "The warning should ask the owner to look at the fence.",
    "We need one certificate for each dog.",
    "We need to refer a kennel over 20 dogs.",
    "Refer it when the owner selects a wooden floor.",
    "The rate is 2% for a big dog.",
  ])("is false for a document, a message, or a rule: %s", (text) => {
    expect(asks(text)).toBe(false);
  });

  it("knows a sentence in the middle of a message", () => {
    const text = "When there is no fence, say \"The dogs can leave. Please confirm the fence. Then go on.\" The rate stays.";
    expect(asksAt(text, partOf(text, "Please confirm the fence."))).toBe(false);
    // A mark with no partner in its paragraph has no effect.
    const open = "The gate is 40\" high.\n\nPlease confirm the fence.\n\nThe door is 80\" high.";
    expect(asksAt(open, partOf(open, "Please confirm the fence."))).toBe(true);
  });

  it("reads the line that introduces a list or a table", () => {
    const text = "The kennel is new. We need these facts:\n\n- the breed\n- the age\n\nThe card shows:\n\n- the name\n";
    expect(asksAt(text, partOf(text, "- the age"))).toBe(true);
    expect(asksAt(text, partOf(text, "- the name"))).toBe(false);
  });
});

describe("isOnlyRule", () => {
  it.each(["We also decline any dog used for fights, races, or guard work.", "If the dog bites, we refer the case.", "Refer a kennel over 20 dogs.", "A dog that bites is declined."])("is true for what an underwriter does: %s", (text) => {
    expect(isOnlyRule(text, whole(text))).toBe(true);
  });
  it.each(["Ask whether the dog bites, and refer it if so.", "The owner gives the number of dogs, and we refer more than 20.", "Each dog needs a breed.", "We do not refer a small kennel, so what is its size?"])("is false for a sentence that has a fact: %s", (text) => {
    expect(isOnlyRule(text, whole(text))).toBe(false);
  });
});
