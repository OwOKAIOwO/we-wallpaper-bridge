import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SUPPORTED_SAMPLE_EXTS = new Set([".jpg", ".jpeg", ".png", ".bmp", ".gif"]);

export function hexToRgb(hex) {
  if (typeof hex !== "string") return null;
  const cleaned = hex.trim().replace(/^#/, "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : cleaned.length === 8
        ? cleaned.slice(0, 6)
        : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16)
  };
}

export function rgbToHex(r, g, b) {
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
  );
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h / 6) * 360, s, l };
}

export function hslToHex(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

export function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureContrast(fgHex, bgHex, minRatio = 4.5) {
  if (contrastRatio(fgHex, bgHex) >= minRatio) return fgHex;
  const fgRgb = hexToRgb(fgHex);
  if (!fgRgb) return relativeLuminance(bgHex) > 0.4 ? "#111827" : "#f1f5f9";
  const hsl = rgbToHsl(fgRgb.r, fgRgb.g, fgRgb.b);
  const lighten = relativeLuminance(bgHex) < 0.45;
  for (let i = 1; i <= 20; i++) {
    const step = i * 0.04;
    const nextL = lighten ? Math.min(0.97, hsl.l + step) : Math.max(0.05, hsl.l - step);
    const candidate = hslToHex(hsl.h, hsl.s, nextL);
    if (contrastRatio(candidate, bgHex) >= minRatio) return candidate;
  }
  return lighten ? "#f8fafc" : "#0f172a";
}

function withAlpha(hex, alphaByteHex) {
  const clean = hex.replace(/^#/, "").slice(0, 6).toLowerCase();
  return `#${clean}${alphaByteHex.toLowerCase()}`;
}

export function alphaToHex(opacity) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(opacity)) ? Number(opacity) : 1));
  return Math.round(clamped * 255)
    .toString(16)
    .padStart(2, "0");
}

export function samplePreviewColors(previewPath, options = {}) {
  if (options.disableSampling || process.platform !== "win32") {
    return { palette: [], accents: [], accentCandidates: [], avgLuminance: null, sampled: false };
  }
  if (!previewPath || !fs.existsSync(previewPath)) {
    return { palette: [], accents: [], accentCandidates: [], avgLuminance: null, sampled: false };
  }
  const ext = path.extname(previewPath).toLowerCase();
  if (!SUPPORTED_SAMPLE_EXTS.has(ext)) {
    return { palette: [], accents: [], accentCandidates: [], avgLuminance: null, sampled: false };
  }

  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Drawing",
    "$bmp = [System.Drawing.Bitmap]::FromFile($env:WE_PREVIEW_PATH)",
    "$small = New-Object System.Drawing.Bitmap($bmp, 36, 36)",
    "$buckets = @{}",
    "$accentBuckets = @{}",
    "$lumSum = 0.0",
    "for ($y = 0; $y -lt 36; $y++) {",
    "  for ($x = 0; $x -lt 36; $x++) {",
    "    $c = $small.GetPixel($x, $y)",
    "    $lumSum += (0.2126 * $c.R + 0.7152 * $c.G + 0.0722 * $c.B) / 255.0",
    "    $rq = [math]::Min(255, [int]([math]::Floor($c.R / 24) * 24 + 12))",
    "    $gq = [math]::Min(255, [int]([math]::Floor($c.G / 24) * 24 + 12))",
    "    $bq = [math]::Min(255, [int]([math]::Floor($c.B / 24) * 24 + 12))",
    '    $k = "#{0:x2}{1:x2}{2:x2}" -f $rq, $gq, $bq',
    "    $buckets[$k] = ($buckets[$k] -as [int]) + 1",
    "    $mx = [math]::Max($c.R, [math]::Max($c.G, $c.B))",
    "    $mn = [math]::Min($c.R, [math]::Min($c.G, $c.B))",
    "    $ch = $mx - $mn",
    "    if ($ch -ge 24 -and $mx -ge 96) {",
    "      if ($accentBuckets.ContainsKey($k)) {",
    "        $accentBuckets[$k].count += 1",
    "      } else {",
    "        $accentBuckets[$k] = @{ count = 1; chroma = $ch; mx = $mx }",
    "      }",
    "    }",
    "  }",
    "}",
    "$small.Dispose(); $bmp.Dispose()",
    '$top = $buckets.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 8 | ForEach-Object { "$($_.Key):$($_.Value)" }',
    '$acc = $accentBuckets.GetEnumerator() | Sort-Object { [math]::Sqrt($_.Value.count) * $_.Value.chroma * ($_.Value.mx / 255.0) } -Descending | Select-Object -First 32 | ForEach-Object { "$($_.Key):$($_.Value.count)" }',
    'Write-Output ("avgLum={0:N4}|top={1}|acc={2}" -f ($lumSum / 1296.0), ($top -join ","), ($acc -join ","))'
  ].join("; ");

  try {
    const out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      {
        env: { ...process.env, WE_PREVIEW_PATH: path.resolve(previewPath) },
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true
      }
    ).trim();
    const parseHexEntries = (match) =>
      match && match[1]
        ? match[1]
            .split(",")
            .map((item) => {
              const [h, cnt] = item.split(":");
              return { hex: (h || "").trim().toLowerCase(), count: Number(cnt) || 1 };
            })
            .filter((e) => /^#[0-9a-f]{6}$/.test(e.hex))
        : [];
    const mLum = out.match(/avgLum=([0-9.]+)/);
    const palette = parseHexEntries(out.match(/top=([#0-9a-f:,]*)/i)).map((e) => e.hex);
    const accentCandidates = parseHexEntries(out.match(/acc=([#0-9a-f:,]*)/i));
    const accents = selectDiverseAccents(accentCandidates, 4);
    const avgLuminance = mLum ? Number(mLum[1]) : null;
    return {
      palette,
      accents,
      accentCandidates,
      avgLuminance: Number.isFinite(avgLuminance) ? avgLuminance : null,
      sampled: palette.length > 0
    };
  } catch {
    return { palette: [], accents: [], accentCandidates: [], avgLuminance: null, sampled: false };
  }
}

function circularHueDist(h1, h2) {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function selectDiverseAccents(candidates, limit = 4) {
  const seen = new Set();
  const scored = [];
  for (const item of candidates || []) {
    const hex = (typeof item === "string" ? item : item?.hex || "").trim().toLowerCase();
    const count = typeof item === "object" && Number.isFinite(item?.count) ? item.count : 1;
    if (!/^#[0-9a-f]{6}$/.test(hex) || seen.has(hex)) continue;
    seen.add(hex);
    const rgb = hexToRgb(hex);
    if (!rgb) continue;
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const score = Math.sqrt(Math.max(1, count)) * (0.35 + hsl.s) * (0.4 + Math.min(1, hsl.l * 1.4));
    scored.push({ hex, ...hsl, score });
  }
  scored.sort((a, b) => b.score - a.score);

  const picked = [];
  // Pass 1: prioritize genuinely distinct hues (e.g. blue 225° + lavender 240°)
  for (const cand of scored) {
    if (picked.length >= limit) break;
    if (picked.every((p) => circularHueDist(cand.h, p.h) >= 12)) {
      picked.push(cand);
    }
  }
  // Pass 2: add lightness-diverse tones from existing hues
  for (const cand of scored) {
    if (picked.length >= limit) break;
    if (
      !picked.some((p) => p.hex === cand.hex) &&
      picked.every((p) => Math.abs(cand.l - p.l) >= 0.16)
    ) {
      picked.push(cand);
    }
  }
  // Pass 3: fill remaining slots by score
  for (const cand of scored) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.hex === cand.hex)) picked.push(cand);
  }
  return picked.map((p) => p.hex);
}

function dedupeHex(colors) {
  const seen = new Set();
  const out = [];
  for (const c of colors) {
    if (typeof c !== "string") continue;
    const norm = c.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function pickDominantHsl(palette) {
  const valid = palette
    .map((hex) => {
      const rgb = hexToRgb(hex);
      return rgb ? { hex, ...rgbToHsl(rgb.r, rgb.g, rgb.b) } : null;
    })
    .filter(Boolean);
  if (valid.length === 0) return { h: 215, s: 0.65, l: 0.5 };
  const accent = valid.find((c) => c.s >= 0.25 && c.l >= 0.18 && c.l <= 0.8) || valid[0];
  return accent;
}

export function buildThemeSeeds(palette, mode = "dark", options = {}) {
  const colors = dedupeHex(palette);
  const dominant = pickDominantHsl(colors);
  const baseHue = dominant.h;
  const accentHue = (baseHue + 28) % 360;
  const sat = Math.max(0.28, Math.min(0.82, dominant.s || 0.55));
  const cardOpacity =
    typeof options?.cardOpacity === "number" && Number.isFinite(options.cardOpacity)
      ? Math.max(0, Math.min(1, options.cardOpacity))
      : 0.12;
  const sidebarOpacity =
    typeof options?.sidebarOpacity === "number" && Number.isFinite(options.sidebarOpacity)
      ? Math.max(0, Math.min(1, options.sidebarOpacity))
      : 0.68;
  const cardBorderAlpha =
    cardOpacity <= 0.01 ? "00" : alphaToHex(Math.min(0.22, 0.04 + cardOpacity * 0.24));
  const cardBorderStrongAlpha = alphaToHex(Math.min(0.32, 0.1 + cardOpacity * 0.28));
  const cardStrongAlpha = alphaToHex(Math.min(0.48, Math.max(0.22, cardOpacity + 0.16)));
  const sidebarStrongAlpha = alphaToHex(Math.min(0.92, Math.max(0.55, sidebarOpacity + 0.14)));

  if (mode === "light") {
    const background = hslToHex(baseHue, Math.min(0.22, sat * 0.3), 0.96);
    const cardBase = hslToHex(baseHue, Math.min(0.26, sat * 0.35), 0.93);
    const sidebarBase = hslToHex(baseHue, Math.min(0.24, sat * 0.32), 0.95);
    const foreground = ensureContrast(hslToHex(baseHue, 0.28, 0.14), cardBase, 7.0);
    const primary = ensureContrast(hslToHex(baseHue, sat, 0.38), background, 4.5);
    const primaryForeground = ensureContrast("#f8fafc", primary, 4.5);
    const codeForeground = ensureContrast(hslToHex(accentHue, Math.min(0.75, sat), 0.3), cardBase, 4.5);
    const link = ensureContrast(hslToHex((baseHue + 10) % 360, 0.72, 0.36), cardBase, 4.5);
    const borderRgb = hslToHex(baseHue, 0.2, 0.3);
    const cardBorderRgb = hslToHex(baseHue, 0.22, 0.28);
    return {
      background,
      foreground,
      primary,
      primaryForeground,
      codeForeground,
      sidebar: withAlpha(sidebarBase, alphaToHex(sidebarOpacity)),
      sidebarStrong: withAlpha(sidebarBase, sidebarStrongAlpha),
      card: withAlpha(cardBase, alphaToHex(cardOpacity)),
      cardStrong: withAlpha(cardBase, cardStrongAlpha),
      homeGlow: withAlpha(primary, "22"),
      border: withAlpha(borderRgb, "18"),
      borderStrong: withAlpha(borderRgb, "2a"),
      cardBorder: withAlpha(cardBorderRgb, cardBorderAlpha),
      cardBorderStrong: withAlpha(cardBorderRgb, cardBorderStrongAlpha),
      link,
      success: ensureContrast("#15803d", cardBase, 4.5),
      warning: ensureContrast("#b45309", cardBase, 4.5),
      error: ensureContrast("#b91c1c", cardBase, 4.5)
    };
  }

  const background = hslToHex(baseHue, Math.min(0.56, Math.max(0.32, sat * 0.82)), 0.105);
  const sidebarBase = hslToHex(baseHue, Math.min(0.52, Math.max(0.28, sat * 0.78)), 0.12);
  const cardBase = hslToHex(baseHue, Math.min(0.5, Math.max(0.26, sat * 0.75)), 0.14);
  const foreground = ensureContrast(hslToHex(baseHue, 0.18, 0.92), cardBase, 10.0);
  const primaryCandidate = hslToHex(baseHue, Math.max(0.55, sat), 0.64);
  const primary = ensureContrast(primaryCandidate, background, 4.5);
  const primaryForeground =
    contrastRatio("#0b1220", primary) >= contrastRatio("#f8fafc", primary)
      ? ensureContrast("#0b1220", primary, 4.5)
      : ensureContrast("#f8fafc", primary, 4.5);
  const codeForeground = ensureContrast(hslToHex(accentHue, 0.78, 0.74), cardBase, 4.5);
  const link = ensureContrast(hslToHex((baseHue + 12) % 360, 0.85, 0.72), cardBase, 4.5);
  const borderRgb = hslToHex(baseHue, 0.38, 0.68);
  const cardBorderRgb = hslToHex(baseHue, 0.42, 0.72);

  return {
    background,
    foreground,
    primary,
    primaryForeground,
    codeForeground,
    sidebar: withAlpha(sidebarBase, alphaToHex(sidebarOpacity)),
    sidebarStrong: withAlpha(sidebarBase, sidebarStrongAlpha),
    card: withAlpha(cardBase, alphaToHex(cardOpacity)),
    cardStrong: withAlpha(cardBase, cardStrongAlpha),
    homeGlow: withAlpha(primary, "28"),
    border: withAlpha(borderRgb, "18"),
    borderStrong: withAlpha(borderRgb, "2a"),
    cardBorder: withAlpha(cardBorderRgb, cardBorderAlpha),
    cardBorderStrong: withAlpha(cardBorderRgb, cardBorderStrongAlpha),
    link,
    success: ensureContrast("#4ade80", cardBase, 4.5),
    warning: ensureContrast("#fbbf24", cardBase, 4.5),
    error: ensureContrast("#f87171", cardBase, 4.5)
  };
}

function inferAtmosphere(wallpaper, mode, dominant) {
  const tags = (wallpaper.tags || []).join(" ").toLowerCase();
  const title = (wallpaper.title || "").toLowerCase();
  const text = `${title} ${tags}`;
  if (/night|星夜|星空|space|cyber|赛博|neon|galaxy|moon/.test(text)) {
    return "nocturnal_cyber";
  }
  if (/forest|nature|mountain|leaf|rain|雨|温泉|sunset|sky|cloud/.test(text)) {
    return "organic_ambient";
  }
  if (mode === "light") return "airy_daylight";
  if (dominant.h >= 185 && dominant.h <= 280) return "deep_twilight";
  if (dominant.h >= 320 || dominant.h <= 45) return "warm_ember";
  return "calm_atmospheric";
}

function inferRhythm(wallpaper) {
  const mp = wallpaper.motionProfile || {};
  const cues = [];
  let pace = "calm";
  let cycleSec = 18;
  let motionStyle = "ambient_drift";

  if (mp.supportsAudioProcessing) {
    cues.push("audio_pulse");
    pace = "rhythmic";
    cycleSec = 10;
    motionStyle = "harmonic_pulse";
  }
  if ((mp.particleCount || 0) > 0) {
    cues.push("particles");
    if (pace === "calm") {
      pace = "gentle";
      cycleSec = 14;
    }
  }
  if ((mp.effectCount || 0) > 0 || (mp.shaderCount || 0) > 0) {
    cues.push("shader_shimmer");
  }
  if (mp.bloom) cues.push("soft_bloom");
  if (mp.cameraParallax) cues.push("parallax_drift");
  if (mp.kind === "video") {
    cues.push("video_flow");
    pace = "flowing";
    cycleSec = 14;
    motionStyle = "fluid_waves";
  }
  if (mp.kind === "web") {
    cues.push("web_interactive");
    motionStyle = "layered_orbs";
  }
  if (cues.length === 0) cues.push("subtle_breath");

  return { pace, cycleSec, motionStyle, cues };
}

export function buildGeminiCompanionPrompt(styleProfile) {
  const { sourceWallpaper, mode, palette, accents, atmosphere, rhythm } = styleProfile;
  return [
    "Generate a single self-contained animated SVG background inspired by (NOT copying) this Wallpaper Engine theme:",
    `- Title: ${sourceWallpaper.title}`,
    `- Type: ${sourceWallpaper.type}`,
    `- Mode: ${mode}`,
    `- Atmosphere: ${atmosphere}`,
    `- Palette: ${palette.join(", ")}`,
    ...(accents?.length ? [`- Accents (preserve all distinct hues): ${accents.join(", ")}`] : []),
    `- Rhythm: pace=${rhythm.pace}, cycle=${rhythm.cycleSec}s, style=${rhythm.motionStyle}, cues=${rhythm.cues.join(",")}`,
    "Strict technical requirements:",
    '- Root element must be <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">',
    "- Output pure SVG XML only (no markdown fences, no commentary).",
    "- Size must be well under 512 KiB (target < 24 KiB).",
    "- No <script>, no inline event handlers, no <foreignObject>, no <!DOCTYPE>, no external URLs.",
    "- Use inline CSS @keyframes animations only, and include @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }.",
    "- Keep contrast gentle so UI text and code blocks remain clearly legible on top."
  ].join("\n");
}

export function extractStyleProfile(wallpaper, options = {}) {
  const sampled = samplePreviewColors(wallpaper.previewPath, options);
  const schemeColor = wallpaper.schemeColorHex ? wallpaper.schemeColorHex.toLowerCase() : null;
  const palette = dedupeHex([
    ...(schemeColor ? [schemeColor] : []),
    ...sampled.palette,
    wallpaper.motionProfile?.ambientColorHex,
    wallpaper.motionProfile?.clearColorHex
  ]);
  if (palette.length === 0) palette.push("#163a64", "#2b5c9e", "#0c182c");

  let avgLuminance = sampled.avgLuminance;
  if (avgLuminance === null) {
    avgLuminance = relativeLuminance(palette[0]);
  }
  const mode = avgLuminance > 0.62 ? "light" : "dark";
  const sampledAccents = sampled.accentCandidates?.length
    ? selectDiverseAccents(sampled.accentCandidates, 4)
    : sampled.accents || [];
  const dominant = pickDominantHsl(sampledAccents.length ? sampledAccents : palette);
  const derivedAccents = [
    hslToHex(dominant.h, Math.min(0.92, Math.max(0.6, dominant.s)), mode === "light" ? 0.52 : 0.62),
    hslToHex((dominant.h + 32) % 360, Math.min(0.9, Math.max(0.55, dominant.s)), mode === "light" ? 0.55 : 0.66),
    hslToHex((dominant.h - 28 + 360) % 360, Math.min(0.88, Math.max(0.52, dominant.s)), mode === "light" ? 0.5 : 0.6)
  ];
  const accents =
    sampledAccents.length >= 2
      ? sampledAccents
      : selectDiverseAccents([...sampledAccents, ...derivedAccents], 4);
  const atmosphere = inferAtmosphere(wallpaper, mode, dominant);
  const rhythm = inferRhythm(wallpaper);
  const themeSeeds = buildThemeSeeds(
    accents.length ? [...accents, ...palette] : palette,
    mode,
    options.visual || {}
  );

  const profile = {
    sourceWallpaper: {
      id: wallpaper.id,
      title: wallpaper.title,
      type: wallpaper.type,
      tags: wallpaper.tags || [],
      previewPath: wallpaper.previewPath || null
    },
    mode,
    palette: palette.slice(0, 6),
    accents,
    avgLuminance: Number(avgLuminance.toFixed(4)),
    sampledPreview: sampled.sampled,
    atmosphere,
    rhythm,
    themeSeeds
  };
  profile.geminiPrompt = buildGeminiCompanionPrompt(profile);
  return profile;
}
