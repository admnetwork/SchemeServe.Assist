import { describe, expect, it } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { JOB_HEADER, parseJobContext } from "../../domain/usage/job-context";
import { openJob, withJob } from "./job";

describe("the job in the browser", () => {
  it("gives each job its own id", () => {
    expect(openJob({ browserInputKind: "pasted" }).jobId).not.toBe(openJob({ browserInputKind: "pasted" }).jobId);
  });

  it("adds the header, and keeps the request as it is", async () => {
    const fake = fakeFetch(() => json(200, {}));
    const job = openJob({ browserInputKind: "docx", browserInputBytes: 9 });
    const init: RequestInit = { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" };
    await withJob(fake.fetch, job)("/synthetic", init);
    const [call] = fake.calls;
    const headers = new Headers(call!.init.headers);
    expect(parseJobContext(headers.get(JOB_HEADER))).toEqual(job);
    expect(headers.get("content-type")).toBe("application/json");
    expect(call!.init).toMatchObject({ method: "POST", credentials: "same-origin", body: "{}" });
    // The init of the caller stays as it was.
    expect(init.headers).toEqual({ "content-type": "application/json" });
  });

  it("sends no header with no job, or with an id that is not a GUID", () => {
    const { fetch } = fakeFetch(() => json(200, {}));
    expect(withJob(fetch, null)).toBe(fetch);
    expect(withJob(fetch, { jobId: "12345" })).toBe(fetch);
  });
});
