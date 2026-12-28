import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { defaultVisualSettings, getBridgeState, updateVisualSettings } from "./bridge-state.mjs";
import {
  PRESET_OVERLAY_APPS,
  listRunningOverlayApps,
  readCodexOverlayConfig,
  writeCodexOverlayConfig
} from "./codex-overlay.mjs";
import { createToolHandler } from "./mcp-server.mjs";
import { resolveHighResSourceImage } from "./tex-extractor.mjs";
import { importLocalImageWallpaper } from "./wallpaper-importer.mjs";
import { findLocalWallpaper, getCurrentWallpapers, listLocalWallpapers } from "./we-catalog.mjs";
import { locateWallpaperEngine } from "./we-locator.mjs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_IMPORT_BODY_BYTES = 24 * 1024 * 1024;
const MAX_THUMB_BYTES = 6 * 1024 * 1024;
const ALLOWED_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;

const HTML_UI = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>WE Wallpaper Bridge</title>
<style>
  :root {
    --bg: #0b1120;
    --surface: #131c31;
    --surface-alt: #1b2742;
    --line: rgba(215, 232, 255, 0.30);
    --glass-bg: linear-gradient(155deg, rgba(255, 255, 255, 0.10) 0%, rgba(16, 26, 52, 0.18) 100%);
    --glass-pop-bg: linear-gradient(160deg, rgba(24, 36, 68, 0.44) 0%, rgba(12, 18, 36, 0.34) 100%);
    --glass-specular: rgba(255, 255, 255, 0.42);
    --glass-shadow: 0 12px 32px rgba(2, 6, 18, 0.28), inset 0 1px 0 var(--glass-specular), inset 0 -1px 0 rgba(175, 215, 255, 0.22);
    --glass-pop-shadow: 0 24px 56px rgba(2, 6, 18, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.42), inset 0 -1px 0 rgba(175, 215, 255, 0.22);
    --fg: #eaf0ff;
    --muted: #9db0d4;
    --accent: #6ea2ff;
    --accent2: #9b87f5;
    --ok: #4ade80;
    --warn: #fbbf24;
    --err: #f87171;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font: 12.5px/1.45 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    background: radial-gradient(circle at 18% 8%, #182b56 0%, var(--bg) 52%, #070b15 100%);
    color: var(--fg);
    min-height: 100vh;
    padding: 16px;
  }
  .shell { max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
  .topbar {
    position: relative; z-index: 100;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    padding: 11px 14px; border-radius: 14px; background: var(--glass-bg);
    border: 1px solid var(--line);
    backdrop-filter: blur(24px) saturate(200%) brightness(1.06);
    -webkit-backdrop-filter: blur(24px) saturate(200%) brightness(1.06);
    box-shadow: var(--glass-shadow);
  }
  .brand { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .brand h1 { margin: 0; font-size: 14.5px; font-weight: 700; }
  .brand .sub { font-size: 11px; color: var(--muted); }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  button {
    font: inherit; color: var(--fg); background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line);
    border-radius: 9px; padding: 6px 10px; cursor: pointer;
    backdrop-filter: blur(14px) saturate(180%);
    -webkit-backdrop-filter: blur(14px) saturate(180%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24);
  }
  button:hover:not(:disabled) { filter: brightness(1.1); }
  button:disabled { opacity: 0.52; cursor: not-allowed; }
  button.primary {
    background: linear-gradient(135deg, rgba(110, 162, 255, 0.95), rgba(155, 135, 245, 0.92));
    color: #091124; border-color: rgba(255, 255, 255, 0.36); font-weight: 700; padding: 6px 14px;
    box-shadow: 0 6px 18px rgba(110, 162, 255, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.48);
  }
  .seg, .pill-seg { display: flex; flex-wrap: wrap; gap: 4px; }
  .seg button, .pill-seg button {
    padding: 4px 9px; font-size: 11px; border-radius: 8px;
    background: rgba(12, 18, 36, 0.44); color: var(--muted);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
  }
  .seg button.active, .pill-seg button.active {
    background: linear-gradient(135deg, rgba(110, 162, 255, 0.94), rgba(155, 135, 245, 0.88));
    color: #091124; border-color: rgba(255, 255, 255, 0.32); font-weight: 650;
    box-shadow: 0 4px 12px rgba(110, 162, 255, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.45);
  }
  .wp-picker { position: relative; }
  .wp-trigger {
    min-width: 190px; max-width: 260px; display: inline-flex; align-items: center;
    justify-content: space-between; gap: 8px; text-align: left;
  }
  .wp-trigger-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wp-pop {
    position: absolute; top: calc(100% + 6px); right: 0; width: 320px; max-width: min(340px, calc(100vw - 28px)); max-height: 360px; z-index: 200;
    border-radius: 14px; background: var(--glass-pop-bg); border: 1px solid var(--line);
    backdrop-filter: blur(28px) saturate(200%) brightness(1.06);
    -webkit-backdrop-filter: blur(28px) saturate(200%) brightness(1.06);
    box-shadow: var(--glass-pop-shadow); padding: 8px; display: none;
    flex-direction: column; gap: 7px;
  }
  .wp-pop.open { display: flex; }
  .wp-search {
    width: 100%; font: inherit; color: var(--fg); background: rgba(8, 12, 24, 0.78);
    border: 1px solid var(--line); border-radius: 8px; padding: 6px 9px; outline: none;
  }
  .wp-search:focus { border-color: var(--accent); }
  .wp-list { max-height: 240px; overflow-y: auto; overscroll-behavior: contain; padding-right: 2px; display: flex; flex-direction: column; gap: 3px; scrollbar-color: rgba(145, 175, 225, 0.42) transparent; }
  .wp-list::-webkit-scrollbar { width: 6px; }
  .wp-list::-webkit-scrollbar-thumb { background: rgba(145, 175, 225, 0.36); border-radius: 999px; }
  .wp-list::-webkit-scrollbar-track { background: transparent; }
  .wp-item {
    width: 100%; text-align: left; padding: 6px 8px; border-radius: 7px; background: transparent;
    border: 1px solid transparent; display: flex; justify-content: space-between; align-items: center;
    gap: 8px; font-size: 11.5px;
  }
  .wp-item:hover { background: var(--surface-alt); }
  .wp-item.active { background: rgba(110, 162, 255, 0.18); border-color: var(--accent); }
  .wp-item-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wp-tag { font-size: 10px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 1px 6px; flex-shrink: 0; }
  .view-panel { display: none; flex-direction: column; gap: 12px; }
  .view-panel.active { display: flex; }
  .preview-card {
    position: relative; z-index: 1;
    border-radius: 14px; background: var(--glass-bg); border: 1px solid var(--line);
    backdrop-filter: blur(22px) saturate(185%) brightness(1.04);
    -webkit-backdrop-filter: blur(22px) saturate(185%) brightness(1.04);
    box-shadow: var(--glass-shadow);
    padding: 10px; display: flex; flex-direction: column; gap: 8px;
  }
  .preview-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .stage-wrap {
    display: flex; justify-content: center; background: rgba(0, 0, 0, 0.28);
    border-radius: 10px; padding: 10px; border: 1px solid var(--line);
  }
  .stage {
    position: relative; width: 100%; max-width: 780px; aspect-ratio: 16 / 9;
    border-radius: 10px; overflow: hidden; border: 1px solid var(--line); background: #0c132a;
  }
  .stage-bg-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .codex-win {
    position: absolute; inset: 7% 6%; border-radius: 14px; border: 1px solid rgba(255,255,255,0.28);
    display: grid; grid-template-columns: 24% 1fr; overflow: hidden;
    box-shadow: 0 24px 54px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(165,205,255,0.14);
    backdrop-filter: blur(26px) saturate(195%) brightness(1.05);
    -webkit-backdrop-filter: blur(26px) saturate(195%) brightness(1.05);
  }
  .codex-win::before {
    content: ""; position: absolute; inset: 0 0 56% 0; pointer-events: none; z-index: 0;
    background: linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.02) 68%, transparent 100%);
  }
  .codex-sb, .codex-main { position: relative; z-index: 1; }
  .codex-sb { border-right: 1px solid rgba(255,255,255,0.18); padding: 12px 10px; display: flex; flex-direction: column; gap: 8px; }
  .codex-sb-title { font-size: 11.5px; font-weight: 700; opacity: 0.94; }
  .codex-sb-item { font-size: 10.5px; padding: 5px 8px; border-radius: 8px; opacity: 0.88; }
  .codex-main { padding: 12px 16px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
  .codex-hdr { display: flex; justify-content: space-between; align-items: center; }
  .codex-badge { font-size: 10px; font-weight: 650; padding: 2px 8px; border-radius: 999px; box-shadow: inset 0 1px 0 rgba(255,255,255,0.22); }
  .codex-diff {
    border-radius: 10px; padding: 8px 10px; font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.18);
    backdrop-filter: blur(14px) saturate(160%); -webkit-backdrop-filter: blur(14px) saturate(160%);
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.2);
  }
  .codex-input {
    border-radius: 10px; padding: 8px 11px; font-size: 11px; border: 1px solid rgba(255,255,255,0.24);
    background: linear-gradient(155deg, rgba(255,255,255,0.12), rgba(0,0,0,0.16));
    backdrop-filter: blur(16px) saturate(175%); -webkit-backdrop-filter: blur(16px) saturate(175%);
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.26);
    display: flex; justify-content: space-between; align-items: center;
  }
  .codex-send { width: 18px; height: 18px; border-radius: 999px; }
  .grid { position: relative; z-index: 1; display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
  .ovl-img {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    pointer-events: none; z-index: 6; transition: opacity 0.12s ease;
  }
  .codex-fx {
    position: absolute; inset: 0; pointer-events: none; overflow: hidden;
    z-index: 7; mix-blend-mode: screen; transition: opacity 0.15s ease;
  }
  .codex-fx .orb {
    position: absolute; border-radius: 999px; filter: blur(34px);
    animation: weDrift 9s ease-in-out infinite alternate;
  }
  .codex-fx .orb.b { animation-duration: 12s; animation-direction: alternate-reverse; }
  .codex-fx[data-style="streams"] .orb { opacity: 0.18; }
  .codex-fx[data-style="minimal"] .orb { opacity: 0.6; }
  .codex-fx .mote {
    position: absolute; border-radius: 999px; opacity: 0;
    animation: weFloat 6.5s ease-in-out infinite;
    box-shadow: 0 0 10px 2px currentColor;
  }
  .codex-fx[data-style="aurora_motes"] .mote { opacity: 0.62; }
  .codex-fx[data-style="particles"] .mote { opacity: 0.95; }
  .codex-fx[data-style="minimal"] .mote { opacity: 0.25; }
  .codex-fx[data-style="streams"] .mote { opacity: 0.35; }
  .codex-fx .beam {
    position: absolute; top: -30%; width: 18%; height: 170%; opacity: 0;
    transform: rotate(22deg); filter: blur(12px);
    animation: weSweep 7.5s linear infinite;
  }
  .codex-fx[data-style="streams"] .beam { opacity: 0.55; }
  @keyframes weDrift {
    0% { transform: translate(-8%, -6%) scale(0.92); }
    100% { transform: translate(12%, 10%) scale(1.14); }
  }
  @keyframes weFloat {
    0% { transform: translateY(12px) scale(0.85); }
    50% { transform: translateY(-18px) scale(1.15); }
    100% { transform: translateY(12px) scale(0.85); }
  }
  @keyframes weSweep {
    0% { left: -30%; }
    100% { left: 125%; }
  }
  .swatches { display: inline-flex; gap: 4px; align-items: center; vertical-align: middle; margin-left: 6px; }
  .swatch { width: 12px; height: 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.45); display: inline-block; }
  .card {
    background: var(--glass-bg); border: 1px solid var(--line); border-radius: 14px;
    padding: 12px 14px; display: flex; flex-direction: column; gap: 9px;
    backdrop-filter: blur(22px) saturate(185%) brightness(1.04);
    -webkit-backdrop-filter: blur(22px) saturate(185%) brightness(1.04);
    box-shadow: var(--glass-shadow);
  }
  .card h2 { margin: 0; font-size: 12.5px; font-weight: 700; }
  .row { display: flex; flex-direction: column; gap: 4px; }
  .label { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--muted); }
  .val { color: var(--accent); font-weight: 650; font-variant-numeric: tabular-nums; }
  input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; cursor: pointer; }
  .range-rec { position: relative; height: 6px; margin-top: 2px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
  .range-rec-band { position: absolute; top: 0; bottom: 0; left: 28.57%; width: 23.81%; border-radius: 999px; background: linear-gradient(90deg, rgba(74,222,128,0.55), rgba(56,189,248,0.6)); }
  .range-hint { font-size: 10.5px; color: var(--muted); display: flex; justify-content: space-between; gap: 6px; }
  .range-hint.warn { color: var(--warn); }
  .chip-list { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; font-size: 11px; padding: 4px 9px;
    border-radius: 999px; border: 1px solid var(--line); background: rgba(12, 18, 36, 0.48); color: var(--muted); cursor: pointer;
  }
  .chip.active {
    background: linear-gradient(135deg, rgba(110, 162, 255, 0.3), rgba(155, 135, 245, 0.28));
    color: var(--fg); border-color: rgba(145, 190, 255, 0.65);
  }
  .chip .chip-x { opacity: 0.72; font-size: 10px; }
  .text-in {
    font: inherit; color: var(--fg); background: rgba(8, 12, 24, 0.78);
    border: 1px solid var(--line); border-radius: 8px; padding: 6px 9px; outline: none; min-width: 120px; flex: 1;
  }
  .text-in:focus { border-color: var(--accent); }
  .run-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow-y: auto; }
  .run-item {
    display: flex; justify-content: space-between; align-items: center; gap: 8px; text-align: left;
    padding: 6px 9px; border-radius: 8px; border: 1px solid var(--line); background: rgba(10, 16, 32, 0.45); font-size: 11.5px;
  }
  .run-item.active { border-color: var(--accent); background: rgba(110, 162, 255, 0.16); }
  .run-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .run-sub { font-size: 10.5px; color: var(--muted); }
  .toggle { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; cursor: pointer; gap: 8px; }
  .toggle input { accent-color: var(--accent); width: 15px; height: 15px; cursor: pointer; }
  .color-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
  .color-item {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    padding: 5px 8px; border-radius: 8px; border: 1px solid var(--line); background: rgba(10, 16, 32, 0.45);
    font-size: 11px;
  }
  .color-item input[type="color"] {
    width: 28px; height: 22px; padding: 0; border: none; border-radius: 5px; background: transparent; cursor: pointer;
  }
  .stage-layer { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
  .stage-sb {
    position: absolute; left: 0; top: 0; bottom: 0; width: 18%; border-right: 1px solid rgba(255,255,255,0.18);
    padding: 10px 8px; display: flex; flex-direction: column; gap: 6px; z-index: 3;
    backdrop-filter: blur(18px) saturate(185%); -webkit-backdrop-filter: blur(18px) saturate(185%);
  }
  .sb-dot { height: 7px; border-radius: 4px; background: rgba(255,255,255,0.2); }
  .sb-dot.short { width: 65%; }
  .stage-ui {
    position: absolute; inset: 0 0 0 18%; display: flex; flex-direction: column;
    justify-content: flex-end; align-items: center; padding: 14px; gap: 8px; z-index: 2;
  }
  .home-pill {
    padding: 5px 14px; border-radius: 999px; font-size: 13px; font-weight: 600;
    backdrop-filter: blur(18px) saturate(185%); -webkit-backdrop-filter: blur(18px) saturate(185%);
    background: linear-gradient(155deg, rgba(255,255,255,0.14), rgba(18,27,54,0.28));
    border: 1px solid rgba(255,255,255,0.24);
    box-shadow: 0 8px 22px rgba(2,6,18,0.28), inset 0 1px 0 rgba(255,255,255,0.32);
  }
  .composer {
    width: 78%; border-radius: 11px; padding: 9px 12px; font-size: 11px;
    border: 1px solid rgba(205,224,255,0.24);
    backdrop-filter: blur(18px) saturate(185%); -webkit-backdrop-filter: blur(18px) saturate(185%);
    box-shadow: 0 10px 26px rgba(2,6,18,0.3), inset 0 1px 0 rgba(255,255,255,0.28);
    display: flex; justify-content: space-between; align-items: center;
  }
  .status {
    padding: 9px 12px; border-radius: 12px; background: var(--glass-bg);
    border: 1px solid var(--line); backdrop-filter: blur(20px) saturate(180%);
    -webkit-backdrop-filter: blur(20px) saturate(180%); box-shadow: var(--glass-shadow);
    font-size: 11.5px; color: var(--muted); white-space: pre-wrap;
  }
  .status.ok { border-color: rgba(74, 222, 128, 0.4); color: #bbf7d0; }
  .status.err { border-color: rgba(248, 113, 113, 0.45); color: #fecaca; }
  .app-strip {
    display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 7px 10px;
    border-radius: 12px; background: var(--glass-bg); border: 1px solid var(--line);
    backdrop-filter: blur(18px) saturate(180%); -webkit-backdrop-filter: blur(18px) saturate(180%);
    box-shadow: var(--glass-shadow); position: relative; z-index: 2;
  }
  .app-strip-lbl { font-size: 11px; color: var(--muted); margin-right: 2px; }
  .app-tab-badge { font-size: 9.5px; padding: 1px 5px; border-radius: 999px; background: rgba(74,222,128,0.2); color: #bbf7d0; }
</style>
</head>
<body>
<div class="shell">
  <div class="topbar">
    <div class="brand">
      <h1 data-i18n="title">WE Wallpaper Bridge</h1>
      <div class="sub" data-i18n="sub"></div>
    </div>
    <div class="actions">
      <div id="clientSeg" class="seg">
        <button type="button" data-client="codex">Codex</button>
        <button type="button" data-client="apps" data-i18n="tabApps"></button>
        <button type="button" data-client="antigravity">Antigravity</button>
      </div>
      <div id="langSeg" class="seg">
        <button type="button" data-lang="auto" data-i18n="langAuto"></button>
        <button type="button" data-lang="zh">中文</button>
        <button type="button" data-lang="en">EN</button>
      </div>
      <div class="wp-picker">
        <button id="wpTrigger" type="button" class="wp-trigger">
          <span id="wpTriggerText" class="wp-trigger-text"></span><span>▾</span>
        </button>
        <div id="wpPop" class="wp-pop">
          <input id="wpSearch" class="wp-search" type="text"/>
          <div id="wpFilterSeg" class="pill-seg">
            <button type="button" data-type="all" class="active" data-i18n="filterAll"></button>
            <button type="button" data-type="scene">scene</button>
            <button type="button" data-type="video">video</button>
            <button type="button" data-type="web">web</button>
            <button type="button" data-type="imported" data-i18n="filterImported"></button>
          </div>
          <div id="wpList" class="wp-list"></div>
        </div>
      </div>
      <input id="importFileInput" type="file" accept=".png,.jpg,.jpeg,.webp" style="display:none"/>
      <button id="importBtn" type="button" data-i18n="importBtn"></button>
    </div>
  </div>

  <div id="appTabStrip" class="app-strip"></div>

  <div id="codexView" class="view-panel">
    <div class="preview-card">
      <div class="preview-bar">
        <strong data-i18n="codexPreviewTitle"></strong>
        <div class="actions">
          <button id="codexResetPaletteBtn" type="button" data-i18n="codexResetPalette"></button>
          <button id="codexApplyBtn" type="button" class="primary" data-i18n="codexApplyBtn"></button>
        </div>
      </div>
      <div class="stage-wrap">
        <div id="codexStage" class="stage">
          <img id="codexBgImg" class="stage-bg-img" alt=""/>
          <div id="codexWin" class="codex-win">
            <div id="codexSb" class="codex-sb">
              <div class="codex-sb-title">Codex</div>
              <div id="codexSbActive" class="codex-sb-item">WE Wallpaper Bridge</div>
              <div class="codex-sb-item" data-i18n="mockThread"></div>
              <div class="codex-sb-item" data-i18n="mockSettings"></div>
            </div>
            <div class="codex-main">
              <div class="codex-hdr">
                <span style="font-weight:650;" data-i18n="mockCodexHeading"></span>
                <span id="codexSkillBadge" class="codex-badge">we-companion</span>
              </div>
              <div class="codex-diff">
                <div id="codexDiffAdd">+ theme = "we-companion"</div>
                <div id="codexDiffDel">- theme = "default"</div>
              </div>
              <div class="codex-input">
                <span style="opacity:0.78;" data-i18n="mockCodexInput"></span>
                <span id="codexSendDot" class="codex-send"></span>
              </div>
            </div>
            <img id="codexOvlImg" class="ovl-img" alt=""/>
            <div id="codexFx" class="codex-fx" data-style="aurora_motes">
              <div id="codexOrbA" class="orb" style="width:52%;height:52%;left:6%;top:6%;"></div>
              <div id="codexOrbB" class="orb b" style="width:48%;height:48%;right:4%;bottom:6%;"></div>
              <div class="mote" style="width:7px;height:7px;left:16%;top:28%;animation-delay:0s;"></div>
              <div class="mote" style="width:10px;height:10px;left:38%;top:68%;animation-delay:1.2s;"></div>
              <div class="mote" style="width:6px;height:6px;left:58%;top:22%;animation-delay:2.1s;"></div>
              <div class="mote" style="width:9px;height:9px;left:74%;top:54%;animation-delay:0.8s;"></div>
              <div class="mote" style="width:7px;height:7px;left:86%;top:32%;animation-delay:3.0s;"></div>
              <div class="mote" style="width:8px;height:8px;left:24%;top:80%;animation-delay:1.7s;"></div>
              <div class="beam" style="animation-delay:0s;"></div>
              <div class="beam" style="width:10%;animation-delay:2.6s;"></div>
              <div class="beam" style="width:14%;animation-delay:5.1s;"></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="grid">
      <section class="card">
        <h2 data-i18n="codexCardStyle"></h2>
        <div class="row">
          <div class="label"><span data-i18n="codexVariantLabel"></span></div>
          <div id="codexVariantSeg" class="pill-seg">
            <button type="button" data-variant="auto" class="active" data-i18n="langAuto"></button>
            <button type="button" data-variant="dark" data-i18n="variantDark"></button>
            <button type="button" data-variant="light" data-i18n="variantLight"></button>
          </div>
        </div>
        <label class="toggle"><span data-i18n="codexGlassLabel"></span><input id="codexTranslucent" type="checkbox" checked/></label>
        <div class="row">
          <div class="label"><span data-i18n="codexContrast"></span><span class="val" id="v_codexContrast">50</span></div>
          <input id="codexContrast" type="range" min="0" max="100" step="1" value="50"/>
        </div>
        <label class="toggle"><span data-i18n="codexApplyCli"></span><input id="codexApplyCli" type="checkbox" checked/></label>
        <label class="toggle"><span data-i18n="codexSwitchDesktop"></span><input id="codexSwitchDesktop" type="checkbox"/></label>
        <label class="toggle"><span data-i18n="codexOverlayEnabled"></span><input id="codexOverlayEnabled" type="checkbox" checked/></label>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayOpacity"></span><span class="val" id="v_codexOverlayOpacity">18%</span></div>
          <input id="codexOverlayOpacity" type="range" min="0" max="0.42" step="0.01" value="0.18"/>
          <div class="range-rec" aria-hidden="true"><div class="range-rec-band"></div></div>
          <div id="codexOverlayOpacityHint" class="range-hint"></div>
        </div>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayMask"></span><span class="val" id="v_codexOverlayMask">50%</span></div>
          <input id="codexOverlayMask" type="range" min="0" max="0.9" step="0.05" value="0.5"/>
          <div class="range-hint" data-i18n="codexOverlayMaskRec"></div>
        </div>
        <label class="toggle"><span data-i18n="codexOverlayMotion"></span><input id="codexOverlayMotion" type="checkbox" checked/></label>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayIntensity"></span><span class="val" id="v_codexOverlayIntensity">78%</span></div>
          <input id="codexOverlayIntensity" type="range" min="0" max="1" step="0.05" value="0.78"/>
        </div>
        <div class="row">
          <div class="label"><span data-i18n="chatEffectStyle"></span></div>
          <div id="codexStyleSeg" class="pill-seg">
            <button type="button" data-style="aurora_motes" class="active" data-i18n="styleAurora"></button>
            <button type="button" data-style="particles" data-i18n="styleParticles"></button>
            <button type="button" data-style="streams" data-i18n="styleStreams"></button>
            <button type="button" data-style="minimal" data-i18n="styleMinimal"></button>
          </div>
        </div>
      </section>

      <section class="card">
        <h2 data-i18n="codexCardColors"></h2>
        <div class="color-grid">
          <label class="color-item"><span data-i18n="colorSurface"></span><input id="codexColorSurface" type="color" value="#111625"/></label>
          <label class="color-item"><span data-i18n="colorInk"></span><input id="codexColorInk" type="color" value="#e7e9ee"/></label>
          <label class="color-item"><span data-i18n="colorAccent"></span><input id="codexColorAccent" type="color" value="#6ea2ff"/></label>
          <label class="color-item"><span data-i18n="colorSkill"></span><input id="codexColorSkill" type="color" value="#9b87f5"/></label>
        </div>
        <div class="row">
          <div class="label"><span data-i18n="codexCodeTheme"></span></div>
          <div id="codexCodeSeg" class="pill-seg">
            <button type="button" data-code="auto" class="active">auto</button>
            <button type="button" data-code="tokyo-night">tokyo-night</button>
            <button type="button" data-code="nord">nord</button>
            <button type="button" data-code="catppuccin">catppuccin</button>
            <button type="button" data-code="dracula">dracula</button>
            <button type="button" data-code="rose-pine">rose-pine</button>
            <button type="button" data-code="everforest">everforest</button>
            <button type="button" data-code="gruvbox">gruvbox</button>
            <button type="button" data-code="solarized">solarized</button>
            <button type="button" data-code="github">github</button>
            <button type="button" data-code="codex">codex</button>
          </div>
        </div>
      </section>
    </div>
  </div>

  <div id="appConfigView" class="view-panel">
    <div class="preview-card">
      <div class="preview-bar">
        <strong id="appCfgHeading">App</strong>
        <div class="actions">
          <button id="appResetProfileBtn" type="button" data-i18n="appResetGlobal"></button>
          <button id="appSaveBtn" type="button" class="primary" data-i18n="appSaveBtn"></button>
        </div>
      </div>
      <div class="stage-wrap">
        <div id="appStage" class="stage">
          <div id="appWin" class="codex-win" style="background:rgba(16,24,46,0.92);">
            <div id="appMockSb" class="codex-sb" style="background:rgba(12,18,36,0.78);">
              <div id="appMockTitle" class="codex-sb-title">App</div>
              <div id="appMockWp" class="codex-sb-item"></div>
            </div>
            <div class="codex-main">
              <div class="codex-hdr">
                <span style="font-weight:650;" data-i18n="appMockPreview"></span>
                <span id="appMockMode" class="codex-badge">overlay</span>
              </div>
              <div class="codex-diff">
                <div id="appMockProc">processName</div>
              </div>
              <div class="codex-input">
                <span style="opacity:0.75;" data-i18n="mockCodexInput"></span>
                <span class="codex-send" style="background:var(--accent);"></span>
              </div>
            </div>
            <img id="appOvlImg" class="ovl-img" alt=""/>
            <div id="appFx" class="codex-fx" data-style="aurora_motes">
              <div id="appOrbA" class="orb" style="width:52%;height:52%;left:6%;top:6%;"></div>
              <div id="appOrbB" class="orb b" style="width:48%;height:48%;right:4%;bottom:6%;"></div>
              <div class="mote" style="width:7px;height:7px;left:16%;top:28%;animation-delay:0s;"></div>
              <div class="mote" style="width:10px;height:10px;left:38%;top:68%;animation-delay:1.2s;"></div>
              <div class="mote" style="width:6px;height:6px;left:58%;top:22%;animation-delay:2.1s;"></div>
              <div class="mote" style="width:9px;height:9px;left:74%;top:54%;animation-delay:0.8s;"></div>
              <div class="mote" style="width:7px;height:7px;left:86%;top:32%;animation-delay:3.0s;"></div>
              <div class="mote" style="width:8px;height:8px;left:24%;top:80%;animation-delay:1.7s;"></div>
              <div class="beam" style="animation-delay:0s;"></div>
              <div class="beam" style="width:10%;animation-delay:2.6s;"></div>
              <div class="beam" style="width:14%;animation-delay:5.1s;"></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="grid">
      <section class="card">
        <h2 data-i18n="appCardSettings"></h2>
        <div class="range-hint" data-i18n="appWallpaperHint"></div>
        <label class="toggle"><span data-i18n="appEnableLabel"></span><input id="appEnabled" type="checkbox" checked/></label>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayOpacity"></span><span class="val" id="v_appOpacity">18%</span></div>
          <input id="appOpacity" type="range" min="0" max="0.42" step="0.01" value="0.18"/>
          <div class="range-rec" aria-hidden="true"><div class="range-rec-band"></div></div>
          <div id="appOpacityHint" class="range-hint"></div>
        </div>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayMask"></span><span class="val" id="v_appMask">50%</span></div>
          <input id="appMask" type="range" min="0" max="0.9" step="0.05" value="0.5"/>
          <div class="range-hint" data-i18n="codexOverlayMaskRec"></div>
        </div>
        <label class="toggle"><span data-i18n="codexOverlayMotion"></span><input id="appMotion" type="checkbox" checked/></label>
        <div class="row">
          <div class="label"><span data-i18n="codexOverlayIntensity"></span><span class="val" id="v_appIntensity">78%</span></div>
          <input id="appIntensity" type="range" min="0" max="1" step="0.05" value="0.78"/>
        </div>
        <div class="row">
          <div class="label"><span data-i18n="chatEffectStyle"></span></div>
          <div id="appStyleSeg" class="pill-seg">
            <button type="button" data-style="aurora_motes" class="active" data-i18n="styleAurora"></button>
            <button type="button" data-style="particles" data-i18n="styleParticles"></button>
            <button type="button" data-style="streams" data-i18n="styleStreams"></button>
            <button type="button" data-style="minimal" data-i18n="styleMinimal"></button>
          </div>
        </div>
      </section>
    </div>
  </div>

  <div id="appsView" class="view-panel">
    <div class="grid">
      <section class="card">
        <h2 data-i18n="appsCardTargets"></h2>
        <div style="font-size:11px;color:var(--muted);" data-i18n="appsTargetHint"></div>
        <div id="appsSelectedChips" class="chip-list"></div>
        <div class="label"><span data-i18n="appsPresetsLabel"></span></div>
        <div id="appsPresetChips" class="chip-list"></div>
        <div class="actions">
          <input id="customProcInput" class="text-in" type="text"/>
          <input id="customTitleInput" class="text-in" type="text"/>
          <button id="addCustomAppBtn" type="button" data-i18n="appsAddBtn"></button>
        </div>
        <div class="actions">
          <button id="appsApplyBtn" type="button" class="primary" data-i18n="appsApplyBtn"></button>
          <button id="refreshAppsBtn" type="button" data-i18n="appsRefreshBtn"></button>
        </div>
        <div class="label"><span data-i18n="appsRunningLabel"></span></div>
        <div id="appsRunningList" class="run-list"></div>
      </section>

      <section class="card">
        <h2 data-i18n="agentsCardTitle"></h2>
        <div style="font-size:11px;color:var(--muted);" data-i18n="agentsHint"></div>
        <label class="toggle"><span>Gemini CLI (~/.gemini/settings.json)</span><input type="checkbox" class="agent-chk" value="gemini-cli" checked/></label>
        <label class="toggle"><span>Claude Code (~/.claude/themes/we-companion.json)</span><input type="checkbox" class="agent-chk" value="claude-code" checked/></label>
        <label class="toggle"><span>Cursor (workbench.colorCustomizations)</span><input type="checkbox" class="agent-chk" value="cursor"/></label>
        <label class="toggle"><span>VS Code (workbench.colorCustomizations)</span><input type="checkbox" class="agent-chk" value="vscode"/></label>
        <label class="toggle"><span>Windsurf (workbench.colorCustomizations)</span><input type="checkbox" class="agent-chk" value="windsurf"/></label>
        <label class="toggle"><span data-i18n="agentsAlsoOverlay"></span><input id="agentsAlsoOverlay" type="checkbox" checked/></label>
        <div class="actions">
          <button id="syncAgentsBtn" type="button" class="primary" data-i18n="agentsSyncBtn"></button>
        </div>
        <div id="agentsResult" style="font-size:11px;color:var(--muted);white-space:pre-wrap;"></div>
      </section>
    </div>
  </div>

  <div id="agyView" class="view-panel">
    <div class="preview-card">
      <div class="preview-bar">
        <div id="agyTabSeg" class="seg">
          <button type="button" data-tab="home" class="active" data-i18n="tabHome"></button>
          <button type="button" data-tab="chat" data-i18n="tabChat"></button>
        </div>
        <div class="actions">
          <button id="resetBtn" type="button" data-i18n="resetBtn"></button>
          <button id="applyBtn" type="button" class="primary" data-i18n="applyBtn"></button>
        </div>
      </div>
      <div class="stage-wrap">
        <div id="agyStage" class="stage">
          <img id="agyStageImg" class="stage-layer" alt=""/>
          <div id="agySb" class="stage-sb"><div class="sb-dot"></div><div class="sb-dot short"></div><div class="sb-dot"></div></div>
          <div class="stage-ui">
            <div class="home-pill" data-i18n="mockGreeting"></div>
            <div id="agyComposer" class="composer"><span style="opacity:0.75" data-i18n="mockComposer"></span><span id="agySendDot" class="codex-send"></span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="grid">
      <section class="card">
        <h2 data-i18n="cardMode"></h2>
        <div id="modeSeg" class="pill-seg">
          <button type="button" data-mode="style_companion" class="active" data-i18n="modeCompanion"></button>
          <button type="button" data-mode="exact_clone" data-i18n="modeClone"></button>
        </div>
        <div class="row"><div class="label"><span data-i18n="cardOpacity"></span><span class="val" id="v_cardOpacity"></span></div><input id="cardOpacity" type="range" min="0" max="1" step="0.01"/></div>
        <div class="row"><div class="label"><span data-i18n="sidebarOpacity"></span><span class="val" id="v_sidebarOpacity"></span></div><input id="sidebarOpacity" type="range" min="0" max="1" step="0.01"/><div class="range-hint" data-i18n="sidebarLimitHint"></div></div>
        <div class="row"><div class="label"><span data-i18n="homeOpacity"></span><span class="val" id="v_homeOpacity"></span></div><input id="homeOpacity" type="range" min="0.05" max="1" step="0.01"/></div>
        <div class="row"><div class="label"><span data-i18n="chatOpacity"></span><span class="val" id="v_chatOpacity"></span></div><input id="chatOpacity" type="range" min="0.05" max="1" step="0.01"/></div>
        <div class="row"><div class="label"><span data-i18n="chatColumnOpacity"></span><span class="val" id="v_chatColumnOpacity"></span></div><input id="chatColumnOpacity" type="range" min="0" max="1" step="0.01"/></div>
      </section>

      <section class="card">
        <h2 data-i18n="cardMotion"></h2>
        <label class="toggle"><span data-i18n="motionEnabled"></span><input id="motionEnabled" type="checkbox"/></label>
        <div class="row"><div class="label"><span data-i18n="motionIntensity"></span><span class="val" id="v_motionIntensity"></span></div><input id="motionIntensity" type="range" min="0" max="1" step="0.05"/></div>
        <label class="toggle"><span data-i18n="chatBackgroundEnabled"></span><input id="chatBackgroundEnabled" type="checkbox"/></label>
        <label class="toggle"><span data-i18n="chatMotionEnabled"></span><input id="chatMotionEnabled" type="checkbox"/></label>
        <div class="row"><div class="label"><span data-i18n="chatMotionIntensity"></span><span class="val" id="v_chatMotionIntensity"></span></div><input id="chatMotionIntensity" type="range" min="0" max="1" step="0.05"/></div>
        <div class="row"><div class="label"><span data-i18n="chatEffectStyle"></span></div><div id="styleSeg" class="pill-seg">
          <button type="button" data-style="aurora_motes" data-i18n="styleAurora"></button>
          <button type="button" data-style="particles" data-i18n="styleParticles"></button>
          <button type="button" data-style="streams" data-i18n="styleStreams"></button>
          <button type="button" data-style="minimal" data-i18n="styleMinimal"></button>
        </div></div>
        <div class="row"><div class="label"><span data-i18n="chatLayout"></span></div><div id="chatLayout" class="pill-seg">
          <button type="button" data-layout="fullscreen" data-i18n="layoutFullscreen"></button>
          <button type="button" data-layout="aligned" data-i18n="layoutAligned"></button>
        </div></div>
      </section>

      <section class="card">
        <h2 data-i18n="cardFrame"></h2>
        <div class="row"><div class="label"><span data-i18n="qualityMode"></span></div><div id="qualitySeg" class="pill-seg">
          <button type="button" data-quality="hd_animated" data-i18n="qualityHd"></button>
          <button type="button" data-quality="ultra_hd" data-i18n="qualityUltra"></button>
        </div></div>
        <div class="row"><div class="label"><span data-i18n="fitMode"></span></div><div id="fitSeg" class="pill-seg">
          <button type="button" data-fit="contain" data-i18n="fitContain"></button>
          <button type="button" data-fit="cover" data-i18n="fitCover"></button>
        </div></div>
        <label class="toggle"><span data-i18n="scaleEnabled"></span><input id="scaleEnabled" type="checkbox"/></label>
        <div class="row"><div class="label"><span data-i18n="zoom"></span><span class="val" id="v_zoom"></span></div><input id="zoom" type="range" min="0.5" max="3" step="0.05"/></div>
        <div class="row"><div class="label"><span data-i18n="focusX"></span><span class="val" id="v_focusX"></span></div><input id="focusX" type="range" min="0" max="100" step="1"/></div>
        <div class="row"><div class="label"><span data-i18n="focusY"></span><span class="val" id="v_focusY"></span></div><input id="focusY" type="range" min="0" max="100" step="1"/></div>
      </section>
    </div>
  </div>

  <div id="status" class="status"></div>
</div>
<script>
const I18N = {
  zh: {
    htmlLang: "zh-CN", title: "WE Wallpaper Bridge 控制面板", sub: "纯鼠标操作：导入壁纸、实时预览并一键应用（仅本机 127.0.0.1）",
    langAuto: "自动", filterAll: "全部", filterImported: "已导入", importBtn: "+ 导入壁纸",
    searchPh: "搜索标题 / ID / 标签", followCurrent: "跟随当前壁纸", emptyList: "无匹配本地壁纸",
    codexPreviewTitle: "Codex 桌面端实时预览", codexResetPalette: "恢复壁纸配色", codexApplyBtn: "一键更新",
    mockThread: "本地壁纸库", mockSettings: "外观设置", mockCodexHeading: "主题预览 · 透明窗口透出桌面壁纸",
    mockCodexInput: "输入任务…", codexCardStyle: "窗口与同步", codexVariantLabel: "明暗变体",
    variantDark: "深色", variantLight: "浅色", codexGlassLabel: "透明玻璃窗口（透出壁纸）",
    codexContrast: "对比度", codexApplyCli: "同步写入 Codex CLI（.tmTheme + config.toml）",
    codexSwitchDesktop: "应用时同时切换桌面壁纸",
    codexOverlayEnabled: "叠加实时壁纸与动效层（免改 Codex）", codexOverlayOpacity: "叠加背景透明度",
    codexOverlayMask: "文字区柔化护眼", codexOverlayMotion: "启用实时动效", codexOverlayIntensity: "动效强度",
    codexOverlayOpacityRec: "建议保持 12%–22%（配合下方中心柔化护眼）",
    codexOverlayOpacityHigh: "高于 22% 可能略影响文字对比度，建议调高中心柔化或回落到 12%–22%",
    codexOverlayMaskRec: "建议 40%–65%，保留四周壁纸观感同时保证中心文字清晰",
    codexCardColors: "手动微调颜色（纯鼠标）",
    colorSurface: "背景 surface", colorInk: "文字 ink", colorAccent: "强调 accent", colorSkill: "徽章 skill",
    codexCodeTheme: "语法高亮基线 (codeThemeId)",
    tabHome: "首页", tabChat: "对话", resetBtn: "重置默认", applyBtn: "同步应用",
    mockGreeting: "今天想构建什么？", mockComposer: "输入任务…",
    cardMode: "模式与透明度", modeCompanion: "风格联动", modeClone: "一比一复刻",
    cardOpacity: "输入框透明度", sidebarOpacity: "侧边栏透明度", sidebarLimitHint: "注：Antigravity 原生主题不在侧边栏后方绘制壁纸，此滑块调节侧边栏与底色融合度；若想在侧边栏也显示壁纸，可在「通用应用」按需勾选 Antigravity。", homeOpacity: "首页透明度",
    chatOpacity: "对话背景透明度", chatColumnOpacity: "柔雾强度",
    cardMotion: "动效与对话布局", motionEnabled: "启用总动效", motionIntensity: "首页动效强度",
    chatBackgroundEnabled: "保留对话背景", chatMotionEnabled: "启用对话动效", chatMotionIntensity: "对话动效强度",
    chatEffectStyle: "动效风格", styleAurora: "极光流光", styleParticles: "星尘光斑", styleStreams: "光带掠影", styleMinimal: "极简微光",
    chatLayout: "对话布局", layoutFullscreen: "全屏铺满", layoutAligned: "对齐输入框",
    cardFrame: "构图与缩放", qualityMode: "清晰度", qualityHd: "高清动效 (1080p)", qualityUltra: "超清原画 (4K)",
    fitMode: "适配模式", fitContain: "原比例", fitCover: "铺满裁切", scaleEnabled: "允许缩放", zoom: "缩放比例",
    focusX: "水平焦点", focusY: "垂直焦点",
    loading: "正在加载本机壁纸…", connected: "已连接：", syncing: "正在应用…", synced: "已同步 Antigravity 主题",
    importedOk: "已导入壁纸：", matchedMotion: "，自动匹配动效：", importFail: "导入失败：", codexApplied: "已一键更新 Codex 实时背景动效与 CLI 主题（如需同步 Codex 窗口基础配色，已静默复制导入串，右键粘贴即可）。",
    codexAppliedNoClip: "已一键更新 Codex 实时背景动效与 CLI 主题。",
    tabApps: "通用应用", appsCardTargets: "叠加层目标应用（任意 Windows 应用）",
    appsTargetHint: "按需勾选目标应用即可将实时壁纸与动效叠加到对应窗口上层（支持多个窗口同时显示；视频播放器/全屏游戏建议不勾选）。",
    appsPresetsLabel: "常用预设", appsAddBtn: "+ 添加", appsApplyBtn: "应用到所选应用",
    appsRefreshBtn: "刷新运行中窗口", appsRunningLabel: "当前正在运行的应用（点击添加/移除）",
    appsProcPh: "进程名（如 Gemini / Cursor）", appsTitlePh: "窗口标题关键词（可选）",
    appsEmptyRunning: "未检测到其他可见窗口（仅 Windows 支持枚举）",
    appsSaved: "已更新叠加层目标应用：", appsNeedOne: "请至少保留一个目标应用或先在上方添加。",
    agentsCardTitle: "其他 Agent 原生配色同步",
    agentsHint: "有官方主题配置文件的 Agent/编辑器可直接写入原生配色；无法热换底图的桌面端可继续套用左侧叠加层。",
    agentsAlsoOverlay: "同时把当前壁纸配色更新到实时叠加层",
    agentsSyncBtn: "一键同步原生配色", agentsSynced: "已同步原生配色：", agentsNone: "请至少勾选一个目标 Agent。",
    appStripLabel: "独立应用配置：", appCustomBadge: "独立", appResetGlobal: "恢复跟随全局",
    appSaveBtn: "一键更新此应用", appCardSettings: "此应用专属壁纸与动效参数",
    appWallpaperHint: "直接在右上角壁纸下拉菜单选择即可绑定到此应用，不会影响 Codex 或其他应用。",
    appEnableLabel: "启用此应用叠加层", appMockPreview: "独立叠加层实时预览",
    appSavedPrefix: "已保存独立配置：", appResetDone: "已恢复跟随全局默认：",
    desktopSwitched: " | 已切换桌面壁纸", desktopFail: " | 桌面壁纸切换未完成：", errPrefix: "错误："
  },
  en: {
    htmlLang: "en", title: "WE Wallpaper Bridge Panel", sub: "Mouse-only controls: import images, preview live, apply in one click (127.0.0.1 only)",
    langAuto: "Auto", filterAll: "All", filterImported: "Imported", importBtn: "+ Import Image",
    searchPh: "Search title / ID / tags", followCurrent: "Follow active wallpaper", emptyList: "No matching local wallpapers",
    codexPreviewTitle: "Codex Desktop Live Preview", codexResetPalette: "Reset to palette", codexApplyBtn: "One-Click Update",
    mockThread: "Local library", mockSettings: "Appearance", mockCodexHeading: "Preview · Translucent glass over wallpaper",
    mockCodexInput: "Type a task…", codexCardStyle: "Window & Sync", codexVariantLabel: "Variant",
    variantDark: "Dark", variantLight: "Light", codexGlassLabel: "Translucent glass (show desktop)",
    codexContrast: "Contrast", codexApplyCli: "Also update Codex CLI (.tmTheme + config.toml)",
    codexSwitchDesktop: "Also switch desktop wallpaper on Apply",
    codexOverlayEnabled: "Live wallpaper & motion overlay", codexOverlayOpacity: "Overlay image opacity",
    codexOverlayMask: "Center text veil", codexOverlayMotion: "Enable live motion", codexOverlayIntensity: "Motion intensity",
    codexOverlayOpacityRec: "Recommended: 12%–22% (pair with Center text veil)",
    codexOverlayOpacityHigh: "Above 22% may soften text contrast — increase Center veil or stay in 12%–22%",
    codexOverlayMaskRec: "Recommended: 40%–65% to keep center text crisp",
    codexCardColors: "Tune Colors (mouse only)",
    colorSurface: "Surface", colorInk: "Ink", colorAccent: "Accent", colorSkill: "Skill",
    codexCodeTheme: "Syntax baseline (codeThemeId)",
    tabHome: "Home", tabChat: "Chat", resetBtn: "Reset", applyBtn: "Apply",
    mockGreeting: "What shall we build today?", mockComposer: "Type a task…",
    cardMode: "Mode & Opacity", modeCompanion: "Style Companion", modeClone: "1:1 Clone",
    cardOpacity: "Composer opacity", sidebarOpacity: "Sidebar opacity", sidebarLimitHint: "Note: Antigravity's native theme doesn't render wallpapers behind the sidebar; this adjusts sidebar tint blend. For wallpaper over the sidebar, opt in to Antigravity under Any App.", homeOpacity: "Home opacity",
    chatOpacity: "Chat opacity", chatColumnOpacity: "Soft-veil opacity",
    cardMotion: "Motion & Layout", motionEnabled: "Master motion", motionIntensity: "Home intensity",
    chatBackgroundEnabled: "Keep chat background", chatMotionEnabled: "Chat motion", chatMotionIntensity: "Chat intensity",
    chatEffectStyle: "Effect style", styleAurora: "Aurora", styleParticles: "Particles", styleStreams: "Streams", styleMinimal: "Minimal",
    chatLayout: "Chat layout", layoutFullscreen: "Fullscreen", layoutAligned: "Aligned",
    cardFrame: "Framing & Zoom", qualityMode: "Quality", qualityHd: "HD Animated (1080p)", qualityUltra: "Ultra HD (4K)",
    fitMode: "Fit mode", fitContain: "Original ratio", fitCover: "Fill & crop", scaleEnabled: "Allow zoom", zoom: "Zoom",
    focusX: "Focus X", focusY: "Focus Y",
    loading: "Loading local wallpapers…", connected: "Connected: ", syncing: "Applying…", synced: "Synced Antigravity theme",
    importedOk: "Imported wallpaper: ", matchedMotion: " | matched motion: ", importFail: "Import failed: ", codexApplied: "Updated Codex live overlay and CLI theme (base color string also copied to clipboard if needed).",
    codexAppliedNoClip: "Updated Codex live overlay and CLI theme.",
    tabApps: "Any App", appsCardTargets: "Overlay Target Apps (Any Windows App)",
    appsTargetHint: "Check target apps on demand to layer live wallpaper & motion over each window (supports side-by-side windows; keep fullscreen games/video players unchecked).",
    appsPresetsLabel: "Quick presets", appsAddBtn: "+ Add", appsApplyBtn: "Apply to Selected Apps",
    appsRefreshBtn: "Refresh Running Apps", appsRunningLabel: "Running Windows (click to toggle)",
    appsProcPh: "Process name (e.g. Gemini)", appsTitlePh: "Title filter (optional)",
    appsEmptyRunning: "No other visible windows detected (Windows only)",
    appsSaved: "Updated overlay targets: ", appsNeedOne: "Add at least one target app first.",
    agentsCardTitle: "Native Agent Theme Sync",
    agentsHint: "Write official native theme configs for CLI agents and editors; use the overlay on the left for desktop apps without background hooks.",
    agentsAlsoOverlay: "Also refresh live overlay with active wallpaper",
    agentsSyncBtn: "Sync Native Themes", agentsSynced: "Synced native themes: ", agentsNone: "Select at least one agent first.",
    appStripLabel: "Per-App Profiles:", appCustomBadge: "custom", appResetGlobal: "Follow Global",
    appSaveBtn: "Update This App", appCardSettings: "Per-App Wallpaper & Motion Settings",
    appWallpaperHint: "Pick a wallpaper in the top-right dropdown to bind it to this app without changing Codex or other apps.",
    appEnableLabel: "Enable overlay for this app", appMockPreview: "Per-app live overlay preview",
    appSavedPrefix: "Saved custom profile for ", appResetDone: "Reset to global defaults: ",
    desktopSwitched: " | desktop wallpaper switched", desktopFail: " | desktop switch skipped: ", errPrefix: "Error: "
  }
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let clientTab = ["codex", "apps", "antigravity"].includes(params.get("client")) ? params.get("client") : "codex";
let targetApps = [];
let presetApps = [];
let runningApps = [];
let activeAppKey = "";
let appEffectStyle = "aurora_motes";
let globalOverlay = {};
let languagePref = "auto";
let systemLocale = "";
let wallpapers = [];
let currentWp = null;
let selectedTarget = "";
let wpTypeFilter = "all";
let agyTab = "home";
let agyMode = "style_companion";
let visual = {};
let codexVariant = "auto";
let codexCodeTheme = "auto";
let codexEffectStyle = "aurora_motes";
let codexOverrides = { surface: "", ink: "", accent: "", skill: "" };
let lastPreview = null;
let previewTimer = null;

function resolveLang() {
  if (languagePref === "zh" || languagePref === "en") return languagePref;
  return /^zh/i.test(systemLocale || navigator.language || "en") ? "zh" : "en";
}
function t() { return I18N[resolveLang()]; }
function setStatus(txt, kind) { const el = $("status"); el.textContent = txt; el.className = "status" + (kind ? " " + kind : ""); }
function setActiveBtn(containerId, attr, val) {
  for (const b of document.querySelectorAll("#" + containerId + " button")) {
    b.className = b.getAttribute(attr) === String(val) ? "active" : "";
  }
}
function alphaHex(op) { return Math.round(Math.max(0, Math.min(1, op)) * 255).toString(16).padStart(2, "0"); }
function withAlpha(hex, op) { return "#" + String(hex || "#111625").replace(/^#/, "").slice(0, 6) + alphaHex(op); }

function applyLang() {
  const s = t();
  document.documentElement.lang = s.htmlLang;
  document.title = s.title;
  for (const n of document.querySelectorAll("[data-i18n]")) n.textContent = s[n.getAttribute("data-i18n")] || "";
  $("wpSearch").placeholder = s.searchPh;
  if ($("customProcInput")) $("customProcInput").placeholder = s.appsProcPh;
  if ($("customTitleInput")) $("customTitleInput").placeholder = s.appsTitlePh;
  setActiveBtn("langSeg", "data-lang", languagePref);
  updateReadouts();
  renderPicker();
  renderAppStrip();
  renderAppsUi();
  if (clientTab === "app") renderAppConfigView();
}

function setClient(c) {
  if (c === "app") {
    clientTab = "app";
  } else {
    clientTab = c === "antigravity" ? "antigravity" : (c === "apps" ? "apps" : "codex");
    activeAppKey = "";
  }
  setActiveBtn("clientSeg", "data-client", clientTab === "app" ? "" : clientTab);
  $("codexView").className = "view-panel" + (clientTab === "codex" ? " active" : "");
  $("appConfigView").className = "view-panel" + (clientTab === "app" ? " active" : "");
  $("appsView").className = "view-panel" + (clientTab === "apps" ? " active" : "");
  $("agyView").className = "view-panel" + (clientTab === "antigravity" ? " active" : "");
  renderAppStrip();
  if (clientTab === "apps" && runningApps.length === 0) refreshApps().catch(() => {});
  if (clientTab === "app") renderAppConfigView();
}

function getActiveAppObj() {
  return targetApps.find((a) => appKey(a) === activeAppKey) || null;
}

function openAppConfig(appObj) {
  if (!appObj) return;
  activeAppKey = appKey(appObj);
  const pr = appObj.profile || {};
  $("appEnabled").checked = pr.enabled !== undefined ? Boolean(pr.enabled) : (globalOverlay.enabled !== false);
  $("appOpacity").value = String(pr.wallpaperOpacity !== undefined ? pr.wallpaperOpacity : (globalOverlay.wallpaperOpacity ?? 0.18));
  $("appMask").value = String(pr.centerMask !== undefined ? pr.centerMask : (globalOverlay.centerMask ?? 0.5));
  $("appMotion").checked = pr.motionEnabled !== undefined ? Boolean(pr.motionEnabled) : (globalOverlay.motionEnabled !== false);
  $("appIntensity").value = String(pr.motionIntensity !== undefined ? pr.motionIntensity : (globalOverlay.motionIntensity ?? 0.78));
  appEffectStyle = pr.effectStyle || globalOverlay.effectStyle || "aurora_motes";
  setActiveBtn("appStyleSeg", "data-style", appEffectStyle);
  if (pr.wallpaperId) {
    selectedTarget = pr.wallpaperId;
    renderPicker();
    schedulePreview();
  }
  updateReadouts();
  setClient("app");
}

function renderAppStrip() {
  const strip = $("appTabStrip");
  if (!strip) return;
  strip.replaceChildren();
  const lbl = document.createElement("span");
  lbl.className = "app-strip-lbl";
  lbl.textContent = t().appStripLabel;
  strip.appendChild(lbl);
  for (const a of targetApps) {
    const k = appKey(a);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (clientTab === "app" && activeAppKey === k ? " active" : "");
    const sp = document.createElement("span");
    sp.textContent = (a.label || a.processName) + (a.titleContains ? " · " + a.titleContains : "");
    b.appendChild(sp);
    if (a.profile) {
      const bd = document.createElement("span");
      bd.className = "app-tab-badge";
      bd.textContent = t().appCustomBadge;
      b.appendChild(bd);
    }
    b.addEventListener("click", () => openAppConfig(a));
    strip.appendChild(b);
  }
}

function buildCenterMaskCss(maskVal) {
  const m = Math.max(0, Math.min(0.9, Number(maskVal) || 0));
  const inner = (1 - m).toFixed(2);
  const mid = (1 - m * 0.42).toFixed(2);
  return "radial-gradient(ellipse 56% 58% at 50% 50%, rgba(0,0,0," + inner + ") 0%, rgba(0,0,0," + mid + ") 58%, #000 100%)";
}

function applyOverlayPreview(imgEl, fxEl, opts) {
  if (!imgEl || !fxEl) return;
  if (opts.src) imgEl.src = opts.src;
  const on = Boolean(opts.enabled);
  const op = on ? Math.max(0, Math.min(0.45, Number(opts.opacity) || 0)) : 0;
  // Slightly boost preview opacity relative to desktop GDI+ premultiplied blend so small card reads clearly
  imgEl.style.opacity = on ? String(Math.min(0.85, op * 1.65)) : "0";
  const maskCss = buildCenterMaskCss(opts.mask);
  imgEl.style.maskImage = maskCss;
  imgEl.style.webkitMaskImage = maskCss;
  const fxOn = on && Boolean(opts.motionEnabled);
  fxEl.setAttribute("data-style", opts.style || "aurora_motes");
  fxEl.style.opacity = fxOn ? String(Math.max(0, Math.min(1, Number(opts.intensity) || 0))) : "0";
  const acc = Array.isArray(opts.accents) && opts.accents.length ? opts.accents : ["#6ea2ff", "#9b87f5", "#38bdf8"];
  const orbs = fxEl.querySelectorAll(".orb");
  orbs.forEach((n, i) => { n.style.background = acc[i % acc.length]; });
  const motes = fxEl.querySelectorAll(".mote");
  motes.forEach((n, i) => { const c = acc[i % acc.length]; n.style.background = c; n.style.color = c; });
  const beams = fxEl.querySelectorAll(".beam");
  beams.forEach((n, i) => {
    const c = acc[i % acc.length];
    n.style.background = "linear-gradient(90deg, transparent 0%, " + c + " 50%, transparent 100%)";
  });
}

function renderAppConfigView() {
  const appObj = getActiveAppObj();
  if (!appObj) { setClient("apps"); return; }
  const pr = appObj.profile || {};
  const label = appObj.label || appObj.processName;
  const isLightMock = String(appObj.processName || "").toLowerCase() === "gemini";
  const win = $("appWin");
  if (win) {
    win.style.background = isLightMock ? "rgba(244,246,251,0.96)" : "rgba(16,24,46,0.92)";
    win.style.color = isLightMock ? "#182032" : "#eaf0ff";
  }
  const sb = $("appMockSb");
  if (sb) sb.style.background = isLightMock ? "rgba(232,237,248,0.92)" : "rgba(12,18,36,0.78)";
  $("appCfgHeading").textContent = label + " (" + appObj.processName + ")";
  $("appMockTitle").textContent = label;
  $("appMockProc").textContent = "process: " + appObj.processName + (appObj.titleContains ? " | title~" + appObj.titleContains : "");
  const wpObj = wallpapers.find((w) => w.id === selectedTarget);
  $("appMockWp").textContent = wpObj ? wpObj.title : (pr.title || (currentWp ? currentWp.title : ""));
  $("appMockMode").textContent = appEffectStyle;
  applyOverlayPreview($("appOvlImg"), $("appFx"), {
    src: lastPreview?.wallpaperThumbDataUri || "",
    enabled: $("appEnabled").checked,
    opacity: $("appOpacity").value,
    mask: $("appMask").value,
    motionEnabled: $("appMotion").checked,
    intensity: $("appIntensity").value,
    style: appEffectStyle,
    accents: lastPreview?.codex?.accents || pr.accents || ["#6ea2ff", "#9b87f5"]
  });
}

function appKey(a) {
  return String(a?.processName || "").trim().replace(/\\.exe$/i, "").toLowerCase() + "|" + String(a?.titleContains || "").trim().toLowerCase();
}
function hasTargetApp(a) {
  const k = appKey(a);
  return targetApps.some((item) => appKey(item) === k);
}
function toggleTargetApp(a) {
  const proc = String(a?.processName || "").trim().replace(/\\.exe$/i, "");
  if (!proc) return;
  const k = appKey({ processName: proc, titleContains: a.titleContains || "" });
  if (targetApps.some((item) => appKey(item) === k)) {
    targetApps = targetApps.filter((item) => appKey(item) !== k);
  } else {
    targetApps.push({ processName: proc, titleContains: String(a.titleContains || "").trim(), label: String(a.label || proc).trim() });
  }
  renderAppsUi();
}
function renderAppsUi() {
  const selEl = $("appsSelectedChips");
  const preEl = $("appsPresetChips");
  const runEl = $("appsRunningList");
  if (!selEl || !preEl || !runEl) return;
  selEl.replaceChildren();
  for (const a of targetApps) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip active";
    const lbl = document.createElement("span");
    lbl.textContent = (a.label || a.processName) + (a.titleContains ? " · " + a.titleContains : "");
    const x = document.createElement("span");
    x.className = "chip-x";
    x.textContent = "×";
    b.append(lbl, x);
    b.addEventListener("click", () => toggleTargetApp(a));
    selEl.appendChild(b);
  }
  preEl.replaceChildren();
  for (const p of presetApps) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (hasTargetApp(p) ? " active" : "");
    b.textContent = p.label || p.processName;
    b.addEventListener("click", () => toggleTargetApp(p));
    preEl.appendChild(b);
  }
  runEl.replaceChildren();
  if (runningApps.length === 0) {
    const d = document.createElement("div");
    d.className = "run-sub";
    d.textContent = t().appsEmptyRunning;
    runEl.appendChild(d);
    return;
  }
  for (const r of runningApps) {
    const active = hasTargetApp({ processName: r.processName, titleContains: "" });
    const b = document.createElement("button");
    b.type = "button";
    b.className = "run-item" + (active ? " active" : "");
    const left = document.createElement("div");
    left.className = "run-meta";
    const nm = document.createElement("div");
    nm.textContent = r.processName;
    const ti = document.createElement("div");
    ti.className = "run-sub";
    ti.textContent = r.title;
    left.append(nm, ti);
    const mark = document.createElement("span");
    mark.className = "wp-tag";
    mark.textContent = active ? "✓" : "+";
    b.append(left, mark);
    b.addEventListener("click", () => toggleTargetApp({ processName: r.processName, titleContains: "", label: r.processName }));
    runEl.appendChild(b);
  }
}
async function refreshApps() {
  const res = await fetch("/api/apps");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
  presetApps = data.presets || [];
  runningApps = data.running || [];
  if (Array.isArray(data.targetApps)) targetApps = data.targetApps;
  renderAppsUi();
}

function renderPicker() {
  const found = wallpapers.find((w) => w.id === selectedTarget);
  $("wpTriggerText").textContent = found ? found.title + " (" + found.source + ")" : (currentWp ? currentWp.title : t().followCurrent);
  setActiveBtn("wpFilterSeg", "data-type", wpTypeFilter);
  const list = $("wpList");
  list.replaceChildren();
  const add = (id, title, tag) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wp-item" + (selectedTarget === id ? " active" : "");
    btn.innerHTML = "";
    const sp1 = document.createElement("span"); sp1.className = "wp-item-title"; sp1.textContent = title;
    const sp2 = document.createElement("span"); sp2.className = "wp-tag"; sp2.textContent = tag;
    btn.append(sp1, sp2);
    btn.addEventListener("click", () => {
      selectedTarget = id;
      codexOverrides = { surface: "", ink: "", accent: "", skill: "" };
      $("wpPop").className = "wp-pop";
      renderPicker();
      schedulePreview();
    });
    list.appendChild(btn);
  };
  add("", currentWp ? t().followCurrent + ": " + currentWp.title : t().followCurrent, "auto");
  const q = $("wpSearch").value.trim().toLowerCase();
  const filtered = wallpapers.filter((w) => {
    if (wpTypeFilter !== "all" && (wpTypeFilter === "imported" ? w.source !== "imported" : w.type !== wpTypeFilter)) return false;
    if (!q) return true;
    return (w.id + " " + w.title + " " + (w.tags || []).join(" ")).toLowerCase().includes(q);
  });
  if (filtered.length === 0) {
    const empty = document.createElement("div"); empty.className = "status"; empty.textContent = t().emptyList; list.appendChild(empty); return;
  }
  for (const w of filtered) add(w.id, w.title, w.source === "imported" ? "imported" : (w.type || "scene"));
}

function updateReadouts() {
  for (const k of ["cardOpacity","sidebarOpacity","homeOpacity","chatOpacity","chatColumnOpacity","motionIntensity","chatMotionIntensity","focusX","focusY"]) {
    const el = $(k); if (!el) continue;
    const v = Number(el.value);
    $("v_" + k).textContent = k.startsWith("focus") ? Math.round(v) + "%" : Math.round(v * 100) + "%";
  }
  $("v_zoom").textContent = Number($("zoom").value).toFixed(2) + "×";
  $("v_codexContrast").textContent = $("codexContrast").value;
  const ovOp = Number($("codexOverlayOpacity").value);
  $("v_codexOverlayOpacity").textContent = Math.round(ovOp * 100) + "%";
  const hint = $("codexOverlayOpacityHint");
  if (hint) {
    const isHigh = ovOp > 0.22;
    hint.textContent = isHigh ? t().codexOverlayOpacityHigh : t().codexOverlayOpacityRec;
    hint.className = isHigh ? "range-hint warn" : "range-hint";
  }
  $("v_codexOverlayMask").textContent = Math.round(Number($("codexOverlayMask").value) * 100) + "%";
  $("v_codexOverlayIntensity").textContent = Math.round(Number($("codexOverlayIntensity").value) * 100) + "%";
  if ($("appOpacity")) {
    const aOp = Number($("appOpacity").value);
    $("v_appOpacity").textContent = Math.round(aOp * 100) + "%";
    const aHint = $("appOpacityHint");
    if (aHint) {
      const hi = aOp > 0.22;
      aHint.textContent = hi ? t().codexOverlayOpacityHigh : t().codexOverlayOpacityRec;
      aHint.className = hi ? "range-hint warn" : "range-hint";
    }
    $("v_appMask").textContent = Math.round(Number($("appMask").value) * 100) + "%";
    $("v_appIntensity").textContent = Math.round(Number($("appIntensity").value) * 100) + "%";
  }
}

function collectVisual() {
  return {
    language: languagePref,
    motionEnabled: $("motionEnabled").checked,
    motionIntensity: Number($("motionIntensity").value),
    chatBackgroundEnabled: $("chatBackgroundEnabled").checked,
    chatMotionEnabled: $("chatMotionEnabled").checked,
    chatMotionIntensity: Number($("chatMotionIntensity").value),
    chatEffectStyle: document.querySelector("#styleSeg button.active")?.getAttribute("data-style") || "aurora_motes",
    chatLayout: document.querySelector("#chatLayout button.active")?.getAttribute("data-layout") || "fullscreen",
    qualityMode: document.querySelector("#qualitySeg button.active")?.getAttribute("data-quality") || "hd_animated",
    homeOpacity: Number($("homeOpacity").value),
    chatOpacity: Number($("chatOpacity").value),
    chatColumnOpacity: Number($("chatColumnOpacity").value),
    cardOpacity: Number($("cardOpacity").value),
    sidebarOpacity: Number($("sidebarOpacity").value),
    fitMode: document.querySelector("#fitSeg button.active")?.getAttribute("data-fit") || "contain",
    scaleEnabled: $("scaleEnabled").checked,
    zoom: Number($("zoom").value),
    focusX: Number($("focusX").value),
    focusY: Number($("focusY").value)
  };
}

function collectCodexArgs() {
  return {
    target: selectedTarget || undefined,
    variant: codexVariant,
    codeThemeId: codexCodeTheme,
    contrast: Number($("codexContrast").value),
    opaqueWindows: !$("codexTranslucent").checked,
    surface: codexOverrides.surface || undefined,
    ink: codexOverrides.ink || undefined,
    accent: codexOverrides.accent || undefined,
    skill: codexOverrides.skill || undefined,
    applyCliConfig: $("codexApplyCli").checked,
    switchDesktop: $("codexSwitchDesktop").checked,
    overlay: {
      enabled: $("codexOverlayEnabled").checked,
      wallpaperOpacity: Number($("codexOverlayOpacity").value),
      centerMask: Number($("codexOverlayMask").value),
      motionEnabled: $("codexOverlayMotion").checked,
      motionIntensity: Number($("codexOverlayIntensity").value),
      effectStyle: codexEffectStyle
    }
  };
}

function renderCodexPreview(data) {
  if (!data || !data.codex) return;
  const cx = data.codex;
  const th = cx.codexThemePayload.theme;
  if (data.wallpaperThumbDataUri) $("codexBgImg").src = data.wallpaperThumbDataUri;
  const alpha = th.opaqueWindows ? 1 : 0.42;
  const win = $("codexWin");
  win.style.background = withAlpha(th.surface, alpha);
  win.style.color = th.ink;
  win.style.borderColor = withAlpha(th.ink, Math.min(0.42, 0.08 + (th.contrast / 100) * 0.28));
  $("codexSb").style.background = withAlpha(th.surface, th.opaqueWindows ? 0.96 : 0.32);
  $("codexSbActive").style.background = withAlpha(th.accent, 0.24);
  $("codexSbActive").style.color = th.ink;
  $("codexSkillBadge").style.background = withAlpha(th.semanticColors.skill, 0.22);
  $("codexSkillBadge").style.color = th.semanticColors.skill;
  $("codexSkillBadge").textContent = cx.codeThemeId;
  $("codexDiffAdd").style.color = th.semanticColors.diffAdded;
  $("codexDiffDel").style.color = th.semanticColors.diffRemoved;
  $("codexSendDot").style.background = th.accent;
  if (!codexOverrides.surface) $("codexColorSurface").value = th.surface;
  if (!codexOverrides.ink) $("codexColorInk").value = th.ink;
  if (!codexOverrides.accent) $("codexColorAccent").value = th.accent;
  if (!codexOverrides.skill) $("codexColorSkill").value = th.semanticColors.skill;
  const ovOn = $("codexOverlayEnabled").checked;
  $("codexBgImg").style.opacity = th.opaqueWindows ? "0" : "0.22";
  applyOverlayPreview($("codexOvlImg"), $("codexFx"), {
    src: data.wallpaperThumbDataUri || "",
    enabled: ovOn,
    opacity: $("codexOverlayOpacity").value,
    mask: $("codexOverlayMask").value,
    motionEnabled: $("codexOverlayMotion").checked,
    intensity: $("codexOverlayIntensity").value,
    style: codexEffectStyle,
    accents: cx.accents || [th.accent, th.semanticColors.skill]
  });
}

function renderAgyPreview(data) {
  if (!data || !data.agy) return;
  const a = data.agy;
  const v = collectVisual();
  $("agyStage").style.background = a.seeds?.background || "#0c132a";
  const src = agyTab === "chat" ? a.preview?.chatDataUri : a.preview?.homeDataUri;
  if (src) $("agyStageImg").src = src;
  $("agyStageImg").style.opacity = String(agyTab === "chat" ? v.chatOpacity : v.homeOpacity);
  $("agySb").style.background = withAlpha(a.seeds?.sidebar || "#0f172f", v.sidebarOpacity);
  $("agyComposer").style.background = withAlpha(a.seeds?.card || "#121b36", v.cardOpacity);
  $("agyComposer").style.color = a.seeds?.foreground || "#eaf0ff";
  $("agySendDot").style.background = a.seeds?.primary || "#6ea2ff";
}

async function requestPreview() {
  try {
    const res = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cloneModeEnabled: agyMode === "exact_clone",
        target: selectedTarget || undefined,
        visual: collectVisual(),
        codex: collectCodexArgs()
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    lastPreview = data;
    renderCodexPreview(data);
    renderAgyPreview(data);
    if (clientTab === "app") renderAppConfigView();
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  }
}

function schedulePreview() {
  updateReadouts();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(requestPreview, 180);
}

function fillForm(state) {
  if (typeof state.systemLocale === "string") systemLocale = state.systemLocale;
  visual = state.visual || {};
  if (typeof visual.language === "string") languagePref = visual.language;
  agyMode = state.cloneModeEnabled ? "exact_clone" : "style_companion";
  for (const k of ["cardOpacity","sidebarOpacity","homeOpacity","chatOpacity","chatColumnOpacity","motionIntensity","chatMotionIntensity","zoom","focusX","focusY"]) {
    if (visual[k] !== undefined) $(k).value = String(visual[k]);
  }
  for (const k of ["motionEnabled","chatBackgroundEnabled","chatMotionEnabled","scaleEnabled"]) {
    $(k).checked = Boolean(visual[k]);
  }
  setActiveBtn("modeSeg", "data-mode", agyMode);
  setActiveBtn("styleSeg", "data-style", visual.chatEffectStyle || "aurora_motes");
  setActiveBtn("chatLayout", "data-layout", visual.chatLayout || "fullscreen");
  setActiveBtn("qualitySeg", "data-quality", visual.qualityMode || "hd_animated");
  setActiveBtn("fitSeg", "data-fit", visual.fitMode || "contain");
  wallpapers = state.wallpapers || [];
  currentWp = state.current?.monitors?.Monitor0?.wallpaper || wallpapers[0] || null;
  if (state.codexOverlay) {
    globalOverlay = state.codexOverlay;
    $("codexOverlayEnabled").checked = state.codexOverlay.enabled !== false;
    if (state.codexOverlay.wallpaperOpacity !== undefined) $("codexOverlayOpacity").value = String(state.codexOverlay.wallpaperOpacity);
    if (state.codexOverlay.centerMask !== undefined) $("codexOverlayMask").value = String(state.codexOverlay.centerMask);
    $("codexOverlayMotion").checked = state.codexOverlay.motionEnabled !== false;
    if (state.codexOverlay.motionIntensity !== undefined) $("codexOverlayIntensity").value = String(state.codexOverlay.motionIntensity);
    if (state.codexOverlay.effectStyle) {
      codexEffectStyle = state.codexOverlay.effectStyle;
      setActiveBtn("codexStyleSeg", "data-style", codexEffectStyle);
    }
    if (Array.isArray(state.codexOverlay.targetApps)) targetApps = state.codexOverlay.targetApps;
  }
  updateReadouts();
  applyLang();
}

async function loadState(preserveTarget = false) {
  setStatus(t().loading);
  const res = await fetch("/api/state");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
  if (!preserveTarget) selectedTarget = data.selectedTarget || "";
  fillForm(data);
  setStatus(t().connected + (currentWp ? currentWp.title : ""), "ok");
  await requestPreview();
}

$("clientSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setClient(b.getAttribute("data-client")); });
$("langSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { languagePref = b.getAttribute("data-lang"); applyLang(); } });
$("wpTrigger").addEventListener("click", (e) => { e.stopPropagation(); const pop = $("wpPop"); pop.className = pop.className.includes("open") ? "wp-pop" : "wp-pop open"; });
$("wpPop").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => { $("wpPop").className = "wp-pop"; });
$("wpSearch").addEventListener("input", renderPicker);
$("wpFilterSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { wpTypeFilter = b.getAttribute("data-type"); renderPicker(); } });
$("importBtn").addEventListener("click", () => $("importFileInput").click());
$("importFileInput").addEventListener("change", async () => {
  const file = $("importFileInput").files?.[0];
  if (!file) return;
  try {
    const reader = new FileReader();
    const b64 = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const res = await fetch("/api/wallpapers/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, title: file.name.replace(/\\.[^.]+$/, ""), dataBase64: b64 })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    selectedTarget = data.wallpaper.id;
    codexOverrides = { surface: "", ink: "", accent: "", skill: "" };
    if (data.recommendedMotion) {
      const m = data.recommendedMotion;
      codexEffectStyle = m.chatEffectStyle || codexEffectStyle;
      setActiveBtn("codexStyleSeg", "data-style", codexEffectStyle);
      $("codexOverlayMotion").checked = true;
      if (m.chatMotionIntensity !== undefined) $("codexOverlayIntensity").value = String(m.chatMotionIntensity);
      setActiveBtn("styleSeg", "data-style", m.chatEffectStyle || "aurora_motes");
      if (m.motionIntensity !== undefined) $("motionIntensity").value = String(m.motionIntensity);
      if (m.chatMotionIntensity !== undefined) $("chatMotionIntensity").value = String(m.chatMotionIntensity);
      $("motionEnabled").checked = true;
      $("chatMotionEnabled").checked = true;
    }
    await loadState(true);
    const fxLabel = data.recommendedMotion?.chatEffectStyle || codexEffectStyle;
    setStatus(t().importedOk + data.wallpaper.title + t().matchedMotion + fxLabel, "ok");
  } catch (err) {
    setStatus(t().importFail + err.message, "err");
  } finally {
    $("importFileInput").value = "";
  }
});

$("codexVariantSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { codexVariant = b.getAttribute("data-variant"); setActiveBtn("codexVariantSeg", "data-variant", codexVariant); schedulePreview(); } });
$("codexCodeSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { codexCodeTheme = b.getAttribute("data-code"); setActiveBtn("codexCodeSeg", "data-code", codexCodeTheme); schedulePreview(); } });
for (const [id, key] of [["codexColorSurface","surface"],["codexColorInk","ink"],["codexColorAccent","accent"],["codexColorSkill","skill"]]) {
  $(id).addEventListener("input", () => { codexOverrides[key] = $(id).value; schedulePreview(); });
}
$("codexTranslucent").addEventListener("change", schedulePreview);
$("codexContrast").addEventListener("input", schedulePreview);
$("codexStyleSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { codexEffectStyle = b.getAttribute("data-style"); setActiveBtn("codexStyleSeg", "data-style", codexEffectStyle); schedulePreview(); } });
for (const id of ["codexOverlayEnabled","codexOverlayMotion","codexOverlayOpacity","codexOverlayMask","codexOverlayIntensity"]) {
  $(id).addEventListener($(id).type === "range" ? "input" : "change", () => { updateReadouts(); renderCodexPreview(lastPreview); });
}
$("codexResetPaletteBtn").addEventListener("click", () => { codexOverrides = { surface: "", ink: "", accent: "", skill: "" }; schedulePreview(); });
$("codexApplyBtn").addEventListener("click", async () => {
  $("codexApplyBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/codex/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(collectCodexArgs()) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    if (!data.copiedToClipboard && data.codexThemeString && navigator.clipboard) {
      try { await navigator.clipboard.writeText(data.codexThemeString); data.copiedToClipboard = true; } catch {}
    }
    const desk = data.desktopSwitched ? t().desktopSwitched : (data.desktopSwitchError ? t().desktopFail + data.desktopSwitchError : "");
    setStatus((data.copiedToClipboard ? t().codexApplied : t().codexAppliedNoClip) + desk, "ok");
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  } finally { $("codexApplyBtn").disabled = false; }
});

for (const [id, attr, fn] of [
  ["agyTabSeg", "data-tab", (v) => { agyTab = v; renderAgyPreview(lastPreview); }],
  ["modeSeg", "data-mode", (v) => { agyMode = v; schedulePreview(); }],
  ["styleSeg", "data-style", () => schedulePreview()],
  ["chatLayout", "data-layout", () => schedulePreview()],
  ["qualitySeg", "data-quality", () => schedulePreview()],
  ["fitSeg", "data-fit", () => schedulePreview()]
]) {
  $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { setActiveBtn(id, attr, b.getAttribute(attr)); fn(b.getAttribute(attr)); } });
}
for (const id of ["cardOpacity","sidebarOpacity","homeOpacity","chatOpacity","chatColumnOpacity","motionIntensity","chatMotionIntensity","zoom","focusX","focusY","motionEnabled","chatBackgroundEnabled","chatMotionEnabled","scaleEnabled"]) {
  $(id).addEventListener($(id).type === "range" ? "input" : "change", schedulePreview);
}
$("applyBtn").addEventListener("click", async () => {
  $("applyBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cloneModeEnabled: agyMode === "exact_clone", target: selectedTarget || undefined, visual: collectVisual() }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    setStatus(t().synced + " (" + data.mode + ")", "ok");
  } catch (err) { setStatus(t().errPrefix + err.message, "err"); } finally { $("applyBtn").disabled = false; }
});
$("resetBtn").addEventListener("click", async () => {
  const res = await fetch("/api/reset", { method: "POST" });
  const data = await res.json();
  if (res.ok) { fillForm(data); await requestPreview(); setStatus(t().synced, "ok"); }
});
$("addCustomAppBtn").addEventListener("click", () => {
  const proc = $("customProcInput").value.trim().replace(/\\.exe$/i, "");
  if (!proc) return;
  const titleContains = $("customTitleInput").value.trim();
  const next = { processName: proc, titleContains, label: proc };
  if (!hasTargetApp(next)) targetApps.push(next);
  $("customProcInput").value = "";
  $("customTitleInput").value = "";
  renderAppsUi();
});
$("refreshAppsBtn").addEventListener("click", () => {
  refreshApps().catch((err) => setStatus(t().errPrefix + err.message, "err"));
});
$("appsApplyBtn").addEventListener("click", async () => {
  if (targetApps.length === 0) { setStatus(t().appsNeedOne, "err"); return; }
  $("appsApplyBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/overlay/apps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: selectedTarget || undefined,
        targetApps,
        enabled: $("codexOverlayEnabled").checked,
        wallpaperOpacity: Number($("codexOverlayOpacity").value),
        centerMask: Number($("codexOverlayMask").value),
        motionEnabled: $("codexOverlayMotion").checked,
        motionIntensity: Number($("codexOverlayIntensity").value),
        effectStyle: codexEffectStyle
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    targetApps = data.overlay?.targetApps || targetApps;
    renderAppStrip();
    renderAppsUi();
    setStatus(t().appsSaved + targetApps.map((a) => a.label || a.processName).join(", "), "ok");
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  } finally { $("appsApplyBtn").disabled = false; }
});
$("appStyleSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { appEffectStyle = b.getAttribute("data-style"); setActiveBtn("appStyleSeg", "data-style", appEffectStyle); renderAppConfigView(); } });
for (const id of ["appEnabled","appMotion","appOpacity","appMask","appIntensity"]) {
  $(id).addEventListener($(id).type === "range" ? "input" : "change", () => { updateReadouts(); renderAppConfigView(); });
}
$("appSaveBtn").addEventListener("click", async () => {
  const appObj = getActiveAppObj();
  if (!appObj) return;
  $("appSaveBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/overlay/app-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        processName: appObj.processName,
        titleContains: appObj.titleContains || "",
        label: appObj.label || appObj.processName,
        target: selectedTarget || undefined,
        enabled: $("appEnabled").checked,
        wallpaperOpacity: Number($("appOpacity").value),
        centerMask: Number($("appMask").value),
        motionEnabled: $("appMotion").checked,
        motionIntensity: Number($("appIntensity").value),
        effectStyle: appEffectStyle
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    if (data.overlay?.targetApps) targetApps = data.overlay.targetApps;
    renderAppStrip();
    renderAppConfigView();
    setStatus(t().appSavedPrefix + (appObj.label || appObj.processName), "ok");
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  } finally { $("appSaveBtn").disabled = false; }
});
$("appResetProfileBtn").addEventListener("click", async () => {
  const appObj = getActiveAppObj();
  if (!appObj) return;
  $("appResetProfileBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/overlay/app-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        processName: appObj.processName,
        titleContains: appObj.titleContains || "",
        label: appObj.label || appObj.processName,
        resetProfile: true
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    if (data.overlay?.targetApps) targetApps = data.overlay.targetApps;
    renderAppStrip();
    openAppConfig(getActiveAppObj());
    setStatus(t().appResetDone + (appObj.label || appObj.processName), "ok");
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  } finally { $("appResetProfileBtn").disabled = false; }
});
$("syncAgentsBtn").addEventListener("click", async () => {
  const targets = Array.from(document.querySelectorAll(".agent-chk:checked")).map((n) => n.value);
  if (targets.length === 0) { setStatus(t().agentsNone, "err"); return; }
  $("syncAgentsBtn").disabled = true; setStatus(t().syncing);
  try {
    const res = await fetch("/api/agents/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: selectedTarget || undefined,
        targets,
        applyConfig: true,
        updateOverlay: $("agentsAlsoOverlay").checked,
        targetApps: targetApps.length ? targetApps : undefined
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    const lines = (data.targets || []).map((id) => {
      const r = data.results?.[id] || {};
      return id + ": " + (r.status || "ok") + (r.filesWritten?.length ? " (" + r.filesWritten.join(", ") + ")" : "");
    });
    $("agentsResult").textContent = lines.join("\\n");
    setStatus(t().agentsSynced + (data.targets || []).join(", "), "ok");
  } catch (err) {
    setStatus(t().errPrefix + err.message, "err");
  } finally { $("syncAgentsBtn").disabled = false; }
});

setClient(clientTab);
loadState().catch((err) => setStatus(t().errPrefix + err.message, "err"));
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

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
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

function getWallpaperThumbDataUri(env, targetId, options = {}) {
  try {
    let wp = null;
    if (targetId && String(targetId).trim()) {
      wp = findLocalWallpaper(env, String(targetId).trim());
    } else {
      const cur = getCurrentWallpapers(env);
      wp = cur.monitors?.Monitor0?.wallpaper || null;
      if (!wp) {
        const first = listLocalWallpapers(env, { limit: 1, offset: 0 }).items[0];
        if (first) wp = findLocalWallpaper(env, first.id);
      }
    }
    if (!wp) return null;
    const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
    const imgPath = hd?.imagePath && fs.existsSync(hd.imagePath) ? hd.imagePath : wp.previewPath;
    if (!imgPath || !fs.existsSync(imgPath)) return null;
    const stat = fs.statSync(imgPath);
    const chosen = stat.size <= MAX_THUMB_BYTES ? imgPath : wp.previewPath;
    if (!chosen || !fs.existsSync(chosen) || fs.statSync(chosen).size > MAX_THUMB_BYTES) return null;
    const ext = path.extname(chosen).toLowerCase();
    const mime =
      ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg";
    return `data:${mime};base64,${fs.readFileSync(chosen).toString("base64")}`;
  } catch {
    return null;
  }
}

export function createControlPanelServer(options = {}) {
  const host = options.host || "127.0.0.1";
  const callTool =
    options.toolHandler ||
    createToolHandler({
      installDir: options.installDir,
      wallpapersDir: options.wallpapersDir,
      importedDir: options.importedDir,
      statePath: options.statePath,
      themeDir: options.themeDir,
      codexHome: options.codexHome,
      codexOverlayPath: options.codexOverlayPath,
      homeDir: options.homeDir,
      appData: options.appData,
      platform: options.platform,
      geminiSettingsPath: options.geminiSettingsPath,
      claudeHome: options.claudeHome,
      editorSettingsPaths: options.editorSettingsPaths,
      encoder: options.encoder,
      disableSampling: options.disableSampling
    });

  const getEnv = () =>
    locateWallpaperEngine({
      installDir: options.installDir,
      wallpapersDir: options.wallpapersDir,
      importedDir: options.importedDir
    });

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(HTML_UI);
      return;
    }

    if (req.method === "GET" && urlPath === "/api/state") {
      try {
        const state = getBridgeState(options.statePath);
        const env = getEnv();
        const current = getCurrentWallpapers(env);
        const catalog = listLocalWallpapers(env, { limit: 200, offset: 0 });
        sendJson(res, 200, {
          mode: state.mode,
          cloneModeEnabled: state.cloneModeEnabled,
          selectedTarget: state.selectedTarget,
          visual: state.visual,
          systemLocale: Intl.DateTimeFormat().resolvedOptions().locale || "en",
          lastSync: state.lastSync,
          current,
          codexOverlay: readCodexOverlayConfig(options.codexOverlayPath),
          wallpapers: catalog.items.map((w) => ({
            id: w.id,
            title: w.title,
            type: w.type,
            source: w.source,
            tags: w.tags || []
          }))
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/preview") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const target = typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined;
        const agy = await callTool("app_preview_settings", {
          cloneModeEnabled: body.cloneModeEnabled,
          target,
          visual: body.visual || {}
        });
        const codexBody = body.codex || {};
        const codex = await callTool("sync_codex_theme", {
          target,
          variant: codexBody.variant,
          codeThemeId: codexBody.codeThemeId,
          contrast: codexBody.contrast,
          opaqueWindows: typeof codexBody.opaqueWindows === "boolean" ? codexBody.opaqueWindows : false,
          surface: codexBody.surface,
          ink: codexBody.ink,
          accent: codexBody.accent,
          skill: codexBody.skill,
          dryRun: true
        });
        sendJson(res, 200, {
          agy,
          codex,
          wallpaperThumbDataUri: getWallpaperThumbDataUri(getEnv(), target, options)
        });
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/wallpapers/import") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req, MAX_IMPORT_BODY_BYTES);
        const result = importLocalImageWallpaper(body, {
          importedDir: options.importedDir,
          disableSampling: options.disableSampling
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "GET" && urlPath === "/api/apps") {
      try {
        const overlay = readCodexOverlayConfig(options.codexOverlayPath);
        sendJson(res, 200, {
          presets: PRESET_OVERLAY_APPS,
          running: listRunningOverlayApps({ platform: options.platform }),
          targetApps: overlay.targetApps || [],
          overlay
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/overlay/app-config") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await callTool("configure_app_overlay", {
          action: "set_app_config",
          processName: body.processName,
          titleContains: body.titleContains || "",
          label: body.label,
          resetProfile: Boolean(body.resetProfile),
          target: typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined,
          enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
          wallpaperOpacity: body.wallpaperOpacity,
          centerMask: body.centerMask,
          motionEnabled: typeof body.motionEnabled === "boolean" ? body.motionEnabled : undefined,
          motionIntensity: body.motionIntensity,
          effectStyle: body.effectStyle
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/overlay/apps") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await callTool("configure_app_overlay", {
          action: "set",
          target: typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined,
          targetApps: Array.isArray(body.targetApps) ? body.targetApps : undefined,
          enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
          wallpaperOpacity: body.wallpaperOpacity,
          centerMask: body.centerMask,
          motionEnabled: typeof body.motionEnabled === "boolean" ? body.motionEnabled : undefined,
          motionIntensity: body.motionIntensity,
          effectStyle: body.effectStyle
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/agents/sync") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await callTool("sync_agent_themes", {
          target: typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined,
          targets: Array.isArray(body.targets) ? body.targets : undefined,
          applyConfig: body.applyConfig !== false,
          dryRun: Boolean(body.dryRun),
          updateOverlay: Boolean(body.updateOverlay),
          targetApps: Array.isArray(body.targetApps) ? body.targetApps : undefined
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && urlPath === "/api/codex/overlay") {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const current = readCodexOverlayConfig(options.codexOverlayPath);
        const patch = body.toggle ? { enabled: !current.enabled } : body;
        const written = writeCodexOverlayConfig(patch, options.codexOverlayPath);
        sendJson(res, 200, { overlayConfigPath: written.configPath, overlay: written.config });
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (req.method === "POST" && (urlPath === "/api/codex/sync" || urlPath === "/api/codex/apply")) {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: "Forbidden origin" });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const isApply = urlPath === "/api/codex/apply";
        const target = typeof body.target === "string" && body.target.trim() ? body.target.trim() : undefined;
        const result = await callTool("sync_codex_theme", {
          target,
          variant: body.variant,
          codeThemeId: body.codeThemeId,
          contrast: body.contrast,
          opaqueWindows: typeof body.opaqueWindows === "boolean" ? body.opaqueWindows : false,
          surface: body.surface,
          ink: body.ink,
          accent: body.accent,
          skill: body.skill,
          overlay: body.overlay,
          writeCliTheme: true,
          applyCliConfig: Boolean(body.applyCliConfig),
          copyToClipboard: isApply ? true : Boolean(body.copyToClipboard)
        });
        let desktopSwitched = false;
        let desktopSwitchError = null;
        if (isApply && body.switchDesktop && target) {
          try {
            const sw = await callTool("switch_we_wallpaper", { target, dryRun: false });
            desktopSwitched = Boolean(sw?.switched);
          } catch (swErr) {
            desktopSwitchError = swErr instanceof Error ? swErr.message : String(swErr);
          }
        }
        sendJson(res, 200, { ...result, desktopSwitched, desktopSwitchError });
      } catch (err) {
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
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
        sendJson(res, err?.statusCode || 500, { error: err instanceof Error ? err.message : String(err) });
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
