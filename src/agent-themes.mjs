import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeCodexThemes } from "./codex-theme.mjs";
import {
  buildThemeSeeds,
  ensureContrast,
  hexToRgb,
  hslToHex,
  rgbToHsl
} from "./style-extractor.mjs";

export const SUPPORTED_NATIVE_AGENTS = [
  "gemini-cli",
  "claude-code",
  "cursor",
  "vscode",
  "windsurf",
  "codex"
];

const EDITOR_APP_DIRS = {
  cursor: "Cursor",
  vscode: "Code",
  windsurf: "Windsurf"
};

function stripAlphaHex(hex, fallback = "#0f172a") {
  const s = typeof hex === "string" ? hex.trim().replace(/^#/, "") : "";
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
  if (/^[0-9a-fA-F]{8}$/.test(s)) return `#${s.slice(0, 6).toLowerCase()}`;
  return fallback;
}

function derivePalette(styleProfile) {
  const mode = styleProfile?.mode === "light" ? "light" : "dark";
  const isLight = mode === "light";
  const accents = Array.isArray(styleProfile?.accents) ? styleProfile.accents : [];
  const palette = Array.isArray(styleProfile?.palette) ? styleProfile.palette : [];
  const seeds = buildThemeSeeds(
    accents.length ? [...accents, ...palette] : palette,
    mode,
    { cardOpacity: 1, sidebarOpacity: 1 }
  );

  const bg = stripAlphaHex(seeds.background, isLight ? "#f4f6fb" : "#0e1526");
  const fg = ensureContrast(
    stripAlphaHex(seeds.foreground, isLight ? "#111827" : "#eaf0ff"),
    bg,
    4.5
  );
  const accentBlue = ensureContrast(
    stripAlphaHex(seeds.primary, isLight ? "#2563eb" : "#6ea2ff"),
    bg,
    4.5
  );
  const bgRgb = hexToRgb(bg) || { r: 14, g: 21, b: 38 };
  const bgHsl = rgbToHsl(bgRgb.r, bgRgb.g, bgRgb.b);
  const primaryRgb = hexToRgb(accentBlue) || { r: 110, g: 162, b: 255 };
  const pHsl = rgbToHsl(primaryRgb.r, primaryRgb.g, primaryRgb.b);

  const lightBlue = ensureContrast(
    hslToHex(pHsl.h, Math.min(0.92, Math.max(0.55, pHsl.s)), isLight ? 0.42 : 0.78),
    bg,
    4.5
  );
  const accentPurple = ensureContrast(
    stripAlphaHex(accents[1] || hslToHex((pHsl.h + 48) % 360, 0.72, isLight ? 0.42 : 0.74)),
    bg,
    4.5
  );
  const accentCyan = ensureContrast(
    stripAlphaHex(accents[2] || hslToHex((pHsl.h + 195) % 360, 0.68, isLight ? 0.36 : 0.72)),
    bg,
    4.5
  );
  const accentGreen = ensureContrast(stripAlphaHex(seeds.success, "#4ade80"), bg, 4.5);
  const accentYellow = ensureContrast(stripAlphaHex(seeds.warning, "#fbbf24"), bg, 4.5);
  const accentRed = ensureContrast(stripAlphaHex(seeds.error, "#f87171"), bg, 4.5);
  const comment = ensureContrast(
    hslToHex(bgHsl.h, 0.16, isLight ? 0.44 : 0.62),
    bg,
    3.2
  );
  const gray = ensureContrast(
    hslToHex(bgHsl.h, 0.12, isLight ? 0.36 : 0.68),
    bg,
    3.6
  );
  const surfaceRaised = hslToHex(
    bgHsl.h,
    Math.min(0.42, bgHsl.s + 0.04),
    isLight ? Math.max(0, bgHsl.l - 0.035) : Math.min(1, bgHsl.l + 0.035)
  );
  const surfaceDeep = hslToHex(
    bgHsl.h,
    Math.min(0.42, bgHsl.s + 0.05),
    isLight ? Math.max(0, bgHsl.l - 0.06) : Math.max(0, bgHsl.l - 0.03)
  );
  const buttonFg = isLight ? "#ffffff" : ensureContrast("#091124", accentBlue, 4.5);

  return {
    mode,
    isLight,
    bg,
    fg,
    surfaceRaised,
    surfaceDeep,
    accentBlue,
    lightBlue,
    accentPurple,
    accentCyan,
    accentGreen,
    accentYellow,
    accentRed,
    comment,
    gray,
    buttonFg
  };
}

export function buildGeminiCliTheme(styleProfile) {
  const p = derivePalette(styleProfile);
  return {
    name: "WE Companion",
    type: "custom",
    Background: p.bg,
    Foreground: p.fg,
    LightBlue: p.lightBlue,
    AccentBlue: p.accentBlue,
    AccentPurple: p.accentPurple,
    AccentCyan: p.accentCyan,
    AccentGreen: p.accentGreen,
    AccentYellow: p.accentYellow,
    AccentRed: p.accentRed,
    Comment: p.comment,
    Gray: p.gray,
    DiffAdded: p.accentGreen,
    DiffRemoved: p.accentRed,
    DiffModified: p.accentYellow
  };
}

export function writeGeminiCliTheme(styleProfile, options = {}) {
  const settingsPath = path.resolve(
    options.geminiSettingsPath ||
      path.join(options.homeDir || os.homedir(), ".gemini", "settings.json")
  );
  const themeObj = buildGeminiCliTheme(styleProfile);
  if (options.dryRun) {
    return { agent: "gemini-cli", status: "dry_run", theme: themeObj, filesWritten: [] };
  }

  let existing = {};
  if (fs.existsSync(settingsPath)) {
    const raw = fs.readFileSync(settingsPath, "utf8").trim();
    if (raw) {
      try {
        existing = JSON.parse(raw);
      } catch {
        const fallbackPath = path.join(path.dirname(settingsPath), "we-companion-gemini-theme.json");
        fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
        fs.writeFileSync(fallbackPath, JSON.stringify(themeObj, null, 2) + "\n", "utf8");
        return {
          agent: "gemini-cli",
          status: "jsonc_fallback",
          jsoncFallback: true,
          theme: themeObj,
          filesWritten: [fallbackPath]
        };
      }
    }
  }

  const ui = existing.ui && typeof existing.ui === "object" ? { ...existing.ui } : {};
  const customThemes =
    ui.customThemes && typeof ui.customThemes === "object" ? { ...ui.customThemes } : {};
  customThemes["WE Companion"] = themeObj;
  ui.customThemes = customThemes;
  if (options.applyConfig !== false) {
    ui.theme = "WE Companion";
  }
  const next = { ...existing, ui };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2) + "\n", "utf8");
  return {
    agent: "gemini-cli",
    status: "synced",
    theme: themeObj,
    filesWritten: [settingsPath]
  };
}

export function buildClaudeCodeTheme(styleProfile) {
  const p = derivePalette(styleProfile);
  return {
    name: "WE Companion",
    base: p.mode,
    overrides: {
      claude: p.accentBlue,
      text: p.fg,
      secondaryText: p.gray,
      subtle: p.comment,
      success: p.accentGreen,
      error: p.accentRed,
      warning: p.accentYellow
    }
  };
}

export function writeClaudeCodeTheme(styleProfile, options = {}) {
  const claudeHome = path.resolve(
    options.claudeHome || path.join(options.homeDir || os.homedir(), ".claude")
  );
  const themePath = path.join(claudeHome, "themes", "we-companion.json");
  const themeObj = buildClaudeCodeTheme(styleProfile);
  if (options.dryRun) {
    return { agent: "claude-code", status: "dry_run", theme: themeObj, filesWritten: [] };
  }
  fs.mkdirSync(path.dirname(themePath), { recursive: true });
  fs.writeFileSync(themePath, JSON.stringify(themeObj, null, 2) + "\n", "utf8");
  return {
    agent: "claude-code",
    status: "synced",
    theme: themeObj,
    filesWritten: [themePath]
  };
}

export function buildVsCodeColorCustomizations(styleProfile) {
  const p = derivePalette(styleProfile);
  return {
    "editor.background": p.bg,
    "editor.foreground": p.fg,
    "sideBar.background": p.surfaceDeep,
    "activityBar.background": p.surfaceDeep,
    "panel.background": p.surfaceRaised,
    "titleBar.activeBackground": p.surfaceDeep,
    "statusBar.background": p.surfaceDeep,
    focusBorder: p.accentBlue,
    "button.background": p.accentBlue,
    "button.foreground": p.buttonFg,
    "tab.activeBorderTop": p.accentPurple,
    "editorCursor.foreground": p.lightBlue
  };
}

export function resolveEditorSettingsPath(editorId, options = {}) {
  const override = options.editorSettingsPaths?.[editorId];
  if (override) return path.resolve(override);
  const appDirName = EDITOR_APP_DIRS[editorId];
  if (!appDirName) {
    throw new Error(`Unsupported editor id: ${editorId}`);
  }
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  if (platform === "win32") {
    const appData = options.appData || process.env.APPDATA || path.join(homeDir, "AppData", "Roaming");
    return path.join(appData, appDirName, "User", "settings.json");
  }
  if (platform === "darwin") {
    return path.join(homeDir, "Library", "Application Support", appDirName, "User", "settings.json");
  }
  return path.join(homeDir, ".config", appDirName, "User", "settings.json");
}

export function writeEditorColorTheme(editorId, styleProfile, options = {}) {
  const settingsPath = resolveEditorSettingsPath(editorId, options);
  const colors = buildVsCodeColorCustomizations(styleProfile);
  if (options.dryRun) {
    return {
      agent: editorId,
      status: "dry_run",
      colorCustomizations: colors,
      filesWritten: []
    };
  }

  let existing = {};
  if (fs.existsSync(settingsPath)) {
    const raw = fs.readFileSync(settingsPath, "utf8").trim();
    if (raw) {
      try {
        existing = JSON.parse(raw);
      } catch {
        const fallbackPath = path.join(
          path.dirname(settingsPath),
          "we-companion-color-customizations.json"
        );
        fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
        fs.writeFileSync(
          fallbackPath,
          JSON.stringify({ "workbench.colorCustomizations": colors }, null, 2) + "\n",
          "utf8"
        );
        return {
          agent: editorId,
          status: "jsonc_fallback",
          jsoncFallback: true,
          colorCustomizations: colors,
          filesWritten: [fallbackPath]
        };
      }
    }
  }

  const prevColors =
    existing["workbench.colorCustomizations"] &&
    typeof existing["workbench.colorCustomizations"] === "object"
      ? existing["workbench.colorCustomizations"]
      : {};
  const next = {
    ...existing,
    "workbench.colorCustomizations": { ...prevColors, ...colors }
  };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2) + "\n", "utf8");
  return {
    agent: editorId,
    status: "synced",
    jsoncFallback: false,
    colorCustomizations: colors,
    filesWritten: [settingsPath]
  };
}

function detectInstalledNativeAgents(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const detected = [];
  if (fs.existsSync(path.join(homeDir, ".gemini")) || options.geminiSettingsPath) {
    detected.push("gemini-cli");
  }
  if (fs.existsSync(path.join(homeDir, ".claude")) || options.claudeHome) {
    detected.push("claude-code");
  }
  for (const editorId of Object.keys(EDITOR_APP_DIRS)) {
    const p = resolveEditorSettingsPath(editorId, options);
    if (fs.existsSync(path.dirname(p)) || options.editorSettingsPaths?.[editorId]) {
      detected.push(editorId);
    }
  }
  if (fs.existsSync(path.join(homeDir, ".codex")) || options.codexHome) {
    detected.push("codex");
  }
  return detected;
}

export function syncNativeAgentThemes(styleProfile, options = {}) {
  const requested = Array.isArray(options.targets) && options.targets.length
    ? [...new Set(options.targets.map((s) => String(s || "").trim().toLowerCase()))].filter((s) =>
        SUPPORTED_NATIVE_AGENTS.includes(s)
      )
    : detectInstalledNativeAgents(options);

  const results = {};
  const filesWritten = [];

  for (const agent of requested) {
    if (agent === "gemini-cli") {
      const res = writeGeminiCliTheme(styleProfile, options);
      results[agent] = res;
      filesWritten.push(...res.filesWritten);
    } else if (agent === "claude-code") {
      const res = writeClaudeCodeTheme(styleProfile, options);
      results[agent] = res;
      filesWritten.push(...res.filesWritten);
    } else if (agent in EDITOR_APP_DIRS) {
      const res = writeEditorColorTheme(agent, styleProfile, options);
      results[agent] = res;
      filesWritten.push(...res.filesWritten);
    } else if (agent === "codex") {
      if (options.dryRun) {
        results[agent] = { agent: "codex", status: "dry_run", filesWritten: [] };
      } else {
        const res = writeCodexThemes(options.codexHome, styleProfile, {
          applyCliConfig: options.applyConfig !== false,
          writeCliTheme: true
        });
        results[agent] = {
          agent: "codex",
          status: "synced",
          filesWritten: res.filesWritten
        };
        filesWritten.push(...res.filesWritten);
      }
    }
  }

  return {
    targets: requested,
    results,
    filesWritten
  };
}
