import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { defaultVisualSettings, getBridgeState, updateVisualSettings } from "./bridge-state.mjs";
import { createToolHandler } from "./mcp-server.mjs";
import { getCurrentWallpapers, listLocalWallpapers } from "./we-catalog.mjs";
import { locateWallpaperEngine } from "./we-locator.mjs";

const MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;

const HTML_UI = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>WE Wallpaper Bridge</title>
<style>
  :root {
    --bg: #0c172e;
    --panel: rgba(20, 34, 62, 0.72);
    --line: rgba(140, 175, 230, 0.22);
    --text: #eaf0ff;
    --muted: #9eb0d1;
    --accent: #6ea2ff;
    --accent2: #9b87f5;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    background: radial-gradient(circle at 18% 12%, #1a3568 0%, var(--bg) 52%, #0a1020 100%);
    color: var(--text);
    min-height: 100vh;
    padding: 20px;
  }
  .wrap { max-width: 960px; margin: 0 auto; }
  header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; margin-bottom: 16px;
  }
  h1 { font-size: 1.25rem; margin: 0; font-weight: 650; letter-spacing: 0.01em; }
  .sub { font-size: 0.85rem; color: var(--muted); margin-top: 2px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .seg { display: inline-flex; gap: 4px; }
  .seg button { padding: 6px 9px; font-size: 0.8rem; }
  .seg button.active { background: var(--accent); color: #091124; border-color: transparent; font-weight: 650; }
  button, select {
    background: rgba(16, 28, 52, 0.9); color: var(--text); border: 1px solid var(--line);
    border-radius: 10px; padding: 8px 12px; font-size: 0.88rem; cursor: pointer;
  }
  button.primary {
    background: linear-gradient(135deg, var(--accent), var(--accent2));
    color: #091124; border: none; font-weight: 650;
  }
  button:disabled { opacity: 0.55; cursor: wait; }
  select { max-width: 280px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; }
  .card {
    background: var(--panel); border: 1px solid var(--line); border-radius: 14px;
    padding: 14px 16px; backdrop-filter: blur(10px);
  }
  .card h2 { font-size: 0.95rem; margin: 0 0 12px; color: #dbe7ff; }
  .row { margin-bottom: 12px; }
  .row:last-child { margin-bottom: 0; }
  .label {
    display: flex; justify-content: space-between; align-items: center;
    font-size: 0.84rem; margin-bottom: 4px; color: #cfdcf7;
  }
  .val { color: var(--accent); font-variant-numeric: tabular-nums; font-weight: 600; }
  input[type="range"] { width: 100%; accent-color: var(--accent); cursor: pointer; }
  .toggle {
    display: flex; justify-content: space-between; align-items: center;
    font-size: 0.86rem; padding: 4px 0; cursor: pointer;
  }
  .toggle input { width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer; }
  .status {
    margin-top: 14px; padding: 10px 14px; border-radius: 12px;
    background: rgba(14, 24, 46, 0.78); border: 1px solid var(--line);
    font-size: 0.83rem; color: var(--muted); white-space: pre-wrap;
  }
  .status.ok { border-color: rgba(74, 222, 128, 0.35); color: #bbf7d0; }
  .status.err { border-color: rgba(248, 113, 113, 0.45); color: #fecaca; }
  .codex-card { margin-top: 14px; }
  .codex-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; align-items: end; }
  textarea#codexThemeOut {
    width: 100%; margin-top: 10px; background: rgba(10, 18, 36, 0.85); color: #dbe7ff;
    border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px;
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; resize: vertical;
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1 data-i18n="title">WE Wallpaper Bridge</h1>
      <div class="sub" data-i18n="sub"></div>
    </div>
    <div class="bar">
      <div id="langSeg" class="seg">
        <button type="button" data-lang="auto" data-i18n="langAuto"></button>
        <button type="button" data-lang="zh">中文</button>
        <button type="button" data-lang="en">EN</button>
      </div>
      <select id="wallpaperSelect"></select>
      <button id="applyBtn" class="primary" data-i18n="applyBtn"></button>
      <button id="resetBtn" data-i18n="resetBtn"></button>
    </div>
  </header>

  <div class="grid">
    <section class="card">
      <h2 data-i18n="cardMode"></h2>
      <div class="row">
        <div class="label"><span data-i18n="modeLabel"></span></div>
        <select id="modeSelect" style="width:100%;max-width:none;">
          <option value="style_companion" data-i18n="modeCompanion"></option>
          <option value="exact_clone" data-i18n="modeClone"></option>
        </select>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="cardOpacity"></span><span class="val" id="v_cardOpacity"></span></div>
        <input id="cardOpacity" type="range" min="0" max="1" step="0.01"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="sidebarOpacity"></span><span class="val" id="v_sidebarOpacity"></span></div>
        <input id="sidebarOpacity" type="range" min="0" max="1" step="0.01"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="homeOpacity"></span><span class="val" id="v_homeOpacity"></span></div>
        <input id="homeOpacity" type="range" min="0.05" max="1" step="0.01"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="chatOpacity"></span><span class="val" id="v_chatOpacity"></span></div>
        <input id="chatOpacity" type="range" min="0.05" max="1" step="0.01"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="chatColumnOpacity"></span><span class="val" id="v_chatColumnOpacity"></span></div>
        <input id="chatColumnOpacity" type="range" min="0" max="1" step="0.01"/>
      </div>
    </section>

    <section class="card">
      <h2 data-i18n="cardMotion"></h2>
      <label class="toggle"><span data-i18n="motionEnabled"></span><input id="motionEnabled" type="checkbox"/></label>
      <div class="row">
        <div class="label"><span data-i18n="motionIntensity"></span><span class="val" id="v_motionIntensity"></span></div>
        <input id="motionIntensity" type="range" min="0" max="1" step="0.05"/>
      </div>
      <label class="toggle"><span data-i18n="chatBackgroundEnabled"></span><input id="chatBackgroundEnabled" type="checkbox"/></label>
      <label class="toggle"><span data-i18n="chatMotionEnabled"></span><input id="chatMotionEnabled" type="checkbox"/></label>
      <div class="row">
        <div class="label"><span data-i18n="chatMotionIntensity"></span><span class="val" id="v_chatMotionIntensity"></span></div>
        <input id="chatMotionIntensity" type="range" min="0" max="1" step="0.05"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="chatEffectStyle"></span></div>
        <select id="chatEffectStyle" style="width:100%;max-width:none;">
          <option value="aurora_motes" data-i18n="styleAurora"></option>
          <option value="particles" data-i18n="styleParticles"></option>
          <option value="streams" data-i18n="styleStreams"></option>
          <option value="minimal" data-i18n="styleMinimal"></option>
        </select>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="chatLayout"></span></div>
        <select id="chatLayout" style="width:100%;max-width:none;">
          <option value="fullscreen" data-i18n="layoutFullscreen"></option>
          <option value="aligned" data-i18n="layoutAligned"></option>
        </select>
      </div>
    </section>

    <section class="card">
      <h2 data-i18n="cardFrame"></h2>
      <div class="row">
        <div class="label"><span data-i18n="qualityMode"></span></div>
        <select id="qualityMode" style="width:100%;max-width:none;">
          <option value="hd_animated" data-i18n="qualityHd"></option>
          <option value="ultra_hd" data-i18n="qualityUltra"></option>
        </select>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="fitMode"></span></div>
        <select id="fitMode" style="width:100%;max-width:none;">
          <option value="contain" data-i18n="fitContain"></option>
          <option value="cover" data-i18n="fitCover"></option>
        </select>
      </div>
      <label class="toggle"><span data-i18n="scaleEnabled"></span><input id="scaleEnabled" type="checkbox"/></label>
      <div class="row">
        <div class="label"><span data-i18n="zoom"></span><span class="val" id="v_zoom"></span></div>
        <input id="zoom" type="range" min="0.5" max="3" step="0.05"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="focusX"></span><span class="val" id="v_focusX"></span></div>
        <input id="focusX" type="range" min="0" max="100" step="1"/>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="focusY"></span><span class="val" id="v_focusY"></span></div>
        <input id="focusY" type="range" min="0" max="100" step="1"/>
      </div>
    </section>
  </div>

  <section class="card codex-card">
    <h2 data-i18n="cardCodex"></h2>
    <div class="codex-row">
      <div class="row">
        <div class="label"><span data-i18n="codexCodeTheme"></span></div>
        <select id="codexCodeTheme" style="width:100%;max-width:none;">
          <option value="auto" data-i18n="codexAuto"></option>
          <option value="codex">codex</option>
          <option value="tokyo-night">tokyo-night</option>
          <option value="nord">nord</option>
          <option value="catppuccin">catppuccin</option>
          <option value="dracula">dracula</option>
          <option value="rose-pine">rose-pine</option>
          <option value="everforest">everforest</option>
          <option value="gruvbox">gruvbox</option>
          <option value="solarized">solarized</option>
          <option value="github">github</option>
          <option value="one">one</option>
        </select>
      </div>
      <div class="row">
        <div class="label"><span data-i18n="codexContrast"></span><span class="val" id="v_codexContrast">50</span></div>
        <input id="codexContrast" type="range" min="0" max="100" step="1" value="50"/>
      </div>
      <div>
        <label class="toggle"><span data-i18n="codexOpaque"></span><input id="codexOpaqueWindows" type="checkbox"/></label>
        <label class="toggle"><span data-i18n="codexApplyCli"></span><input id="codexApplyCli" type="checkbox"/></label>
      </div>
    </div>
    <div class="bar" style="margin-top:10px;">
      <button id="codexSyncBtn" type="button" class="primary" data-i18n="codexSyncBtn"></button>
      <button id="codexCopyBtn" type="button" data-i18n="codexCopyBtn"></button>
    </div>
    <textarea id="codexThemeOut" rows="3" readonly></textarea>
  </section>

  <div id="status" class="status"></div>
</div>
<script>
const I18N = {
  zh: {
    htmlLang: "zh-CN",
    title: "WE Wallpaper Bridge 控制面板",
    sub: "拖动滑块约 250ms 后自动写入主题插件（仅本机 127.0.0.1）",
    langAuto: "自动",
    applyBtn: "同步应用",
    resetBtn: "重置默认",
    followCurrent: "跟随 WE 当前壁纸",
    cardMode: "模式与透明度",
    modeLabel: "渲染模式",
    modeCompanion: "风格联动配套（默认）",
    modeClone: "一比一复刻（三级降级）",
    cardOpacity: "输入框 / 卡片透明度 (cardOpacity)",
    sidebarOpacity: "侧边栏透明度 (sidebarOpacity)",
    homeOpacity: "首页壁纸透明度 (homeOpacity)",
    chatOpacity: "对话背景透明度 (chatOpacity)",
    chatColumnOpacity: "对话柔雾强度 (chatColumnOpacity)",
    cardMotion: "动效与对话布局",
    motionEnabled: "启用总动效",
    motionIntensity: "首页/主强度 (motionIntensity)",
    chatBackgroundEnabled: "保留对话背景",
    chatMotionEnabled: "启用对话独立动效",
    chatMotionIntensity: "对话动效强度 (chatMotionIntensity)",
    chatEffectStyle: "对话动效风格",
    styleAurora: "极光 + 流光 + 光粒 (aurora_motes)",
    styleParticles: "密集光斑星尘 (particles)",
    styleStreams: "流动光带掠影 (streams)",
    styleMinimal: "极简微光 (minimal)",
    chatLayout: "对话背景布局",
    layoutFullscreen: "全屏铺满 (fullscreen)",
    layoutAligned: "与输入框同宽 (aligned)",
    cardFrame: "构图与缩放（一比一复刻）",
    qualityMode: "清晰度方案 (qualityMode)",
    qualityHd: "高清动效 (1080p SVG)",
    qualityUltra: "超清原画 (4K raster)",
    fitMode: "显示适配模式 (fitMode)",
    fitContain: "原比例完整显示 (contain)",
    fitCover: "铺满裁切 (cover)",
    scaleEnabled: "允许缩放原图 (scaleEnabled)",
    zoom: "缩放比例 (zoom)",
    focusX: "水平显示区域 (focusX)",
    focusY: "垂直显示区域 (focusY)",
    loading: "正在加载本机配置…",
    syncing: "正在写入主题插件…",
    synced: "已同步",
    syncFail: "同步失败：",
    connected: "已连接本机 WE",
    loadFail: "加载失败：",
    resetting: "正在重置默认参数…",
    resetDone: "已恢复默认并重新同步。",
    resetFail: "重置失败：",
    cardCodex: "Codex Desktop / CLI 主题",
    codexCodeTheme: "语法高亮基线 (codeThemeId)",
    codexAuto: "自动匹配壁纸色相 (auto)",
    codexContrast: "对比度 (contrast)",
    codexOpaque: "不透明窗口 (opaqueWindows)",
    codexApplyCli: "同时写入 config.toml 的 [tui] theme",
    codexSyncBtn: "生成 Codex 主题",
    codexCopyBtn: "复制 codex-theme-v1",
    codexSynced: "已生成 Codex 主题：",
    codexCopied: "已复制 codex-theme-v1 到剪贴板。",
    codexCopyEmpty: "请先点击「生成 Codex 主题」。",
    codexSyncFail: "Codex 主题生成失败："
  },
  en: {
    htmlLang: "en",
    title: "WE Wallpaper Bridge Panel",
    sub: "Changes write to the theme plugin ~250ms after dragging (127.0.0.1 only)",
    langAuto: "Auto",
    applyBtn: "Apply",
    resetBtn: "Reset defaults",
    followCurrent: "Follow active WE wallpaper",
    cardMode: "Mode & Opacity",
    modeLabel: "Render mode",
    modeCompanion: "Style Companion (default)",
    modeClone: "1:1 Clone (3-tier fallback)",
    cardOpacity: "Composer / card opacity (cardOpacity)",
    sidebarOpacity: "Sidebar opacity (sidebarOpacity)",
    homeOpacity: "Home wallpaper opacity (homeOpacity)",
    chatOpacity: "Chat background opacity (chatOpacity)",
    chatColumnOpacity: "Chat soft-veil opacity (chatColumnOpacity)",
    cardMotion: "Motion & Chat Layout",
    motionEnabled: "Enable master motion",
    motionIntensity: "Home / master intensity (motionIntensity)",
    chatBackgroundEnabled: "Keep chat background",
    chatMotionEnabled: "Enable independent chat motion",
    chatMotionIntensity: "Chat motion intensity (chatMotionIntensity)",
    chatEffectStyle: "Chat effect style",
    styleAurora: "Aurora + streams + motes (aurora_motes)",
    styleParticles: "Particles (particles)",
    styleStreams: "Light streams (streams)",
    styleMinimal: "Minimal (minimal)",
    chatLayout: "Chat background layout",
    layoutFullscreen: "Fullscreen (fullscreen)",
    layoutAligned: "Aligned to input (aligned)",
    cardFrame: "Framing & Zoom (1:1 Clone)",
    qualityMode: "Quality mode (qualityMode)",
    qualityHd: "HD Animated (1080p SVG)",
    qualityUltra: "Ultra HD (4K raster)",
    fitMode: "Fit mode (fitMode)",
    fitContain: "Original ratio (contain)",
    fitCover: "Fill & crop (cover)",
    scaleEnabled: "Allow image zoom (scaleEnabled)",
    zoom: "Zoom (zoom)",
    focusX: "Horizontal focus (focusX)",
    focusY: "Vertical focus (focusY)",
    loading: "Loading local config…",
    syncing: "Writing theme plugin…",
    synced: "Synced",
    syncFail: "Sync failed: ",
    connected: "Connected to local WE",
    loadFail: "Load failed: ",
    resetting: "Resetting to defaults…",
    resetDone: "Defaults restored and re-synced.",
    resetFail: "Reset failed: ",
    cardCodex: "Codex Desktop / CLI Theme",
    codexCodeTheme: "Syntax baseline (codeThemeId)",
    codexAuto: "Auto-match wallpaper hue (auto)",
    codexContrast: "Contrast (contrast)",
    codexOpaque: "Opaque window (opaqueWindows)",
    codexApplyCli: "Also set [tui] theme in config.toml",
    codexSyncBtn: "Sync Codex Theme",
    codexCopyBtn: "Copy codex-theme-v1",
    codexSynced: "Codex theme ready: ",
    codexCopied: "Copied codex-theme-v1 string to clipboard.",
    codexCopyEmpty: "Generate a Codex theme first.",
    codexSyncFail: "Codex sync failed: "
  }
};

const $ = (id) => document.getElementById(id);
const pctKeys = ["cardOpacity","sidebarOpacity","homeOpacity","chatOpacity","chatColumnOpacity","motionIntensity","chatMotionIntensity","focusX","focusY"];
let timer = null;
let selectedTarget = "";
let languagePref = "auto";
let systemLocale = "";
let wallpapersCache = [];

function resolveLang() {
  if (languagePref === "zh" || languagePref === "en") return languagePref;
  const loc = systemLocale || navigator.language || "en";
  return /^zh/i.test(loc) ? "zh" : "en";
}

function t() {
  return I18N[resolveLang()];
}

function applyLang() {
  const s = t();
  document.documentElement.lang = s.htmlLang;
  document.title = s.title;
  for (const node of document.querySelectorAll("[data-i18n]")) {
    node.textContent = s[node.getAttribute("data-i18n")] || "";
  }
  for (const btn of document.querySelectorAll("#langSeg button")) {
    btn.className = btn.getAttribute("data-lang") === languagePref ? "active" : "";
  }
  const sel = $("wallpaperSelect");
  if (sel && sel.options.length > 0 && sel.options[0].value === "") {
    sel.options[0].textContent = s.followCurrent;
  }
}

function setStatus(text, kind) {
  const el = $("status");
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

function updateReadouts() {
  for (const k of pctKeys) {
    const val = Number($(k).value);
    $("v_" + k).textContent = k.startsWith("focus") ? Math.round(val) + "%" : Math.round(val * 100) + "%";
  }
  $("v_zoom").textContent = Number($("zoom").value).toFixed(2) + "×";
}

function fillForm(state) {
  const v = state.visual || {};
  if (typeof state.systemLocale === "string") systemLocale = state.systemLocale;
  if (typeof v.language === "string") languagePref = v.language;
  $("modeSelect").value = state.cloneModeEnabled ? "exact_clone" : "style_companion";
  for (const k of ["cardOpacity","sidebarOpacity","homeOpacity","chatOpacity","chatColumnOpacity","motionIntensity","chatMotionIntensity","zoom","focusX","focusY"]) {
    if (v[k] !== undefined) $(k).value = String(v[k]);
  }
  for (const k of ["motionEnabled","chatBackgroundEnabled","chatMotionEnabled","scaleEnabled"]) {
    $(k).checked = Boolean(v[k]);
  }
  $("chatEffectStyle").value = v.chatEffectStyle || "aurora_motes";
  $("chatLayout").value = v.chatLayout || "fullscreen";
  $("qualityMode").value = v.qualityMode || "hd_animated";
  $("fitMode").value = v.fitMode || "contain";
  updateReadouts();

  const sel = $("wallpaperSelect");
  if (sel.options.length === 0) {
    wallpapersCache = state.wallpapers || [];
    const curOpt = document.createElement("option");
    curOpt.value = "";
    curOpt.textContent = t().followCurrent;
    sel.appendChild(curOpt);
    for (const wp of wallpapersCache) {
      const opt = document.createElement("option");
      opt.value = wp.id;
      opt.textContent = wp.title + " (" + wp.type + ")";
      sel.appendChild(opt);
    }
  }
  if (selectedTarget) sel.value = selectedTarget;
  applyLang();
}

function collectPayload() {
  return {
    cloneModeEnabled: $("modeSelect").value === "exact_clone",
    target: $("wallpaperSelect").value || undefined,
    visual: {
      language: languagePref,
      motionEnabled: $("motionEnabled").checked,
      motionIntensity: Number($("motionIntensity").value),
      chatBackgroundEnabled: $("chatBackgroundEnabled").checked,
      chatMotionEnabled: $("chatMotionEnabled").checked,
      chatMotionIntensity: Number($("chatMotionIntensity").value),
      chatEffectStyle: $("chatEffectStyle").value,
      chatLayout: $("chatLayout").value,
      qualityMode: $("qualityMode").value,
      homeOpacity: Number($("homeOpacity").value),
      chatOpacity: Number($("chatOpacity").value),
      chatColumnOpacity: Number($("chatColumnOpacity").value),
      cardOpacity: Number($("cardOpacity").value),
      sidebarOpacity: Number($("sidebarOpacity").value),
      fitMode: $("fitMode").value,
      scaleEnabled: $("scaleEnabled").checked,
      zoom: Number($("zoom").value),
      focusX: Number($("focusX").value),
      focusY: Number($("focusY").value)
    }
  };
}

async function applySettings() {
  $("applyBtn").disabled = true;
  setStatus(t().syncing);
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(collectPayload())
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    const applied = data.applied || {};
    const extra = applied.cloneTier ? " | tier=" + applied.cloneTier : "";
    const notice = applied.fallbackNotice ? "\\n" + applied.fallbackNotice : "";
    setStatus(t().synced + " (" + data.mode + extra + ")" + notice, "ok");
  } catch (err) {
    setStatus(t().syncFail + err.message, "err");
  } finally {
    $("applyBtn").disabled = false;
  }
}

function scheduleApply() {
  updateReadouts();
  clearTimeout(timer);
  timer = setTimeout(applySettings, 250);
}

async function loadState() {
  applyLang();
  setStatus(t().loading);
  try {
    const res = await fetch("/api/state");
    const data = await res.json();
    fillForm(data);
    const active = data.current?.monitors?.Monitor0?.wallpaper;
    setStatus(t().connected + (active ? ": " + active.title + " (" + active.id + ")" : ""), "ok");
  } catch (err) {
    setStatus(t().loadFail + err.message, "err");
  }
}

for (const btn of document.querySelectorAll("#langSeg button")) {
  btn.addEventListener("click", () => {
    languagePref = btn.getAttribute("data-lang");
    applyLang();
    scheduleApply();
  });
}
$("wallpaperSelect").addEventListener("change", () => { selectedTarget = $("wallpaperSelect").value; scheduleApply(); });
for (const el of document.querySelectorAll("input, select")) {
  if (el.id === "wallpaperSelect" || el.id.startsWith("codex")) continue;
  el.addEventListener(el.type === "range" ? "input" : "change", scheduleApply);
}
$("codexContrast").addEventListener("input", () => {
  $("v_codexContrast").textContent = $("codexContrast").value;
});
$("codexSyncBtn").addEventListener("click", async () => {
  $("codexSyncBtn").disabled = true;
  setStatus(t().syncing);
  try {
    const res = await fetch("/api/codex/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: $("wallpaperSelect").value || undefined,
        codeThemeId: $("codexCodeTheme").value,
        contrast: Number($("codexContrast").value),
        opaqueWindows: $("codexOpaqueWindows").checked,
        applyCliConfig: $("codexApplyCli").checked
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    $("codexThemeOut").value = data.codexThemeString || "";
    setStatus(t().codexSynced + data.codeThemeId + " (" + data.variant + ")", "ok");
  } catch (err) {
    setStatus(t().codexSyncFail + err.message, "err");
  } finally {
    $("codexSyncBtn").disabled = false;
  }
});
$("codexCopyBtn").addEventListener("click", async () => {
  const txt = $("codexThemeOut").value;
  if (!txt) {
    setStatus(t().codexCopyEmpty, "err");
    return;
  }
  try {
    await navigator.clipboard.writeText(txt);
    setStatus(t().codexCopied, "ok");
  } catch {
    $("codexThemeOut").select();
    document.execCommand("copy");
    setStatus(t().codexCopied, "ok");
  }
});
$("applyBtn").addEventListener("click", () => { clearTimeout(timer); applySettings(); });
$("resetBtn").addEventListener("click", async () => {
  clearTimeout(timer);
  setStatus(t().resetting);
  const res = await fetch("/api/reset", { method: "POST" });
  const data = await res.json();
  if (res.ok) {
    fillForm(data);
    setStatus(t().resetDone, "ok");
  } else {
    setStatus(t().resetFail + (data.error || res.status), "err");
  }
});

loadState();
</script>
</body>
</html>`;

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return ALLOWED_ORIGIN_RE.test(origin);
}

export function createControlPanelServer(options = {}) {
  const host = options.host || "127.0.0.1";
  const callTool = createToolHandler({
    installDir: options.installDir,
    statePath: options.statePath,
    themeDir: options.themeDir,
    codexHome: options.codexHome,
    encoder: options.encoder,
    disableSampling: options.disableSampling
  });

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(HTML_UI);
      return;
    }

    if (req.method === "GET" && urlPath === "/api/state") {
      try {
        const state = getBridgeState(options.statePath);
        const env = locateWallpaperEngine({ installDir: options.installDir });
        const current = getCurrentWallpapers(env);
        const catalog = listLocalWallpapers(env, { limit: 100, offset: 0 });
        sendJson(res, 200, {
          mode: state.mode,
          cloneModeEnabled: state.cloneModeEnabled,
          visual: state.visual,
          systemLocale: Intl.DateTimeFormat().resolvedOptions().locale || "en",
          lastSync: state.lastSync,
          current,
          wallpapers: catalog.items.map((w) => ({ id: w.id, title: w.title, type: w.type, source: w.source }))
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/codex/sync") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await callTool("sync_codex_theme", {
          target: typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined,
          variant: body.variant,
          codeThemeId: body.codeThemeId,
          contrast: body.contrast,
          opaqueWindows: typeof body.opaqueWindows === "boolean" ? body.opaqueWindows : false,
          writeCliTheme: true,
          applyCliConfig: Boolean(body.applyCliConfig)
        });
        sendJson(res, 200, result);
      } catch (err) {
        const code = err?.statusCode || 500;
        sendJson(res, code, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && (urlPath === "/api/settings" || urlPath === "/api/reset")) {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = urlPath === "/api/reset" ? { visual: defaultVisualSettings() } : await readJsonBody(req);
        if (typeof body.cloneModeEnabled === "boolean") {
          await callTool("set_clone_mode", { enabled: body.cloneModeEnabled, applyNow: false });
        }
        const visualPatch = urlPath === "/api/reset" ? defaultVisualSettings() : body.visual || {};
        const nextState = updateVisualSettings(visualPatch, options.statePath);
        const applied = await callTool("sync_companion_background", {
          mode: nextState.mode,
          target: typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined,
          provider: "procedural"
        });
        sendJson(res, 200, {
          mode: nextState.mode,
          cloneModeEnabled: nextState.cloneModeEnabled,
          visual: nextState.visual,
          applied
        });
      } catch (err) {
        const code = err?.statusCode || 500;
        sendJson(res, code, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  });

  return { server, host };
}

function parsePort(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port" && argv[i + 1]) {
      const p = Number(argv[i + 1]);
      if (Number.isInteger(p) && p > 0 && p < 65536) return p;
    }
  }
  return Number(process.env.WE_BRIDGE_PANEL_PORT) || 43196;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = parsePort(process.argv.slice(2));
  const { server, host } = createControlPanelServer();
  server.listen(port, host, () => {
    console.log(`WE Wallpaper Bridge panel listening on http://${host}:${port}`);
    console.log("Press Ctrl+C to stop.");
  });
}
