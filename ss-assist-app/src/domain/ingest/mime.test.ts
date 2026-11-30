import { describe, expect, it } from "vitest";
import { decodeWords, emailTranscript, htmlText, readEml, type Email } from "./mime";

// Slice 5 Task 18f: the browser reads a .eml file (RFC 5322 headers, RFC 2045 to 2047 MIME). All names, addresses, and
// values are synthetic.

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function base64(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/.{1,76}/g, "$&\r\n");
}

const PLAIN = [
  "From: Synthetic Broker <broker@example.test>",
  "To: Underwriter <uw@example.test>",
  "Cc: Second <second@example.test>",
  "Date: Mon, 30 Nov 2026 09:15:00 +0000",
  "Subject: Synthetic submission for",
  " Example Architects",
  "Message-ID: <synthetic-1@example.test>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Inception date: 1 January 2027",
  "Limit of indemnity: 2,000,000",
  "",
].join("\r\n");

describe("readEml", () => {
  it("reads the headers, unfolded, and a plain body", () => {
    const email = readEml(bytes(PLAIN))!;
    expect(email.headers).toEqual({
      from: "Synthetic Broker <broker@example.test>",
      to: "Underwriter <uw@example.test>",
      cc: "Second <second@example.test>",
      date: "Mon, 30 Nov 2026 09:15:00 +0000",
      subject: "Synthetic submission for Example Architects",
    });
    expect(email.body).toBe("Inception date: 1 January 2027\nLimit of indemnity: 2,000,000");
    expect(email.attachments).toEqual([]);
  });

  it("reads LF line ends as well as CRLF", () => {
    expect(readEml(bytes(PLAIN.replace(/\r\n/g, "\n")))!.body).toBe("Inception date: 1 January 2027\nLimit of indemnity: 2,000,000");
  });

  it("reads an HTML body as text when there is no plain body", () => {
    const eml = [
      "From: broker@example.test",
      "Subject: =?UTF-8?B?U3ludGhldGljIOKAkyBodG1s?=",
      "Content-Type: text/html; charset=\"utf-8\"",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "<html><head><style>p{color:red}</style></head><body><p>Limit of indemnity: &pound;2,000,000</p><table><tr><td>Fees</td><td>=C2=A3500,=",
      "000</td></tr></table><p>Line&nbsp;one<br>Line two &amp; three</p><script>var x = 1;</script></body></html>",
    ].join("\r\n");
    const email = readEml(bytes(eml))!;
    expect(email.headers.subject).toBe("Synthetic – html");
    expect(email.body).toBe("Limit of indemnity: £2,000,000\nFees  £500,000\nLine one\nLine two & three");
  });

  it("prefers the plain body of a multipart/alternative", () => {
    const eml = [
      "From: broker@example.test",
      'Content-Type: multipart/alternative; boundary="b1"',
      "",
      "--b1",
      "Content-Type: text/plain; charset=us-ascii",
      "",
      "Plain body",
      "--b1",
      "Content-Type: text/html",
      "",
      "<p>HTML body</p>",
      "--b1--",
      "",
    ].join("\r\n");
    const email = readEml(bytes(eml))!;
    expect(email.body).toBe("Plain body");
    expect(email.attachments).toEqual([]);
  });

  it("gives a PDF attachment with its name and bytes", () => {
    const pdf = bytes("%PDF-1.4 synthetic");
    const eml = [
      "From: broker@example.test",
      "Subject: With an attachment",
      'Content-Type: multipart/mixed; boundary="==outer=="',
      "",
      "Preamble text",
      "--==outer==",
      'Content-Type: multipart/alternative; boundary="inner"',
      "",
      "--inner",
      "Content-Type: text/plain; charset=iso-8859-1",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "Fee =A3500",
      "--inner",
      "Content-Type: text/html",
      "",
      "<p>Fee</p>",
      "--inner--",
      "--==outer==",
      'Content-Type: application/pdf; name="proposal.pdf"',
      'Content-Disposition: attachment; filename="proposal.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      base64(pdf),
      "--==outer==",
      "Content-Type: application/octet-stream",
      "Content-Disposition: attachment; filename*=utf-8''claims%20statement.pdf",
      "Content-Transfer-Encoding: base64",
      "",
      base64(bytes("second")),
      "--==outer==--",
      "",
    ].join("\r\n");
    const email = readEml(bytes(eml))!;
    expect(email.body).toBe("Fee £500");
    expect(email.attachments.map((item) => item.name)).toEqual(["proposal.pdf", "claims statement.pdf"]);
    const first = email.attachments[0]!;
    expect("bytes" in first && Array.from(first.bytes)).toEqual(Array.from(pdf));
  });

  it("gives an attached email as an attachment with a .eml name", () => {
    const inner = ["From: first@example.test", "Subject: Earlier", "", "Earlier body", ""].join("\r\n");
    const eml = [
      "From: broker@example.test",
      'Content-Type: multipart/mixed; boundary="m"',
      "",
      "--m",
      "Content-Type: text/plain",
      "",
      "Forwarded below",
      "--m",
      "Content-Type: message/rfc822",
      "",
      inner,
      "--m--",
      "",
    ].join("\r\n");
    const email = readEml(bytes(eml))!;
    expect(email.attachments).toHaveLength(1);
    const attached = email.attachments[0]!;
    expect(attached.name).toBe("Earlier.eml");
    expect("bytes" in attached && readEml(attached.bytes)!.body).toBe("Earlier body");
  });

  it("gives null for bytes with no header block", () => {
    expect(readEml(bytes("just some text with no headers"))).toBeNull();
    expect(readEml(new Uint8Array(0))).toBeNull();
  });
});

describe("decodeWords", () => {
  it("decodes B and Q encoded words, and drops the space between two of them", () => {
    expect(decodeWords("=?utf-8?Q?Caf=C3=A9_one?= =?utf-8?B?IHR3bw==?= end")).toBe("Café one two end");
    expect(decodeWords("=?iso-8859-1?q?=A31?=")).toBe("£1");
    expect(decodeWords("plain text")).toBe("plain text");
  });

  it("keeps an encoded word with an unknown charset as it is", () => {
    expect(decodeWords("=?x-unknown-charset?B?SGk=?=")).toBe("=?x-unknown-charset?B?SGk=?=");
  });
});

describe("htmlText", () => {
  it("removes markup and comments, and writes each block on its own line", () => {
    expect(htmlText("<!-- a --><div>One</div><div>Two<br/>Three</div><ul><li>A</li><li>B</li></ul>")).toBe("One\nTwo\nThree\nA\nB");
  });

  it("does not make markup from an entity", () => {
    expect(htmlText("<p>&lt;b&gt;not bold&lt;/b&gt; &#163;&#x20AC;</p>")).toBe("<b>not bold</b> £€");
  });
});

describe("emailTranscript", () => {
  it("writes the headers that the email has, a blank line, then the body", () => {
    const email: Email = { headers: { from: "a@example.test", subject: "S", date: "D" }, body: "Body", attachments: [] };
    expect(emailTranscript(email)).toBe("From: a@example.test\nDate: D\nSubject: S\n\nBody");
  });

  it("names the attachments", () => {
    const email: Email = { headers: { from: "a@example.test" }, body: "Body", attachments: [{ name: "x.pdf", bytes: new Uint8Array(1) }] };
    expect(emailTranscript(email)).toBe("From: a@example.test\nAttachments: x.pdf\n\nBody");
  });
});
