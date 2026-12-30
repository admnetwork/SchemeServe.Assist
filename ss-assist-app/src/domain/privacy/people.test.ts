import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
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
    expect(labelsOf({ name: "Mr Zeb Fire" }).hide("the fire cover of Mr Fire")).toBe("the fire cover of Mr [Client last name 1]");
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
    expect(labelsOf(anna).hide("Anna Maria Testley, Anna Testley")).toBe("[Client name 1], [Client name 1]");
  });

  it("does not give the date of birth of one person for a short year that two people share", () => {
    const labels = labelsOf({ dateOfBirth: "1920-01-02" }, [{ questionName: "Drivers_DateOfBirth_Row#0", value: "2020-01-02" }]);
    const hidden = labels.hide("Born 02/01/20, 02/01/1920, 02/01/2020");
    expect(hidden).not.toMatch(/20/);
    expect(labels.restore(hidden)).toMatch(/^Born 02\/01\/20, /);
  });
});

describe("an initial", () => {
  it("comes back as written, so that a person of a later case cannot make an old reply wrong", () => {
    const labels = labelsOf({ firstname: "John", surname: "Mockley" });
    const hidden = labels.hide("J Mockley called John Mockley");
    expect(hidden).toBe("[Client name 1] called [Client name 2]");
    expect(labels.restore(hidden)).toBe("J Mockley called John Mockley");
    labels.know(knownValues({ client: { firstname: "Jane", surname: "Mockley" } }));
    expect(labels.restore(labels.hide("Mockley, J. and J Mockley"))).toMatch(/^Mockley, J\.? and J Mockley$/);
  });
});

describe("a sole trader", () => {
  it.each(["T/A", "t/a", "T/AS", "t/as", "T.A.", "t.a", "T / A", "TA", "trading as", "Trading As", "trading name", "(trading as)", ", t/a"])("gives the person and the firm for %j", (mark) => {
    for (const labels of [labelsOf({ name: `Jane Testley ${mark} Quillcakes` }), labelsOf({}, [{ questionName: "ClientName", value: `Mrs Jane Testley ${mark} Quillcakes` }])]) {
      expect(labels.hide("is testley here")).toBe("is [Client last name 1] here");
      expect(labels.hide("Mrs Testley")).toBe("Mrs [Client last name 1]");
      expect(labels.restore(labels.hide("J Testley of Quillcakes, Jane Testley"))).toBe("J Testley of Quillcakes, Jane Testley");
      expect(labels.hide("J Testley of quillcakes, Jane Testley")).not.toMatch(/testley|quillcakes|jane/i);
      expect(labels.hide("quillcakes")).toMatch(/^\[Client company \d\]$/);
      expect(labels.hide(`Jane Testley ${mark} Quillcakes`)).toMatch(/^\[Client company \d\]$/);
    }
  });

  it("reads a firm on the left, and a name of a firm with the word Trading", () => {
    const labels = labelsOf({ name: "Fakenham Bakes Ltd t/a Quillcakes" });
    expect(labels.hide("Fakenham Bakes and Quillcakes")).not.toMatch(/fakenham|quillcakes/i);
    expect(labelsOf({ name: "Quillcakes Trading Ltd" }).hide("Quillcakes Trading Limited")).toBe("[Client company 1]");
  });

  it("reads the same text in the answer to a company question", () => {
    const set = setWithPages([question("Trade", "Client.CompanyName")]);
    const labels = createLabels();
    labels.know(knownValues({ set, answers: [{ questionName: "Trade", value: "Jane Testley T/A Quillcakes" }] }));
    expect(labels.hide("testley and quillcakes")).toBe("[Client last name 1] and [Client company 1]");
  });
});

describe("a first name that holds two people", () => {
  it.each(["John and Jane", "John & Jane", "John And Jane", "Mr John & Mrs Jane", "John, Jane"])("reads %j as two people", (firstname) => {
    for (const labels of [labelsOf({ firstname, surname: "Mockley" }), labelsOf({}, row(1, firstname, "Mockley"))]) {
      expect(labels.restore(labels.hide("John Mockley told Jane Mockley"))).toBe("John Mockley told Jane Mockley");
      expect(labels.hide("john AND jane And the client")).toMatch(/^\[[^\]]+\] AND \[[^\]]+\] And the client$/);
    }
  });

  it("reads two last names", () => {
    const labels = labelsOf({ firstname: "John & Wilma", surname: "Mockley & Fakenham" });
    expect(labels.restore(labels.hide("John Mockley told Wilma Fakenham and John Fakenham"))).toBe("John Mockley told Wilma Fakenham and John Fakenham");
  });
});

describe("a firm with the names of partners", () => {
  it.each(["Quill & Feather", "Quill and Feather", "Quill & Feather Bakes", "Quill, Feather & Fakery", "Quill + Feather"])("brings back %j as written", (name) => {
    const labels = labelsOf({ name });
    expect(labels.restore(labels.hide(`Is ${name} insured?`))).toBe(`Is ${name} insured?`);
    expect(labels.hide(`Is ${name} insured?`)).toMatch(/^Is \[Client (?:company|name) 1\] insured\?$/);
    expect(labels.hide("quill or feather")).toMatch(/^\[[^\]]+\] or \[[^\]]+\]$/);
  });
});

describe("words that are no value", () => {
  const WORDS = ["and", "or", "the", "of", "Mr", "Mrs", "None", "N/A", "n/a", "NA", "TBC", "Unknown", "-", "As above", "Same", "same as above", "Not known", "Nil", "Other", "x"];
  it.each(WORDS)("never gives a label to %j, from any source", (word) => {
    const names = ["Client.FirstName", "Client.Surname", "ClientName", "ClientAddress", "Risk_AddressLine1", "Risk_TownCity", "Risk_County", "Drivers_FirstName_Row#0", "Drivers_Surname_Row#0", "Contact_FullName", "ClientEmail"];
    const client = { name: word, firstname: word, surname: word, address1: word, address2: word, townCity: word, county: word, postcode: word };
    const values = knownValues({ client, answers: names.map((questionName) => ({ questionName, value: word })) });
    expect(values).toEqual([]);
  });

  it("keeps a last name that is also a title", () => {
    const labels = labelsOf({ firstname: "John", surname: "Lord" });
    expect(labels.hide("John Lord, J Lord, my lord")).toBe("[Client name 1], [Client name 2], my lord");
    expect(labels.hide("Mr Lord had a claim")).toBe("Mr [Client last name 1] had a claim");
    expect(labelsOf({ name: "Mrs Jane Lady" }).hide("Mrs Lady")).toBe("Mrs [Client last name 1]");
  });

  it("keeps the other parts of a value", () => {
    const labels = labelsOf({ address1: "Unknown, 14 Willow Lane", firstname: "Unknown", surname: "Mockley" });
    expect(labels.hide("Unknown Mockley of 14 Willow Lane, Unknown")).not.toMatch(/mockley|willow/i);
    expect(labels.hide("Unknown risk")).toBe("Unknown risk");
  });
});

// Each test here checks thousands of texts. The CircleCI machine needs more than the 5 s limit of vitest for that.
const MANY_MS = 30_000;

describe("many made-up families and firms", () => {
  const FIRST = ["John", "Jane", "Anna", "Anna Maria", "Ann", "Zebedee", "Wilma", "Jo", "Rose", "May", "Tobias", "Jean-Paul", "Siân", "Bo", "Quillam"];
  const LAST = ["Mockley", "Fakenham", "Testley-Quill", "O'Fakely", "van der Testberg", "Tobias", "May", "Li", "Quillam", "Amos", "Mos"];
  const FIRMS = ["Quillcakes", "Zebworth Roofing", "Feather & Fakery", "Quillam and Mockley", "Fakenham & Zebworth Bakes Ltd"];
  const PRIVATE = /mockley|fakenham|testley|fakely|testberg|zebedee|wilma|quillam|quillcakes|zebworth|feather|fakery/i;
  type Person = { first: string; last: string };
  const key = (text: string) => text.normalize("NFKD").replaceAll("&", "and").replace(/[^A-Za-z]/g, "").toLowerCase();
  const full = ({ first, last }: Person) => `${first} ${last}`;
  // The writings that can mean the full name. An initial never does.
  const short = ({ first, last }: Person) => [`${first.split(/[ -]/)[0]} ${last}`, `${last}, ${first}`, `${last}, ${first.split(/[ -]/)[0]}`];
  const half = ({ first, last }: Person) => last.split("-").flatMap((part) => (part === last ? [] : [`${first} ${part}`, `${first.split(/[ -]/)[0]} ${part}`]));
  const initial = ({ first, last }: Person) => {
    const initials = first.split(/[ -]/).map((name) => name[0]);
    return [`${initials[0]} ${last}`, `${initials.join(".")}. ${last}`, `${last} ${initials[0]}`];
  };

  // A small random source with a seed, so that a failure comes again.
  function random(seed: number) {
    let state = seed;
    return (count: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * count);
    };
  }

  // wholes: the texts that the case gives as one value. small is false for a firm, because its words count with a capital letter.
  function caseOf(pick: (count: number) => number): { people: Person[]; wholes: string[]; small: boolean; data: PersonalData } {
    const last = LAST[pick(LAST.length)];
    const people = Array.from({ length: 2 + pick(3) }, () => ({ first: FIRST[pick(FIRST.length)], last: pick(3) === 0 ? LAST[pick(LAST.length)] : last }));
    const [one, two, ...others] = people;
    const firm = FIRMS[pick(FIRMS.length)];
    const join = [" & ", " and "][pick(2)];
    const together = `${one.first}${join}${two.first}`;
    const pair = () => ((two.last = one.last), [two]);
    const forms: (() => { client: Client; wholes: string[]; used: Person[] })[] = [
      () => ({ client: { firstname: one.first, surname: one.last }, wholes: [], used: [] }),
      () => ({ client: { name: `Mrs ${full(one)}` }, wholes: [], used: [] }),
      () => ({ client: { name: full(one), firstname: one.first, surname: one.last }, wholes: [], used: [] }),
      () => ({ client: { name: `Mr ${full(one)}${join}Mrs ${full(two)}` }, wholes: [], used: [two] }),
      () => ({ client: { firstname: together, surname: one.last }, wholes: [], used: pair() }),
      () => ({ client: { name: `${together} ${one.last}` }, wholes: [`${together} ${one.last}`], used: one.first.includes(" ") ? [] : pair() }),
      () => ({ client: { name: `${full(one)} ${["T/A", "trading as", "t.a."][pick(3)]} ${firm}` }, wholes: [firm], used: [] }),
      () => ({ client: { name: firm }, wholes: [firm], used: [one] }),
      () => ({ client: { name: `${full(one)} Services` }, wholes: [`${full(one)} Services`], used: [] }),
      () => ({ client: { name: `${one.last} & Sons Ltd.` }, wholes: [`${one.last} & Sons Ltd.`], used: [one] }),
      () => ({ client: { name: `${full(one)}.` }, wholes: [`${full(one)}.`], used: [] }),
      () => ({ client: { name: `${full(one)} (Decd)` }, wholes: [`${full(one)} (Decd)`], used: [] }),
      () => ({ client: { firstname: one.first, surname: `${one.last}.` }, wholes: [], used: [] }),
    ];
    const { client, wholes, used } = forms[pick(forms.length)]();
    const isFirmOnly = client?.name === firm || client?.name === `${one.last} & Sons Ltd.`;
    const small = !client?.name?.toString().includes(" Services") && !isFirmOnly;
    const rows = [...(used.includes(two) ? [] : [two]), ...others];
    const answers = rows.flatMap((person, n) => row(n, person.first, person.last));
    const real = isFirmOnly || (client?.name === `${together} ${one.last}` && one.first.includes(" ")) ? people.slice(1) : people;
    return { people: real, wholes, small, data: { client, answers } };
  }

  it("brings back the text as it was, or the full name of the only person that it can mean", () => {
    for (let seed = 1; seed <= 4000; seed += 1) {
      const pick = random(seed);
      const { people, wholes, data } = caseOf(pick);
      const labels = createLabels();
      labels.know(knownValues(data));
      const written = Array.from({ length: 1 + pick(4) }, () => {
        const person = people[pick(people.length)];
        const forms = [full(person), full(person), person.first, person.last, ...short(person), ...half(person), ...initial(person), ...wholes, ...wholes];
        const text = forms[pick(forms.length)];
        return pick(4) === 0 ? text.toUpperCase() : text;
      });
      const text = written.join(" told ");
      const hidden = labels.hide(text);
      const context = `seed ${seed}, ${JSON.stringify(data)}, ${text} => ${hidden}`;
      const restored = labels.restore(hidden).split(" told ");
      expect(restored, context).toHaveLength(written.length);
      restored.forEach((result, at) => {
        const own = key(written[at]);
        const allowed = [own];
        const meant = new Set(people.filter((person) => [...short(person), ...half(person)].some((form) => key(form) === own)).map(full));
        const isName = people.some((person) => [full(person), person.first, person.last].some((name) => key(name) === own));
        const isInitial = people.some((person) => initial(person).some((form) => key(form) === own));
        if (meant.size === 1 && !isName && !isInitial) allowed.push(key([...meant][0]));
        expect(allowed, context).toContain(key(result));
      });
      // The reply goes out again with the next request, and it hides again.
      expect(labels.hide(labels.restore(hidden)), context).not.toMatch(PRIVATE);
      expect(hidden, context).not.toMatch(PRIVATE);
      const plain = "and or the of And Or The Of AND OR, Mr and Mrs, T/A, trading as";
      expect(labels.hide(plain), context).toBe(plain);
    }
  }, MANY_MS);

  it("hides each name with each mark between the people", () => {
    for (let seed = 1; seed <= 1000; seed += 1) {
      const pick = random(seed * 7);
      const { people, wholes, small, data } = caseOf(pick);
      const labels = createLabels();
      labels.know(knownValues(data));
      const text = [...wholes, ...people.flatMap((person) => [full(person), ...short(person), ...initial(person)])].join([", ", " ", "\n", " & ", ". ", "/"][pick(6)]);
      expect(labels.hide(text), `seed ${seed}, ${JSON.stringify(data)}, ${text}`).not.toMatch(PRIVATE);
      if (small) expect(labels.hide(text.toLowerCase()), `seed ${seed}, small letters, ${JSON.stringify(data)}`).not.toMatch(PRIVATE);
    }
  }, MANY_MS);
});
