import { describe, expect, it } from "vitest";
import questionSetRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import rulesRaw from "../../../test/fixtures/rules/scheme-rules.json?raw";
import { knownValues, type PersonalData } from "./known-values";
import { createLabels, type Labels } from "./labels";

// Labels in place of personal data, and their return. All people, numbers, and addresses are made up.

const PRIYA: PersonalData = {
  client: {
    title: "Mrs",
    firstname: "Priya",
    surname: "O'Exampleton",
    name: "Mrs Priya O'Exampleton",
    phoneNo: "020 7946 0958",
    address1: "12 Willow Lane",
    townCity: "Testerton",
    postcode: "ZE1 9ZZ",
    dateOfBirth: "1980-02-01T00:00:00",
  },
};

function labelsOf(data: PersonalData = PRIYA): Labels {
  const labels = createLabels();
  labels.know(knownValues(data));
  return labels;
}

const person = (firstname: string, surname: string) => labelsOf({ client: { firstname, surname } });

describe("hide: the known values", () => {
  it.each([
    ["Is Priya O'Exampleton insured?", "Is [Client name 1] insured?"],
    ["PRIYA O'EXAMPLETON", "[Client name 1]"],
    ["priya  o’exampleton's roof", "[Client name 1]'s roof"],
    ["Príya\nO‘Éxampleton", "[Client name 1]"],
    ["Priya OExampleton", "[Client name 1]"],
    ["O'Exampleton, Priya.", "[Client name 1]."],
    ["P. O'Exampleton", "[Client name 1]"],
    ["(Priya)", "([Client first name 1])"],
    ["the O-Exampletons came", "the [Client last name 1]s came"],
    ["priya_oexampleton2024.pdf", "[Client name 1]2024.pdf"],
    ["Pri\u00adya and Priya\u0301", "[Client first name 1] and [Client first name 1]"],
    ["Priya&nbsp;O&#39;Exampleton", "[Client name 1]"],
    ["12, WILLOW LANE,\nTesterton ze19zz", "[Client address 1],\n[Client town 1] [Client postcode 1]"],
    ["12 Willow Ln", "[Client address 1]"],
    ["near Willow Lane", "near [Client street 1]"],
    ["+44 (0)20 7946 0958 or 02079460958", "[Client phone 1] or [Client phone 1]"],
    ["2079460958", "[Client phone 1]"],
  ])("hides %j", (text, hidden) => {
    expect(labelsOf().hide(text)).toBe(hidden);
  });

  it("does not hide a part of a longer word", () => {
    expect(person("Ann", "Testley").hide("The annual cannon for Testleyville")).toBe("The annual cannon for Testleyville");
  });

  it("takes the longest value first, and hides what is left of the shorter one", () => {
    const labels = labelsOf({ client: { firstname: "Tobias", surname: "Mockley", name: "Mockley Quill Ltd" } });
    expect(labels.hide("Tobias Mockley Quill Ltd")).toBe("[Client first name 1] [Client company 1]");
    expect(labels.hide("mail tobias.mockley@example.com")).toBe("mail [Email 1]");
    expect(labels.hide("Tobias Mockley, Tobias Mockley")).toBe("[Client name 1], [Client name 1]");
    expect(labels.hide("Mockley\tTobias Mockley")).toBe("[Client last name 1]\t[Client name 1]");
  });

  it("hides the rest of a value that another value cuts", () => {
    expect(labelsOf().hide("12 Willow Lane.a@example.com")).toBe("[Client address 1] [Email 1]");
    expect(labelsOf().hide("a@example.com.Priya O'Exampleton")).toBe("[Email 1] [Client last name 1]");
  });

  it.each(["1 February 1980", "1st of February, 1980", "01/02/1980", "1/2/80", "01.02.1980", "1980-02-01", "1980-02-01T00:00:00", "1 Feb 80", "1-FEB-1980", "February 1st, 1980", "19800201", "01021980"])(
    "hides the date of birth as %j",
    (text) => {
      expect(labelsOf().hide(`Born ${text}.`)).toBe("Born [Client date of birth 1].");
      expect(labelsOf().hide(`12 ${text} 7`)).toBe("12 [Client date of birth 1] 7");
    },
  );

  it("leaves each other date", () => {
    const text = "From 02/01/1980 or 1980-02-10, not 11/02/1980, 1 February 1981, or 1 March 1980";
    expect(labelsOf().hide(text)).toBe(text);
  });
});

describe("hide: short and common names", () => {
  it("leaves a common word in small letters, and hides it when it is written as a name", () => {
    const labels = person("Rose", "May");
    expect(labels.hide("You may use a rose. mrs may agrees.")).toBe("You may use a rose. mrs [Client last name 1] agrees.");
    expect(labels.hide("Rose may ask May about it")).toBe("[Client first name 1] may ask [Client last name 1] about it");
    expect(labels.hide("rose may")).toBe("[Client name 1]");
    expect(labels.hide("may")).toBe("[Client last name 1]");
  });

  it("leaves a month beside a day or a year", () => {
    const text = "From 1 May 2026, May 2026, 3rd May, and May 4.";
    expect(person("Rose", "May").hide(text)).toBe(text);
    expect(person("Rose", "May").hide("Mrs May 2026")).toBe("Mrs [Client last name 1] 2026");
  });

  it("never hides one letter alone, and hides the initial beside the last name", () => {
    expect(person("J", "Mockley").hide("Plan J is for J. Mockley")).toBe("Plan J is for [Client name 1]");
  });

  it("hides a name of two letters when it is written as a name", () => {
    expect(person("Xanthe", "Li").hide("Mr Li said li")).toBe("Mr [Client last name 1] said li");
  });

  it("hides a name that is not a common word in each letter case", () => {
    expect(person("Tobias", "Mockley").hide("mockley and TOBIAS")).toBe("[Client last name 1] and [Client first name 1]");
  });
});

describe("hide: an address in one line", () => {
  it.each([
    ["Fakery House, 9 Quill Road", ["9 Quill Road", "quill road", "Fakery House", "fakery house"]],
    ["Flat 2, 14 Willow Lane", ["14 Willow Lane", "Willow Lane", "flat 2\n14 willow ln"]],
    ["Flat 2 14 Willow Lane", ["14 Willow Lane", "willow lane", "Flat 2, 14 Willow Lane"]],
    ["Flat 2\n14 Willow Lane", ["14 Willow Lane", "Flat 2, 14 Willow Lane"]],
    ["Unit 5B Zebra Estate", ["Zebra Estate", "zebra estate", "unit 5b zebra estate"]],
    ["Apartment 3, Zebra House, 9 Quill Road", ["9 Quill Road", "Zebra House"]],
    ["The Old Fakery 14A Willow Lane", ["14A Willow Lane", "14a willow ln."]],
    ["Flat A, 14-16 Willow Lane, Testford", ["14-16 Willow Lane", "Willow Lane", "Testford"]],
  ])("hides each part of %j", (address1, parts) => {
    const answers = [{ questionName: "Risk_AddressLine1", value: address1 }];
    for (const labels of [labelsOf({ client: { address1 } }), labelsOf({ answers })])
      for (const part of parts) {
        const hidden = labels.hide(`Is ${part} listed?`);
        expect(hidden).toMatch(/^Is (?:flat \[|\[)[A-Za-z ]+\d\]\.? listed\?$/i);
        expect(labels.hide(labels.restore(hidden))).toBe(hidden);
      }
  });

  it("does not hide a unit number in small letters", () => {
    expect(labelsOf({ client: { address1: "Flat 2, 14 Willow Lane" } }).hide("a flat 2 per cent for unit 2")).toBe("a flat 2 per cent for unit 2");
  });
});

describe("hide: an address in one line with no comma", () => {
  it.each([
    ["14 Willow Lane Testford ZE1 9QX", ["14 Willow Lane", "willow lane", "Testford", "14 Willow Ln"]],
    ["Fakery House 9 Quill Road Testford", ["9 Quill Road", "Fakery House", "Testford"]],
    ["Flat 2 14 Church Hill Road Upper Testford", ["14 Church Hill Road", "Church Hill Road", "Upper Testford"]],
    ["3 Quill Mews ZE1 9QX", ["3 Quill Mews", "Quill Mews"]],
  ])("hides each part of %j", (address1, parts) => {
    const labels = labelsOf({ client: { address1 } });
    for (const part of [address1, ...parts]) expect(labels.hide(`Is ${part} listed?`)).toMatch(/^Is (?:\[[A-Za-z ]+\d\] ?)+ listed\?$/);
    expect(labels.hide("The Road and the Lane and the Hill")).toBe("The Road and the Lane and the Hill");
  });

  it("does not read a rate or a sum as a flat", () => {
    const labels = labelsOf({ client: { address1: "Flat 2, 14 Willow Lane" } });
    for (const text of ["Flat 2.5% load", "Flat 2% load", "Flat 2 % load", "Flat 2 per cent load", "Flat 2,500 excess"]) expect(labels.hide(text)).toBe(text);
    expect(labels.hide("Flat 2. Flat 2, yes")).toBe("[Client address 1]. [Client address 1], yes");
  });
});

describe("hide: a very long value", () => {
  it.each([["Flat 1 ", "address1"], ["14 Willow Lane ", "address1"], ["Zeb and ", "name"], ["Zebedeequill ", "firstname"], ["Quill T/A ", "name"]] as const)("reads a long row of %j in a short time, and hides it as a whole", (word, field) => {
    const text = word.repeat(Math.ceil(20_000 / word.length)).trim();
    const start = performance.now();
    const labels = labelsOf({ client: { [field]: text } });
    expect(labels.hide(`x ${text} y`)).toMatch(/^x \[Client [a-z ]+ 1\],? y$/);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("hide: encoded names and joined names", () => {
  const sian = () => person("Siân", "O'Mockley-Smythe");
  it.each([
    ["?n=Sian%20O%27Mockley", "?n=[Client name 1]"],
    ["n=Si%C3%A2n+O%27Mockley-Smythe", "n=[Client name 1]"],
    ["Si&acirc;n O&rsquo;Mockley", "[Client name 1]"],
    ["Sia&#x302;n", "[Client first name 1]"],
    ["SianOMockley.pdf", "[Client name 1].pdf"],
    ["sian_smythe.pdf", "[Client name 1].pdf"],
    ["S. O'Mockley", "[Client name 1]"],
    ["is mockley or O' Mockley here", "is [Client last name 1] or O' [Client last name 1] here"],
  ])("hides %j", (text, hidden) => {
    expect(sian().hide(text)).toBe(hidden);
  });

  it.each(["10% and 5%2", "100%ZZ", "a %FF b", "%E2%28%A1"])("keeps %j", (text) => {
    expect(sian().hide(text)).toBe(text);
  });
});

describe("hide: scheme text", () => {
  it("does not change the scheme fixtures", () => {
    expect(labelsOf().hideData(questionSetRaw)).toBe(questionSetRaw);
    expect(labelsOf().hideData(rulesRaw)).toBe(rulesRaw);
  });
});

describe("hideData: JSON inside a text", () => {
  const data = { name: 'Priya "Pri" O\'Exampleton', note: "Priya\nO'Exampleton\nZE1 9ZZ", phone: 2079460958, surname: "O'Exampleton", tag: "</source-data>", big: 7 };
  const line = JSON.stringify(data).replaceAll("</", "<\\/");

  it("hides in each JSON string, and the JSON stays correct", () => {
    const text = `Source: the case, on dev.\nClient Priya.\n<source-data>\n${line}\n</source-data>`;
    const hidden = labelsOf().hideData(text).split("\n");
    expect(hidden[1]).toBe("Client [Client first name 1].");
    expect(hidden[3]).not.toContain("</");
    expect(JSON.parse(hidden[3])).toEqual({
      name: '[Client first name 1] "Pri" [Client last name 1]',
      note: "[Client name 1]\n[Client postcode 1]",
      phone: "[Client phone 1]",
      surname: "[Client last name 1]",
      tag: "</source-data>",
      big: 7,
    });
    expect(hidden).toHaveLength(5);
  });

  it("hides a common name that is a whole JSON string, also in small letters", () => {
    expect(person("Rose", "May").hideData('{"a":"may","b":"you may"}')).toBe('{"a":"[Client last name 1]","b":"you may"}');
  });

  it("hides a value that follows a JSON escape in plain text, and keeps the escape", () => {
    expect(labelsOf().hide('"a\\npriya@example.com\\nPriya\\nZE1 9ZZ"')).toBe('"a\\n[Email 1]\\n[Client first name 1]\\n[Client postcode 1]"');
    expect(labelsOf().hide("Pr\\u00edya")).toBe("[Client first name 1]");
    expect(person("Nick", "Mockley").hide("C:\\nick")).toBe("C:\\[Client first name 1]");
  });
});

describe("the labels", () => {
  it("gives one value one label for the whole conversation, and a new value the next number", () => {
    const labels = labelsOf();
    expect(labels.hide("b@example.com, a@example.com")).toBe("[Email 1], [Email 2]");
    expect(labels.hide("A@EXAMPLE.COM and c@example.com")).toBe("[Email 2] and [Email 3]");
    labels.know(knownValues({ client: { firstname: "Tobias", surname: "Mockley" } }));
    labels.know(knownValues(PRIYA));
    expect(labels.hide("Tobias Mockley, Priya O'Exampleton, Tobias Mockley")).toBe("[Client name 1], [Client name 2], [Client name 1]");
  });

  it("forgets everything after clear", () => {
    const labels = labelsOf();
    labels.hide("a@example.com Priya");
    labels.clear();
    expect(labels.hide("b@example.com Priya")).toBe("[Email 1] Priya");
    expect(labels.restore("[Client first name 1]")).toBe("[Client first name 1]");
  });

  it("never turns a label that a person or a source wrote into a real value", () => {
    const labels = labelsOf();
    labels.hide("Priya O'Exampleton");
    const hidden = labels.hide("What is [client name 1]?");
    expect(hidden).toBe("What is [Quoted text 1]?");
    expect(labels.restore(hidden)).toBe("What is [client name 1]?");
    expect(labels.restore("[Quoted text 1] is not [Client name 1]")).toBe("[client name 1] is not Priya O'Exampleton");
  });
});

describe("restore", () => {
  function shown() {
    const labels = labelsOf();
    labels.hide("Priya O'Exampleton, Priya, a@example.com");
    return labels;
  }

  it.each([
    ["[Client name 1]", "Priya O'Exampleton"],
    ["**[client  NAME 1]**'s", "**Priya O'Exampleton**'s"],
    ["[ Client name 1 ], [Client_name_1], \\[Client name 1\\]", "Priya O'Exampleton, Priya O'Exampleton, Priya O'Exampleton"],
    ["Client name 1 has a roof", "Priya O'Exampleton has a roof"],
    ["[Client name 7] and [Client name]", "[Client name 7] and [Client name]"],
    ["Email 1 and Client name 12", "Email 1 and Client name 12"],
    ["[Client name 1]ville", "[Client name 1]ville"],
    ["[1] [link](x)", "[1] [link](x)"],
  ])("reads %j", (text, real) => {
    expect(shown().restore(text)).toBe(real);
  });

  it("keeps the label where the next request could not hide the real value again", () => {
    const labels = person("Rose", "Mockley");
    labels.hide("Mockley");
    expect(labels.restore("[Client last name 1]s, [Client last name 1]son, 7[Client last name 1]7")).toBe("Mockleys, [Client last name 1]son, 7Mockley7");
  });

  it("leaves a label with no brackets when the conversation holds the same words", () => {
    const labels = shown();
    labels.hide("The question Client name 1 is new");
    expect(labels.restore("Client name 1, [Client name 1]")).toBe("Client name 1, Priya O'Exampleton");
  });

  it("gives the real values again, so the next request hides them again", () => {
    const labels = shown();
    const reply = "**[Client name 1]** ([Client first name 1]) uses [Email 1]";
    expect(labels.hide(labels.restore(reply))).toBe(reply);
  });
});

describe("the reader of a streamed reply", () => {
  function read(chunks: string[]) {
    const labels = labelsOf();
    labels.hide("Priya O'Exampleton");
    const reader = labels.reader((value) => `<${value}>`);
    return [...chunks.map((chunk) => reader.push(chunk)), reader.end()];
  }
  const join = (parts: { text: string; show: string }[]) => [parts.map((part) => part.text).join(""), parts.map((part) => part.show).join("")];

  it("gives the same text for each split of a label", () => {
    const text = "Ask [Client name 1], then client name 1. A [list] stays [Client name 9";
    for (let at = 1; at < text.length; at += 1) {
      expect(join(read([text.slice(0, at), text.slice(at)]))).toEqual([
        "Ask Priya O'Exampleton, then Priya O'Exampleton. A [list] stays [Client name 9",
        "Ask <Priya O'Exampleton>, then <Priya O'Exampleton>. A [list] stays [Client name 9",
      ]);
    }
    expect(join(read([...text]))[0]).toContain("Ask Priya O'Exampleton, then Priya O'Exampleton. A [list]");
  });

  it("never shows a part of a label, and does not hold other text", () => {
    const parts = read(["Ask [Cli", "ent name 1", "] now [not a label", " x"]);
    expect(parts.map((part) => part.text)).toEqual(["Ask ", "", "Priya O'Exampleton now [not a label", " x", ""]);
  });
});

describe("restoreArguments", () => {
  it("puts the real values in the JSON strings of the arguments", () => {
    const labels = labelsOf({ client: { name: 'Quill "Q" Feather Ltd' } });
    labels.hide('Quill "Q" Feather Ltd');
    const { text, unknown } = labels.restoreArguments('{"text": "[Client company 1]", "n": 5}');
    expect(JSON.parse(text)).toEqual({ text: 'Quill "Q" Feather Ltd', n: 5 });
    expect(unknown).toBe(false);
  });

  it.each(['{"text":"[Client name 4]"}', '{"a":["x [email 9]"]}', '{"text":"Client name 4"}', '{"[Client name 4]":1}'])("says that a label in %s is not known", (text) => {
    expect(labelsOf().restoreArguments(text)).toEqual({ text, unknown: true });
  });

  it.each(["[Client name 1, 2]", "Client name 1s", "[Client name 1; Email 1]", "Contact name 3", "[Email 1, 2]", "ClientName1", "[Client name 1"])("refuses the rest of a label in %j", (text) => {
    const labels = labelsOf();
    labels.hide("Priya O'Exampleton a@example.com");
    expect(labels.restoreArguments(JSON.stringify({ text })).unknown).toBe(true);
  });

  it("does not refuse the words of the conversation", () => {
    const labels = labelsOf();
    labels.hide("The questions are ClientName1 and Client name 2s, and I wrote [Client name 7]");
    for (const text of ["ClientName1", "Client name 2s", "[Quoted text 1]", "Client names", "Address 1"]) expect(labels.restoreArguments(JSON.stringify({ text })).unknown).toBe(false);
  });

  it("leaves arguments with no label as they are", () => {
    for (const text of ['{"text": "Address 1 [old]"}', "{not json"]) expect(labelsOf().restoreArguments(text)).toEqual({ text, unknown: false });
  });
});

describe("the speed", () => {
  it("hides 1 MB with 60 known values and more in a short time", () => {
    const labels = createLabels();
    for (let n = 0; n < 20; n += 1) {
      const name = String.fromCharCode(97 + n).repeat(2);
      labels.know(knownValues({ client: { firstname: `Fir${name}`, surname: `Las${name}`, phoneNo: `020 7946 0${100 + n}`, dateOfBirth: `19${60 + n}-02-01` } }));
    }
    const row = (n: number) => ({ question: `Does roof ${n} have thatch?`, value: `Firaa Lasbb called 020 7946 0958 about item ${n}`, rate: n / 7, id: 620001 + n, when: "2026-05-01T00:00:00" });
    const text = JSON.stringify(Array.from({ length: 6600 }, (_, n) => row(n)));
    expect(text.length).toBeGreaterThan(1_048_576);
    const start = performance.now();
    const hidden = labels.hideData(text);
    const time = performance.now() - start;
    console.info(`Hid ${text.length} characters in ${Math.round(time)} ms.`);
    expect(hidden).not.toContain("Firaa");
    // The limit is wide, because the test machine is shared. The measured time is in the report of the task.
    expect(time).toBeLessThan(3000);
  });

  it.each([["one long word", "a".repeat(1_000_000)], ["many marks", "@.".repeat(300_000)], ["many brackets", "[client ".repeat(100_000)], ["many digits", "0207 ".repeat(200_000)], ["many slashes", "\\".repeat(500_000)]])(
    "reads %s in a short time",
    (_name, text) => {
      const labels = labelsOf();
      const start = performance.now();
      labels.hide(text);
      labels.restore(text);
      expect(performance.now() - start).toBeLessThan(3000);
    },
  );
});
