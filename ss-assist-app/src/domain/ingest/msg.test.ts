import { describe, expect, it } from "vitest";
import { ascii, attachmentStorage, binaryProperty, buildCfb, unicodeProperty, utf16, type CfbNode } from "../../../test/cfb-fixture";
import { readCfb } from "./cfb";
import { readMsg } from "./msg";

// Slice 5 Task 18f: the browser reads an Outlook .msg file (MS-CFB, MS-OXMSG). The tests build a small CFB file with the
// streams that the reader needs. All names, addresses, and values are synthetic.

const HEADERS = [
  "From: Synthetic Broker <broker@example.test>",
  "To: uw@example.test",
  "Date: Mon, 30 Nov 2026 09:15:00 +0000",
  "Subject: Synthetic subject from headers",
  "Content-Type: multipart/mixed",
  "",
  "",
].join("\r\n");

function message(extra: CfbNode[] = [], attachments: CfbNode[] = []): CfbNode[] {
  return [
    { name: "__properties_version1.0", data: new Uint8Array(32) },
    unicodeProperty("007D", HEADERS),
    unicodeProperty("0037", "Synthetic subject property"),
    unicodeProperty("1000", "Inception date: 1 January 2027\r\nLimit of indemnity: 2,000,000\u0000"),
    ...extra,
    ...attachments,
  ];
}

function pdfBytes(size: number): Uint8Array {
  const out = new Uint8Array(size);
  out.set(ascii("%PDF-1.4 synthetic"));
  for (let index = 18; index < size; index += 1) out[index] = index % 251;
  return out;
}

describe("readCfb", () => {
  it("refuses bytes that are not a CFB file", () => {
    expect(readCfb(ascii("not a compound file at all"))).toBeNull();
  });

  it("reads a small stream from the mini stream and a large one from normal sectors", () => {
    const large = pdfBytes(5000);
    const file = readCfb(buildCfb([{ name: "small", data: ascii("tiny") }, { name: "large", data: large }]))!;
    const top = file.children(0);
    expect([...top.keys()].sort()).toEqual(["large", "small"]);
    expect(Array.from(file.read(top.get("small")!)!)).toEqual(Array.from(ascii("tiny")));
    expect(Array.from(file.read(top.get("large")!)!)).toEqual(Array.from(large));
  });
});

describe("readMsg", () => {
  it("reads the transport headers, the plain body, and each attachment with its name", () => {
    const large = pdfBytes(5000);
    const attachments = [
      attachmentStorage(0, [unicodeProperty("3707", "proposal.pdf"), unicodeProperty("3704", "PROPOS~1.PDF"), binaryProperty("3701", large)]),
      attachmentStorage(1, [unicodeProperty("3704", "claims.pdf"), binaryProperty("3701", ascii("%PDF-1.4 claims"))]),
    ];
    const email = readMsg(buildCfb(message([], attachments)))!;
    expect(email.headers).toEqual({
      from: "Synthetic Broker <broker@example.test>",
      to: "uw@example.test",
      date: "Mon, 30 Nov 2026 09:15:00 +0000",
      subject: "Synthetic subject from headers",
    });
    expect(email.body).toBe("Inception date: 1 January 2027\nLimit of indemnity: 2,000,000");
    expect(email.attachments.map((item) => item.name)).toEqual(["proposal.pdf", "claims.pdf"]);
    const first = email.attachments[0]!;
    expect("bytes" in first && Array.from(first.bytes)).toEqual(Array.from(large));
  });

  it("takes the subject property when there are no transport headers", () => {
    const nodes = message().filter((node) => !node.name.startsWith("__substg1.0_007D"));
    expect(readMsg(buildCfb(nodes))!.headers).toEqual({ subject: "Synthetic subject property" });
  });

  it("reads 8-bit string properties", () => {
    const nodes = [{ name: "__substg1.0_0037001E", data: Uint8Array.from([...ascii("Fee "), 0xa3, ...ascii("5"), 0]) }, { name: "__substg1.0_1000001E", data: ascii("Body") }];
    const email = readMsg(buildCfb(nodes))!;
    expect(email.headers.subject).toBe("Fee £5");
    expect(email.body).toBe("Body");
  });

  it("reads the HTML body as text when the plain body is empty", () => {
    const nodes = message().filter((node) => !node.name.startsWith("__substg1.0_1000"));
    nodes.push(binaryProperty("1013", ascii("<html><body><p>Limit: &pound;2,000,000</p><p>Second</p></body></html>")));
    expect(readMsg(buildCfb(nodes))!.body).toBe("Limit: £2,000,000\nSecond");
  });

  it("reads an attached message as an email, with its own attachment", () => {
    const inner = [unicodeProperty("0037", "Inner subject"), unicodeProperty("1000", "Inner body"), attachmentStorage(0, [unicodeProperty("3707", "inner.pdf"), binaryProperty("3701", ascii("%PDF inner"))])];
    const attachments = [attachmentStorage(0, [unicodeProperty("3707", "Forwarded"), { name: "__substg1.0_3701000D", children: inner }])];
    const email = readMsg(buildCfb(message([], attachments)))!;
    expect(email.attachments).toHaveLength(1);
    const attached = email.attachments[0]!;
    expect(attached.name).toBe("Forwarded.msg");
    expect("message" in attached && attached.message.body).toBe("Inner body");
    expect("message" in attached && attached.message.attachments.map((item) => item.name)).toEqual(["inner.pdf"]);
  });

  it("skips a damaged stream and reads the rest", () => {
    const attachments = [
      attachmentStorage(0, [unicodeProperty("3707", "damaged.pdf"), binaryProperty("3701", pdfBytes(300), true)]),
      attachmentStorage(1, [unicodeProperty("3707", "good.pdf"), binaryProperty("3701", pdfBytes(6000))]),
      attachmentStorage(2, [unicodeProperty("3707", "large-damaged.pdf"), binaryProperty("3701", pdfBytes(7000), true)]),
    ];
    const email = readMsg(buildCfb(message([], attachments)))!;
    expect(email.attachments.map((item) => item.name)).toEqual(["good.pdf"]);
    expect(email.body).toContain("Inception date");
  });

  it("gives a name to an attachment with no name property", () => {
    const attachments = [attachmentStorage(0, [binaryProperty("3701", ascii("data"))])];
    expect(readMsg(buildCfb(message([], attachments)))!.attachments.map((item) => item.name)).toEqual(["attachment-1"]);
  });

  it("gives null for a file that is not a CFB file, or a CFB file with no message property", () => {
    expect(readMsg(ascii("From: a@example.test\r\n\r\nBody"))).toBeNull();
    expect(readMsg(buildCfb([{ name: "unrelated", data: utf16("x") }]))).toBeNull();
  });
});
