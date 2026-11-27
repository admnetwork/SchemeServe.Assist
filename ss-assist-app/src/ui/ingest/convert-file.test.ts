import { describe, expect, it } from "vitest";
import { FakeMarkdown, markdownReply, pdfData, syntheticDocx, syntheticPdf, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { CONVERT_MAX_BYTES, CONVERT_MIME } from "../../domain/ingest/submission";
import worker, { type Env } from "../../worker/index";
import { CONVERT_ROUTE, convertFile } from "./convert-file";

// Slice 5 Task 18: the browser posts the bytes of a PDF or a DOCX to the Worker, and never the file name.
// The name below is synthetic. It stands for a real file name, which can name the client or the broker.

const SECRET_NAME = "Synthetic Client Holdings Ltd - broker proposal";

type Sent = { url: string; init: RequestInit };

async function bodyBytes(body: BodyInit | null | undefined): Promise<Uint8Array> {
  return new Uint8Array(await new Response(body ?? null).arrayBuffer());
}

function headerText(init: RequestInit): string {
  return JSON.stringify([...new Headers(init.headers).entries()]);
}

function contains(haystack: Uint8Array, needle: string): boolean {
  return new TextDecoder("latin1").decode(haystack).includes(needle);
}

// A send that passes each request to the Worker in local dev mode, with the fake binding, and records it.
function throughWorker(ai: FakeMarkdown, sent: Sent[]) {
  const env = { ASSETS: { fetch: async () => new Response("", { status: 404 }) }, DEPLOYMENT_ENV: "dev", AI: ai } as unknown as Env;
  return async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, init });
    // The browser adds Origin to a fetch POST. The page is on the Vite port in local dev mode.
    const headers = new Headers(init.headers);
    headers.set("origin", "http://localhost:5174");
    return worker.fetch(new Request(new URL(url, "http://localhost:5173"), { ...init, headers }), env);
  };
}

describe("convertFile", () => {
  for (const [kind, bytes, extension] of [
    ["pdf", syntheticPdf(), ".pdf"],
    ["docx", syntheticDocx(), ".docx"],
  ] as const) {
    it(`sends the bytes of a ${kind} file and never its name`, async () => {
      const ai = new FakeMarkdown([{ reply: markdownReply(pdfData([SYNTHETIC_LINE])) }]);
      const sent: Sent[] = [];
      const file = new File([bytes], `${SECRET_NAME}${extension}`, { type: "" });

      const result = await convertFile(throughWorker(ai, sent), file, kind);

      expect(result).toEqual({ ok: true, text: pdfData([SYNTHETIC_LINE]) });
      expect(sent).toHaveLength(1);
      const [{ url, init }] = sent;
      expect(url).toBe(CONVERT_ROUTE);
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("content-type")).toBe(CONVERT_MIME[kind]);
      // The body is a plain Blob, never the File, so no part of the request carries the name.
      expect(init.body).toBeInstanceOf(Blob);
      expect(init.body).not.toBeInstanceOf(File);
      const sentBytes = await bodyBytes(init.body);
      expect(sentBytes).toEqual(bytes);
      expect(url.includes(SECRET_NAME)).toBe(false);
      expect(headerText(init).includes(SECRET_NAME)).toBe(false);
      expect(contains(sentBytes, SECRET_NAME)).toBe(false);
      // The Worker calls toMarkdown under the fixed name only.
      expect(ai.calls.map((call) => call.name)).toEqual([`submission${extension}`]);
      expect(JSON.stringify(ai.calls.map(({ name, type, options }) => ({ name, type, options }))).includes(SECRET_NAME)).toBe(false);
    });
  }

  it("refuses a file over the body limit with no request", async () => {
    const sent: Sent[] = [];
    const file = new File([new Uint8Array(CONVERT_MAX_BYTES + 1)], "big.pdf");
    const result = await convertFile(async (url, init) => (sent.push({ url, init }), new Response("{}")), file, "pdf");
    expect(result).toEqual({ ok: false, reason: "too-large" });
    expect(sent).toHaveLength(0);
  });

  it("gives a reason for each refusal of the Worker", async () => {
    const cases: [number, unknown, string][] = [
      [415, { error: "unsupported_type" }, "kind"],
      [413, { error: "too_large" }, "too-large"],
      [422, { error: "not_convertible" }, "not-convertible"],
      [422, { error: "too_long" }, "too-long"],
      [502, { error: "conversion_failed" }, "failed"],
      [503, { error: "convert_unavailable" }, "failed"],
      [401, { error: "unauthenticated" }, "session-ended"],
      [403, { error: "forbidden" }, "forbidden"],
      [403, { error: "forbidden_origin" }, "forbidden"],
      [400, { error: "unreadable_body" }, "failed"],
      [200, { other: 1 }, "failed"],
      [200, { text: "   " }, "not-convertible"],
    ];
    for (const [status, body, reason] of cases) {
      const file = new File([syntheticPdf()], "a.pdf");
      const result = await convertFile(async () => new Response(JSON.stringify(body), { status }), file, "pdf");
      expect(result).toEqual({ ok: false, reason });
    }
  });

  it("gives failed when the Worker cannot be reached", async () => {
    const file = new File([syntheticPdf()], "a.pdf");
    const result = await convertFile(async () => Promise.reject(new TypeError("network")), file, "pdf");
    expect(result).toEqual({ ok: false, reason: "failed" });
  });
});
