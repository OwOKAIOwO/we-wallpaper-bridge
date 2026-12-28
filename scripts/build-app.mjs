import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "src", "app", "panel-client.mjs");
const outHtml = path.join(root, "dist", "panel-app.html");

const bundled = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  format: "iife",
  minify: true,
  target: "es2022",
  platform: "browser"
});

const jsCode = bundled.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const css = `
:root {
  color-scheme: dark;
  --bg: var(--color-background-primary, #0e1424);
  --surface: var(--color-background-secondary, #151d33);
  --surface-alt: var(--color-background-tertiary, #1c2642);
  --fg: var(--color-text-primary, #eaf0ff);
  --fg-muted: var(--color-text-secondary, #9db0d4);
  --border: var(--color-border-primary, rgba(190, 214, 255, 0.22));
  --glass-bg: linear-gradient(155deg, rgba(255, 255, 255, 0.10) 0%, rgba(16, 26, 52, 0.18) 100%);
  --glass-pop-bg: linear-gradient(160deg, rgba(24, 36, 68, 0.44) 0%, rgba(12, 18, 36, 0.34) 100%);
  --glass-border: rgba(220, 236, 255, 0.32);
  --glass-specular: rgba(255, 255, 255, 0.42);
  --glass-inner: rgba(145, 190, 255, 0.08);
  --glass-shadow: 0 10px 30px rgba(3, 7, 20, 0.28), inset 0 1px 0 var(--glass-specular), inset 0 -1px 0 rgba(175, 215, 255, 0.22);
  --glass-pop-shadow: 0 22px 54px rgba(2, 6, 18, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.42), inset 0 -1px 0 rgba(175, 215, 255, 0.22);
  --accent: var(--color-text-info, #6ea2ff);
  --ok-fg: var(--color-text-success, #4ade80);
  --warn-fg: var(--color-text-warning, #fbbf24);
  --err-fg: var(--color-text-danger, #f87171);
  --font: var(--font-sans, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif);
}
:root[data-theme="light"] {
  color-scheme: light;
  --glass-bg: linear-gradient(155deg, rgba(255, 255, 255, 0.32) 0%, rgba(235, 244, 255, 0.16) 100%);
  --glass-pop-bg: linear-gradient(160deg, rgba(255, 255, 255, 0.58) 0%, rgba(240, 246, 255, 0.44) 100%);
  --glass-border: rgba(255, 255, 255, 0.65);
  --glass-specular: rgba(255, 255, 255, 0.9);
  --glass-inner: rgba(255, 255, 255, 0.25);
  --glass-shadow: 0 10px 28px rgba(15, 23, 42, 0.12), inset 0 1px 0 var(--glass-specular), inset 0 -1px 0 rgba(148, 163, 184, 0.2);
  --glass-pop-shadow: 0 22px 48px rgba(15, 23, 42, 0.22), inset 0 1px 0 var(--glass-specular);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--fg);
  font: 12.5px/1.45 var(--font);
}
.shell {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  max-width: 1120px;
  margin: 0 auto;
}
.topbar {
  position: relative;
  z-index: 100;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(24px) saturate(200%) brightness(1.06);
  -webkit-backdrop-filter: blur(24px) saturate(200%) brightness(1.06);
  box-shadow: var(--glass-shadow);
}
.brand { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.brand h1 { margin: 0; font-size: 14px; font-weight: 700; }
.brand .sub { font-size: 11px; color: var(--fg-muted); }
.actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
button {
  font: inherit;
  color: var(--fg);
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--glass-border);
  border-radius: 9px;
  padding: 6px 10px;
  cursor: pointer;
  backdrop-filter: blur(14px) saturate(180%);
  -webkit-backdrop-filter: blur(14px) saturate(180%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24);
}
button:hover:not(:disabled) { filter: brightness(1.1); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
button.primary {
  background: linear-gradient(135deg, rgba(110, 162, 255, 0.95), rgba(155, 135, 245, 0.92));
  color: #091124;
  border-color: rgba(255, 255, 255, 0.35);
  font-weight: 700;
  padding: 6px 14px;
  box-shadow: 0 6px 18px rgba(110, 162, 255, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.5);
}
button.primary.dirty {
  box-shadow: 0 0 0 2px rgba(110, 162, 255, 0.42), 0 6px 18px rgba(110, 162, 255, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.5);
}
.pill-seg {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.pill-seg button {
  padding: 4px 9px;
  font-size: 11px;
  border-radius: 8px;
  background: rgba(12, 18, 36, 0.42);
  color: var(--fg-muted);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.pill-seg button.active {
  background: linear-gradient(135deg, rgba(110, 162, 255, 0.92), rgba(155, 135, 245, 0.88));
  color: #091124;
  border-color: rgba(255, 255, 255, 0.32);
  font-weight: 650;
  box-shadow: 0 4px 12px rgba(110, 162, 255, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.45);
}
.wp-picker {
  position: relative;
}
.wp-trigger {
  min-width: 190px;
  max-width: 280px;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
}
.wp-trigger-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wp-pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 320px;
  max-width: min(340px, calc(100vw - 28px));
  max-height: 360px;
  z-index: 200;
  border-radius: 14px;
  background: var(--glass-pop-bg);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(28px) saturate(200%) brightness(1.06);
  -webkit-backdrop-filter: blur(28px) saturate(200%) brightness(1.06);
  box-shadow: var(--glass-pop-shadow);
  padding: 8px;
  display: none;
  flex-direction: column;
  gap: 7px;
}
.wp-pop.open { display: flex; }
.wp-search {
  width: 100%;
  font: inherit;
  color: var(--fg);
  background: rgba(8, 12, 24, 0.7);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 9px;
  outline: none;
}
.wp-search:focus { border-color: var(--accent); }
.wp-list {
  max-height: 240px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 2px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  scrollbar-color: rgba(145, 175, 225, 0.42) transparent;
}
.wp-list::-webkit-scrollbar { width: 6px; }
.wp-list::-webkit-scrollbar-thumb { background: rgba(145, 175, 225, 0.36); border-radius: 999px; }
.wp-list::-webkit-scrollbar-track { background: transparent; }
.wp-item {
  width: 100%;
  text-align: left;
  padding: 6px 8px;
  border-radius: 7px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--fg);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.wp-item:hover { background: var(--surface-alt); }
.wp-item.active {
  background: rgba(110, 162, 255, 0.18);
  border-color: var(--accent);
}
.wp-item-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wp-tag {
  font-size: 10px;
  color: var(--fg-muted);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 1px 6px;
  flex-shrink: 0;
}
.badge {
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--fg-muted);
}
.badge.dirty { color: var(--warn-fg); border-color: var(--warn-fg); }
.badge.saved { color: var(--ok-fg); border-color: var(--ok-fg); }
.preview-card {
  position: relative;
  z-index: 1;
  border-radius: 14px;
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(20px) saturate(180%) brightness(1.04);
  -webkit-backdrop-filter: blur(20px) saturate(180%) brightness(1.04);
  box-shadow: var(--glass-shadow);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.preview-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.seg { display: inline-flex; gap: 4px; }
.seg button { padding: 4px 9px; font-size: 11.5px; }
.seg button.active {
  background: var(--accent);
  color: #091124;
  border-color: transparent;
  font-weight: 650;
}
.stage-wrap {
  display: flex;
  justify-content: center;
  background: rgba(0, 0, 0, 0.25);
  border-radius: 10px;
  padding: 10px;
  border: 1px solid var(--border);
}
.stage {
  position: relative;
  width: 100%;
  max-width: 680px;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: #0c132a;
}
.stage.ratio-4-3 { max-width: 520px; aspect-ratio: 4 / 3; }
.stage.ratio-narrow { max-width: 320px; aspect-ratio: 3 / 4; }
.stage-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}
.stage-home-mask {
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 12%, rgba(0,0,0,0.6) 35%, rgba(0,0,0,0.25) 55%, rgba(0,0,0,0.07) 72%, transparent 85%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 12%, rgba(0,0,0,0.6) 35%, rgba(0,0,0,0.25) 55%, rgba(0,0,0,0.07) 72%, transparent 85%);
}
.stage-col {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 66%;
  height: 100%;
  pointer-events: none;
}
.stage-col img { width: 100%; height: 100%; object-fit: fill; display: block; }
.stage-sidebar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 18%;
  border-right: 1px solid rgba(255,255,255,0.18);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 3;
  backdrop-filter: blur(18px) saturate(185%);
  -webkit-backdrop-filter: blur(18px) saturate(185%);
  box-shadow: inset -1px 0 0 rgba(255,255,255,0.1);
}
.sb-dot { height: 7px; border-radius: 4px; background: rgba(255,255,255,0.2); }
.sb-dot.short { width: 65%; }
.stage-ui {
  position: absolute;
  inset: 0 0 0 18%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  padding: 14px;
  gap: 8px;
  z-index: 2;
}
.home-pill {
  padding: 5px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  backdrop-filter: blur(18px) saturate(185%);
  -webkit-backdrop-filter: blur(18px) saturate(185%);
  border: 1px solid rgba(255,255,255,0.24);
  background: linear-gradient(155deg, rgba(255,255,255,0.14), rgba(18,27,54,0.28));
  box-shadow: 0 8px 22px rgba(2,6,18,0.28), inset 0 1px 0 rgba(255,255,255,0.32);
}
.composer {
  width: 78%;
  border-radius: 11px;
  padding: 9px 12px;
  font-size: 11px;
  border: 1px solid rgba(205,224,255,0.24);
  backdrop-filter: blur(18px) saturate(185%);
  -webkit-backdrop-filter: blur(18px) saturate(185%);
  box-shadow: 0 10px 26px rgba(2,6,18,0.3), inset 0 1px 0 rgba(255,255,255,0.28);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.chat-stream {
  width: 78%;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 8px;
  overflow: hidden;
  padding-bottom: 4px;
}
.user-bubble {
  align-self: flex-end;
  max-width: 76%;
  padding: 6px 10px;
  border-radius: 10px;
  font-size: 10.5px;
  border: 1px solid rgba(205,224,255,0.22);
  backdrop-filter: blur(18px) saturate(185%);
  -webkit-backdrop-filter: blur(18px) saturate(185%);
  box-shadow: 0 6px 18px rgba(2,6,18,0.24), inset 0 1px 0 rgba(255,255,255,0.26);
}
.assistant-prose {
  font-size: 10.5px;
  line-height: 1.45;
  text-shadow: 0 1px 2px rgba(0,0,0,0.45);
}
.send-dot {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  flex-shrink: 0;
}
.grid {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}
.card {
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  border-radius: 14px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  backdrop-filter: blur(20px) saturate(180%) brightness(1.04);
  -webkit-backdrop-filter: blur(20px) saturate(180%) brightness(1.04);
  box-shadow: var(--glass-shadow);
}
.card h2 { margin: 0; font-size: 12px; font-weight: 700; color: var(--fg); }
.row { display: flex; flex-direction: column; gap: 3px; }
.label { display: flex; justify-content: space-between; font-size: 11px; color: var(--fg-muted); }
.val { color: var(--accent); font-weight: 600; font-variant-numeric: tabular-nums; }
input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; cursor: pointer; }
.toggle {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  cursor: pointer;
}
.toggle input { accent-color: var(--accent); width: 14px; height: 14px; cursor: pointer; }
.status {
  padding: 8px 11px;
  border-radius: 12px;
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  box-shadow: var(--glass-shadow);
  font-size: 11.5px;
  color: var(--fg-muted);
  white-space: pre-wrap;
}
.status.ok { border-color: rgba(74,222,128,0.4); color: var(--ok-fg); }
.status.warn { border-color: rgba(251,191,36,0.4); color: var(--warn-fg); }
.status.err { border-color: rgba(248,113,113,0.45); color: var(--err-fg); }
`;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>WE Wallpaper Panel / WE 壁纸面板</title>
<style>${css}</style>
</head>
<body>
<div id="root" class="shell">
  <div class="status">Connecting to WE Wallpaper Bridge… / 正在连接 WE Wallpaper Bridge…</div>
</div>
<script>${jsCode}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, html, "utf8");
process.stdout.write(`Built ${outHtml} (${Buffer.byteLength(html, "utf8")} bytes)\n`);
