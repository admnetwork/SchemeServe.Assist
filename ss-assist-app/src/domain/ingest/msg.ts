import { readCfb, type Cfb } from "./cfb";
import { bodyText, decodeBytes, decodeWords, htmlText, type Email, type EmailAttachment, type EmailHeaders } from "./mime";

// The reader of an Outlook .msg file in the browser (slice 5 Task 18f). It is tolerant: a stream that cannot be read is
// skipped, never fatal, because real broker .msg files can have a damaged entry. It stores nothing.
// Source: [MS-OXMSG] Outlook Item (.msg) File Format, read on 2026-11-30,
// https://learn.microsoft.com/en-us/openspecs/exchange_server_protocols/ms-oxmsg/
// - 2.1.3 Variable Length Properties: each string or binary property is a stream "__substg1.0_" followed by the property
//   id and the property type as 8 hex digits. Type 001F is a UTF-16LE string, 001E an 8-bit string, 0102 binary.
// - 2.2.2 Attachment Object Storage: each attachment is a storage "__attach_version1.0_#" followed by its number as 8 hex
//   digits. 2.2.2.1 Embedded Message Object Storage: an attached message is the storage "__substg1.0_3701000D", whose
//   streams are those of a message.
// Property ids, from [MS-OXPROPS], read on 2026-11-30, https://learn.microsoft.com/en-us/openspecs/exchange_server_protocols/ms-oxprops/
// - 0x007D PidTagTransportMessageHeaders: the RFC 5322 headers of the message as it came in.
// - 0x0037 PidTagSubject. 0x1000 PidTagBody, the plain text body. 0x1013 PidTagHtml, the HTML body, often binary.
// - 0x3701 PidTagAttachDataBinary (0102) or the embedded message (000D). 0x3707 PidTagAttachLongFilename and 0x3704
//   PidTagAttachFilename.
// An 8-bit string, and an HTML body with no charset in its meta tag, are read as windows-1252, as the reference reader
// msg2eml.py does.

// The most levels of embedded messages that code reads: a message attached to an attached message is left out.
const MAX_MESSAGE_DEPTH = 2;

type Kids = Map<string, number>;

function stringProperty(file: Cfb, kids: Kids, tag: string): string | null {
  const unicode = kids.get(`__substg1.0_${tag}001F`);
  if (unicode !== undefined) {
    const data = file.read(unicode);
    if (data !== null) return (decodeBytes(data, "utf-16le") ?? "").replace(/\u0000+$/, "");
  }
  const eightBit = kids.get(`__substg1.0_${tag}001E`);
  if (eightBit !== undefined) {
    const data = file.read(eightBit);
    if (data !== null) return (decodeBytes(data, "windows-1252") ?? "").replace(/\u0000+$/, "");
  }
  return null;
}

function binaryProperty(file: Cfb, kids: Kids, tag: string): Uint8Array | null {
  const index = kids.get(`__substg1.0_${tag}0102`);
  return index === undefined ? null : file.read(index);
}

// The headers of the transport header text: the first field of each name, unfolded (RFC 5322 2.2.3).
function transportHeaders(text: string): EmailHeaders {
  const fields = new Map<string, string>();
  const head = text.split(/\r?\n\r?\n/)[0] ?? "";
  for (const line of head.replace(/\r?\n(?=[ \t])/g, "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!fields.has(name)) fields.set(name, line.slice(colon + 1).trim());
  }
  const headers: EmailHeaders = {};
  for (const key of ["from", "to", "cc", "date", "subject"] as const) {
    const value = fields.get(key);
    if (value !== undefined && value !== "") headers[key] = decodeWords(value).replace(/\s+/g, " ").trim();
  }
  return headers;
}

// The charset that an HTML body names in a meta tag, or windows-1252.
function htmlCharset(data: Uint8Array): string {
  let head = "";
  for (let at = 0; at < Math.min(data.length, 2048); at += 1) head += String.fromCharCode(data[at]!);
  return /<meta[^>]+charset\s*=\s*["']?([A-Za-z0-9_.:-]+)/i.exec(head)?.[1] ?? "windows-1252";
}

function readMessage(file: Cfb, kids: Kids, depth: number): Email {
  const transport = stringProperty(file, kids, "007D");
  const headers = transport === null ? {} : transportHeaders(transport);
  if (headers.subject === undefined) {
    const subject = stringProperty(file, kids, "0037");
    if (subject !== null && subject.trim() !== "") headers.subject = subject.replace(/\s+/g, " ").trim();
  }
  let body = bodyText(stringProperty(file, kids, "1000") ?? "");
  if (body.trim() === "") {
    const html = binaryProperty(file, kids, "1013");
    const htmlString = html === null ? stringProperty(file, kids, "1013") : (decodeBytes(html, htmlCharset(html)) ?? decodeBytes(html, "windows-1252"));
    body = htmlString === null ? "" : htmlText(htmlString);
  }
  const attachments: EmailAttachment[] = [];
  const names = [...kids.keys()].filter((name) => name.startsWith("__attach_version1.0_#")).sort();
  for (const storage of names) {
    const inner = file.children(kids.get(storage)!);
    const named = stringProperty(file, inner, "3707") ?? stringProperty(file, inner, "3704");
    const name = named !== null && named.trim() !== "" ? named.trim() : `attachment-${attachments.length + 1}`;
    const data = binaryProperty(file, inner, "3701");
    if (data !== null) {
      attachments.push({ name, bytes: data });
      continue;
    }
    const embedded = inner.get("__substg1.0_3701000D");
    if (embedded !== undefined && file.entries[embedded]?.type === 1 && depth < MAX_MESSAGE_DEPTH) {
      attachments.push({ name: name.toLowerCase().endsWith(".msg") ? name : `${name}.msg`, message: readMessage(file, file.children(embedded), depth + 1) });
    }
  }
  return { headers, body, attachments };
}

// The email of the bytes of a .msg file, or null when the bytes are not a CFB file, or hold no stream of a message.
export function readMsg(bytes: Uint8Array): Email | null {
  const file = readCfb(bytes);
  if (file === null) return null;
  const kids = file.children(0);
  if (![...kids.keys()].some((name) => name.startsWith("__substg1.0_") || name === "__properties_version1.0")) return null;
  return readMessage(file, kids, 0);
}
