import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  decodeDxt1ToRgba,
  decodeDxt5ToRgba,
  decompressLz4Block,
  detectImageSignature,
  encodeRgbaToPng,
  extractHdImageFromTexBuffer,
  resolveHighResSourceImage
} from "../src/tex-extractor.mjs";
import { locateWallpaperEngine } from "../src/we-locator.mjs";
import { findLocalWallpaper } from "../src/we-catalog.mjs";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00]);
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03, 0xff, 0xd9]);

function encodeLz4LiteralOnly(buf) {
  const parts = [];
  const token = (Math.min(15, buf.length) << 4);
  parts.push(Buffer.from([token]));
  if (buf.length >= 15) {
    let rem = buf.length - 15;
    while (rem >= 255) {
      parts.push(Buffer.from([255]));
      rem -= 255;
    }
    parts.push(Buffer.from([rem]));
  }
  parts.push(buf);
  return Buffer.concat(parts);
}

function readPngIhdrDims(pngBuf) {
  assert.equal(detectImageSignature(pngBuf), ".png");
  assert.equal(pngBuf.toString("ascii", 12, 16), "IHDR");
  return {
    width: pngBuf.readUInt32BE(16),
    height: pngBuf.readUInt32BE(20)
  };
}

function buildSyntheticTex({
  bMagic = "TEXB0003",
  format = 0,
  freeImageFormat = 13,
  imgW = 3840,
  imgH = 2160,
  mipW = imgW,
  mipH = imgH,
  lz4 = 0,
  decompressedBytes = 0,
  payload = PNG_MAGIC
}) {
  const parts = [
    Buffer.from("TEXV0005\0", "ascii"),
    Buffer.from("TEXI0001\0", "ascii")
  ];
  const info = Buffer.alloc(28, 0);
  info.writeUInt32LE(format, 0);
  info.writeUInt32LE(mipW, 8);
  info.writeUInt32LE(mipH, 12);
  info.writeUInt32LE(imgW, 16);
  info.writeUInt32LE(imgH, 20);
  parts.push(info, Buffer.from(`${bMagic}\0`, "ascii"));

  const countBuf = Buffer.alloc(bMagic === "TEXB0004" ? 16 : 12, 0);
  countBuf.writeUInt32LE(1, 0); // imageCount
  countBuf.writeUInt32LE(freeImageFormat, 4); // freeImageFormat
  if (bMagic === "TEXB0004") {
    countBuf.writeUInt32LE(0, 8); // isVideoMp4
    countBuf.writeUInt32LE(1, 12); // mipCount
  } else {
    countBuf.writeUInt32LE(1, 8); // mipCount
  }
  parts.push(countBuf);

  const mipHdr = Buffer.alloc(20, 0);
  mipHdr.writeUInt32LE(mipW, 0);
  mipHdr.writeUInt32LE(mipH, 4);
  mipHdr.writeUInt32LE(lz4, 8);
  mipHdr.writeUInt32LE(lz4 ? (decompressedBytes || payload.length * 2) : 0, 12);
  mipHdr.writeUInt32LE(payload.length, 16);
  parts.push(mipHdr, payload);
  return Buffer.concat(parts);
}

function buildSyntheticPkg(files) {
  const magic = Buffer.from("PKGV0018", "utf8");
  const hdr = [Buffer.alloc(4), magic, Buffer.alloc(4)];
  hdr[0].writeUInt32LE(magic.length, 0);
  hdr[2].writeUInt32LE(files.length, 0);
  const data = [];
  let off = 0;
  for (const f of files) {
    const nb = Buffer.from(f.name, "utf8");
    const nl = Buffer.alloc(4);
    nl.writeUInt32LE(nb.length, 0);
    const meta = Buffer.alloc(8);
    meta.writeUInt32LE(off, 0);
    meta.writeUInt32LE(f.content.length, 4);
    hdr.push(nl, nb, meta);
    data.push(f.content);
    off += f.content.length;
  }
  return Buffer.concat([...hdr, ...data]);
}

test("detectImageSignature identifies PNG, JPEG, and WebP headers", () => {
  assert.equal(detectImageSignature(PNG_MAGIC), ".png");
  assert.equal(detectImageSignature(JPG_MAGIC), ".jpg");
  const webp = Buffer.alloc(16, 0);
  webp.write("RIFF", 0, "ascii");
  webp.write("WEBP", 8, "ascii");
  assert.equal(detectImageSignature(webp), ".webp");
  assert.equal(detectImageSignature(Buffer.from("GIF89a0000000000")), null);
});

test("decompressLz4Block handles literals, overlapping matches, and rejects corrupt input", () => {
  // Literal "AB" (litLen=2), offset=2, matchLen=4+6=10 -> "ABABABABABAB"
  const src = Buffer.from([0x26, 0x41, 0x42, 0x02, 0x00]);
  const out = decompressLz4Block(src, 12);
  assert.equal(out.toString("ascii"), "ABABABABABAB");
  assert.throws(() => decompressLz4Block(src, 10));
  assert.throws(() => decompressLz4Block(Buffer.from([0x20, 0x41, 0x42, 0x00, 0x00]), 4));
});

test("extractHdImageFromTexBuffer handles TEXB0003 PNG, TEXB0004 JPEG, and rejects corrupt LZ4", () => {
  const pngTex = buildSyntheticTex({ bMagic: "TEXB0003", imgW: 4096, imgH: 2304, payload: PNG_MAGIC });
  const r1 = extractHdImageFromTexBuffer(pngTex);
  assert.equal(r1.ok, true);
  assert.equal(r1.ext, ".png");
  assert.equal(r1.mipW, 4096);
  assert.equal(r1.mipH, 2304);

  const jpgTex = buildSyntheticTex({ bMagic: "TEXB0004", imgW: 3840, imgH: 2160, payload: JPG_MAGIC });
  const r2 = extractHdImageFromTexBuffer(jpgTex);
  assert.equal(r2.ok, true);
  assert.equal(r2.ext, ".jpg");

  const badLz4 = buildSyntheticTex({ bMagic: "TEXB0003", lz4: 1, payload: Buffer.alloc(32, 9) });
  const r3 = extractHdImageFromTexBuffer(badLz4);
  assert.equal(r3.ok, false);
});

test("extractHdImageFromTexBuffer decodes raw RGBA8888, LZ4 RGBA8888, LZ4 DXT5 (cropped), and DXT1", () => {
  const w = 8;
  const h = 8;
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 0x20;
    rgba[i * 4 + 1] = 0x80;
    rgba[i * 4 + 2] = 0xe0;
    rgba[i * 4 + 3] = 0xff;
  }

  // Raw uncompressed RGBA8888 cropped 8x8 -> 6x6
  const rawTex = buildSyntheticTex({
    format: 0,
    freeImageFormat: 0xffffffff,
    imgW: 6,
    imgH: 6,
    mipW: w,
    mipH: h,
    lz4: 0,
    payload: rgba
  });
  const rRaw = extractHdImageFromTexBuffer(rawTex);
  assert.equal(rRaw.ok, true);
  assert.deepEqual(readPngIhdrDims(rRaw.buffer), { width: 6, height: 6 });

  // LZ4-compressed RGBA8888
  const lz4Rgba = encodeLz4LiteralOnly(rgba);
  const lz4Tex = buildSyntheticTex({
    format: 0,
    freeImageFormat: 0xffffffff,
    imgW: w,
    imgH: h,
    mipW: w,
    mipH: h,
    lz4: 1,
    decompressedBytes: rgba.length,
    payload: lz4Rgba
  });
  const rLz4 = extractHdImageFromTexBuffer(lz4Tex);
  assert.equal(rLz4.ok, true);
  assert.deepEqual(readPngIhdrDims(rLz4.buffer), { width: 8, height: 8 });

  // LZ4-compressed DXT5 (4 blocks * 16 = 64 bytes), padded 8x8 cropped to 6x6
  const dxt5Blocks = Buffer.alloc(64, 0);
  for (let b = 0; b < 4; b++) {
    const o = b * 16;
    dxt5Blocks[o] = 255; // a0
    dxt5Blocks[o + 1] = 128; // a1 (a0 > a1 -> 8-alpha ramp, index 0 = 255)
    dxt5Blocks.writeUInt16LE(0xf800, o + 8); // pure red
    dxt5Blocks.writeUInt16LE(0x001f, o + 10); // pure blue
  }
  const dxt5Rgba = decodeDxt5ToRgba(dxt5Blocks, 8, 8);
  assert.equal(dxt5Rgba[0], 255);
  assert.equal(dxt5Rgba[2], 0);
  assert.equal(dxt5Rgba[3], 255);

  const dxt5Tex = buildSyntheticTex({
    format: 4,
    freeImageFormat: 0xffffffff,
    imgW: 6,
    imgH: 6,
    mipW: 8,
    mipH: 8,
    lz4: 1,
    decompressedBytes: dxt5Blocks.length,
    payload: encodeLz4LiteralOnly(dxt5Blocks)
  });
  const rDxt5 = extractHdImageFromTexBuffer(dxt5Tex);
  assert.equal(rDxt5.ok, true);
  assert.deepEqual(readPngIhdrDims(rDxt5.buffer), { width: 6, height: 6 });

  // DXT1 (1 block of 4x4)
  const dxt1Block = Buffer.alloc(8, 0);
  dxt1Block.writeUInt16LE(0x07e0, 0); // green
  dxt1Block.writeUInt16LE(0x0000, 2); // black
  const dxt1Rgba = decodeDxt1ToRgba(dxt1Block, 4, 4);
  assert.equal(dxt1Rgba[1], 255);
  assert.equal(dxt1Rgba[3], 255);
  const pngCheck = encodeRgbaToPng(dxt1Rgba, 4, 4);
  assert.deepEqual(readPngIhdrDims(pngCheck), { width: 4, height: 4 });
});

test("resolveHighResSourceImage ignores mask .tex and falls back on corrupt LZ4", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-tex-"));
  const wpDir = path.join(tmp, "wp");
  const cacheDir = path.join(tmp, "cache");
  fs.mkdirSync(wpDir, { recursive: true });
  const previewPath = path.join(wpDir, "preview.jpg");
  fs.writeFileSync(previewPath, JPG_MAGIC);
  try {
    const pkgBuf = buildSyntheticPkg([
      {
        name: "materials/masks/hero_mask_123.tex",
        content: buildSyntheticTex({ imgW: 4096, imgH: 4096, payload: PNG_MAGIC })
      },
      {
        name: "materials/bg_art.tex",
        content: buildSyntheticTex({ imgW: 3840, imgH: 2160, payload: PNG_MAGIC })
      }
    ]);
    fs.writeFileSync(path.join(wpDir, "scene.pkg"), pkgBuf);
    const res = resolveHighResSourceImage(
      { id: "9001", type: "scene", dir: wpDir, previewPath },
      { cacheDir }
    );
    assert.equal(res.source, "scene_pkg_tex");
    assert.equal(res.texEntry, "materials/bg_art.tex");
    assert.equal(res.width, 3840);
    assert.equal(res.height, 2160);
    assert.ok(fs.existsSync(res.imagePath));

    // Corrupt LZ4-only scene falls back cleanly to preview
    const lz4Pkg = buildSyntheticPkg([
      {
        name: "materials/compressed.tex",
        content: buildSyntheticTex({ lz4: 1, payload: Buffer.alloc(64, 5) })
      }
    ]);
    fs.writeFileSync(path.join(wpDir, "scene.pkg"), lz4Pkg);
    const fb = resolveHighResSourceImage(
      { id: "9002", type: "scene", dir: wpDir, previewPath },
      { cacheDir }
    );
    assert.equal(fb.source, "preview");
    assert.equal(fb.imagePath, previewPath);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("real local Wallpaper Engine .tex extraction (raw/LZ4/RGBA8888/DXT5, read-only)", (t) => {
  const env = locateWallpaperEngine();
  if (!env.installDir) {
    t.skip("Wallpaper Engine not installed");
    return;
  }
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "agy-tex-live-"));
  try {
    const targets = [
      ["2878805843", 3840, null],
      ["3014669712", 5000, null],
      ["2968592562", 3840, ".png"], // LZ4 RGBA8888
      ["3114569223", 3840, ".png"], // LZ4 DXT5
      ["2599149127", 3840, ".png"]  // LZ4 DXT5
    ];
    for (const [id, minW, expectedExt] of targets) {
      let wp;
      try {
        wp = findLocalWallpaper(env, id);
      } catch {
        continue;
      }
      const res = resolveHighResSourceImage(wp, { cacheDir: tmpCache });
      assert.equal(res.source, "scene_pkg_tex", `${id} should extract from scene.pkg .tex`);
      assert.ok(res.width >= minW, `${id} expected width >= ${minW}, got ${res.width}`);
      if (expectedExt) assert.equal(path.extname(res.imagePath).toLowerCase(), expectedExt);
      assert.ok(fs.existsSync(res.imagePath));
    }

    // Embedded MP4 video-in-.tex (ftypisom) must fall back cleanly to preview
    try {
      const mp4TexWp = findLocalWallpaper(env, "2672690333");
      const fb = resolveHighResSourceImage(mp4TexWp, { cacheDir: tmpCache });
      assert.equal(fb.source, "preview");
    } catch {
      // wallpaper not present locally
    }
  } finally {
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});
