import { describe, expect, it } from "vitest";
import { BROWSER_INPUT_KINDS, USAGE_NUMBER_MAX } from "./event";
import { formatJobContext, parseJobContext, type JobContext } from "./job-context";

// Slice 14 Task 10: the grammar of the header X-Assist-Job. Synthetic values only.
const JOB = "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302";
const FULL = `job=${JOB};kind=pdf;bytes=245000;pages=8;chars=18200;files=1`;
const FULL_JOB: JobContext = {
  jobId: JOB,
  browserInputKind: "pdf",
  browserInputBytes: 245000,
  browserInputPages: 8,
  browserInputChars: 18200,
  browserInputFiles: 1,
};

describe("parseJobContext", () => {
  it("reads each field of a full header", () => {
    expect(parseJobContext(FULL)).toEqual(FULL_JOB);
  });

  it("needs only the job, and gives no key for an absent field", () => {
    expect(parseJobContext(`job=${JOB}`)).toStrictEqual({ jobId: JOB });
    expect(parseJobContext(`job=${JOB};chars=9`)).toStrictEqual({ jobId: JOB, browserInputChars: 9 });
  });

  it.each(BROWSER_INPUT_KINDS)("reads the kind %s", (kind) => {
    expect(parseJobContext(`job=${JOB};kind=${kind}`)).toStrictEqual({ jobId: JOB, browserInputKind: kind });
  });

  it("reads the smallest and the largest number", () => {
    expect(parseJobContext(`job=${JOB};bytes=0;files=${USAGE_NUMBER_MAX}`)).toStrictEqual({ jobId: JOB, browserInputBytes: 0, browserInputFiles: USAGE_NUMBER_MAX });
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["no job", "kind=pdf;bytes=1"],
    ["an empty job", "job="],
    ["a job that is not a GUID", "job=12345"],
    ["a GUID in braces", `job={${JOB}}`],
    ["text before the job", `x job=${JOB}`],
    ["text after the last field", `${FULL} x`],
    ["a line break at the end", `${FULL}\n`],
    ["a semicolon at the end", `${FULL};`],
    ["an empty field", `job=${JOB};;files=1`],
    ["a space after a semicolon", `job=${JOB}; files=1`],
    ["an unknown key", `job=${JOB};name=1`],
    ["a key in another case", `JOB=${JOB}`],
    ["a repeated key", `job=${JOB};bytes=1;bytes=1`],
    ["the keys in another order", `job=${JOB};files=1;bytes=1`],
    ["two headers that the platform joined", `job=${JOB}, job=${JOB}`],
    ["an unknown kind", `job=${JOB};kind=xlsx`],
    ["an empty kind", `job=${JOB};kind=`],
    ["an empty number", `job=${JOB};bytes=`],
    ["a negative number", `job=${JOB};bytes=-1`],
    ["a number with a sign", `job=${JOB};bytes=+1`],
    ["a fraction", `job=${JOB};bytes=1.5`],
    ["an exponent", `job=${JOB};bytes=1e3`],
    ["a hexadecimal number", `job=${JOB};bytes=0x10`],
    ["a leading zero", `job=${JOB};bytes=01`],
    ["a number over the limit", `job=${JOB};bytes=${USAGE_NUMBER_MAX + 1}`],
    ["a number in quotes", `job=${JOB};bytes="1"`],
    ["a header of 8 KB", `job=${JOB};bytes=${"1".repeat(8192)}`],
    ["a header of 8 KB with good fields first", `${FULL};${"x".repeat(8192)}`],
  ])("gives null for %s", (_name, header) => {
    expect(parseJobContext(header)).toBeNull();
  });
});

describe("formatJobContext", () => {
  it("writes the fields in the order of the grammar", () => {
    const { jobId, ...input } = FULL_JOB;
    expect(formatJobContext({ ...Object.fromEntries(Object.entries(input).reverse()), jobId })).toBe(FULL);
    expect(formatJobContext({ jobId: JOB })).toBe(`job=${JOB}`);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, USAGE_NUMBER_MAX + 1, 1e21, "7", null, undefined])("leaves out the number %s", (value) => {
    const job = { jobId: JOB, browserInputBytes: value, browserInputFiles: 2 } as unknown as JobContext;
    expect(formatJobContext(job)).toBe(`job=${JOB};files=2`);
  });

  it("leaves out a kind that is not in the list", () => {
    expect(formatJobContext({ jobId: JOB, browserInputKind: "a client name" } as unknown as JobContext)).toBe(`job=${JOB}`);
  });

  it("gives null for a job id that is not a GUID", () => {
    expect(formatJobContext({ jobId: "a client name" })).toBeNull();
  });

  it("gives a value that the parser reads back, for each kind and for the limits", () => {
    for (const browserInputKind of BROWSER_INPUT_KINDS) {
      for (const size of [0, 1, USAGE_NUMBER_MAX]) {
        const job: JobContext = { jobId: crypto.randomUUID(), browserInputKind, browserInputBytes: size, browserInputPages: size, browserInputChars: size, browserInputFiles: size };
        expect(parseJobContext(formatJobContext(job))).toStrictEqual(job);
      }
    }
  });
});
