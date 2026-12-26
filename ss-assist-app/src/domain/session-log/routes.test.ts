import { describe, expect, it } from "vitest";
import { ENVIRONMENTS, TEMPLATE_FILE_ORIGINS } from "../environments";
import { OTHER_ROUTE, ROUTE_NAMES, routeOf } from "./routes";

// The route names of the session log (slice 13 Task 21). All names and values are made up.

const DEV = ENVIRONMENTS.dev.base;
const GUID = "3f0c5a1e-6b2d-4c7f-8a9e-1d2c3b4a5f60";

describe("routeOf", () => {
  it.each([
    ["GET", "/schemes/?Search=Zebedee%20Quill&Size=20", "GET /schemes", "read"],
    ["GET", "/clients/?search=Zebedee&Size=50&Skip=0", "GET /clients", "read"],
    ["GET", "/cases/caserecords/790001/answers", "GET /cases/caserecords/{id}/answers", "read"],
    ["GET", "/cases/caserecords/?Clients=5&Skip=0", "GET /cases/caserecords", "read"],
    ["GET", "/questionsets/scheme/55/saved", "GET /questionsets/scheme/{id}/saved", "read"],
    ["POST", "/questionsets/scheme/55/", "POST /questionsets/scheme/{id}", "write"],
    ["POST", "/questionsets/scheme/55:publish", "POST /questionsets/scheme/{id}:publish", "write"],
    ["POST", "/interfaceaccess/access/WmViZWRlZSBRdWlsbA==:release", "POST /interfaceaccess/access/{accessId}:release", "write"],
    ["POST", `/quote/${GUID}:validate-all`, "POST /quote/{requestId}:validate-all", "check"],
    ["POST", "/logs/search/adm", "POST /logs/search/adm", "read"],
    ["PATCH", "/rules/31001", "PATCH /rules/{id}", "write"],
    ["PUT", "/datalookups/71", "PUT /datalookups/{id}", "write"],
    ["GET", `${DEV}/users/self`, "GET /users/self", "read"],
    ["POST", `${DEV}/auth/refresh`, "POST /auth/refresh", "sign-in"],
    ["POST", "/apps/assist/api/act", "POST /apps/assist/api/act", "model"],
    ["GET", `${TEMPLATE_FILE_ORIGINS.dev}/archive/7/Zebedee%20Quill.docx?sig=secret`, "GET {template file}", "read"],
  ])("names %s %s", (method, url, name, action) => {
    expect(routeOf(method, url)).toEqual({ name, action });
  });

  it.each([
    ["GET", "/cases/caserecords/Zebedee"],
    ["GET", "/zebedee-quill"],
    ["GET", "/schemes/55/zebedee"],
    ["GET", "/schemes/55555555555"],
    ["DELETE", "/schemes/55"],
    ["Zebedee", "/schemes/55"],
    ["GET", "https://zebedee-quill.example/schemes/55"],
    ["GET", `${DEV}.zebedee.example/schemes/55`],
    ["GET", `${TEMPLATE_FILE_ORIGINS.dev}/zebedee/7/file.docx`],
    ["GET", "Zebedee Quill"],
    ["GET", ""],
    ["GET", "/"],
  ])("gives the general name for %s %s", (method, url) => {
    expect(routeOf(method, url)).toEqual({ name: OTHER_ROUTE, action: method === "GET" ? "read" : "write" });
  });

  it("gives only a name of the fixed list, with no query and no id", () => {
    for (const name of ROUTE_NAMES) expect(name).toMatch(/^(?:other|(?:GET|POST|PUT|PATCH) (?:\{template file\}|\/[a-zA-Z/:{}-]+))$/);
    expect(new Set(ROUTE_NAMES).size).toBe(ROUTE_NAMES.length);
  });
});
