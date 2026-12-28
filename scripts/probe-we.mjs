import {
  findLocalWallpaper,
  getCurrentWallpapers,
  listLocalWallpapers,
  readWallpaperMetadata
} from "../src/we-catalog.mjs";
import { locateWallpaperEngine } from "../src/we-locator.mjs";

function parseArgs(argv) {
  const opts = { json: false, id: null, sample: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--id" && argv[i + 1]) opts.id = argv[++i];
    else if (a === "--sample" && argv[i + 1]) opts.sample = Math.max(1, Number(argv[++i]) || 1);
  }
  return opts;
}

function summarizeLibrary(allItems) {
  const bySource = {};
  const byType = {};
  for (const item of allItems) {
    bySource[item.source] = (bySource[item.source] || 0) + 1;
    byType[item.type] = (byType[item.type] || 0) + 1;
  }
  return { total: allItems.length, bySource, byType };
}

function pickSamples(allItems, perKind) {
  const buckets = { scene_packed: [], scene_unpacked: [], video: [], web: [], unknown: [] };
  for (const item of allItems) {
    const deep = readWallpaperMetadata(item.dir, item.source, { deep: true });
    if (!deep) continue;
    if (deep.type === "scene") {
      const key = deep.motionProfile?.packed ? "scene_packed" : "scene_unpacked";
      if (buckets[key].length < perKind) buckets[key].push(deep);
    } else if (deep.type === "video") {
      if (buckets.video.length < perKind) buckets.video.push(deep);
    } else if (deep.type === "web") {
      if (buckets.web.length < perKind) buckets.web.push(deep);
    } else if (buckets.unknown.length < perKind) {
      buckets.unknown.push(deep);
    }
    if (Object.values(buckets).every((arr) => arr.length >= perKind)) break;
  }
  return buckets;
}

function fmtMb(bytes) {
  return `${(bytes / 1048576).toFixed(2)} MiB`;
}

const opts = parseArgs(process.argv.slice(2));
const env = locateWallpaperEngine();
const current = getCurrentWallpapers(env);
const catalog = listLocalWallpapers(env, { limit: 200, offset: 0 });
const allItems = catalog.items;
for (let off = catalog.items.length; off < catalog.total; off += 200) {
  const page = listLocalWallpapers(env, { limit: 200, offset: off });
  allItems.push(...page.items);
}

const report = {
  environment: env,
  current,
  librarySummary: summarizeLibrary(allItems),
  target: opts.id ? findLocalWallpaper(env, opts.id) : null,
  samples: pickSamples(allItems, opts.sample)
};

if (opts.json) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

console.log("=== Wallpaper Engine Probe ===");
console.log(`installDir     : ${env.installDir || "NOT FOUND"}`);
console.log(`configPath     : ${env.configPath || "NOT FOUND"}`);
console.log(`activeUserKey  : ${current.userKey || "NOT FOUND"}`);
console.log(`executablePath : ${env.executablePath || "NOT FOUND"}`);
if (env.macLiveEngines?.length) {
  console.log("macLiveEngines :");
  for (const eng of env.macLiveEngines) {
    console.log(`  - ${eng.name}: ${eng.installed ? `installed (${eng.appPath})` : "not installed"}`);
  }
}
console.log("roots          :");
for (const r of env.roots) console.log(`  - [${r.source}] ${r.dir}`);

console.log("\n=== Active Wallpapers ===");
for (const [mon, info] of Object.entries(current.monitors || {})) {
  if (!info.wallpaper) {
    console.log(`  ${mon}: ${info.file || "(none)"} (exists=${info.exists}, outsideLocalRoots=${info.outsideLocalRoots})`);
    continue;
  }
  const wp = info.wallpaper;
  const mp = wp.motionProfile || {};
  console.log(`  ${mon}: ${wp.title} (${wp.id}) [${wp.type}]`);
  console.log(`    dir       : ${wp.dir}`);
  console.log(`    size      : ${fmtMb(wp.sizeBytes)} (${wp.fileCount} files)`);
  console.log(`    schemeHex : ${wp.schemeColorHex || "n/a"} | audio=${wp.supportsAudioProcessing}`);
  if (wp.pkgSummary) {
    console.log(`    pkg       : ${wp.pkgSummary.magic || "err"}, ${wp.pkgSummary.entryCount ?? 0} entries, hasSceneJson=${wp.pkgSummary.hasSceneJson}`);
  }
  if (mp.kind === "scene") {
    console.log(`    scene     : objs=${mp.objectCount}, effects=${mp.effectCount}, particles=${mp.particleCount}, shaders=${mp.shaderCount}, scripts=${mp.hasScripts}, proj=${mp.projection ? `${mp.projection.width}x${mp.projection.height}` : "n/a"}`);
  }
  console.log(`    perf      : ${wp.performance.level} | clone=${wp.performance.cloneFeasibility}`);
  for (const w of wp.performance.warnings) console.log(`      ! ${w}`);
}

console.log("\n=== Local Library Summary ===");
console.log(`  total     : ${report.librarySummary.total}`);
console.log(`  bySource  : ${JSON.stringify(report.librarySummary.bySource)}`);
console.log(`  byType    : ${JSON.stringify(report.librarySummary.byType)}`);

if (report.target) {
  console.log("\n=== Requested Target ===");
  console.log(JSON.stringify(report.target, null, 2));
}

console.log("\n=== Sample Inspections ===");
for (const [kind, list] of Object.entries(report.samples)) {
  if (list.length === 0) {
    console.log(`  [${kind}] (none found)`);
    continue;
  }
  for (const wp of list) {
    const mp = wp.motionProfile || {};
    console.log(`  [${kind}] ${wp.id} "${wp.title}" (${wp.source}) | ${fmtMb(wp.sizeBytes)} | perf=${wp.performance.level} | clone=${wp.performance.cloneFeasibility}`);
    if (mp.kind === "scene") {
      console.log(`    sceneSource=${mp.sceneSource}, effects=${mp.effectCount}, particles=${mp.particleCount}, shaders=${mp.shaderCount}, scripts=${mp.hasScripts}`);
    } else if (mp.kind === "web") {
      console.log(`    entry=${mp.entryFile}, assets=${JSON.stringify(mp.assetCounts)}`);
    } else if (mp.kind === "video") {
      console.log(`    file=${mp.file}, videoSize=${fmtMb(mp.videoSizeBytes || 0)}`);
    }
  }
}
