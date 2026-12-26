import { createToolHandler } from "../src/mcp-server.mjs";

function parseBool(val) {
  const s = String(val || "").trim().toLowerCase();
  if (["on", "true", "1", "yes"].includes(s)) return true;
  if (["off", "false", "0", "no"].includes(s)) return false;
  return undefined;
}

function parseIntensity(raw) {
  const num = Number(raw);
  return Number.isFinite(num) && String(raw).trim() !== "" ? num : raw;
}

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    json: false,
    monitor: "Monitor0",
    mode: "auto",
    target: undefined,
    themeDir: undefined,
    provider: "auto",
    motionEnabled: undefined,
    motionIntensity: undefined,
    chatBackgroundEnabled: undefined,
    chatMotionEnabled: undefined,
    chatMotionIntensity: undefined,
    chatEffectStyle: undefined,
    chatLayout: undefined,
    qualityMode: undefined,
    homeOpacity: undefined,
    chatOpacity: undefined,
    chatColumnOpacity: undefined,
    cardOpacity: undefined,
    sidebarOpacity: undefined,
    fitMode: undefined,
    scaleEnabled: undefined,
    zoom: undefined,
    focusX: undefined,
    focusY: undefined
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--monitor" && argv[i + 1]) opts.monitor = argv[++i];
    else if (a === "--mode" && argv[i + 1]) opts.mode = argv[++i];
    else if (a === "--target" && argv[i + 1]) opts.target = argv[++i];
    else if (a === "--theme-dir" && argv[i + 1]) opts.themeDir = argv[++i];
    else if (a === "--provider" && argv[i + 1]) opts.provider = argv[++i];
    else if (a === "--motion" && argv[i + 1]) opts.motionEnabled = parseBool(argv[++i]);
    else if (a === "--intensity" && argv[i + 1]) opts.motionIntensity = parseIntensity(argv[++i]);
    else if (a === "--chat-bg" && argv[i + 1]) opts.chatBackgroundEnabled = parseBool(argv[++i]);
    else if (a === "--chat-motion" && argv[i + 1]) opts.chatMotionEnabled = parseBool(argv[++i]);
    else if (a === "--chat-intensity" && argv[i + 1]) opts.chatMotionIntensity = parseIntensity(argv[++i]);
    else if (a === "--chat-style" && argv[i + 1]) opts.chatEffectStyle = argv[++i];
    else if (a === "--chat-layout" && argv[i + 1]) opts.chatLayout = argv[++i];
    else if (a === "--quality" && argv[i + 1]) opts.qualityMode = argv[++i];
    else if (a === "--home-opacity" && argv[i + 1]) opts.homeOpacity = Number(argv[++i]);
    else if (a === "--chat-opacity" && argv[i + 1]) opts.chatOpacity = Number(argv[++i]);
    else if (a === "--chat-column-opacity" && argv[i + 1]) opts.chatColumnOpacity = Number(argv[++i]);
    else if (a === "--card-opacity" && argv[i + 1]) opts.cardOpacity = Number(argv[++i]);
    else if (a === "--sidebar-opacity" && argv[i + 1]) opts.sidebarOpacity = Number(argv[++i]);
    else if (a === "--fit" && argv[i + 1]) opts.fitMode = argv[++i];
    else if (a === "--scale" && argv[i + 1]) opts.scaleEnabled = parseBool(argv[++i]);
    else if (a === "--zoom" && argv[i + 1]) opts.zoom = Number(argv[++i]);
    else if (a === "--focus-x" && argv[i + 1]) opts.focusX = Number(argv[++i]);
    else if (a === "--focus-y" && argv[i + 1]) opts.focusY = Number(argv[++i]);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const callTool = createToolHandler({ themeDir: opts.themeDir });
const res = await callTool("sync_companion_background", {
  monitor: opts.monitor,
  target: opts.target,
  mode: opts.mode,
  dryRun: opts.dryRun,
  provider: opts.provider,
  motionEnabled: opts.motionEnabled,
  motionIntensity: opts.motionIntensity,
  chatBackgroundEnabled: opts.chatBackgroundEnabled,
  chatMotionEnabled: opts.chatMotionEnabled,
  chatMotionIntensity: opts.chatMotionIntensity,
  chatEffectStyle: opts.chatEffectStyle,
  chatLayout: opts.chatLayout,
  qualityMode: opts.qualityMode,
  homeOpacity: opts.homeOpacity,
  chatOpacity: opts.chatOpacity,
  chatColumnOpacity: opts.chatColumnOpacity,
  cardOpacity: opts.cardOpacity,
  sidebarOpacity: opts.sidebarOpacity,
  fitMode: opts.fitMode,
  scaleEnabled: opts.scaleEnabled,
  zoom: opts.zoom,
  focusX: opts.focusX,
  focusY: opts.focusY
});

if (opts.json) {
  console.log(JSON.stringify(res, null, 2));
  process.exit(0);
}

console.log("=== Wallpaper Bridge Sync ===");
console.log(`status         : ${res.status}`);
console.log(`effectiveMode  : ${res.effectiveMode}`);
if (res.cloneTier) console.log(`cloneTier      : ${res.cloneTier}`);
console.log(`monitor        : ${res.monitor}`);
if (res.styleSummary?.sourceWallpaper) {
  console.log(`wallpaper      : ${res.styleSummary.sourceWallpaper.title} (${res.styleSummary.sourceWallpaper.id})`);
}
if (res.provider) console.log(`provider       : ${res.provider}`);
if (res.targetPluginDir) console.log(`targetDir      : ${res.targetPluginDir}`);
if (res.visual) console.log(`visual         : ${JSON.stringify(res.visual)}`);
if (res.surfaces) console.log(`surfaces       : ${res.surfaces.join(", ")}`);
const style = res.styleSummary || res.styleProfile;
if (style) {
  console.log(`mode           : ${style.mode}`);
  console.log(`atmosphere     : ${style.atmosphere}`);
  console.log(`palette        : ${style.palette.join(", ")}`);
  if (style.accents?.length) console.log(`accents        : ${style.accents.join(", ")}`);
  console.log(`sampledPreview : ${style.sampledPreview}`);
  console.log(`rhythm         : ${JSON.stringify(style.rhythm)}`);
}
if (res.assetSizes) {
  console.log(`sizes          : home=${res.assetSizes.homeBytes}B, chat=${res.assetSizes.chatBytes}B, chatColumn=${res.assetSizes.chatColumnBytes || 0}B, theme=${res.assetSizes.themeBytes}B`);
}
if (res.filesWritten?.length) {
  console.log("filesWritten   :");
  for (const f of res.filesWritten) console.log(`  - ${f}`);
}
if (res.fallbackNotice) console.log(`fallbackNotice : ${res.fallbackNotice}`);
if (res.notices?.length) {
  console.log("notices        :");
  for (const n of res.notices) console.log(`  ! ${n}`);
}
if (res.warnings?.length) {
  console.log("warnings       :");
  for (const w of res.warnings) console.log(`  ! ${w}`);
}
console.log(`performance    : ${res.performance?.level}`);
console.log(`message        : ${res.message}`);
