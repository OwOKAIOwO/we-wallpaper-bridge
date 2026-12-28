import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CHAT_EFFECT_STYLES } from "./bridge-state.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OVERLAY_CONFIG_PATH = path.join(PROJECT_ROOT, "state", "codex-overlay.json");
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const CTRL_RE = /[\x00-\x1f\x7f]/g;

export const DEFAULT_OVERLAY_APPS = [
  { processName: "Codex", titleContains: "", label: "Codex" },
  { processName: "ChatGPT", titleContains: "", label: "Codex / ChatGPT" },
  { processName: "Gemini", titleContains: "", label: "Gemini Desktop" }
];

export const PRESET_OVERLAY_APPS = [
  { processName: "Codex", titleContains: "", label: "Codex" },
  { processName: "ChatGPT", titleContains: "", label: "Codex / ChatGPT" },
  { processName: "Gemini", titleContains: "", label: "Gemini Desktop" },
  { processName: "Claude", titleContains: "", label: "Claude Desktop" },
  { processName: "Cursor", titleContains: "", label: "Cursor" },
  { processName: "Code", titleContains: "", label: "VS Code" },
  { processName: "Windsurf", titleContains: "", label: "Windsurf" },
  { processName: "WindowsTerminal", titleContains: "", label: "Windows Terminal" },
  { processName: "Antigravity", titleContains: "", label: "Antigravity (含侧边栏/看板)" }
];

const EXCLUDED_SYSTEM_PROCESSES = new Set([
  "textinputhost",
  "applicationframehost",
  "shellexperiencehost",
  "startmenuexperiencehost",
  "searchhost",
  "systemsettings",
  "lockapp"
]);

const EXCLUDED_MAC_PROCESSES = new Set([
  "finder",
  "loginwindow",
  "dock",
  "systemuiserver",
  "controlcenter",
  "notificationcenter",
  "wewallpaperbridgehelper"
]);

export function resolveCodexOverlayConfigPath(overridePath) {
  return path.resolve(overridePath || process.env.WE_BRIDGE_CODEX_OVERLAY_PATH || DEFAULT_OVERLAY_CONFIG_PATH);
}

export function resolveCodexOverlayScriptPath() {
  return path.join(PROJECT_ROOT, "scripts", "windows-codex-overlay.ps1");
}

export function resolveMacHelperSourcePath() {
  return path.join(PROJECT_ROOT, "scripts", "macos", "WEWallpaperBridgeHelper.swift");
}

export function resolveMacHelperBinaryPath(overrideDir) {
  return path.join(overrideDir || path.join(PROJECT_ROOT, "state", "bin"), "WEWallpaperBridgeHelper");
}

function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeHexList(list, fallback) {
  const out = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      const s = String(item || "").trim();
      const short = s.length >= 7 ? s.slice(0, 7) : s;
      if (HEX6_RE.test(short) && !out.includes(short.toLowerCase())) {
        out.push(short.toLowerCase());
      }
      if (out.length >= 6) break;
    }
  }
  return out.length ? out : fallback;
}

export function normalizeAppProfile(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
  if (typeof raw.wallpaperId === "string" && raw.wallpaperId.trim()) {
    out.wallpaperId = raw.wallpaperId.replace(CTRL_RE, "").trim().slice(0, 120);
  }
  if (typeof raw.imagePath === "string" && raw.imagePath.trim()) {
    out.imagePath = path.resolve(raw.imagePath.trim());
  }
  if (raw.wallpaperOpacity !== undefined && raw.wallpaperOpacity !== null) {
    const n = Number(raw.wallpaperOpacity);
    if (Number.isFinite(n)) out.wallpaperOpacity = Number(Math.max(0, Math.min(0.45, n)).toFixed(2));
  }
  if (raw.centerMask !== undefined && raw.centerMask !== null) {
    const n = Number(raw.centerMask);
    if (Number.isFinite(n)) out.centerMask = Number(Math.max(0, Math.min(0.9, n)).toFixed(2));
  }
  if (typeof raw.motionEnabled === "boolean") out.motionEnabled = raw.motionEnabled;
  if (raw.motionIntensity !== undefined && raw.motionIntensity !== null) {
    const n = Number(raw.motionIntensity);
    if (Number.isFinite(n)) out.motionIntensity = Number(Math.max(0, Math.min(1, n)).toFixed(2));
  }
  if (typeof raw.effectStyle === "string") {
    const st = raw.effectStyle.trim().toLowerCase();
    if (CHAT_EFFECT_STYLES.includes(st)) out.effectStyle = st;
  }
  if (Array.isArray(raw.palette) && raw.palette.length) {
    out.palette = normalizeHexList(raw.palette, []);
    if (out.palette.length === 0) delete out.palette;
  }
  if (Array.isArray(raw.accents) && raw.accents.length) {
    out.accents = normalizeHexList(raw.accents, []);
    if (out.accents.length === 0) delete out.accents;
  }
  if (typeof raw.title === "string" && raw.title.trim()) {
    out.title = raw.title.replace(CTRL_RE, "").trim().slice(0, 80);
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeTargetApps(list, fallback = DEFAULT_OVERLAY_APPS) {
  if (!Array.isArray(list)) {
    return fallback.map((a) => ({ ...a }));
  }
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (out.length >= 24) break;
    const item = typeof raw === "string" ? { processName: raw } : raw;
    if (!item || typeof item !== "object") continue;
    const proc = String(item.processName || "")
      .replace(CTRL_RE, "")
      .trim()
      .replace(/\.exe$/i, "")
      .slice(0, 80);
    if (!proc) continue;
    const titleContains = String(item.titleContains || "")
      .replace(CTRL_RE, "")
      .trim()
      .slice(0, 120);
    const key = `${proc.toLowerCase()}|${titleContains.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = String(item.label || proc)
      .replace(CTRL_RE, "")
      .trim()
      .slice(0, 80) || proc;
    const profile = normalizeAppProfile(item.profile);
    out.push(profile ? { processName: proc, titleContains, label, profile } : { processName: proc, titleContains, label });
  }
  return out;
}

export function updateAppOverlayProfile(match, profilePatch = {}, overridePath) {
  const target = resolveCodexOverlayConfigPath(overridePath);
  const current = readCodexOverlayConfig(target);
  const proc = String(match?.processName || "")
    .replace(CTRL_RE, "")
    .trim()
    .replace(/\.exe$/i, "")
    .slice(0, 80);
  if (!proc) {
    throw Object.assign(new Error("processName is required"), { statusCode: 400 });
  }
  const titleContains = String(match?.titleContains || "")
    .replace(CTRL_RE, "")
    .trim()
    .slice(0, 120);
  const matchKey = `${proc.toLowerCase()}|${titleContains.toLowerCase()}`;
  const list = (current.targetApps || []).map((a) => ({ ...a }));
  const idx = list.findIndex(
    (a) => `${String(a.processName || "").toLowerCase()}|${String(a.titleContains || "").toLowerCase()}` === matchKey
  );
  const label = String(match?.label || (idx >= 0 ? list[idx].label : proc) || proc)
    .replace(CTRL_RE, "")
    .trim()
    .slice(0, 80) || proc;

  if (profilePatch === null || match?.resetProfile === true) {
    if (idx >= 0) {
      delete list[idx].profile;
    } else {
      list.push({ processName: proc, titleContains, label });
    }
  } else {
    const prevProfile = idx >= 0 && list[idx].profile ? list[idx].profile : {};
    const mergedProfile = normalizeAppProfile({ ...prevProfile, ...profilePatch });
    if (idx >= 0) {
      list[idx] = mergedProfile
        ? { processName: list[idx].processName, titleContains: list[idx].titleContains, label, profile: mergedProfile }
        : { processName: list[idx].processName, titleContains: list[idx].titleContains, label };
    } else {
      list.push(mergedProfile ? { processName: proc, titleContains, label, profile: mergedProfile } : { processName: proc, titleContains, label });
    }
  }

  return writeCodexOverlayConfig({ targetApps: list }, target);
}

export function normalizeCodexOverlayConfig(input = {}, base = {}) {
  const rawStyle = typeof input.effectStyle === "string" ? input.effectStyle.trim().toLowerCase() : "";
  const baseStyle = typeof base.effectStyle === "string" ? base.effectStyle.trim().toLowerCase() : "";
  const effectStyle = CHAT_EFFECT_STYLES.includes(rawStyle)
    ? rawStyle
    : CHAT_EFFECT_STYLES.includes(baseStyle)
      ? baseStyle
      : "aurora_motes";

  const imagePath =
    "imagePath" in input
      ? typeof input.imagePath === "string" && input.imagePath.trim()
        ? path.resolve(input.imagePath.trim())
        : ""
      : typeof base.imagePath === "string"
        ? base.imagePath
        : "";

  const baseTargets = Array.isArray(base.targetApps)
    ? normalizeTargetApps(base.targetApps, DEFAULT_OVERLAY_APPS)
    : DEFAULT_OVERLAY_APPS.map((a) => ({ ...a }));
  const targetApps =
    "targetApps" in input && Array.isArray(input.targetApps)
      ? normalizeTargetApps(input.targetApps, baseTargets)
      : baseTargets;

  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : base.enabled !== false,
    imagePath,
    wallpaperOpacity: Number(clamp(input.wallpaperOpacity ?? base.wallpaperOpacity, 0, 0.45, 0.18).toFixed(2)),
    centerMask: Number(clamp(input.centerMask ?? base.centerMask, 0, 0.9, 0.5).toFixed(2)),
    motionEnabled:
      typeof input.motionEnabled === "boolean" ? input.motionEnabled : base.motionEnabled !== false,
    motionIntensity: Number(clamp(input.motionIntensity ?? base.motionIntensity, 0, 1, 0.78).toFixed(2)),
    effectStyle,
    palette: normalizeHexList(input.palette ?? base.palette, ["#12213d", "#24437a", "#0c1428"]),
    accents: normalizeHexList(input.accents ?? base.accents, ["#6ea2ff", "#9b87f5", "#38bdf8"]),
    title: typeof input.title === "string" ? input.title.slice(0, 80) : typeof base.title === "string" ? base.title : "",
    targetApps,
    updatedAt: new Date().toISOString()
  };
}

export function readCodexOverlayConfig(overridePath) {
  const target = resolveCodexOverlayConfigPath(overridePath);
  if (!fs.existsSync(target)) return normalizeCodexOverlayConfig({});
  try {
    return normalizeCodexOverlayConfig(JSON.parse(fs.readFileSync(target, "utf8")));
  } catch {
    return normalizeCodexOverlayConfig({});
  }
}

export function writeCodexOverlayConfig(patch = {}, overridePath) {
  const target = resolveCodexOverlayConfigPath(overridePath);
  const current = readCodexOverlayConfig(target);
  const next = normalizeCodexOverlayConfig(patch, current);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(next, null, 2) + "\n", "utf8");
  return { configPath: target, config: next };
}

export function parseMacRunningAppsOutput(stdout) {
  const lines = String(stdout || "").split(/\r?\n/);
  const seen = new Set();
  const result = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 2) continue;
    const pid = Number(parts[0]) || 0;
    const proc = String(parts[1] || "").replace(CTRL_RE, "").trim();
    const title = String(parts.slice(2).join("\t") || proc).replace(CTRL_RE, "").trim();
    if (!proc) continue;
    const key = proc.toLowerCase();
    if (EXCLUDED_MAC_PROCESSES.has(key)) continue;
    if (title.toLowerCase().includes("we wallpaper bridge")) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ processName: proc, title: title.slice(0, 100), pid });
  }
  result.sort((a, b) => a.processName.localeCompare(b.processName));
  return result;
}

export function listRunningOverlayApps(options = {}) {
  const platform = options.platform || process.platform;
  const runner =
    options.execRunner ||
    ((cmd, args, opts) => execFileSync(cmd, args, opts));

  if (platform === "darwin") {
    const appleScript = [
      'tell application "System Events"',
      "  set outLines to {}",
      "  repeat with p in (every application process whose background only is false)",
      "    try",
      "      set pidVal to unix id of p as string",
      "      set appName to name of p as string",
      "      set winTitle to appName",
      "      try",
      "        if (count of windows of p) > 0 then",
      "          set t to name of window 1 of p",
      '          if t is not missing value and t is not "" then set winTitle to t as string',
      "        end if",
      "      end try",
      "      set end of outLines to pidVal & tab & appName & tab & winTitle",
      "    end try",
      "  end repeat",
      "  set AppleScript's text item delimiters to linefeed",
      "  return outLines as string",
      "end tell"
    ].join("\n");
    try {
      const out = runner(
        "osascript",
        ["-e", appleScript],
        { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }
      );
      return parseMacRunningAppsOutput(out);
    } catch {
      return [];
    }
  }

  if (platform !== "win32") return [];
  try {
    const cmd =
      "Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle } | Select-Object @{n='processName';e={$_.ProcessName}}, @{n='title';e={$_.MainWindowTitle}}, @{n='pid';e={$_.Id}} | ConvertTo-Json -Compress";
    const out = runner(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", cmd],
      { encoding: "utf8", timeout: 5000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (!out) return [];
    const raw = JSON.parse(out);
    const items = Array.isArray(raw) ? raw : [raw];
    const seen = new Set();
    const result = [];
    for (const item of items) {
      const proc = String(item?.processName || "").trim();
      const title = String(item?.title || "").trim();
      if (!proc || !title) continue;
      if (EXCLUDED_SYSTEM_PROCESSES.has(proc.toLowerCase())) continue;
      if (title.toLowerCase().includes("we wallpaper bridge")) continue;
      const key = proc.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ processName: proc, title: title.slice(0, 100), pid: Number(item.pid) || 0 });
    }
    result.sort((a, b) => a.processName.localeCompare(b.processName));
    return result;
  } catch {
    return [];
  }
}
