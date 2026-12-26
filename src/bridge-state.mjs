import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STATE_PATH = path.join(PROJECT_ROOT, "state", "bridge-state.json");
const DEFAULT_THEME_DIR = path.join(os.homedir(), ".gemini", "config", "plugins", "agy-we-wallpaper-theme");

export const INTENSITY_PRESETS = {
  off: 0,
  subtle: 0.35,
  medium: 0.65,
  vivid: 0.9,
  max: 1.0
};

export const CHAT_EFFECT_STYLES = ["aurora_motes", "particles", "streams", "minimal"];
export const FIT_MODES = ["contain", "cover"];
export const CHAT_LAYOUTS = ["fullscreen", "aligned"];
export const QUALITY_MODES = ["hd_animated", "ultra_hd"];
export const LANGUAGES = ["auto", "zh", "en"];

export function defaultVisualSettings() {
  return {
    language: "auto",
    motionEnabled: true,
    motionIntensity: 0.75,
    chatBackgroundEnabled: true,
    chatMotionEnabled: true,
    chatMotionIntensity: 0.85,
    chatEffectStyle: "aurora_motes",
    chatLayout: "fullscreen",
    qualityMode: "hd_animated",
    homeOpacity: 0.96,
    chatOpacity: 0.82,
    chatColumnOpacity: 0.12,
    cardOpacity: 0.12,
    sidebarOpacity: 0.68,
    fitMode: "contain",
    scaleEnabled: false,
    zoom: 1.0,
    focusX: 50,
    focusY: 50
  };
}

function clamp(num, min, max, fallback) {
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function resolveIntensityValue(val, fallback) {
  if (typeof val === "string") {
    const key = val.trim().toLowerCase();
    if (key in INTENSITY_PRESETS) return { value: INTENSITY_PRESETS[key], presetKey: key };
    const parsed = Number(key);
    if (Number.isFinite(parsed)) return { value: clamp(parsed, 0, 1, fallback), presetKey: null };
  } else if (typeof val === "number") {
    return { value: clamp(val, 0, 1, fallback), presetKey: null };
  }
  return { value: fallback, presetKey: null };
}

export function normalizeVisualSettings(input = {}, base = defaultVisualSettings()) {
  const b = { ...defaultVisualSettings(), ...(base || {}) };
  const mainInt = resolveIntensityValue(input.motionIntensity, b.motionIntensity);
  const chatInt = resolveIntensityValue(input.chatMotionIntensity, b.chatMotionIntensity);

  let motionEnabled = typeof input.motionEnabled === "boolean" ? input.motionEnabled : b.motionEnabled;
  if (mainInt.presetKey === "off") motionEnabled = false;
  else if (mainInt.presetKey && input.motionEnabled === undefined) motionEnabled = mainInt.value > 0;

  let chatMotionEnabled =
    typeof input.chatMotionEnabled === "boolean" ? input.chatMotionEnabled : b.chatMotionEnabled;
  if (chatInt.presetKey === "off") chatMotionEnabled = false;
  else if (chatInt.presetKey && input.chatMotionEnabled === undefined) {
    chatMotionEnabled = chatInt.value > 0;
  }

  const rawStyle = typeof input.chatEffectStyle === "string" ? input.chatEffectStyle.trim().toLowerCase() : "";
  const chatEffectStyle = CHAT_EFFECT_STYLES.includes(rawStyle) ? rawStyle : b.chatEffectStyle;

  const rawFit = typeof input.fitMode === "string" ? input.fitMode.trim().toLowerCase() : "";
  const fitMode = FIT_MODES.includes(rawFit) ? rawFit : b.fitMode;

  const rawLayout = typeof input.chatLayout === "string" ? input.chatLayout.trim().toLowerCase() : "";
  const chatLayout = CHAT_LAYOUTS.includes(rawLayout) ? rawLayout : b.chatLayout;

  const rawQuality = typeof input.qualityMode === "string" ? input.qualityMode.trim().toLowerCase() : "";
  const qualityMode = QUALITY_MODES.includes(rawQuality) ? rawQuality : b.qualityMode;

  const rawLang = typeof input.language === "string" ? input.language.trim().toLowerCase() : "";
  const language = LANGUAGES.includes(rawLang) ? rawLang : (b.language || "auto");

  const zoom = Number(clamp(input.zoom ?? b.zoom, 0.5, 3.0, 1.0).toFixed(2));
  let scaleEnabled = typeof input.scaleEnabled === "boolean" ? input.scaleEnabled : b.scaleEnabled;
  if (input.scaleEnabled === undefined && input.zoom !== undefined && Math.abs(zoom - 1.0) > 0.001) {
    scaleEnabled = true;
  }

  return {
    language,
    motionEnabled: Boolean(motionEnabled),
    motionIntensity: Number(clamp(mainInt.value, 0, 1, 0.75).toFixed(2)),
    chatBackgroundEnabled:
      typeof input.chatBackgroundEnabled === "boolean"
        ? input.chatBackgroundEnabled
        : Boolean(b.chatBackgroundEnabled),
    chatMotionEnabled: Boolean(chatMotionEnabled),
    chatMotionIntensity: Number(clamp(chatInt.value, 0, 1, 0.85).toFixed(2)),
    chatEffectStyle,
    chatLayout,
    qualityMode,
    homeOpacity: Number(clamp(input.homeOpacity ?? b.homeOpacity, 0.05, 1, 0.96).toFixed(2)),
    chatOpacity: Number(clamp(input.chatOpacity ?? b.chatOpacity, 0.05, 1, 0.82).toFixed(2)),
    chatColumnOpacity: Number(clamp(input.chatColumnOpacity ?? b.chatColumnOpacity, 0, 1, 0.12).toFixed(2)),
    cardOpacity: Number(clamp(input.cardOpacity ?? b.cardOpacity, 0, 1, 0.12).toFixed(2)),
    sidebarOpacity: Number(clamp(input.sidebarOpacity ?? b.sidebarOpacity, 0, 1, 0.68).toFixed(2)),
    fitMode,
    scaleEnabled: Boolean(scaleEnabled),
    zoom,
    focusX: Number(clamp(input.focusX ?? b.focusX, 0, 100, 50).toFixed(1)),
    focusY: Number(clamp(input.focusY ?? b.focusY, 0, 100, 50).toFixed(1))
  };
}

export function resolveStatePath(statePath) {
  return path.resolve(statePath || process.env.WE_BRIDGE_STATE_PATH || DEFAULT_STATE_PATH);
}

function defaultState() {
  return {
    mode: "style_companion",
    cloneModeEnabled: false,
    selectedTarget: null,
    antigravityThemeDir: DEFAULT_THEME_DIR,
    visual: defaultVisualSettings(),
    updatedAt: new Date().toISOString(),
    lastSync: null
  };
}

export function getBridgeState(statePath) {
  const target = resolveStatePath(statePath);
  if (!fs.existsSync(target)) {
    return defaultState();
  }
  try {
    const raw = JSON.parse(fs.readFileSync(target, "utf8"));
    const cloneModeEnabled = Boolean(raw.cloneModeEnabled);
    return {
      mode: cloneModeEnabled ? "exact_clone" : "style_companion",
      cloneModeEnabled,
      selectedTarget:
        typeof raw.selectedTarget === "string" && raw.selectedTarget.trim()
          ? raw.selectedTarget.trim()
          : null,
      antigravityThemeDir:
        typeof raw.antigravityThemeDir === "string" && raw.antigravityThemeDir
          ? raw.antigravityThemeDir
          : DEFAULT_THEME_DIR,
      visual: normalizeVisualSettings(raw.visual || {}, defaultVisualSettings()),
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
      lastSync: raw.lastSync ?? null
    };
  } catch {
    return defaultState();
  }
}

function writeBridgeState(state, statePath) {
  const target = resolveStatePath(statePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(state, null, 2) + "\n", "utf8");
  return state;
}

export function setCloneMode(enabled, statePath) {
  if (typeof enabled !== "boolean") {
    throw new TypeError("enabled must be a boolean");
  }
  const current = getBridgeState(statePath);
  const next = {
    ...current,
    mode: enabled ? "exact_clone" : "style_companion",
    cloneModeEnabled: enabled,
    updatedAt: new Date().toISOString()
  };
  return writeBridgeState(next, statePath);
}

export function updateLastSync(record, statePath) {
  const current = getBridgeState(statePath);
  const next = {
    ...current,
    lastSync: record,
    updatedAt: new Date().toISOString()
  };
  return writeBridgeState(next, statePath);
}

export function updateVisualSettings(patch = {}, statePath) {
  const current = getBridgeState(statePath);
  const next = {
    ...current,
    visual: normalizeVisualSettings(patch, current.visual),
    updatedAt: new Date().toISOString()
  };
  return writeBridgeState(next, statePath);
}

export function setSelectedTarget(target, statePath) {
  const current = getBridgeState(statePath);
  const normalized = typeof target === "string" && target.trim() ? target.trim() : null;
  const next = {
    ...current,
    selectedTarget: normalized,
    updatedAt: new Date().toISOString()
  };
  return writeBridgeState(next, statePath);
}
