import { describe, expect, it } from "vitest";
import { knownValues, type PersonalData } from "./known-values";
import { createLabels } from "./labels";

// The names of the people of a case, and the return of the right person (slice 13 Task 12, review). All people are made up.

type Client = PersonalData["client"];
const row = (n: number, first: string, last: string) => [
  { questionName: `Drivers_FirstName_Row#${n}`, value: first },
  { questionName: `Drivers_Surname_Row#${n}`, value: last },
];

function labelsOf(client: Client, answers: PersonalData["answers"] = []) {
  const labels = createLabels();
  labels.know(knownValues({ client, answers }));
  return labels;
}

function back(client: Client, answers: PersonalData["answers"], text: string) {
  const labels = labelsOf(client, answers);
  return labels.restore(labels.hideData(text));
}

describe("a client with a name in one text", () => {
  it.each([
    ["is testworth insured?", "is [Client last name 1] insured?"],
    ["zebedee has a claim", "[Client first name 1] has a claim"],
    ["zebedee testworth", "[Client name 1]"],
    ["testworth's policy", "[Client last name 1]'s policy"],
  ])("hides %j in small letters", (text, hidden) => {
    expect(labelsOf({ name: "Zebedee Testworth" }).hide(text)).toBe(hidden);
    expect(labelsOf({ name: "Zebedee Testworth" }, [{ questionName: "ClientName", value: "Zebedee Testworth" }]).hide(text)).toBe(hidden);
  });

  it("keeps the rule for a common word", () => {
    expect(labelsOf({ name: "Rose Testworth" }).hide("a rose of Rose testworth")).toBe("a rose of [Client name 1]");
    expect(labelsOf({ name: "Zeb Fire" }).hide("the fire cover of Mr Fire")).toBe("the fire cover of Mr [Client last name 1]");
  });
});

describe("two people of one case", () => {
  const john: Client = { firstname: "John", surname: "Mockley" };
  const anna: Client = { firstname: "Anna Maria", surname: "Testley" };

  it.each<[string, Client, PersonalData["answers"], string]>([
    ["an initial that two people share", john, row(1, "Jane", "Mockley"), "J Mockley had the claim"],
    ["an initial after a title", john, row(1, "Jane", "Mockley"), "Mrs J Mockley"],
    ["the full name of the driver", john, row(1, "Jane", "Mockley"), "Jane Mockley"],
    ["a full name that is a short form of the client", anna, row(1, "Anna", "Testley"), "Anna Testley had the claim"],
    ["the longer name of the two", anna, row(1, "Anna", "Testley"), "Anna Maria Testley"],
    ["two people with the names in the other order", { firstname: "Tobias", surname: "Quillam" }, row(1, "Quillam", "Tobias"), "Quillam Tobias and Tobias Quillam"],
    ["a man of a couple", { name: "Mr John & Mrs Jane Mockley" }, [], "John Mockley"],
    ["a woman of a couple", { name: "Mr John & Mrs Jane Mockley" }, [], "Jane Mockley"],
    ["each person of a couple", { name: "Zeb and Wilma Fakenham" }, [], "Zeb Fakenham, Wilma Fakenham"],
    ["a couple with one title", { name: "John & Jane Mockley" }, [], "Jane Mockley"],
    ["a couple with the last name first", { name: "Mockley, John and Jane" }, [], "Jane Mockley"],
    ["two last names in one text", { name: "John Mockley & Wilma Fakenham" }, [], "John Mockley told Wilma Fakenham"],
    ["names with the same letters", { firstname: "Ann", surname: "Amos" }, row(1, "Anna", "Mos"), "Ann Amos and Anna Mos"],
    ["a last name at the end of a sentence", john, [], "Ask Mrs Mockley. John knows"],
    ["a part of one name beside the full name of another person", { firstname: "Bo", surname: "Testley" }, row(1, "Bo", "Lifake"), "Testley Bo Lifake"],
  ])("brings back %s", (_name, client, answers, text) => {
    expect(back(client, answers, text)).toBe(text);
    expect(labelsOf(client, answers).hide(text)).not.toMatch(/mockley|testley|fakenham|quillam|john|jane|zeb|wilma/i);
  });

  it("gives a shared form a label of its own, and another form the label of the only person", () => {
    const labels = labelsOf(john, row(1, "Jane", "Mockley"));
    expect(labels.hide("John Mockley, Jane Mockley, J Mockley, J. Mockley, Mockley, Jane")).toBe("[Client name 1], [Contact name 1], [Contact name 2], [Contact name 2], [Contact name 1]");
    expect(labelsOf(john).hide("John Mockley, J Mockley")).toBe("[Client name 1], [Client name 1]");
  });

  it("does not give the date of birth of one person for a short year that two people share", () => {
    const labels = labelsOf({ dateOfBirth: "1920-01-02" }, [{ questionName: "Drivers_DateOfBirth_Row#0", value: "2020-01-02" }]);
    const hidden = labels.hide("Born 02/01/20, 02/01/1920, 02/01/2020");
    expect(hidden).not.toMatch(/20/);
    expect(labels.restore(hidden)).toMatch(/^Born 02\/01\/20, /);
  });
});

describe("many made-up families", () => {
  const FIRST = ["John", "Jane", "Anna", "Anna Maria", "Ann", "Zebedee", "Wilma", "Jo", "Rose", "May", "Tobias", "Jean-Paul", "Siân", "Bo", "Quillam"];
  const LAST = ["Mockley", "Fakenham", "Testley-Quill", "O'Fakely", "van der Testberg", "Tobias", "May", "Li", "Quillam", "Amos", "Mos"];
  type Person = { first: string; last: string };
  const key = (text: string) => text.normalize("NFKD").replace(/[^A-Za-z]/g, "").toLowerCase();
  const full = ({ first, last }: Person) => `${first} ${last}`;
  const short = ({ first, last }: Person) => {
    const names = first.split(/[ -]/);
    const initials = names.map((name) => name[0]);
    return [`${names[0]} ${last}`, `${initials[0]} ${last}`, `${initials.join(".")}. ${last}`, `${last}, ${first}`, `${last} ${initials[0]}`];
  };
  const half = ({ first, last }: Person) => last.split("-").filter((part) => part !== last).map((part) => `${first} ${part}`);

  // A small random source with a seed, so that a failure comes again.
  function random(seed: number) {
    let state = seed;
    return (count: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * count);
    };
  }

  function familyOf(pick: (count: number) => number): { people: Person[]; data: PersonalData } {
    const last = LAST[pick(LAST.length)];
    const people = Array.from({ length: 2 + pick(3) }, () => ({ first: FIRST[pick(FIRST.length)], last: pick(3) === 0 ? LAST[pick(LAST.length)] : last }));
    const [one, two, ...rest] = people;
    const form = pick(4);
    const client: Client = form === 0 ? { firstname: one.first, surname: one.last } : { name: form === 1 ? `Mrs ${full(one)}` : form === 2 ? full(one) : `Mr ${full(one)} & Mrs ${full(two)}` };
    const drivers = form === 3 ? rest : [two, ...rest];
    return { people, data: { client, answers: drivers.flatMap((person, n) => row(n, person.first, person.last)) } };
  }

  it("brings back the text as it was, or the full name of the only person that it can mean", () => {
    for (let seed = 1; seed <= 1500; seed += 1) {
      const pick = random(seed);
      const { people, data } = familyOf(pick);
      const labels = createLabels();
      labels.know(knownValues(data));
      const written = Array.from({ length: 1 + pick(4) }, () => {
        const person = people[pick(people.length)];
        const forms = [full(person), full(person), person.first, person.last, ...short(person), ...half(person)];
        const text = forms[pick(forms.length)];
        return pick(4) === 0 ? text.toUpperCase() : text;
      });
      const text = written.join(" told ");
      const hidden = labels.hide(text);
      const context = `seed ${seed}, ${JSON.stringify(people)}, ${text} => ${hidden}`;
      const restored = labels.restore(hidden).split(" told ");
      expect(restored, context).toHaveLength(written.length);
      restored.forEach((result, at) => {
        const own = key(written[at]);
        const allowed = [own];
        const meant = new Set(people.filter((person) => [...short(person), ...half(person)].some((form) => key(form) === own)).map(full));
        const isName = people.some((person) => [full(person), person.first, person.last].some((name) => key(name) === own));
        if (meant.size === 1 && !isName) allowed.push(key([...meant][0]));
        expect(allowed, context).toContain(key(result));
      });
      // The reply goes out again with the next request, and it hides again.
      expect(labels.hide(labels.restore(hidden)), context).not.toMatch(/mockley|fakenham|testley|fakely|testberg|zebedee|wilma|quillam/i);
      expect(hidden, context).not.toMatch(/mockley|fakenham|testley|fakely|testberg|zebedee|wilma|quillam/i);
    }
  });

  it("hides each name with each mark between the people", () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const pick = random(seed * 7);
      const { people, data } = familyOf(pick);
      const labels = createLabels();
      labels.know(knownValues(data));
      const text = people.flatMap((person) => [full(person), ...short(person)]).join([", ", " ", "\n", " & ", ". ", "/"][pick(6)]);
      expect(labels.hide(text), `seed ${seed}, ${text}`).not.toMatch(/mockley|fakenham|testley|fakely|testberg|zebedee|wilma|quillam/i);
    }
  });
});
