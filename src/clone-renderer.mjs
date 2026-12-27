import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SVG_MAX_BYTES,
  generateProceduralCompanionSvg,
  resolveSurfaceMotion,
  validateAndSanitizeSvg
} from "./companion-generator.mjs";
import { hexToRgb, hslToHex, rgbToHsl } from "./style-extractor.mjs";
import { resolveHighResSourceImage } from "./tex-extractor.mjs";

export const RASTER_MAX_BYTES = 4194304;
export { SVG_MAX_BYTES };

const SUPPORTED_STATIC_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ENCODE_PROFILES = [
  { maxWidth: 1920, quality: 88 },
  { maxWidth: 1920, quality: 80 },
  { maxWidth: 1600, quality: 78 },
  { maxWidth: 1440, quality: 72 },
  { maxWidth: 1280, quality: 66 },
  { maxWidth: 960, quality: 58 },
  { maxWidth: 720, quality: 52 }
];
const ULTRA_HD_PROFILES = [
  { maxWidth: 3840, quality: 92 },
  { maxWidth: 3840, quality: 86 },
  { maxWidth: 2560, quality: 90 },
  { maxWidth: 2560, quality: 82 },
  { maxWidth: 1920, quality: 88 }
];

function clamp(num, min, max, fallback) {
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function computeImagePlacement({
  canvasWidth,
  canvasHeight,
  imageWidth,
  imageHeight,
  fitMode = "contain",
  scaleEnabled = false,
  zoom = 1,
  focusX = 50,
  focusY = 50
}) {
  const cw = Math.max(1, Number(canvasWidth) || 1600);
  const ch = Math.max(1, Number(canvasHeight) || 900);
  const iw = Math.max(1, Number(imageWidth) || cw);
  const ih = Math.max(1, Number(imageHeight) || ch);
  const normalizedFit = fitMode === "cover" ? "cover" : "contain";
  const baseScale =
    normalizedFit === "cover"
      ? Math.max(cw / iw, ch / ih)
      : Math.min(cw / iw, ch / ih);
  const effectiveZoom = scaleEnabled ? clamp(Number(zoom), 0.5, 3.0, 1.0) : 1.0;
  const fx = clamp(Number(focusX), 0, 100, 50);
  const fy = clamp(Number(focusY), 0, 100, 50);
  const width = Math.round(iw * baseScale * effectiveZoom);
  const height = Math.round(ih * baseScale * effectiveZoom);
  const x = Math.round((cw - width) * (fx / 100));
  const y = Math.round((ch - height) * (fy / 100));
  return {
    x,
    y,
    width,
    height,
    fitMode: normalizedFit,
    scaleEnabled: Boolean(scaleEnabled),
    effectiveZoom: Number(effectiveZoom.toFixed(2)),
    focusX: fx,
    focusY: fy
  };
}

export function isAnimatedWebp(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    if (bytesRead < 16) return false;
    const slice = buf.subarray(0, bytesRead);
    if (slice.toString("ascii", 0, 4) !== "RIFF" || slice.toString("ascii", 8, 12) !== "WEBP") {
      return false;
    }
    if (slice.toString("ascii", 12, 16) === "VP8X" && bytesRead >= 21) {
      if ((slice[20] & 0x02) !== 0) return true;
    }
    return slice.includes(Buffer.from("ANIM", "ascii"));
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function defaultWindowsJpegEncode(imagePath, maxWidth, quality) {
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Drawing",
    "$src = [System.Drawing.Image]::FromFile($env:WE_IMAGE_PATH)",
    "$srcW = $src.Width; $srcH = $src.Height",
    "$maxW = [int]$env:WE_MAX_WIDTH",
    "$qual = [long]$env:WE_JPEG_QUALITY",
    "if ($src.Width -gt $maxW) {",
    "  $w = $maxW",
    "  $h = [math]::Max(1, [int][math]::Round($src.Height * ($maxW / [double]$src.Width)))",
    "} else {",
    "  $w = $src.Width",
    "  $h = $src.Height",
    "}",
    "$bmp = New-Object System.Drawing.Bitmap($w, $h)",
    "$g = [System.Drawing.Graphics]::FromImage($bmp)",
    "$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic",
    "$g.DrawImage($src, 0, 0, $w, $h)",
    "$g.Dispose(); $src.Dispose()",
    "$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1",
    "$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)",
    "$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, $qual)",
    "$ms = New-Object System.IO.MemoryStream",
    "$bmp.Save($ms, $enc, $ep)",
    "$bmp.Dispose()",
    '$b64 = [Convert]::ToBase64String($ms.ToArray())',
    "$ms.Dispose()",
    'Write-Output ("$srcW|$srcH|$w|$h|$b64")'
  ].join("; ");

  const raw = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", psScript],
    {
      env: {
        ...process.env,
        WE_IMAGE_PATH: path.resolve(imagePath),
        WE_MAX_WIDTH: String(maxWidth),
        WE_JPEG_QUALITY: String(quality)
      },
      encoding: "utf8",
      timeout: 15000,
      maxBuffer: 24 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    }
  ).trim();

  const parts = raw.split("|");
  if (parts.length >= 5) {
    const srcWidth = Number(parts[0]) || 1024;
    const srcHeight = Number(parts[1]) || 1024;
    const outWidth = Number(parts[2]) || srcWidth;
    const outHeight = Number(parts[3]) || srcHeight;
    const b64 = parts.slice(4).join("|");
    return {
      buffer: Buffer.from(b64, "base64"),
      srcWidth,
      srcHeight,
      outWidth,
      outHeight
    };
  }
  return Buffer.from(raw, "base64");
}

export function parseSipsDimensions(output) {
  const text = String(output || "");
  const mw = text.match(/pixelWidth:\s*(\d+)/i);
  const mh = text.match(/pixelHeight:\s*(\d+)/i);
  if (!mw || !mh) return null;
  const srcWidth = Number(mw[1]);
  const srcHeight = Number(mh[1]);
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return null;
  }
  return { srcWidth, srcHeight };
}

export function createMacJpegEncoder(execFn) {
  const runSips =
    typeof execFn === "function"
      ? execFn
      : (args) =>
          execFileSync("sips", args, {
            encoding: "utf8",
            timeout: 15000,
            stdio: ["ignore", "pipe", "ignore"]
          });
  return (imagePath, maxWidth, quality) => {
    const resolved = path.resolve(imagePath);
    const dimOut = runSips(["-g", "pixelWidth", "-g", "pixelHeight", resolved]);
    const dims = parseSipsDimensions(dimOut) || { srcWidth: 1024, srcHeight: 1024 };
    const needsResize = dims.srcWidth > maxWidth;
    const outWidth = needsResize ? maxWidth : dims.srcWidth;
    const outHeight = needsResize
      ? Math.max(1, Math.round(dims.srcHeight * (maxWidth / dims.srcWidth)))
      : dims.srcHeight;
    const tmpJpg = path.join(
      os.tmpdir(),
      `agy-we-jpg-${process.pid}-${crypto.randomBytes(6).toString("hex")}.jpg`
    );
    const args = ["-s", "format", "jpeg", "-s", "formatOptions", String(quality)];
    if (needsResize) args.push("--resampleWidth", String(maxWidth));
    args.push(resolved, "--out", tmpJpg);
    try {
      runSips(args);
      const buffer = fs.readFileSync(tmpJpg);
      return {
        buffer,
        srcWidth: dims.srcWidth,
        srcHeight: dims.srcHeight,
        outWidth,
        outHeight
      };
    } finally {
      fs.rmSync(tmpJpg, { force: true });
    }
  };
}

const defaultMacJpegEncode = createMacJpegEncoder();

export function reencodeImageToJpeg(imagePath, options = {}) {
  if (!imagePath || !fs.existsSync(imagePath)) {
    return { ok: false, reason: "source image not found" };
  }
  const platform = options.platform || process.platform;
  const targetMaxBytes = Number.isFinite(options.targetMaxBytes) ? options.targetMaxBytes : 365000;
  const profiles = Array.isArray(options.profiles) && options.profiles.length ? options.profiles : ENCODE_PROFILES;
  const encoder =
    typeof options.encoder === "function"
      ? options.encoder
      : platform === "win32"
        ? defaultWindowsJpegEncode
        : platform === "darwin"
          ? defaultMacJpegEncode
          : null;
  if (!encoder) {
    return { ok: false, reason: "JPEG re-encoder unavailable on this platform" };
  }

  let lastReason = "encoded image exceeded target size";
  for (const prof of profiles) {
    try {
      const encoded = encoder(imagePath, prof.maxWidth, prof.quality);
      const buffer = Buffer.isBuffer(encoded) ? encoded : encoded?.buffer;
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        lastReason = "encoder returned empty buffer";
        continue;
      }
      const srcWidth = Number(encoded?.srcWidth || encoded?.width) || 1024;
      const srcHeight = Number(encoded?.srcHeight || encoded?.height) || 1024;
      const outWidth = Number(encoded?.outWidth || encoded?.width) || srcWidth;
      const outHeight = Number(encoded?.outHeight || encoded?.height) || srcHeight;
      if (buffer.length <= targetMaxBytes) {
        return {
          ok: true,
          buffer,
          base64: buffer.toString("base64"),
          rawBytes: buffer.length,
          srcWidth,
          srcHeight,
          outWidth,
          outHeight,
          mime: "image/jpeg",
          ext: ".jpg",
          profile: prof
        };
      }
      lastReason = `encoded JPEG ${buffer.length} B > ${targetMaxBytes} B`;
    } catch (err) {
      lastReason = err instanceof Error ? err.message : String(err);
      return { ok: false, reason: lastReason };
    }
  }
  return { ok: false, reason: lastReason };
}

export function buildCloneCompositeSvg(
  imageInput,
  styleProfile,
  _motionProfile = {},
  visualOptions = {},
  surface = "home"
) {
  const isChat = surface === "chat";
  const viewW = isChat ? 1440 : 1600;
  const viewH = isChat ? 1080 : 900; // Balanced 4:3 chat canvas keeps framing consistent across pane sizes.
  const base64Jpeg = typeof imageInput === "string" ? imageInput : imageInput?.base64 || "";
  const imgW =
    (typeof imageInput === "object" && (imageInput?.srcWidth || imageInput?.outWidth)) || 1024;
  const imgH =
    (typeof imageInput === "object" && (imageInput?.srcHeight || imageInput?.outHeight)) || 1024;

  const motion = resolveSurfaceMotion(visualOptions, surface);
  const placement = computeImagePlacement({
    canvasWidth: viewW,
    canvasHeight: viewH,
    imageWidth: imgW,
    imageHeight: imgH,
    fitMode: visualOptions.fitMode || "contain",
    scaleEnabled: Boolean(visualOptions.scaleEnabled),
    zoom: visualOptions.zoom ?? 1.0,
    focusX: visualOptions.focusX ?? 50,
    focusY: visualOptions.focusY ?? 50
  });

  const seeds = styleProfile.themeSeeds || {};
  const bg = seeds.background || "#0d121e";
  const palette = Array.isArray(styleProfile.palette) && styleProfile.palette.length ? styleProfile.palette : [bg];
  const accents = Array.isArray(styleProfile.accents) && styleProfile.accents.length
    ? styleProfile.accents
    : [seeds.primary || "#5ea1ff"];
  const c1 = accents[0] || "#5ea1ff";
  const c2 = accents[1] || (() => {
    const rgb = hexToRgb(c1) || { r: 94, g: 161, b: 255 };
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    return hslToHex((hsl.h + 38) % 360, Math.min(0.85, hsl.s), 0.68);
  })();
  const c3 = accents[2] || c2;
  const deepMid = palette[1] || bg;

  const t = motion.intensity || 0.75;
  const style = isChat ? motion.effectStyle : "aurora_motes";
  const showCameraScale = motion.enabled && placement.scaleEnabled;
  const swayPx = Math.round(12 + 18 * t);
  const scaleMax = (1.02 + 0.04 * t).toFixed(3);
  const breatheDur = Math.max(5.5, 13 - 6 * t).toFixed(2);
  const shimmerDur = Math.max(2.6, 8.2 - 4.4 * t).toFixed(2);
  const streakDur = Math.max(2.2, 6.0 - 3.2 * t).toFixed(2);
  const moteOp = (0.42 + 0.42 * t).toFixed(2);

  const moteBase = style === "particles" ? 42 : style === "streams" ? 12 : style === "minimal" ? 10 : isChat ? 30 : 22;
  const motes = [];
  for (let i = 0; i < moteBase; i++) {
    const cx = 40 + ((i * 197) % (viewW - 80));
    const cy = 40 + ((i * 131) % (isChat ? viewH - 100 : 490));
    const r = (style === "particles" ? 2.2 : 1.7) + (i % 4) * 0.95;
    const col = i % 3 === 0 ? c3 : i % 3 === 1 ? c1 : i % 5 === 0 ? c2 : "#f8fafc";
    const dur = (3.8 + (i % 5) * 1.05).toFixed(2);
    const delay = ((i * 0.59) % 4.5).toFixed(2);
    const animStyle = motion.enabled
      ? ` style="animation-duration:${dur}s;animation-delay:-${delay}s"`
      : "";
    motes.push(
      `<circle class="clone-mote" cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${col}" fill-opacity="${moteOp}"${animStyle}/>`
    );
  }

  const streakBase = style === "streams" ? 8 : style === "particles" ? 2 : style === "minimal" ? 0 : isChat ? 5 : 3;
  const streaks = [];
  for (let i = 0; i < streakBase; i++) {
    const y = Math.round(isChat ? 110 + i * (880 / Math.max(1, streakBase)) : 70 + i * 165);
    const x1 = -160 - (i * 53) % 180;
    const len = 190 + (i % 3) * 80;
    const dur = (Number(streakDur) * (0.85 + (i % 3) * 0.25)).toFixed(2);
    const delay = ((i * 0.9) % 4).toFixed(2);
    const col = i % 2 === 0 ? c3 : c1;
    const animStyle = motion.enabled
      ? ` style="animation-duration:${dur}s;animation-delay:-${delay}s"`
      : "";
    streaks.push(
      `<line class="clone-streak" x1="${x1}" y1="${y}" x2="${x1 + len}" y2="${y - 42}" stroke="${col}" stroke-opacity="${(0.5 + 0.26 * t).toFixed(2)}" stroke-width="2.6" stroke-linecap="round"${animStyle}/>`
    );
  }

  const coverPlace = computeImagePlacement({
    canvasWidth: viewW,
    canvasHeight: viewH,
    imageWidth: imgW,
    imageHeight: imgH,
    fitMode: "cover",
    scaleEnabled: true,
    zoom: 1.14,
    focusX: visualOptions.focusX ?? 50,
    focusY: visualOptions.focusY ?? 50
  });
  const needsHorizontalMask = placement.width < viewW;
  const needsVerticalMask = placement.height < viewH;
  const useSoftMask = needsHorizontalMask || needsVerticalMask;

  const maskDefs = useSoftMask
    ? `  <linearGradient id="maskX" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${needsHorizontalMask ? "#000" : "#fff"}"/>
    <stop offset="20%" stop-color="#fff"/>
    <stop offset="80%" stop-color="#fff"/>
    <stop offset="100%" stop-color="${needsHorizontalMask ? "#000" : "#fff"}"/>
  </linearGradient>
  <linearGradient id="maskY" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="${needsVerticalMask ? "#000" : "#fff"}"/>
    <stop offset="18%" stop-color="#fff"/>
    <stop offset="82%" stop-color="#fff"/>
    <stop offset="100%" stop-color="${needsVerticalMask ? "#000" : "#fff"}"/>
  </linearGradient>
  <mask id="softImgMask" maskContentUnits="userSpaceOnUse">
    <rect x="${placement.x}" y="${placement.y}" width="${placement.width}" height="${placement.height}" fill="url(#maskX)"/>
    ${needsVerticalMask ? `<rect x="${placement.x}" y="${placement.y}" width="${placement.width}" height="${placement.height}" fill="url(#maskY)" style="mix-blend-mode:multiply"/>` : ""}
  </mask>`
    : "";

  const styleBlock = motion.enabled
    ? `<style>
${showCameraScale ? `  @keyframes camDrift {
    0%, 100% { transform: translate(0px, 0px) scale(1); }
    50% { transform: translate(${swayPx}px, -${Math.round(swayPx * 0.4)}px) scale(${scaleMax}); }
  }
  .base-img { transform-box: fill-box; transform-origin: center; animation: camDrift ${breatheDur}s ease-in-out infinite; }` : ""}
  @keyframes rimPulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 1; }
  }
  @keyframes sheenFlow {
    0% { stroke-dashoffset: 0; }
    100% { stroke-dashoffset: -740; }
  }
  @keyframes moteLift {
    0% { transform: translate(0px, 24px) scale(0.75); opacity: 0.12; }
    35% { opacity: 0.96; }
    100% { transform: translate(${Math.round(28 + 38 * t)}px, -${Math.round(105 + 120 * t)}px) scale(1.28); opacity: 0; }
  }
  @keyframes streakFly {
    0% { transform: translate(0px, 0px); opacity: 0; }
    12% { opacity: 0.92; }
    82% { opacity: 0.72; }
    100% { transform: translate(${viewW + 460}px, -280px); opacity: 0; }
  }
  .rim { animation: rimPulse ${shimmerDur}s ease-in-out infinite; }
  .rim-alt { animation: rimPulse ${(Number(shimmerDur) * 1.18).toFixed(2)}s ease-in-out infinite reverse; }
  .sheen { stroke-dasharray: 220 520; animation: sheenFlow ${shimmerDur}s linear infinite; }
  .clone-mote { transform-box: fill-box; transform-origin: center; animation: moteLift 5.5s ease-out infinite; }
  .clone-streak { animation: streakFly ${streakDur}s linear infinite; }
  @media (prefers-reduced-motion: reduce) {
    * { animation: none !important; transition: none !important; }
  }
</style>`
    : "";

  const showFlows = style !== "minimal";
  const flowPaths = isChat
    ? `<path class="sheen" d="M-120 180 Q360 60 780 190 T1560 120" fill="none" stroke="url(#sheenGrad)" stroke-width="3.2" stroke-linecap="round"/>
<path class="sheen" d="M-120 490 Q340 360 780 510 T1560 420" fill="none" stroke="${c3}" stroke-opacity="${(0.36 + 0.2 * t).toFixed(2)}" stroke-width="2.6" stroke-linecap="round"/>
<path class="sheen" d="M-120 830 Q380 710 820 850 T1560 760" fill="none" stroke="${c2}" stroke-opacity="${(0.34 + 0.2 * t).toFixed(2)}" stroke-width="2.6" stroke-linecap="round"/>`
    : `<path class="sheen" d="M-120 180 Q400 70 900 190 T1720 130" fill="none" stroke="url(#sheenGrad)" stroke-width="3.2" stroke-linecap="round"/>
<path class="sheen" d="M-120 330 Q460 210 960 350 T1720 260" fill="none" stroke="${c3}" stroke-opacity="${(0.32 + 0.18 * t).toFixed(2)}" stroke-width="2.2" stroke-linecap="round"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid slice">
<defs>
  <symbol id="srcSym" viewBox="0 0 ${imgW} ${imgH}" preserveAspectRatio="none">
    <image href="data:image/jpeg;base64,${base64Jpeg}" width="${imgW}" height="${imgH}" preserveAspectRatio="none"/>
  </symbol>
  <filter id="ambientBlur" x="-10%" y="-10%" width="120%" height="120%">
    <feGaussianBlur stdDeviation="38" edgeMode="duplicate"/>
  </filter>
  <linearGradient id="backdrop" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="${bg}"/>
    <stop offset="50%" stop-color="${deepMid}"/>
    <stop offset="100%" stop-color="${bg}"/>
  </linearGradient>
${maskDefs}
  <radialGradient id="rimA" cx="20%" cy="22%" r="50%">
    <stop offset="0%" stop-color="${c1}" stop-opacity="${(0.24 + 0.14 * t).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c1}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="rimB" cx="82%" cy="26%" r="50%">
    <stop offset="0%" stop-color="${c3}" stop-opacity="${(0.24 + 0.14 * t).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c3}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="homeBridge" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="${bg}" stop-opacity="0"/>
    <stop offset="42%" stop-color="${bg}" stop-opacity="0"/>
    <stop offset="72%" stop-color="${bg}" stop-opacity="0.38"/>
    <stop offset="100%" stop-color="${bg}" stop-opacity="0.78"/>
  </linearGradient>
  <linearGradient id="sheenGrad" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${c3}" stop-opacity="0"/>
    <stop offset="40%" stop-color="${c1}" stop-opacity="${(0.32 + 0.18 * t).toFixed(2)}"/>
    <stop offset="68%" stop-color="${c3}" stop-opacity="${(0.34 + 0.18 * t).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c2}" stop-opacity="0"/>
  </linearGradient>
</defs>
${styleBlock}
<rect width="${viewW}" height="${viewH}" fill="url(#backdrop)"/>
<g filter="url(#ambientBlur)">
  <use href="#srcSym" x="${coverPlace.x}" y="${coverPlace.y}" width="${coverPlace.width}" height="${coverPlace.height}"/>
</g>
<rect width="${viewW}" height="${viewH}" fill="${bg}" fill-opacity="${isChat ? "0.24" : "0.14"}"/>
<g${useSoftMask ? ' mask="url(#softImgMask)"' : ""}>
  <use${showCameraScale ? ' class="base-img"' : ""} href="#srcSym" x="${placement.x}" y="${placement.y}" width="${placement.width}" height="${placement.height}"/>
</g>
${isChat ? "" : `<rect width="${viewW}" height="${viewH}" fill="url(#homeBridge)"/>`}
<rect class="rim" width="${viewW}" height="${isChat ? viewH : 580}" fill="url(#rimA)" opacity="0.5"/>
<rect class="rim-alt" width="${viewW}" height="${isChat ? viewH : 580}" fill="url(#rimB)" opacity="0.5"/>
${showFlows ? flowPaths : ""}
${streaks.length ? `<g>${streaks.join("")}</g>` : ""}
<g>${motes.join("")}</g>
</svg>`;

  return validateAndSanitizeSvg(svg, { skipReducedMotion: !motion.enabled });
}

export function findDirectNativeAsset(wallpaper) {
  const mp = wallpaper?.motionProfile || {};
  if (
    wallpaper?.type === "video" ||
    mp.hasScripts ||
    (mp.shaderCount || 0) > 0 ||
    (mp.effectCount || 0) > 0 ||
    (mp.particleCount || 0) > 0
  ) {
    return null;
  }

  const candidates = [];
  if (wallpaper?.dir && wallpaper?.file) {
    candidates.push(path.join(wallpaper.dir, wallpaper.file));
  }
  if (wallpaper?.previewPath) {
    candidates.push(wallpaper.previewPath);
  }

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".svg" && stat.size <= SVG_MAX_BYTES) {
      const raw = fs.readFileSync(filePath, "utf8");
      const validated = validateAndSanitizeSvg(raw);
      if (validated.valid) {
        return { kind: "svg", filePath, svg: validated.svg, byteLength: validated.byteLength };
      }
    }
    if (ext === ".webp" && stat.size <= RASTER_MAX_BYTES && isAnimatedWebp(filePath)) {
      return { kind: "animated_webp", filePath, sourcePath: filePath, ext: ".webp", byteLength: stat.size };
    }
  }
  return null;
}

function buildStaticRaster(sourcePath, options = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    return { ok: false, reason: "壁纸缺少可用本地图片 (image missing)" };
  }
  const ext = path.extname(sourcePath).toLowerCase();
  const stat = fs.statSync(sourcePath);
  if (SUPPORTED_STATIC_EXTS.has(ext) && stat.size <= RASTER_MAX_BYTES) {
    return {
      ok: true,
      asset: { kind: "raster", sourcePath, ext, byteLength: stat.size }
    };
  }
  const enc = reencodeImageToJpeg(sourcePath, {
    targetMaxBytes: 3700000,
    profiles: ULTRA_HD_PROFILES,
    encoder: options.encoder
  });
  if (enc.ok) {
    return {
      ok: true,
      asset: { kind: "raster", buffer: enc.buffer, ext: ".jpg", byteLength: enc.rawBytes }
    };
  }
  return {
    ok: false,
    reason: `图片格式/体积不兼容 (${ext}, ${stat.size} B) 且转码失败: ${enc.reason}`
  };
}

function collectMigrationNotices(wallpaper) {
  const notices = [];
  const mp = wallpaper?.motionProfile || {};
  if (wallpaper?.performance?.warnings?.length) {
    notices.push(...wallpaper.performance.warnings);
  }
  if (mp.hasScripts) notices.push("检测到原生脚本 (scripts/JS)，Antigravity 安全沙箱无法直接执行");
  if ((mp.shaderCount || 0) > 0) notices.push(`检测到 ${mp.shaderCount} 个原生着色器 (shader)，无法直接移植`);
  if ((mp.effectCount || 0) > 0) notices.push(`检测到 ${mp.effectCount} 个 WE 特效层 (effect)，需近似模拟`);
  if (wallpaper?.type === "video") notices.push("视频壁纸无法直接嵌入 Antigravity 主题，仅能近似或回退静态图");
  return [...new Set(notices)];
}

export function prepareCloneAssets(wallpaper, styleProfile, options = {}) {
  const visual = options.visual || {};
  const motionEnabled = visual.motionEnabled !== false;
  const motionIntensity =
    typeof visual.motionIntensity === "number" ? visual.motionIntensity : 0.75;
  const chatEnabled = visual.chatBackgroundEnabled !== false;
  const qualityMode = visual.qualityMode === "ultra_hd" ? "ultra_hd" : "hd_animated";
  const notices = collectMigrationNotices(wallpaper);

  // Resolve highest-resolution local image (raw PNG/JPEG/WebP inside scene.pkg .tex when available)
  const sourceInfo = resolveHighResSourceImage(wallpaper, {
    cacheDir: options.cacheDir,
    disableTexExtract: options.disableTexExtract
  });
  const sourcePath = sourceInfo.imagePath || wallpaper?.previewPath || null;
  if (sourceInfo.source === "scene_pkg_tex" || sourceInfo.source === "disk_tex") {
    notices.unshift(
      `已直接从本地 .tex 提取原画 (${sourceInfo.width}×${sourceInfo.height})，不再受低清预览图限制`
    );
  }

  // Tier 1: Direct native compatible asset (safe script-free SVG or animated WebP)
  if (motionEnabled && motionIntensity > 0 && !options.forceStaticFallback) {
    const direct = findDirectNativeAsset(wallpaper);
    if (direct) {
      const homeAsset =
        direct.kind === "svg"
          ? { kind: "svg", svg: direct.svg }
          : { kind: "animated_webp", sourcePath: direct.filePath, ext: ".webp" };
      const chatAsset = chatEnabled ? homeAsset : null;
      return {
        tier: "direct_native",
        sourceInfo,
        homeAsset,
        chatAsset,
        chatColumnSvg: null,
        notices,
        fallbackNotice: null
      };
    }
  }

  // Ultra HD 4K raster mode (up to Antigravity's 4 MiB raster limit) + optional animated chatColumn
  if (qualityMode === "ultra_hd" && !options.forceStaticFallback) {
    const uhd = buildStaticRaster(sourcePath, options);
    if (uhd.ok) {
      const chatColumnSvg =
        chatEnabled && motionEnabled && visual.chatMotionEnabled !== false
          ? generateProceduralCompanionSvg(styleProfile, "chatColumn", visual).svg
          : null;
      return {
        tier: "ultra_hd_raster",
        sourceInfo,
        homeAsset: uhd.asset,
        chatAsset: chatEnabled ? uhd.asset : null,
        chatColumnSvg,
        notices,
        fallbackNotice: `超清原画模式：使用 4K 高清位图直出（≤ 4 MiB 上限），清晰度拉满；主背景为静态原画，对话栏保留轻量动效柔雾。`
      };
    }
    notices.push(`超清位图构建失败 (${uhd.reason})，尝试回退`);
  }

  // Tier 2: Framed HD image (up to 1920px inside 512 KiB SVG) + customizable CSS approximate motion
  if (motionEnabled && motionIntensity > 0 && !options.forceStaticFallback) {
    let enc = null;
    let homeSvg = null;
    if (options.customSvg) {
      const customVal = validateAndSanitizeSvg(options.customSvg);
      if (customVal.valid) {
        homeSvg = customVal.svg;
      } else {
        notices.push(`customSvg 校验未通过 (${customVal.error})，改用原图合成近似动效`);
      }
    }

    if (sourcePath && fs.existsSync(sourcePath)) {
      enc = reencodeImageToJpeg(sourcePath, {
        targetMaxBytes: 365000,
        profiles: ENCODE_PROFILES,
        encoder: options.encoder
      });
      if (!homeSvg) {
        if (enc.ok) {
          const comp = buildCloneCompositeSvg(enc, styleProfile, wallpaper.motionProfile, visual, "home");
          if (comp.valid) {
            homeSvg = comp.svg;
          } else {
            notices.push(`合成近似动效 SVG 超出限制或无效 (${comp.error})，降级为静态原图`);
          }
        } else {
          notices.push(`原图压缩失败 (${enc.reason})，降级为静态原图`);
        }
      }
    }

    if (homeSvg) {
      let chatAsset = null;
      let chatColumnSvg = null;
      if (chatEnabled) {
        if (enc?.ok) {
          const chatComp = buildCloneCompositeSvg(enc, styleProfile, wallpaper.motionProfile, visual, "chat");
          if (chatComp.valid) {
            chatAsset = { kind: "svg", svg: chatComp.svg };
          }
        }
        if (!chatAsset) {
          const chatRaster = buildStaticRaster(sourcePath, options);
          if (!chatRaster.ok) {
            notices.push(`对话静态底图回退为 SVG：${chatRaster.reason}`);
          }
          chatAsset = chatRaster.ok ? chatRaster.asset : { kind: "svg", svg: homeSvg };
        }
        chatColumnSvg = generateProceduralCompanionSvg(styleProfile, "chatColumn", visual).svg;
      }

      return {
        tier: "ai_approximate",
        sourceInfo,
        homeAsset: { kind: "svg", svg: homeSvg },
        chatAsset,
        chatColumnSvg,
        notices,
        fallbackNotice:
          sourceInfo.width && sourceInfo.height
            ? `已从本地原画 (${sourceInfo.width}×${sourceInfo.height}) 压缩至高清动效 SVG（≤ 512 KiB）；想要更高静态锐度可切换「超清原画 (4K)」。`
            : "原生壁纸脚本/着色器/动效无法在 Antigravity 沙箱直接运行，已使用原比例基底 + 可调 AI/CSS 近似动效还原观感。"
      };
    }
  }

  // Tier 3: Static high-resolution original wallpaper fallback (no motion, explicit notice)
  const staticRes = buildStaticRaster(sourcePath, options);
  if (!staticRes.ok) {
    return {
      tier: "failed_safe",
      sourceInfo,
      error: staticRes.reason,
      homeAsset: null,
      chatAsset: null,
      chatColumnSvg: null,
      notices,
      fallbackNotice: `无法安全迁移该壁纸（${staticRes.reason}），已中止写入以避免影响 Antigravity 稳定性。`
    };
  }

  const reasonText =
    !motionEnabled || motionIntensity <= 0
      ? "用户已关闭动效，保留静态高清壁纸原图。"
      : "原生动效无法直接迁移且近似动效不可用，已保留高清壁纸原图并舍弃动效，避免卡死 Antigravity。";

  return {
    tier: "static_fallback",
    sourceInfo,
    homeAsset: staticRes.asset,
    chatAsset: chatEnabled ? staticRes.asset : null,
    chatColumnSvg: null,
    notices,
    fallbackNotice: reasonText
  };
}
