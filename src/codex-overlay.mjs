import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CHAT_EFFECT_STYLES } from "./bridge-state.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OVERLAY_CONFIG_PATH = path.join(PROJECT_ROOT, "state", "codex-overlay.json");
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export function resolveCodexOverlayConfigPath(overridePath) {
  return path.resolve(overridePath || process.env.WE_BRIDGE_CODEX_OVERLAY_PATH || DEFAULT_OVERLAY_CONFIG_PATH);
}

export function resolveCodexOverlayScriptPath() {
  return path.join(PROJECT_ROOT, "scripts", "windows-codex-overlay.ps1");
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
