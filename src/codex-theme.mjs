import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildThemeSeeds,
  contrastRatio,
  ensureContrast,
  hexToRgb,
  hslToHex,
  rgbToHsl
} from "./style-extractor.mjs";

export const VALID_CODEX_CODE_THEMES = [
  "codex",
  "tokyo-night",
  "one",
  "nord",
  "dracula",
  "catppuccin",
  "gruvbox",
  "solarized",
  "github",
  "matrix",
  "everforest",
  "ayu",
  "monokai",
  "notion",
  "linear",
  "rose-pine",
  "material",
  "night-owl",
  "sentry",
  "temple",
  "vscode-plus",
  "oscurange",
  "lobster",
  "absolutely"
];

const VALID_THEME_SET = new Set(VALID_CODEX_CODE_THEMES);

function stripAlphaHex(hex, fallback = "#0f172a") {
  const s = typeof hex === "string" ? hex.trim().replace(/^#/, "") : "";
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
  if (/^[0-9a-fA-F]{8}$/.test(s)) return `#${s.slice(0, 6).toLowerCase()}`;
  return fallback;
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function pickCodexCodeThemeId(styleProfile, variant = "dark", requestedId) {
  const req = typeof requestedId === "string" ? requestedId.trim().toLowerCase() : "";
  if (req && req !== "auto" && VALID_THEME_SET.has(req)) {
    return req;
  }
  const sampleHex =
    styleProfile?.accents?.[0] || styleProfile?.palette?.[0] || "#5a7eed";
  const rgb = hexToRgb(stripAlphaHex(sampleHex));
  const hue = rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b).h : 225;

  if (variant === "light") {
    return hue >= 30 && hue <= 70 ? "solarized" : "github";
  }
  if (hue >= 255 && hue < 315) return "catppuccin";
  if (hue >= 315 || hue < 20) return "rose-pine";
  if (hue >= 20 && hue < 65) return "gruvbox";
  if (hue >= 65 && hue < 165) return "everforest";
  if (hue >= 165 && hue < 215) return "nord";
  if (hue >= 215 && hue < 255) return "tokyo-night";
  return "codex";
}

function normalizeOverrideHex(val) {
  if (typeof val !== "string") return null;
  const s = val.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(s) ? `#${s.toLowerCase()}` : null;
}

export function copyTextToOsClipboard(text) {
  if (typeof text !== "string" || !text) return false;
  try {
    if (process.platform === "win32") {
      execFileSync("clip.exe", [], {
        input: text,
        windowsHide: true,
        timeout: 3000,
        stdio: ["pipe", "ignore", "ignore"]
      });
      return true;
    }
    if (process.platform === "darwin") {
      execFileSync("pbcopy", [], {
        input: text,
        timeout: 3000,
        stdio: ["pipe", "ignore", "ignore"]
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildCodexDesktopTheme(styleProfile, options = {}) {
  const reqVariant = typeof options.variant === "string" ? options.variant.trim().toLowerCase() : "auto";
  const variant =
    reqVariant === "dark" || reqVariant === "light"
      ? reqVariant
      : styleProfile?.mode === "light"
        ? "light"
        : "dark";

  const accents = Array.isArray(styleProfile?.accents) ? styleProfile.accents : [];
  const palette = Array.isArray(styleProfile?.palette) ? styleProfile.palette : [];
  const seedsInput = accents.length ? [...accents, ...palette] : palette;
  const seeds = buildThemeSeeds(seedsInput, variant, { cardOpacity: 1, sidebarOpacity: 1 });

  const surfaceOverride = normalizeOverrideHex(options.surface);
  const inkOverride = normalizeOverrideHex(options.ink);
  const accentOverride = normalizeOverrideHex(options.accent);
  const skillOverride = normalizeOverrideHex(options.skill);

  const surface = surfaceOverride || stripAlphaHex(seeds.background, variant === "light" ? "#f4f6fb" : "#0e1526");
  const ink =
    inkOverride ||
    ensureContrast(
      stripAlphaHex(seeds.foreground, variant === "light" ? "#111827" : "#eaf0ff"),
      surface,
      4.5
    );
  const accent =
    accentOverride ||
    ensureContrast(
      stripAlphaHex(seeds.primary, variant === "light" ? "#2563eb" : "#6ea2ff"),
      surface,
      4.5
    );

  const primaryRgb = hexToRgb(accent);
  const primaryHsl = primaryRgb ? rgbToHsl(primaryRgb.r, primaryRgb.g, primaryRgb.b) : { h: 220, s: 0.75, l: 0.65 };
  const skillCandidate =
    accents[1] ||
    hslToHex((primaryHsl.h + 46) % 360, Math.min(0.85, Math.max(0.55, primaryHsl.s)), variant === "light" ? 0.36 : 0.72);
  const skill = skillOverride || ensureContrast(stripAlphaHex(skillCandidate), surface, 4.5);

  const diffAdded = ensureContrast(stripAlphaHex(seeds.success, "#4ade80"), surface, 4.5);
  const diffRemoved = ensureContrast(stripAlphaHex(seeds.error, "#f87171"), surface, 4.5);

  const rawContrast = Number(options.contrast);
  const contrast = Number.isFinite(rawContrast)
    ? Math.max(0, Math.min(100, Math.round(rawContrast)))
    : 50;
  const opaqueWindows =
    typeof options.opaqueWindows === "boolean" ? options.opaqueWindows : false;
  const codeThemeId = pickCodexCodeThemeId(styleProfile, variant, options.codeThemeId);

  const payload = {
    codeThemeId,
    theme: {
      accent,
      contrast,
      fonts: { code: null, ui: null },
      ink,
      opaqueWindows,
      semanticColors: {
        diffAdded,
        diffRemoved,
        skill
      },
      surface
    },
    variant
  };

  return {
    variant,
    codeThemeId,
    contrast,
    opaqueWindows,
    payload,
    contrastMetrics: {
      inkOnSurface: Number(contrastRatio(ink, surface).toFixed(2)),
      accentOnSurface: Number(contrastRatio(accent, surface).toFixed(2)),
      skillOnSurface: Number(contrastRatio(skill, surface).toFixed(2))
    },
    themeString: "codex-theme-v1:" + JSON.stringify(payload)
  };
}

export function buildCodexCliTmTheme(styleProfile, desktopTheme) {
  const dt = desktopTheme || buildCodexDesktopTheme(styleProfile);
  const { surface, ink, accent, semanticColors } = dt.payload.theme;
  const isLight = dt.variant === "light";
  const surfaceRgb = hexToRgb(surface) || { r: 15, g: 23, b: 42 };
  const sHsl = rgbToHsl(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
  const lineHighlight = hslToHex(sHsl.h, sHsl.s, isLight ? Math.max(0, sHsl.l - 0.04) : Math.min(1, sHsl.l + 0.05));
  const selection = hslToHex(sHsl.h, Math.min(0.6, sHsl.s + 0.12), isLight ? 0.84 : 0.24);
  const comment = ensureContrast(
    hslToHex(sHsl.h, 0.16, isLight ? 0.44 : 0.62),
    surface,
    3.2
  );
  const invisibles = hslToHex(sHsl.h, 0.14, isLight ? 0.72 : 0.34);
  const name = `WE Companion${styleProfile?.sourceWallpaper?.title ? ` (${styleProfile.sourceWallpaper.title})` : ""}`;

  const scopeEntry = (label, scope, fg, fontStyle = "") => `    <dict>
      <key>name</key>
      <string>${escapeXml(label)}</string>
      <key>scope</key>
      <string>${escapeXml(scope)}</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${escapeXml(fg)}</string>${fontStyle ? `\n        <key>fontStyle</key>\n        <string>${escapeXml(fontStyle)}</string>` : ""}
      </dict>
    </dict>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>name</key>
  <string>${escapeXml(name)}</string>
  <key>settings</key>
  <array>
    <dict>
      <key>settings</key>
      <dict>
        <key>background</key>
        <string>${escapeXml(surface)}</string>
        <key>foreground</key>
        <string>${escapeXml(ink)}</string>
        <key>caret</key>
        <string>${escapeXml(accent)}</string>
        <key>selection</key>
        <string>${escapeXml(selection)}</string>
        <key>lineHighlight</key>
        <string>${escapeXml(lineHighlight)}</string>
        <key>invisibles</key>
        <string>${escapeXml(invisibles)}</string>
      </dict>
    </dict>
${scopeEntry("Comment", "comment, punctuation.definition.comment", comment, "italic")}
${scopeEntry("String", "string, constant.other.symbol", semanticColors.diffAdded)}
${scopeEntry("Keyword", "keyword, storage.type, storage.modifier", semanticColors.skill)}
${scopeEntry("Function", "entity.name.function, support.function", accent)}
${scopeEntry("Constant", "constant.numeric, constant.language, constant.character", semanticColors.skill)}
${scopeEntry("Type", "entity.name.type, support.type, support.class", accent)}
${scopeEntry("Diff Inserted", "markup.inserted", semanticColors.diffAdded)}
${scopeEntry("Diff Deleted", "markup.deleted", semanticColors.diffRemoved)}
${scopeEntry("Invalid", "invalid, invalid.illegal", semanticColors.diffRemoved)}
  </array>
</dict>
</plist>
`;
}

export function updateCodexConfigTuiTheme(configTomlPath, themeName = "we-companion") {
  const safeTheme = String(themeName || "we-companion").replace(/["\\\r\n]/g, "");
  const themeLine = `theme = "${safeTheme}"`;
  let content = "";
  if (fs.existsSync(configTomlPath)) {
    content = fs.readFileSync(configTomlPath, "utf8");
  }
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content ? content.split(/\r?\n/) : [];
  const tuiIdx = lines.findIndex((line) => /^\s*\[tui\]\s*(?:#.*)?$/.test(line));

  if (tuiIdx !== -1) {
    let endIdx = lines.length;
    for (let i = tuiIdx + 1; i < lines.length; i++) {
      if (/^\s*\[/.test(lines[i])) {
        endIdx = i;
        break;
      }
    }
    const existingThemeIdx = lines
      .slice(tuiIdx + 1, endIdx)
      .findIndex((line) => /^\s*theme\s*=/.test(line));
    if (existingThemeIdx !== -1) {
      lines[tuiIdx + 1 + existingThemeIdx] = themeLine;
    } else {
      lines.splice(tuiIdx + 1, 0, themeLine);
    }
    fs.mkdirSync(path.dirname(configTomlPath), { recursive: true });
    fs.writeFileSync(configTomlPath, lines.join(eol), "utf8");
    return { updated: true, configPath: configTomlPath, createdSection: false };
  }

  const sep = content.length === 0 ? "" : content.endsWith("\n") ? eol : eol + eol;
  const next = `${content}${sep}[tui]${eol}${themeLine}${eol}`;
  fs.mkdirSync(path.dirname(configTomlPath), { recursive: true });
  fs.writeFileSync(configTomlPath, next, "utf8");
  return { updated: true, configPath: configTomlPath, createdSection: true };
}

export function writeCodexThemes(codexHomeOverride, styleProfile, options = {}) {
  const codexHome = path.resolve(
    codexHomeOverride || process.env.CODEX_HOME || path.join(os.homedir(), ".codex")
  );
  const themesDir = path.join(codexHome, "themes");
  fs.mkdirSync(themesDir, { recursive: true });

  const desktopTheme = buildCodexDesktopTheme(styleProfile, options);
  const filesWritten = [];

  const txtPath = path.join(themesDir, "we-companion-desktop.txt");
  fs.writeFileSync(txtPath, desktopTheme.themeString + "\n", "utf8");
  filesWritten.push(txtPath);

  const jsonPath = path.join(themesDir, "we-companion-desktop.json");
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        sourceWallpaper: styleProfile?.sourceWallpaper
          ? {
              id: styleProfile.sourceWallpaper.id,
              title: styleProfile.sourceWallpaper.title,
              type: styleProfile.sourceWallpaper.type
            }
          : null,
        themeString: desktopTheme.themeString,
        payload: desktopTheme.payload,
        contrastMetrics: desktopTheme.contrastMetrics,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  filesWritten.push(jsonPath);

  if (options.writeCliTheme !== false) {
    const tmPath = path.join(themesDir, "we-companion.tmTheme");
    fs.writeFileSync(tmPath, buildCodexCliTmTheme(styleProfile, desktopTheme), "utf8");
    filesWritten.push(tmPath);
  }

  let cliConfigUpdated = false;
  if (options.applyCliConfig === true) {
    const cfgPath = path.join(codexHome, "config.toml");
    updateCodexConfigTuiTheme(cfgPath, "we-companion");
    filesWritten.push(cfgPath);
    cliConfigUpdated = true;
  }

  return {
    codexHome,
    themesDir,
    desktopTheme,
    filesWritten,
    cliConfigUpdated,
    cliConfigSnippet: '[tui]\ntheme = "we-companion"'
  };
}
