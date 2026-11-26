import { describe, expect, it } from "vitest";
import clientsRaw from "../../../test/fixtures/case/clients.json?raw";
import { parseClientPage } from "./clients";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture. It has the shape of a saved GET /clients?search={text} page.
function fixture(): Node {
  return JSON.parse(clientsRaw) as Node;
}

function items(page: Node): Node[] {
  return page.items as Node[];
}

const CLIENT_FIELDS: [string, unknown, string][] = [
  ["clientId", "700001", "expected a whole number"],
  ["clientRef", 1, "expected a string or null"],
  ["name", {}, "expected a string or null"],
  ["title", false, "expected a string or null"],
  ["firstname", [], "expected a string or null"],
  ["surname", 0, "expected a string or null"],
  ["badClient", "false", "expected true or false"],
];

const PAGE_FIELDS: [string, unknown, string][] = [
  ["skip", -0.5, "expected a whole number"],
  ["size", "100", "expected a whole number"],
  ["totalItemCount", null, "expected a whole number"],
  ["items", "none", "expected a list"],
];

describe("parseClientPage", () => {
  it("reads the synthetic page with no problems", () => {
    expect(parseClientPage(fixture())).toEqual({
      page: {
        skip: 0,
        size: 100,
        totalItemCount: 2,
        items: [
          {
            clientId: 700001,
            clientRef: "CL-0001",
            name: "Example Trading Ltd",
            title: "",
            firstname: "",
            surname: "",
            badClient: false,
          },
          {
            clientId: 700002,
            clientRef: "CL-0002",
            name: "Sam Sample",
            title: "Mx",
            firstname: "Sam",
            surname: "Sample",
            badClient: true,
          },
        ],
      },
      problems: [],
    });
  });

  it("reads a null text field as null", () => {
    const json = fixture();
    items(json)[0]!.title = null;
    items(json)[0]!.clientRef = null;
    const { page, problems } = parseClientPage(json);
    expect(problems).toEqual([]);
    expect(page?.items[0]).toEqual(expect.objectContaining({ title: null, clientRef: null }));
  });

  it.each(CLIENT_FIELDS)("leaves out a client with a wrong %s and names it in a problem", (key, value, message) => {
    const json = fixture();
    items(json)[1]![key] = value;
    const { page, problems } = parseClientPage(json);
    expect(page?.items.map((client) => client.clientId)).toEqual([700001]);
    expect(problems).toEqual([
      { index: 1, id: key === "clientId" ? null : 700002, issues: [{ path: `$.items[1].${key}`, message }] },
    ]);
  });

  it.each(CLIENT_FIELDS.map(([key]) => key))("leaves out a client with no %s and names it in a problem", (key) => {
    const json = fixture();
    delete items(json)[0]![key];
    const { page, problems } = parseClientPage(json);
    expect(page?.items.map((client) => client.clientId)).toEqual([700002]);
    expect(problems).toEqual([
      { index: 0, id: key === "clientId" ? null : 700001, issues: [{ path: `$.items[0].${key}`, message: "missing" }] },
    ]);
  });

  it.each(PAGE_FIELDS)("reads no page when %s is wrong", (key, value, message) => {
    const json = fixture();
    json[key] = value;
    expect(parseClientPage(json)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message }] }],
    });
  });

  it.each(PAGE_FIELDS.map(([key]) => key))("reads no page when %s is missing", (key) => {
    const json = fixture();
    delete json[key];
    expect(parseClientPage(json)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message: "missing" }] }],
    });
  });

  it("reads no page from null", () => {
    expect(parseClientPage(null)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("reads no page from an object with none of the page fields", () => {
    const { page, problems } = parseClientPage({ clientId: 700001 });
    expect(page).toBeNull();
    expect(problems[0]?.issues.map((issue) => issue.path)).toEqual(["$.skip", "$.size", "$.totalItemCount", "$.items"]);
  });

  it("reads no page from a list of numbers", () => {
    expect(parseClientPage([700001])).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("gives one problem for each item of a list of numbers", () => {
    const json = fixture();
    json.items = [700001, 700002];
    const { page, problems } = parseClientPage(json);
    expect(page?.items).toEqual([]);
    expect(problems.map((problem) => problem.issues)).toEqual([
      [{ path: "$.items[0]", message: "expected an object" }],
      [{ path: "$.items[1]", message: "expected an object" }],
    ]);
  });
});
