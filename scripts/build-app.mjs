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
  --border: var(--color-border-primary, rgba(145, 175, 225, 0.22));
  --accent: var(--color-text-info, #6ea2ff);
  --ok-fg: var(--color-text-success, #4ade80);
  --warn-fg: var(--color-text-warning, #fbbf24);
  --err-fg: var(--color-text-danger, #f87171);
  --font: var(--font-sans, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif);
}
:root[data-theme="light"] {
  color-scheme: light;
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
}
.brand { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.brand h1 { margin: 0; font-size: 14px; font-weight: 700; }
.brand .sub { font-size: 11px; color: var(--fg-muted); }
.actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
button {
  font: inherit;
  color: var(--fg);
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 10px;
  cursor: pointer;
}
button:hover:not(:disabled) { filter: brightness(1.08); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
button.primary {
  background: var(--accent);
  color: #091124;
  border-color: transparent;
  font-weight: 700;
  padding: 6px 14px;
}
button.primary.dirty {
  box-shadow: 0 0 0 2px rgba(110, 162, 255, 0.35);
}
.pill-seg {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.pill-seg button {
  padding: 4px 9px;
  font-size: 11px;
  border-radius: 7px;
  background: rgba(10, 16, 32, 0.45);
  color: var(--fg-muted);
}
.pill-seg button.active {
  background: var(--accent);
  color: #091124;
  border-color: transparent;
  font-weight: 650;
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
  max-width: 90vw;
  z-index: 40;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.48);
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
  max-height: 260px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  scrollbar-color: rgba(145, 175, 225, 0.35) transparent;
}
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
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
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
  border-right: 1px solid rgba(255,255,255,0.08);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 3;
}
.sb-dot { height: 7px; border-radius: 4px; background: rgba(255,255,255,0.16); }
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
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255,255,255,0.14);
  background: rgba(18, 27, 54, 0.35);
}
.composer {
  width: 78%;
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 11px;
  border: 1px solid rgba(154,169,214,0.18);
  backdrop-filter: blur(6px);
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
  border-radius: 9px;
  font-size: 10.5px;
  border: 1px solid rgba(154,169,214,0.18);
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
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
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
  border-radius: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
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
