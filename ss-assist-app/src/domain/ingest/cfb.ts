// A tolerant reader of a Compound File Binary file (slice 5 Task 18f), the container of an Outlook .msg file.
// Source: [MS-CFB] Compound File Binary File Format, read on 2026-11-30,
// https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/
// - 2.2 Compound File Header: the signature D0 CF 11 E0 A1 B1 1A E1 at 0; the sector shift at 0x1E (9 for 512-byte
//   sectors, 12 for 4096); the mini sector shift at 0x20 (6); the number of FAT sectors at 0x2C; the first directory
//   sector at 0x30; the mini stream cutoff at 0x38 (4096); the first mini FAT sector at 0x3C and their number at 0x40;
//   the first DIFAT sector at 0x44 and their number at 0x48; the first 109 DIFAT entries at 0x4C.
// - 2.1: sector n starts at byte (n + 1) times the sector size. ENDOFCHAIN is 0xFFFFFFFE, FREESECT is 0xFFFFFFFF.
// - 2.3 and 2.5: a stream under the cutoff is in the mini stream, whose chain starts at the start sector of the root
//   entry. The mini FAT gives its chain of 64-byte mini sectors. Any other stream follows the FAT.
// - 2.6.1 Directory Entry: 128 bytes. The name in UTF-16LE at 0, its length in bytes with the NUL at 64, the type at 66
//   (1 storage, 2 stream, 5 root), the left, right, and child ids at 68, 72, and 76, the start sector at 116, and the
//   size at 120. A version 3 file uses only the low 32 bits of the size.
// The reader never throws on damaged input. A chain stops at ENDOFCHAIN, at a sector past the end, or at a sector that it
// already read. A stream whose chain gives fewer bytes than its size cannot be read, and read gives null for it. The
// caller skips such a stream. The reference reader of this design is the Python script msg2eml.py of 2026-11-30.

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffe;
const NO_STREAM = 0xffffffff;
const ENTRY_SIZE = 128;

export type CfbEntry = { name: string; type: number; left: number; right: number; child: number; start: number; size: number };

export type Cfb = {
  entries: readonly CfbEntry[];
  // The children of a storage by name.
  children: (index: number) => Map<string, number>;
  // The bytes of a stream, or null when its chain is damaged or the entry is not a stream.
  read: (index: number) => Uint8Array | null;
};

export function readCfb(bytes: Uint8Array): Cfb | null {
  if (bytes.length < 512 || SIGNATURE.some((value, at) => bytes[at] !== value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, true) : 0);
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, true) : END);
  const sectorShift = u16(0x1e);
  const miniShift = u16(0x20);
  if (sectorShift !== 9 && sectorShift !== 12) return null;
  if (miniShift < 1 || miniShift >= sectorShift) return null;
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const perSector = sectorSize / 4;
  const sectorCount = Math.floor(bytes.length / sectorSize);

  const sector = (n: number): Uint8Array | null => {
    if (n >= END || n + 1 >= sectorCount + 1) return null;
    const from = (n + 1) * sectorSize;
    return from + sectorSize <= bytes.length ? bytes.subarray(from, from + sectorSize) : null;
  };
  const sectorWords = (n: number): number[] => {
    const data = sector(n);
    if (data === null) return [];
    const words = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return Array.from({ length: perSector }, (_unused, at) => words.getUint32(at * 4, true));
  };

  // The DIFAT: the first 109 entries in the header, then the DIFAT sectors, whose last word is the next DIFAT sector.
  const fatCount = u32(0x2c);
  const difat: number[] = Array.from({ length: 109 }, (_unused, at) => u32(0x4c + at * 4));
  let next = u32(0x44);
  const seenDifat = new Set<number>();
  for (let count = u32(0x48); count > 0 && next < END && !seenDifat.has(next); count -= 1) {
    seenDifat.add(next);
    const words = sectorWords(next);
    if (words.length === 0) break;
    difat.push(...words.slice(0, -1));
    next = words[words.length - 1]!;
  }
  const fat: number[] = [];
  for (const n of difat.slice(0, Math.min(fatCount, difat.length))) if (n < END) fat.push(...sectorWords(n));

  const chain = (start: number, table: readonly number[], read: (n: number) => Uint8Array | null, limit: number): Uint8Array => {
    const parts: Uint8Array[] = [];
    let total = 0;
    const seen = new Set<number>();
    for (let n = start; n < END && n < table.length && !seen.has(n) && total < limit; n = table[n]!) {
      seen.add(n);
      const data = read(n);
      if (data === null) break;
      parts.push(data);
      total += data.length;
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  };

  const directory = chain(u32(0x30), fat, sector, Number.MAX_SAFE_INTEGER);
  const entries: CfbEntry[] = [];
  const dir = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  for (let base = 0; base + ENTRY_SIZE <= directory.length; base += ENTRY_SIZE) {
    const length = Math.min(dir.getUint16(base + 64, true), 64);
    let name = "";
    for (let at = 0; at + 1 < length - 1; at += 2) name += String.fromCharCode(dir.getUint16(base + at, true));
    entries.push({
      name,
      type: directory[base + 66]!,
      left: dir.getUint32(base + 68, true),
      right: dir.getUint32(base + 72, true),
      child: dir.getUint32(base + 76, true),
      start: dir.getUint32(base + 116, true),
      size: dir.getUint32(base + 120, true),
    });
  }
  if (entries.length === 0) return null;

  const root = entries[0]!;
  const miniStream = root.start < END ? chain(root.start, fat, sector, Number.MAX_SAFE_INTEGER) : new Uint8Array(0);
  const miniFat: number[] = [];
  {
    const seen = new Set<number>();
    let n = u32(0x3c);
    for (let count = u32(0x40); count > 0 && n < END && !seen.has(n); count -= 1) {
      seen.add(n);
      const words = sectorWords(n);
      if (words.length === 0) break;
      miniFat.push(...words);
      n = n < fat.length ? fat[n]! : END;
    }
  }
  const miniSector = (n: number): Uint8Array | null => {
    const from = n * miniSize;
    return from + miniSize <= miniStream.length ? miniStream.subarray(from, from + miniSize) : null;
  };
  const cutoff = u32(0x38);

  const read = (index: number): Uint8Array | null => {
    const entry = entries[index];
    if (entry === undefined || entry.type !== 2) return null;
    if (entry.size === 0) return new Uint8Array(0);
    const data = entry.size < cutoff ? chain(entry.start, miniFat, miniSector, entry.size) : chain(entry.start, fat, sector, entry.size);
    return data.length < entry.size ? null : data.subarray(0, entry.size);
  };

  const children = (index: number): Map<string, number> => {
    const out = new Map<string, number>();
    const stack = [entries[index]?.child ?? NO_STREAM];
    const seen = new Set<number>();
    while (stack.length > 0) {
      const n = stack.pop()!;
      if (n >= entries.length || seen.has(n)) continue;
      seen.add(n);
      const entry = entries[n]!;
      out.set(entry.name, n);
      stack.push(entry.left, entry.right);
    }
    return out;
  };

  return { entries, children, read };
}
