import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { readPkgIndex } from "./pkg-reader.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CACHE_DIR = path.join(PROJECT_ROOT, "state", "hd-cache");
const EXCLUDE_TEX_RE = /(?:^|\/)(?:masks\/|effects\/)|mask|particle|cursor|noise|lut|bar\.tex|font/i;
const RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MAX_SINGLE_MIP_BYTES = 25 * 1024 * 1024;
const MAX_RAW_MIP_BYTES = 64 * 1024 * 1024;
const MAX_READ_BYTES = 64 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RAW_PIXEL_FORMATS = new Set([0, 4, 6, 7]); // RGBA8888, DXT5, DXT3, DXT1

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

export function encodeRgbaToPng(rgba, width, height) {
  if (!Buffer.isBuffer(rgba) || width <= 0 || height <= 0) {
    throw new Error("Invalid RGBA buffer or dimensions for PNG encoding");
  }
  const stride = width * 4;
  if (rgba.length < stride * height) {
    throw new Error(`RGBA buffer too small: ${rgba.length} < ${stride * height}`);
  }
  const raw = Buffer.allocUnsafe(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (1 + stride);
    raw[dstOff] = 0;
    const srcOff = y * stride;
    rgba.copy(raw, dstOff + 1, srcOff, srcOff + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 1 });
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

export function decompressLz4Block(src, expectedSize) {
  if (!Buffer.isBuffer(src)) throw new Error("LZ4 input must be a Buffer");
  if (!Number.isInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_RAW_MIP_BYTES) {
    throw new Error(`Invalid LZ4 expectedSize: ${expectedSize}`);
  }
  const dst = Buffer.allocUnsafe(expectedSize);
  let ip = 0;
  let op = 0;
  while (ip < src.length) {
    const token = src[ip++];
    let litLen = token >>> 4;
    if (litLen === 15) {
      let b;
      do {
        if (ip >= src.length) throw new Error("Truncated LZ4 literal length");
        b = src[ip++];
        litLen += b;
      } while (b === 255);
    }
    if (ip + litLen > src.length || op + litLen > expectedSize) {
      throw new Error("LZ4 literal out of bounds");
    }
    if (litLen > 0) {
      src.copy(dst, op, ip, ip + litLen);
      ip += litLen;
      op += litLen;
    }
    if (ip >= src.length) break;
    if (ip + 2 > src.length) throw new Error("Truncated LZ4 match offset");
    const offset = src[ip] | (src[ip + 1] << 8);
    ip += 2;
    if (offset === 0 || offset > op) {
      throw new Error(`Invalid LZ4 match offset: ${offset}`);
    }
    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      let b;
      do {
        if (ip >= src.length) throw new Error("Truncated LZ4 match length");
        b = src[ip++];
        matchLen += b;
      } while (b === 255);
    }
    if (op + matchLen > expectedSize) {
      throw new Error("LZ4 match exceeds expectedSize");
    }
    let mp = op - offset;
    for (let k = 0; k < matchLen; k++) {
      dst[op++] = dst[mp++];
    }
  }
  if (op !== expectedSize) {
    throw new Error(`LZ4 output size mismatch: got ${op}, expected ${expectedSize}`);
  }
  return dst;
}

function unpackRgb565(c) {
  const r = (c >>> 11) & 31;
  const g = (c >>> 5) & 63;
  const b = c & 31;
  return [
    (r << 3) | (r >>> 2),
    (g << 2) | (g >>> 4),
    (b << 3) | (b >>> 2),
    255
  ];
}

function buildDxtColorPalette(c0, c1, allowTransparent) {
  const p0 = unpackRgb565(c0);
  const p1 = unpackRgb565(c1);
  if (!allowTransparent || c0 > c1) {
    return [
      p0,
      p1,
      [
        Math.floor((2 * p0[0] + p1[0]) / 3),
        Math.floor((2 * p0[1] + p1[1]) / 3),
        Math.floor((2 * p0[2] + p1[2]) / 3),
        255
      ],
      [
        Math.floor((p0[0] + 2 * p1[0]) / 3),
        Math.floor((p0[1] + 2 * p1[1]) / 3),
        Math.floor((p0[2] + 2 * p1[2]) / 3),
        255
      ]
    ];
  }
  return [
    p0,
    p1,
    [(p0[0] + p1[0]) >> 1, (p0[1] + p1[1]) >> 1, (p0[2] + p1[2]) >> 1, 255],
    [0, 0, 0, 0]
  ];
}

function expectedRawBytes(format, w, h) {
  if (format === 0) return w * h * 4;
  const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
  if (format === 7) return blocks * 8;
  if (format === 4 || format === 6) return blocks * 16;
  return 0;
}

export function decodeDxt1ToRgba(src, w, h) {
  const bxCount = Math.ceil(w / 4);
  const byCount = Math.ceil(h / 4);
  if (src.length < bxCount * byCount * 8) {
    throw new Error("DXT1 buffer too small");
  }
  const out = Buffer.alloc(w * h * 4);
  let off = 0;
  for (let by = 0; by < byCount; by++) {
    for (let bx = 0; bx < bxCount; bx++) {
      const c0 = src.readUInt16LE(off);
      const c1 = src.readUInt16LE(off + 2);
      const bits = src.readUInt32LE(off + 4);
      off += 8;
      const pal = buildDxtColorPalette(c0, c1, true);
      for (let ly = 0; ly < 4; ly++) {
        const py = by * 4 + ly;
        if (py >= h) continue;
        for (let lx = 0; lx < 4; lx++) {
          const px = bx * 4 + lx;
          if (px >= w) continue;
          const idx = (bits >>> ((ly * 4 + lx) * 2)) & 3;
          const col = pal[idx];
          const di = (py * w + px) * 4;
          out[di] = col[0];
          out[di + 1] = col[1];
          out[di + 2] = col[2];
          out[di + 3] = col[3];
        }
      }
    }
  }
  return out;
}

export function decodeDxt3ToRgba(src, w, h) {
  const bxCount = Math.ceil(w / 4);
  const byCount = Math.ceil(h / 4);
  if (src.length < bxCount * byCount * 16) {
    throw new Error("DXT3 buffer too small");
  }
  const out = Buffer.alloc(w * h * 4);
  let off = 0;
  for (let by = 0; by < byCount; by++) {
    for (let bx = 0; bx < bxCount; bx++) {
      const aOff = off;
      const c0 = src.readUInt16LE(off + 8);
      const c1 = src.readUInt16LE(off + 10);
      const bits = src.readUInt32LE(off + 12);
      off += 16;
      const pal = buildDxtColorPalette(c0, c1, false);
      for (let ly = 0; ly < 4; ly++) {
        const py = by * 4 + ly;
        if (py >= h) continue;
        for (let lx = 0; lx < 4; lx++) {
          const px = bx * 4 + lx;
          if (px >= w) continue;
          const i = ly * 4 + lx;
          const byte = src[aOff + (i >> 1)];
          const nibble = (i & 1) ? (byte >>> 4) : (byte & 0x0f);
          const col = pal[(bits >>> (i * 2)) & 3];
          const di = (py * w + px) * 4;
          out[di] = col[0];
          out[di + 1] = col[1];
          out[di + 2] = col[2];
          out[di + 3] = (nibble << 4) | nibble;
        }
      }
    }
  }
  return out;
}

export function decodeDxt5ToRgba(src, w, h) {
  const bxCount = Math.ceil(w / 4);
  const byCount = Math.ceil(h / 4);
  if (src.length < bxCount * byCount * 16) {
    throw new Error("DXT5 buffer too small");
  }
  const out = Buffer.alloc(w * h * 4);
  let off = 0;
  for (let by = 0; by < byCount; by++) {
    for (let bx = 0; bx < bxCount; bx++) {
      const a0 = src[off];
      const a1 = src[off + 1];
      const alphaPal = [a0, a1, 0, 0, 0, 0, 0, 0];
      if (a0 > a1) {
        for (let k = 1; k <= 6; k++) {
          alphaPal[k + 1] = Math.floor(((7 - k) * a0 + k * a1) / 7);
        }
      } else {
        for (let k = 1; k <= 4; k++) {
          alphaPal[k + 1] = Math.floor(((5 - k) * a0 + k * a1) / 5);
        }
        alphaPal[6] = 0;
        alphaPal[7] = 255;
      }
      // Split 48-bit alpha index table into two 24-bit ints to avoid JS 32-bit shift overflow
      const lo24 = src[off + 2] | (src[off + 3] << 8) | (src[off + 4] << 16);
      const hi24 = src[off + 5] | (src[off + 6] << 8) | (src[off + 7] << 16);
      const c0 = src.readUInt16LE(off + 8);
      const c1 = src.readUInt16LE(off + 10);
      const bits = src.readUInt32LE(off + 12);
      off += 16;
      const pal = buildDxtColorPalette(c0, c1, false);
      for (let ly = 0; ly < 4; ly++) {
        const py = by * 4 + ly;
        if (py >= h) continue;
        for (let lx = 0; lx < 4; lx++) {
          const px = bx * 4 + lx;
          if (px >= w) continue;
          const i = ly * 4 + lx;
          const aIdx = i < 8 ? ((lo24 >>> (i * 3)) & 7) : ((hi24 >>> ((i - 8) * 3)) & 7);
          const col = pal[(bits >>> (i * 2)) & 3];
          const di = (py * w + px) * 4;
          out[di] = col[0];
          out[di + 1] = col[1];
          out[di + 2] = col[2];
          out[di + 3] = alphaPal[aIdx];
        }
      }
    }
  }
  return out;
}

export function detectImageSignature(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return ".png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return ".jpg";
  }
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return ".webp";
  }
  return null;
}

function readCStringMagic(buf, offset) {
  const end = buf.indexOf(0x00, offset);
  if (end === -1 || end - offset > 16) return null;
  return { magic: buf.toString("ascii", offset, end), next: end + 1 };
}

export function parseTexHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) return null;
  const v = readCStringMagic(buf, 0);
  if (!v || !v.magic.startsWith("TEXV")) return null;
  const i = readCStringMagic(buf, v.next);
  if (!i || !i.magic.startsWith("TEXI")) return null;
  let off = i.next;
  if (off + 28 > buf.length) return null;
  const format = buf.readUInt32LE(off); off += 4;
  const flags = buf.readUInt32LE(off); off += 4;
  const texW = buf.readUInt32LE(off); off += 4;
  const texH = buf.readUInt32LE(off); off += 4;
  const imgW = buf.readUInt32LE(off); off += 4;
  const imgH = buf.readUInt32LE(off); off += 4;
  off += 4; // unkInt

  const b = readCStringMagic(buf, off);
  if (!b || !/^TEXB000[1-4]$/.test(b.magic)) return null;
  off = b.next;
  if (off + 8 > buf.length) return null;
  const imageCount = buf.readUInt32LE(off); off += 4;
  let freeImageFormat = 0xffffffff;
  let isVideoMp4 = false;
  if (b.magic === "TEXB0003" || b.magic === "TEXB0004") {
    freeImageFormat = buf.readUInt32LE(off); off += 4;
  }
  if (b.magic === "TEXB0004") {
    if (off + 8 > buf.length) return null;
    isVideoMp4 = buf.readUInt32LE(off) !== 0; off += 4;
  }
  const mipCount = buf.readUInt32LE(off); off += 4;
  const mipHeaderSize = b.magic === "TEXB0001" ? 12 : 20;
  return {
    vMagic: v.magic,
    iMagic: i.magic,
    bMagic: b.magic,
    format,
    flags,
    texW,
    texH,
    imgW,
    imgH,
    imageCount,
    freeImageFormat,
    isVideoMp4,
    mipOffset: off,
    mipCount,
    mipHeaderSize
  };
}

function cropRgba(rgba, srcW, srcH, dstW, dstH) {
  if (dstW === srcW && dstH === srcH) return rgba;
  const out = Buffer.allocUnsafe(dstW * dstH * 4);
  const srcStride = srcW * 4;
  const dstStride = dstW * 4;
  for (let y = 0; y < dstH; y++) {
    const sOff = y * srcStride;
    rgba.copy(out, y * dstStride, sOff, sOff + dstStride);
  }
  return out;
}

function decodeMipPayload(hdr, mipInfo, rawPayload) {
  const payload =
    mipInfo.lz4 === 1 ? decompressLz4Block(rawPayload, mipInfo.decompressedBytes) : rawPayload;

  const ext = detectImageSignature(payload);
  if (ext) {
    return {
      ok: true,
      buffer: payload,
      ext,
      imgW: hdr.imgW,
      imgH: hdr.imgH,
      mipW: mipInfo.mipW,
      mipH: mipInfo.mipH,
      mipIndex: mipInfo.mipIndex,
      byteLength: payload.length
    };
  }

  if (!RAW_PIXEL_FORMATS.has(hdr.format)) {
    throw new Error(`Unsupported .tex pixel format: ${hdr.format}`);
  }
  let rgba;
  if (hdr.format === 0) {
    const needed = mipInfo.mipW * mipInfo.mipH * 4;
    if (payload.length < needed) throw new Error("RGBA8888 mipmap buffer too small");
    rgba = payload.subarray(0, needed);
  } else if (hdr.format === 4) {
    rgba = decodeDxt5ToRgba(payload, mipInfo.mipW, mipInfo.mipH);
  } else if (hdr.format === 6) {
    rgba = decodeDxt3ToRgba(payload, mipInfo.mipW, mipInfo.mipH);
  } else {
    rgba = decodeDxt1ToRgba(payload, mipInfo.mipW, mipInfo.mipH);
  }

  // Crop padded GPU dimensions (e.g. 3840x2176 -> 3840x2160) on mip 0
  let outW = mipInfo.mipW;
  let outH = mipInfo.mipH;
  if (
    mipInfo.mipIndex === 0 &&
    hdr.imgW > 0 &&
    hdr.imgH > 0 &&
    hdr.imgW <= mipInfo.mipW &&
    hdr.imgH <= mipInfo.mipH
  ) {
    outW = hdr.imgW;
    outH = hdr.imgH;
  }
  const cropped = cropRgba(rgba, mipInfo.mipW, mipInfo.mipH, outW, outH);
  const pngBuf = encodeRgbaToPng(cropped, outW, outH);
  return {
    ok: true,
    buffer: pngBuf,
    ext: ".png",
    imgW: hdr.imgW,
    imgH: hdr.imgH,
    mipW: outW,
    mipH: outH,
    mipIndex: mipInfo.mipIndex,
    byteLength: pngBuf.length
  };
}

function classifyMipCandidate(hdr, mipInfo, sigBuf, maxBytes) {
  const { mipW, mipH, lz4, decompressedBytes, byteLen } = mipInfo;
  if (byteLen < 16 || byteLen > maxBytes) return null;

  if (lz4 === 0 && sigBuf) {
    if (sigBuf.length >= 8 && sigBuf.toString("ascii", 4, 8) === "ftyp") return null;
    const ext = detectImageSignature(sigBuf);
    if (ext) {
      return { kind: "container", limit: MAX_SINGLE_MIP_BYTES, ext, ...mipInfo };
    }
  }
  if (lz4 === 1 && hdr.freeImageFormat !== 0xffffffff) {
    if (decompressedBytes > 16 && decompressedBytes <= MAX_RAW_MIP_BYTES) {
      return { kind: "container_lz4", limit: MAX_SINGLE_MIP_BYTES, ...mipInfo };
    }
  }
  if (RAW_PIXEL_FORMATS.has(hdr.format) && mipW > 0 && mipH > 0) {
    const rawNeeded = expectedRawBytes(hdr.format, mipW, mipH);
    if (rawNeeded <= 0 || rawNeeded > MAX_RAW_MIP_BYTES) return null;
    if (lz4 === 1) {
      if (decompressedBytes >= rawNeeded && decompressedBytes <= MAX_RAW_MIP_BYTES) {
        return { kind: "raw_lz4", limit: MAX_RAW_MIP_BYTES, ...mipInfo };
      }
    } else if (byteLen >= rawNeeded) {
      return { kind: "raw", limit: MAX_RAW_MIP_BYTES, ...mipInfo };
    }
  }
  return null;
}

function orderCandidates(candidates) {
  const fitting = candidates.filter((c) => {
    const size = c.lz4 === 1 ? c.decompressedBytes : c.byteLen;
    return size <= c.limit;
  });
  return fitting.length > 0 ? fitting : candidates.slice().reverse();
}

export function extractHdImageFromFileSlice(filePath, sliceStart = 0, sliceLen = 0, options = {}) {
  const maxBytes = options.maxBytes || MAX_READ_BYTES;
  const fd = fs.openSync(filePath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    const totalLen = sliceLen > 0 ? sliceLen : Math.max(0, fileSize - sliceStart);
    if (totalLen < 64 || sliceStart + totalLen > fileSize) {
      return { ok: false, reason: "invalid .tex slice bounds" };
    }
    const hdrReadLen = Math.min(160, totalLen);
    const hdrBuf = Buffer.alloc(hdrReadLen);
    fs.readSync(fd, hdrBuf, 0, hdrReadLen, sliceStart);
    const hdr = parseTexHeader(hdrBuf);
    if (!hdr) return { ok: false, reason: "unsupported .tex header" };
    if (hdr.isVideoMp4 || hdr.mipCount === 0) {
      return { ok: false, reason: "video/empty .tex texture" };
    }

    let cursor = hdr.mipOffset;
    const candidates = [];
    const maxMipsToScan = Math.min(hdr.mipCount, 6);
    for (let m = 0; m < maxMipsToScan; m++) {
      if (cursor + hdr.mipHeaderSize > totalLen) break;
      const mHdr = Buffer.alloc(hdr.mipHeaderSize);
      fs.readSync(fd, mHdr, 0, hdr.mipHeaderSize, sliceStart + cursor);
      const mipW = mHdr.readUInt32LE(0);
      const mipH = mHdr.readUInt32LE(4);
      const lz4 = hdr.bMagic === "TEXB0001" ? 0 : mHdr.readUInt32LE(8);
      const decompressedBytes = hdr.bMagic === "TEXB0001" ? 0 : mHdr.readUInt32LE(12);
      const byteLen = hdr.bMagic === "TEXB0001" ? mHdr.readUInt32LE(8) : mHdr.readUInt32LE(16);
      const dataRel = cursor + hdr.mipHeaderSize;
      if (dataRel + byteLen > totalLen) break;

      let sigBuf = null;
      if (lz4 === 0 && byteLen >= 16 && byteLen <= maxBytes) {
        sigBuf = Buffer.alloc(12);
        fs.readSync(fd, sigBuf, 0, 12, sliceStart + dataRel);
      }
      const cand = classifyMipCandidate(
        hdr,
        { mipIndex: m, mipW, mipH, lz4, decompressedBytes, byteLen, dataRel },
        sigBuf,
        maxBytes
      );
      if (cand) candidates.push(cand);
      cursor = dataRel + byteLen;
    }

    if (candidates.length === 0) {
      return { ok: false, reason: "no supported image or raw/DXT mipmap found" };
    }

    let lastErr = "no decodable mipmap found";
    for (const chosen of orderCandidates(candidates)) {
      try {
        const raw = Buffer.alloc(chosen.byteLen);
        fs.readSync(fd, raw, 0, chosen.byteLen, sliceStart + chosen.dataRel);
        return decodeMipPayload(hdr, chosen, raw);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
    return { ok: false, reason: lastErr };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    fs.closeSync(fd);
  }
}

export function extractHdImageFromTexBuffer(buf, maxBytes = MAX_READ_BYTES) {
  if (!Buffer.isBuffer(buf)) return { ok: false, reason: "not a buffer" };
  const hdr = parseTexHeader(buf);
  if (!hdr) return { ok: false, reason: "unsupported .tex header" };
  if (hdr.isVideoMp4 || hdr.mipCount === 0) return { ok: false, reason: "video/empty .tex texture" };

  let cursor = hdr.mipOffset;
  const candidates = [];
  for (let m = 0; m < Math.min(hdr.mipCount, 6); m++) {
    if (cursor + hdr.mipHeaderSize > buf.length) break;
    const mipW = buf.readUInt32LE(cursor);
    const mipH = buf.readUInt32LE(cursor + 4);
    const lz4 = hdr.bMagic === "TEXB0001" ? 0 : buf.readUInt32LE(cursor + 8);
    const decompressedBytes = hdr.bMagic === "TEXB0001" ? 0 : buf.readUInt32LE(cursor + 12);
    const byteLen = hdr.bMagic === "TEXB0001" ? buf.readUInt32LE(cursor + 8) : buf.readUInt32LE(cursor + 16);
    const dataStart = cursor + hdr.mipHeaderSize;
    if (dataStart + byteLen > buf.length) break;

    const sigBuf = lz4 === 0 && byteLen >= 16 ? buf.subarray(dataStart, dataStart + 12) : null;
    const cand = classifyMipCandidate(
      hdr,
      { mipIndex: m, mipW, mipH, lz4, decompressedBytes, byteLen, dataStart },
      sigBuf,
      maxBytes
    );
    if (cand) candidates.push(cand);
    cursor = dataStart + byteLen;
  }
  if (candidates.length === 0) {
    return { ok: false, reason: "no supported image or raw/DXT mipmap found" };
  }

  let lastErr = "no decodable mipmap found";
  for (const chosen of orderCandidates(candidates)) {
    try {
      const raw = Buffer.from(buf.subarray(chosen.dataStart, chosen.dataStart + chosen.byteLen));
      return decodeMipPayload(hdr, chosen, raw);
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  return { ok: false, reason: lastErr };
}

function resolveCacheDir(options = {}) {
  return path.resolve(options.cacheDir || process.env.WE_BRIDGE_CACHE_DIR || DEFAULT_CACHE_DIR);
}

function readCacheMeta(cacheDir, id, sourceMtimeMs) {
  const metaPath = path.join(cacheDir, `${id}.meta.json`);
  if (!fs.existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    if (meta.sourceMtimeMs !== sourceMtimeMs || !meta.imagePath || !fs.existsSync(meta.imagePath)) {
      return null;
    }
    return meta;
  } catch {
    return null;
  }
}

function writeCacheEntry(cacheDir, id, sourceMtimeMs, extracted, source, texEntry) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const imgPath = path.join(cacheDir, `${id}${extracted.ext}`);
  fs.writeFileSync(imgPath, extracted.buffer);
  const meta = {
    imagePath: imgPath,
    source,
    width: extracted.mipW || extracted.imgW,
    height: extracted.mipH || extracted.imgH,
    texEntry: texEntry || null,
    byteLength: extracted.byteLength,
    sourceMtimeMs
  };
  fs.writeFileSync(path.join(cacheDir, `${id}.meta.json`), JSON.stringify(meta), "utf8");
  return meta;
}

function findDiskTexFiles(dirPath, maxDepth = 3) {
  const out = [];
  function walk(cur, depth) {
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth) walk(full, depth + 1);
      } else if (e.isFile() && e.name.toLowerCase().endsWith(".tex")) {
        const rel = path.relative(dirPath, full).replace(/\\/g, "/");
        if (EXCLUDE_TEX_RE.test(rel)) continue;
        try {
          out.push({ rel, full, size: fs.statSync(full).size });
        } catch {
          // skip
        }
      }
    }
  }
  walk(dirPath, 0);
  out.sort((a, b) => b.size - a.size);
  return out;
}

function findBestWebImage(dirPath, previewPath) {
  const normPreview = previewPath ? path.resolve(previewPath).toLowerCase() : "";
  const candidates = [];
  function walk(cur, depth) {
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (depth < 2) walk(full, depth + 1);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (!RASTER_EXTS.has(ext)) continue;
        if (path.resolve(full).toLowerCase() === normPreview) continue;
        if (/icon|logo|favicon|thumb/i.test(e.name)) continue;
        try {
          candidates.push({ full, size: fs.statSync(full).size });
        } catch {
          // skip
        }
      }
    }
  }
  walk(dirPath, 0);
  candidates.sort((a, b) => b.size - a.size);
  if (candidates.length === 0) return null;
  const previewSize = previewPath && fs.existsSync(previewPath) ? fs.statSync(previewPath).size : 0;
  return candidates[0].size > previewSize ? candidates[0].full : null;
}

export function resolveHighResSourceImage(wallpaper, options = {}) {
  const fallback = {
    imagePath: wallpaper?.previewPath || null,
    source: "preview",
    width: null,
    height: null,
    texEntry: null
  };
  if (options.disableTexExtract || !wallpaper?.dir || !fs.existsSync(wallpaper.dir)) {
    return fallback;
  }

  const cacheDir = resolveCacheDir(options);
  const safeId = String(wallpaper.id || "wp").replace(/[^a-zA-Z0-9_-]/g, "_");

  // 1. Packed scene.pkg -> embedded or raw/DXT/LZ4 materials/*.tex
  const pkgPath = path.join(wallpaper.dir, "scene.pkg");
  if (fs.existsSync(pkgPath)) {
    let mtimeMs = 0;
    try {
      mtimeMs = Math.round(fs.statSync(pkgPath).mtimeMs);
      const cached = readCacheMeta(cacheDir, safeId, mtimeMs);
      if (cached) return cached;

      const idx = readPkgIndex(pkgPath);
      const texCandidates = idx.entries
        .filter((e) => e.name.toLowerCase().endsWith(".tex") && !EXCLUDE_TEX_RE.test(e.name))
        .sort((a, b) => b.length - a.length)
        .slice(0, 5);

      let best = null;
      for (const entry of texCandidates) {
        const res = extractHdImageFromFileSlice(pkgPath, idx.dataStart + entry.offset, entry.length);
        if (!res.ok) continue;
        const w = res.mipW || res.imgW;
        const h = res.mipH || res.imgH;
        if (w < 800 && h < 600) continue;
        if (!best || w * h > (best.res.mipW || best.res.imgW) * (best.res.mipH || best.res.imgH)) {
          best = { entry, res };
        }
      }
      if (best) {
        return writeCacheEntry(cacheDir, safeId, mtimeMs, best.res, "scene_pkg_tex", best.entry.name);
      }
    } catch {
      // fall through cleanly
    }
  }

  // 2. Unpacked scene materials/*.tex on disk
  if (wallpaper.type === "scene") {
    const texFiles = findDiskTexFiles(wallpaper.dir).slice(0, 4);
    for (const tf of texFiles) {
      try {
        const mtimeMs = Math.round(fs.statSync(tf.full).mtimeMs);
        const cached = readCacheMeta(cacheDir, safeId, mtimeMs);
        if (cached) return cached;
        const res = extractHdImageFromFileSlice(tf.full, 0, tf.size);
        if (res.ok && ((res.mipW || res.imgW) >= 800 || (res.mipH || res.imgH) >= 600)) {
          return writeCacheEntry(cacheDir, safeId, mtimeMs, res, "disk_tex", tf.rel);
        }
      } catch {
        // skip
      }
    }
  }

  // 3. Web wallpaper local high-res image asset
  if (wallpaper.type === "web") {
    const webImg = findBestWebImage(wallpaper.dir, wallpaper.previewPath);
    if (webImg) {
      return {
        imagePath: webImg,
        source: "web_asset",
        width: null,
        height: null,
        texEntry: path.relative(wallpaper.dir, webImg).replace(/\\/g, "/")
      };
    }
  }

  return fallback;
}
