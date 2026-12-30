// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { pacedReads } from "../../client/retry";
import { readEndorsementFile } from "../../domain/build/endorsements/file";
import { useEndorsementExport } from "./useEndorsementExport";

// Slice 19 Task 5: the endorsement file with the hook of the job only, and no view. Synthetic data only.

afterEach(cleanup);

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const insurer = (insurerId: number, name: string) => ({ insurerId, name, prefix: "", policyRefPrefix: "", fullname: name, regulator: null, tradeDeclaration: null });
const endorsement = (endorsementLibId: number, insurerId: number, identifier: string) => ({
  endorsementLibId,
  schemeId: 55,
  insurerId,
  identifier,
  title: identifier,
  type: "Conditions",
  body: "<p>Synthetic</p>",
  masterAccountId: 7,
});

function show(off = false) {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const api = fakeFetch((url) =>
    json(200, new URL(url).pathname === "/insurers/" ? page([insurer(5, "Synth Insurer"), insurer(6, "Other Insurer")]) : page([endorsement(1, 0, "ANY1"), endorsement(2, 5, "SYN1"), endorsement(3, 6, "OTH1"), endorsement(4, 9, "GONE1")])),
  );
  const queue = pacedReads(createApiClient(session, { fetch: api.fetch }), { pauseMs: 0 });
  const download = vi.fn<(name: string, bytes: Uint8Array, type: string) => void>();
  const onSessionEnded = vi.fn();
  const hook = renderHook((props: { off: boolean }) => useEndorsementExport({ session, queue, onSessionEnded, schemeId: 55, schemeName: "Synthetic shop", off: props.off, download }), {
    initialProps: { off },
  });
  return { ...hook, api, download };
}

it("reads the endorsements, takes one insurer, and gives the file", async () => {
  const { result, download } = show();
  act(() => result.current.read());
  expect(result.current).toMatchObject({ state: { status: "reading" }, busy: true, hasUnsent: true });
  await waitFor(() => expect(result.current.state.status).toBe("ready"));
  expect(result.current).toMatchObject({ choice: "all", hasUnsent: false, unnamed: ["GONE1"] });
  act(() => result.current.choose(5));
  expect(result.current).toMatchObject({ choice: 5, hasUnsent: true, unnamed: [] });
  act(() => result.current.give());
  expect(result.current.state).toMatchObject({ done: "Assist gave endorsements-live-55.md with 2 endorsements." });
  const [name, bytes, type] = download.mock.calls[0]!;
  expect([name, type]).toEqual(["endorsements-live-55.md", "text/markdown"]);
  expect(readEndorsementFile(new TextDecoder().decode(bytes)).sections.map((section) => section.ok && section.identifier)).toEqual(["ANY1", "SYN1"]);
  // The note of the last download names the file of the last choice.
  act(() => result.current.choose("all"));
  expect(result.current.state).not.toHaveProperty("done");
});

it("reads nothing and gives no file while another run is in progress", async () => {
  const { result, rerender, api, download } = show(true);
  act(() => result.current.read());
  expect(api.calls).toEqual([]);
  rerender({ off: false });
  act(() => result.current.read());
  await waitFor(() => expect(result.current.state.status).toBe("ready"));
  rerender({ off: true });
  act(() => result.current.give());
  expect(download).not.toHaveBeenCalled();
});
