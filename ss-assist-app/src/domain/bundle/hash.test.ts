import { describe, expect, it } from "vitest";
import { sha256Hex } from "./hash";

const text = (value: string) => new TextEncoder().encode(value);

describe("sha256Hex", () => {
  it("gives the SHA-256 hash of the bytes as lowercase hex", async () => {
    expect(await sha256Hex(text("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("gives the known hash for no bytes", async () => {
    expect(await sha256Hex(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});
