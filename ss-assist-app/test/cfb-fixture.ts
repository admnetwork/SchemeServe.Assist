// A small Compound File Binary (CFB) writer for the .msg tests (slice 5 Task 18f). It writes version 3 files with
// 512-byte sectors, as MS-CFB 2.2 (header), 2.3 (FAT), 2.5 (mini FAT and mini stream), and 2.6 (directory) describe.
// A stream under 4096 bytes goes to the mini stream, a larger stream to normal sectors. The directory tree is a chain of
// right siblings; the reader walks left, right, and child links only, so the colours do not matter.
// Synthetic content only.

const SECTOR = 512;
const MINI = 64;
const CUTOFF = 4096;
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
const NO_STREAM = 0xffffffff;

export type CfbNode = { name: string; data?: Uint8Array; children?: CfbNode[]; damaged?: boolean };

type Entry = { name: string; type: 1 | 2 | 5; data: Uint8Array; children: number[]; damaged: boolean; start: number; size: number };

export function utf16(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    out[index * 2] = code & 0xff;
    out[index * 2 + 1] = code >> 8;
  }
  return out;
}

export function ascii(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);
}

// Writes a CFB file whose root storage holds the nodes. A node with damaged true gets a start sector past the end of
// the file, so its stream cannot be read.
export function buildCfb(nodes: CfbNode[]): Uint8Array<ArrayBuffer> {
  const entries: Entry[] = [{ name: "Root Entry", type: 5, data: new Uint8Array(0), children: [], damaged: false, start: END, size: 0 }];
  const add = (node: CfbNode): number => {
    const index = entries.length;
    const storage = node.children !== undefined;
    entries.push({ name: node.name, type: storage ? 1 : 2, data: node.data ?? new Uint8Array(0), children: [], damaged: node.damaged === true, start: END, size: node.data?.length ?? 0 });
    if (storage) entries[index]!.children = node.children!.map(add);
    return index;
  };
  entries[0]!.children = nodes.map(add);

  // The mini stream and the mini FAT.
  const miniFat: number[] = [];
  const miniChunks: Uint8Array[] = [];
  for (const entry of entries) {
    if (entry.type !== 2 || entry.size === 0 || entry.size >= CUTOFF) continue;
    const count = Math.ceil(entry.size / MINI);
    entry.start = miniFat.length;
    for (let index = 0; index < count; index += 1) miniFat.push(index === count - 1 ? END : miniFat.length + 1);
    const padded = new Uint8Array(count * MINI);
    padded.set(entry.data);
    miniChunks.push(padded);
  }
  const miniStream = concat(miniChunks);

  // The normal sectors: directory, mini FAT, mini stream, then each large stream. The FAT sectors come first.
  const directory = new Uint8Array(Math.ceil((entries.length * 128) / SECTOR) * SECTOR);
  const miniFatBytes = new Uint8Array(Math.ceil((miniFat.length * 4) / SECTOR) * SECTOR).fill(0xff);
  for (let index = 0; index < miniFat.length; index += 1) new DataView(miniFatBytes.buffer).setUint32(index * 4, miniFat[index]!, true);
  const large = entries.filter((entry) => entry.type === 2 && entry.size >= CUTOFF);
  const payloads: { bytes: Uint8Array; owner: Entry | "directory" | "minifat" | "ministream" }[] = [
    { bytes: directory, owner: "directory" },
    ...(miniFatBytes.length > 0 ? [{ bytes: miniFatBytes, owner: "minifat" as const }] : []),
    ...(miniStream.length > 0 ? [{ bytes: pad(miniStream), owner: "ministream" as const }] : []),
    ...large.map((entry) => ({ bytes: pad(entry.data), owner: entry })),
  ];
  const dataSectors = payloads.reduce((sum, item) => sum + item.bytes.length / SECTOR, 0);
  let fatSectors = 1;
  while (fatSectors * (SECTOR / 4) < fatSectors + dataSectors) fatSectors += 1;
  const fat: number[] = new Array<number>(fatSectors * (SECTOR / 4)).fill(FREE);
  for (let index = 0; index < fatSectors; index += 1) fat[index] = FAT_SECTOR;
  let next = fatSectors;
  const starts = new Map<unknown, number>();
  for (const item of payloads) {
    const count = item.bytes.length / SECTOR;
    starts.set(item.owner, next);
    for (let index = 0; index < count; index += 1) fat[next + index] = index === count - 1 ? END : next + index + 1;
    next += count;
  }
  for (const entry of large) entry.start = starts.get(entry)!;
  entries[0]!.start = miniStream.length > 0 ? starts.get("ministream")! : END;
  entries[0]!.size = miniStream.length;
  for (const entry of entries) if (entry.damaged) entry.start = 0x00fffff0;

  // The directory entries.
  const view = new DataView(directory.buffer);
  const siblings = new Map<number, number>();
  for (const entry of entries) entry.children.forEach((child, at) => siblings.set(child, entry.children[at + 1] ?? NO_STREAM));
  entries.forEach((entry, index) => {
    const base = index * 128;
    const name = utf16(entry.name);
    directory.set(name, base);
    view.setUint16(base + 64, name.length + 2, true);
    directory[base + 66] = entry.type;
    directory[base + 67] = 1;
    view.setUint32(base + 68, NO_STREAM, true);
    view.setUint32(base + 72, siblings.get(index) ?? NO_STREAM, true);
    view.setUint32(base + 76, entry.children[0] ?? NO_STREAM, true);
    view.setUint32(base + 116, entry.type === 1 ? 0 : entry.start, true);
    view.setUint32(base + 120, entry.size, true);
  });
  for (let index = entries.length; index < directory.length / 128; index += 1) {
    view.setUint32(index * 128 + 68, NO_STREAM, true);
    view.setUint32(index * 128 + 72, NO_STREAM, true);
    view.setUint32(index * 128 + 76, NO_STREAM, true);
  }

  // The header.
  const header = new Uint8Array(SECTOR);
  const head = new DataView(header.buffer);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  head.setUint16(0x18, 0x3e, true);
  head.setUint16(0x1a, 3, true);
  head.setUint16(0x1c, 0xfffe, true);
  head.setUint16(0x1e, 9, true);
  head.setUint16(0x20, 6, true);
  head.setUint32(0x2c, fatSectors, true);
  head.setUint32(0x30, starts.get("directory")!, true);
  head.setUint32(0x38, CUTOFF, true);
  head.setUint32(0x3c, miniFatBytes.length > 0 ? starts.get("minifat")! : END, true);
  head.setUint32(0x40, miniFatBytes.length / SECTOR, true);
  head.setUint32(0x44, END, true);
  head.setUint32(0x48, 0, true);
  for (let index = 0; index < 109; index += 1) head.setUint32(0x4c + index * 4, index < fatSectors ? index : FREE, true);

  const fatBytes = new Uint8Array(fatSectors * SECTOR);
  const fatView = new DataView(fatBytes.buffer);
  fat.forEach((value, index) => fatView.setUint32(index * 4, value, true));
  return concat([header, fatBytes, ...payloads.map((item) => item.bytes)]);
}

function pad(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(bytes.length / SECTOR) * SECTOR);
  out.set(bytes);
  return out;
}

function concat(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

// A string property stream of a .msg (MS-OXMSG 2.1.3): __substg1.0_<tag>001F in UTF-16LE.
export function unicodeProperty(tag: string, text: string): CfbNode {
  return { name: `__substg1.0_${tag}001F`, data: utf16(text) };
}

// A binary property stream of a .msg: __substg1.0_<tag>0102.
export function binaryProperty(tag: string, data: Uint8Array, damaged = false): CfbNode {
  return { name: `__substg1.0_${tag}0102`, data, damaged };
}

// An attachment storage of a .msg (MS-OXMSG 2.2.2): __attach_version1.0_#<8 hex digits>.
export function attachmentStorage(index: number, children: CfbNode[]): CfbNode {
  return { name: `__attach_version1.0_#${index.toString(16).toUpperCase().padStart(8, "0")}`, children };
}
