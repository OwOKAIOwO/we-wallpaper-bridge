import fs from "node:fs";

const MAX_TOC_ENTRIES = 50000;
const MAX_TOC_BYTES = 16 * 1024 * 1024;
const INITIAL_HEADER_BYTES = 64 * 1024;

function parseTocFromBuffer(buf, fileSize) {
  if (buf.length < 12) return { complete: false, needBytes: 12 };
  const magicLen = buf.readUInt32LE(0);
  if (magicLen === 0 || magicLen > 64) {
    throw new Error(`Invalid PKGV magic length: ${magicLen}`);
  }
  if (buf.length < 4 + magicLen + 4) {
    return { complete: false, needBytes: 4 + magicLen + 4 };
  }
  const magic = buf.toString("utf8", 4, 4 + magicLen);
  if (!magic.startsWith("PKGV")) {
    throw new Error(`Unsupported package magic: ${magic}`);
  }
  let off = 4 + magicLen;
  const count = buf.readUInt32LE(off);
  off += 4;
  if (count > MAX_TOC_ENTRIES) {
    throw new Error(`PKGV entry count exceeds limit: ${count}`);
  }
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (off + 4 > buf.length) return { complete: false };
    const nameLen = buf.readUInt32LE(off);
    off += 4;
    if (nameLen > 4096) {
      throw new Error(`Invalid PKGV entry name length: ${nameLen}`);
    }
    if (off + nameLen + 8 > buf.length) return { complete: false };
    const name = buf.toString("utf8", off, off + nameLen);
    off += nameLen;
    const offset = buf.readUInt32LE(off);
    off += 4;
    const length = buf.readUInt32LE(off);
    off += 4;
    entries.push({ name, offset, length });
  }
  return {
    complete: true,
    index: { magic, count, dataStart: off, fileSize, entries }
  };
}

export function readPkgIndex(pkgPath) {
  const fd = fs.openSync(pkgPath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    let readSize = Math.min(fileSize, INITIAL_HEADER_BYTES);
    while (true) {
      const buf = Buffer.alloc(readSize);
      const bytesRead = fs.readSync(fd, buf, 0, readSize, 0);
      const slice = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
      const parsed = parseTocFromBuffer(slice, fileSize);
      if (parsed.complete) return parsed.index;
      if (readSize >= fileSize || readSize >= MAX_TOC_BYTES) {
        throw new Error("Truncated or oversized PKGV table of contents");
      }
      readSize = Math.min(fileSize, MAX_TOC_BYTES, readSize * 2);
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function readPkgEntryBuffer(pkgPath, index, entryName, maxBytes = 2 * 1024 * 1024) {
  const target = entryName.replace(/\\/g, "/").toLowerCase();
  const entry = index.entries.find((e) => e.name.replace(/\\/g, "/").toLowerCase() === target);
  if (!entry) return null;
  if (entry.length > maxBytes) {
    throw new Error(`PKGV entry "${entry.name}" (${entry.length} B) exceeds read limit (${maxBytes} B)`);
  }
  const start = index.dataStart + entry.offset;
  if (start < index.dataStart || start + entry.length > index.fileSize) {
    throw new Error(`PKGV entry "${entry.name}" is out of bounds`);
  }
  const fd = fs.openSync(pkgPath, "r");
  try {
    const buf = Buffer.alloc(entry.length);
    const bytesRead = fs.readSync(fd, buf, 0, entry.length, start);
    return bytesRead === entry.length ? buf : buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

export function readPkgSceneJson(pkgPath, index) {
  try {
    const buf = readPkgEntryBuffer(pkgPath, index, "scene.json");
    if (!buf) return { scene: null, parseError: null };
    return { scene: JSON.parse(buf.toString("utf8")), parseError: null };
  } catch (err) {
    return { scene: null, parseError: err instanceof Error ? err.message : String(err) };
  }
}
