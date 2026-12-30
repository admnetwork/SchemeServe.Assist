// The end mark of a streamed reply (slice 5 Task 30): an event whose only data line is "data: [DONE]". The record binding
// passes each byte before the mark at once, and holds the mark back. The rules are the rules of ChatStreamReader
// (src/worker/chat-stream.ts), so the binding and the adapter see the end at the same byte. A comment, a text in a JSON
// part, and one line of an event with more data lines are not the mark.
// It works on bytes, so a character that is split over chunks stays as it is.

const NEWLINE = 0x0a;
const FIELD = "data:";
const MARK = "[DONE]";
const NOTHING = new Uint8Array(0);

// True when the line is the mark, or can become the mark with more characters.
function canBeMark(line: string): boolean {
  if (!line.startsWith(FIELD)) return FIELD.startsWith(line);
  const value = line.slice(FIELD.length).trimStart();
  return value.length <= MARK.length ? MARK.startsWith(value) : isMark(line);
}

function isMark(line: string): boolean {
  return line.startsWith(FIELD) && line.slice(FIELD.length).trim() === MARK;
}

function joined(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const both = new Uint8Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

export class EndMark {
  // The bytes from the possible start of the mark on. They are not passed.
  held: Uint8Array = NOTHING;
  // True when the event of the mark is complete.
  found = false;
  // The open line: all of it while it can be the mark, else only enough to know its field.
  private line = "";
  // True when the open event has the line of the mark, and when it has another data line.
  private marked = false;
  private otherData = false;

  // Read one chunk. It gives the bytes that cannot be part of the mark. After found, the rest of the chunk stays in held.
  push(chunk: Uint8Array): Uint8Array {
    const bytes = joined(this.held, chunk);
    let holdAt = this.held.length > 0 ? 0 : -1;
    for (let at = this.held.length; at < bytes.length && !this.found; at += 1) {
      const byte = bytes[at]!;
      if (byte === NEWLINE) {
        if (this.endLine()) holdAt = -1;
        continue;
      }
      if (this.line === "" && holdAt < 0 && !this.otherData) holdAt = at;
      if (holdAt >= 0 || this.line.length < FIELD.length) this.line += String.fromCharCode(byte);
      if (holdAt >= 0 && !this.marked && !canBeMark(this.line)) holdAt = -1;
    }
    if (holdAt < 0) {
      this.held = NOTHING;
      return bytes;
    }
    this.held = bytes.subarray(holdAt);
    return bytes.subarray(0, holdAt);
  }

  // True when the stream can end here: the line of the mark came, with or without the empty line after it.
  atEnd(): boolean {
    return this.found || this.marked || (!this.otherData && isMark(this.line));
  }

  // The end of a line. It gives true when the held bytes are not the mark.
  private endLine(): boolean {
    const { line } = this;
    this.line = "";
    if (line === "" || line === "\r") {
      this.found = this.marked;
      this.otherData = false;
      return !this.found;
    }
    if (!line.startsWith(FIELD)) return !this.marked;
    if (!this.marked && !this.otherData && isMark(line)) {
      this.marked = true;
      return false;
    }
    this.marked = false;
    this.otherData = true;
    return true;
  }
}
