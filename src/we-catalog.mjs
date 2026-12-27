import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { readPkgIndex, readPkgSceneJson } from "./pkg-reader.mjs";
import { resolveHighResSourceImage } from "./tex-extractor.mjs";
import {
  findRootForPath,
  isPathInsideRoots,
  isUriLike,
  resolveActiveUserConfig
} from "./we-locator.mjs";

const execFileAsync = promisify(execFile);

const SVG_MAX_BYTES = 524288;
const RASTER_MAX_BYTES = 4194304;
const SIZE_WARN_BYTES = 15 * 1024 * 1024;
const SIZE_HIGH_BYTES = 50 * 1024 * 1024;

export function schemeColorToHex(value) {
  if (typeof value !== "string") return null;
  const parts = value.trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const toByte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (
    "#" +
    parts
      .map((v) => toByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

function inferWallpaperType(meta) {
  if (typeof meta.type === "string" && meta.type.trim()) {
    return meta.type.trim().toLowerCase();
  }
  const file = typeof meta.file === "string" ? meta.file.toLowerCase() : "";
  if (file.endsWith(".json") || file.endsWith(".pkg")) return "scene";
  if (file.endsWith(".html") || file.endsWith(".htm")) return "web";
  if (/\.(mp4|webm|mov|mkv|avi|wmv)$/i.test(file)) return "video";
  return "unknown";
}

function safeReadJson(filePath) {
  try {
    return { data: JSON.parse(fs.readFileSync(filePath, "utf8")), error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

export function getDirStats(dirPath, maxDepth = 3) {
  let sizeBytes = 0;
  let fileCount = 0;
  const resolvedBase = path.resolve(dirPath);
  const basePrefix =
    (process.platform === "win32" ? resolvedBase.toLowerCase() : resolvedBase) + path.sep;

  function walk(current, depth) {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        try {
          const real = path.resolve(fs.realpathSync(fullPath));
          const normReal = process.platform === "win32" ? real.toLowerCase() : real;
          if (!normReal.startsWith(basePrefix)) continue;
        } catch {
          continue;
        }
      }
      if (entry.isDirectory()) {
        if (depth < maxDepth) walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          sizeBytes += fs.statSync(fullPath).size;
          fileCount++;
        } catch {
          // skip unreadable file
        }
      }
    }
  }

  walk(resolvedBase, 0);
  return { sizeBytes, fileCount };
}

function collectFilesByExt(dirPath, maxDepth = 2) {
  const files = [];
  function walk(current, depth) {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth) walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push(path.relative(dirPath, full).replace(/\\/g, "/"));
      }
    }
  }
  walk(dirPath, 0);
  return files;
}

function hasScriptField(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return false;
  if (Array.isArray(value)) return value.some((v) => hasScriptField(v, depth + 1));
  for (const [k, v] of Object.entries(value)) {
    if (k.toLowerCase() === "script" && v) return true;
    if (typeof v === "object" && hasScriptField(v, depth + 1)) return true;
  }
  return false;
}

function analyzeSceneData(scene, entryNames = [], diskFiles = []) {
  const objects = Array.isArray(scene?.objects) ? scene.objects : [];
  const effectSet = new Set();
  let particleCount = 0;
  let soundCount = 0;
  let scriptObjectCount = 0;

  for (const obj of objects) {
    if (obj?.particle) particleCount++;
    if (obj?.sound) soundCount++;
    if (hasScriptField(obj)) scriptObjectCount++;
    if (Array.isArray(obj?.effects)) {
      for (const ef of obj.effects) {
        const key = ef?.file || ef?.name;
        if (key) effectSet.add(String(key));
      }
    }
  }

  const allPaths = [...entryNames, ...diskFiles];
  const shaderCount = allPaths.filter((p) => /\.(vert|frag|hlsl|glsl)$/i.test(p)).length;
  const scriptFileCount = allPaths.filter((p) => /(^|\/)scripts\/|\.js$/i.test(p)).length;
  const general = scene?.general || {};
  const proj = general.orthogonalprojection || null;

  return {
    objectCount: objects.length,
    effectCount: effectSet.size,
    effects: [...effectSet].slice(0, 30),
    particleCount,
    soundCount,
    shaderCount,
    scriptObjectCount,
    scriptFileCount,
    hasScripts: scriptObjectCount > 0 || scriptFileCount > 0,
    projection:
      proj && Number.isFinite(proj.width) && Number.isFinite(proj.height)
        ? { width: proj.width, height: proj.height }
        : null,
    bloom: Boolean(general.bloom),
    cameraParallax: Boolean(general.cameraparallax),
    cameraShake: Boolean(general.camerashake),
    clearColorHex: schemeColorToHex(general.clearcolor),
    ambientColorHex: schemeColorToHex(general.ambientcolor)
  };
}

export function extractMotionProfile(wallpaperDir, meta, pkgInfo) {
  const type = meta.type;
  const supportsAudioProcessing = Boolean(meta.supportsAudioProcessing);

  if (type === "scene") {
    const diskFiles = collectFilesByExt(wallpaperDir, 2);
    let scene = pkgInfo?.scene ?? null;
    let sceneSource = pkgInfo?.scene ? "scene.pkg" : null;
    let parseError = pkgInfo?.parseError ?? null;

    if (!scene) {
      const candidateName =
        typeof meta.file === "string" && meta.file.toLowerCase().endsWith(".json")
          ? meta.file
          : "scene.json";
      const scenePath = path.join(wallpaperDir, candidateName);
      if (fs.existsSync(scenePath)) {
        const parsed = safeReadJson(scenePath);
        scene = parsed.data;
        parseError = parsed.error;
        sceneSource = candidateName;
      }
    }

    const entryNames = pkgInfo?.index?.entries?.map((e) => e.name) ?? [];
    const details = scene
      ? analyzeSceneData(scene, entryNames, diskFiles)
      : {
          objectCount: 0,
          effectCount: 0,
          effects: [],
          particleCount: 0,
          soundCount: 0,
          shaderCount: entryNames.filter((p) => /\.(vert|frag|hlsl|glsl)$/i.test(p)).length,
          scriptObjectCount: 0,
          scriptFileCount: diskFiles.filter((p) => /(^|\/)scripts\/|\.js$/i.test(p)).length,
          hasScripts: diskFiles.some((p) => /(^|\/)scripts\/|\.js$/i.test(p)),
          projection: null,
          bloom: false,
          cameraParallax: false,
          cameraShake: false,
          clearColorHex: null,
          ambientColorHex: null
        };

    return {
      kind: "scene",
      sceneSource,
      packed: Boolean(pkgInfo?.index),
      supportsAudioProcessing,
      parseError,
      ...details
    };
  }

  if (type === "video") {
    const videoPath = meta.file ? path.join(wallpaperDir, meta.file) : null;
    let videoSizeBytes = 0;
    let videoExt = null;
    if (videoPath && fs.existsSync(videoPath)) {
      try {
        videoSizeBytes = fs.statSync(videoPath).size;
      } catch {
        videoSizeBytes = 0;
      }
      videoExt = path.extname(videoPath).toLowerCase();
    }
    return {
      kind: "video",
      file: meta.file || null,
      videoExt,
      videoSizeBytes,
      supportsAudioProcessing,
      hasScripts: false
    };
  }

  if (type === "web") {
    const files = collectFilesByExt(wallpaperDir, 2);
    const countExt = (re) => files.filter((f) => re.test(f)).length;
    const jsCount = countExt(/\.js$/i);
    return {
      kind: "web",
      entryFile: meta.file || "index.html",
      supportsAudioProcessing,
      hasScripts: jsCount > 0,
      assetCounts: {
        html: countExt(/\.html?$/i),
        js: jsCount,
        css: countExt(/\.css$/i),
        svg: countExt(/\.svg$/i),
        webp: countExt(/\.webp$/i),
        png: countExt(/\.png$/i),
        jpg: countExt(/\.jpe?g$/i)
      }
    };
  }

  return {
    kind: type || "unknown",
    file: meta.file || null,
    supportsAudioProcessing,
    hasScripts: false
  };
}

export function assessPerformance(entry, motionProfile) {
  const warnings = [];
  let score = 0;
  const sizeBytes = entry.sizeBytes || 0;

  if (sizeBytes >= SIZE_HIGH_BYTES) {
    score += 3;
    warnings.push(`壁纸目录体积较大 (${(sizeBytes / 1048576).toFixed(1)} MiB >= 50 MiB)`);
  } else if (sizeBytes >= SIZE_WARN_BYTES) {
    score += 1;
    warnings.push(`壁纸目录体积偏大 (${(sizeBytes / 1048576).toFixed(1)} MiB >= 15 MiB)`);
  }

  if (entry.previewPath && fs.existsSync(entry.previewPath)) {
    const ext = path.extname(entry.previewPath).toLowerCase();
    let previewBytes = 0;
    try {
      previewBytes = fs.statSync(entry.previewPath).size;
    } catch {
      previewBytes = 0;
    }
    if (ext === ".gif") {
      warnings.push("预览图为 .gif，Antigravity 主题壁纸不支持 .gif 格式，需转码或回退");
    } else if (ext === ".svg" && previewBytes > SVG_MAX_BYTES) {
      warnings.push(`预览 SVG 超过 Antigravity 上限 (${previewBytes} B > ${SVG_MAX_BYTES} B)`);
    } else if (/\.(webp|png|jpe?g)$/i.test(ext) && previewBytes > RASTER_MAX_BYTES) {
      warnings.push(`预览图超过 Antigravity 上限 (${previewBytes} B > ${RASTER_MAX_BYTES} B)`);
    }
  }

  if (motionProfile?.projection) {
    const { width, height } = motionProfile.projection;
    if (width >= 3840 || height >= 2160) {
      score += 2;
      warnings.push(`高分辨率场景 (${width}x${height})，实时渲染或导出需降采样`);
    }
  }

  if (motionProfile?.kind === "scene") {
    if ((motionProfile.shaderCount || 0) >= 6) {
      score += 2;
      warnings.push(`包含较多着色器 (${motionProfile.shaderCount} 个)`);
    }
    if ((motionProfile.effectCount || 0) >= 6) {
      score += 2;
      warnings.push(`包含较多特效层 (${motionProfile.effectCount} 个)`);
    }
    if ((motionProfile.particleCount || 0) >= 4) {
      score += 2;
      warnings.push(`包含较多粒子系统 (${motionProfile.particleCount} 个)`);
    }
  }

  if (motionProfile?.supportsAudioProcessing) {
    score += 1;
    warnings.push("壁纸依赖音频响应；Antigravity 背景沙箱无实时音频输入，只能模拟静态节奏");
  }

  let cloneFeasibility = "static_fallback";
  if (motionProfile?.kind === "scene") {
    if (motionProfile.hasScripts || (motionProfile.shaderCount || 0) > 0 || (motionProfile.effectCount || 0) > 0) {
      warnings.push("包含原生脚本/着色器/特效，无法在 Antigravity <img> 沙箱原样运行，需 AI 近似动效或静态回退");
      cloneFeasibility = "ai_approximate";
    } else if ((motionProfile.particleCount || 0) > 0) {
      cloneFeasibility = "ai_approximate";
    } else {
      cloneFeasibility = entry.previewPath ? "static_fallback" : "static_fallback";
    }
  } else if (motionProfile?.kind === "web") {
    if (motionProfile.hasScripts) {
      warnings.push("Web 壁纸含 JavaScript 脚本，Antigravity SVG/<img> 安全模式会拦截脚本，需 AI 近似或回退");
      cloneFeasibility = "ai_approximate";
    } else {
      cloneFeasibility = "direct";
    }
  } else if (motionProfile?.kind === "video") {
    warnings.push("视频壁纸无法直接嵌入 Antigravity 主题壁纸，需抽帧/转码为 WebP (<=4 MiB) 或回退预览图");
    cloneFeasibility = "ai_approximate";
  }

  const level = score >= 4 ? "high" : score >= 2 ? "medium" : "low";
  return {
    level,
    warnings,
    antigravityLimits: {
      svgMaxBytes: SVG_MAX_BYTES,
      rasterMaxBytes: RASTER_MAX_BYTES,
      supportsGif: false,
      supportsScripts: false
    },
    cloneFeasibility
  };
}

export function readWallpaperMetadata(wallpaperDir, source = "unknown", options = { deep: false }) {
  const projectPath = path.join(wallpaperDir, "project.json");
  if (!fs.existsSync(projectPath)) return null;
  const parsed = safeReadJson(projectPath);
  if (!parsed.data || typeof parsed.data !== "object") return null;

  const raw = parsed.data;
  const id = path.basename(wallpaperDir);
  const type = inferWallpaperType(raw);
  const previewName = typeof raw.preview === "string" && raw.preview ? raw.preview : null;
  const previewCandidate = previewName ? path.join(wallpaperDir, previewName) : null;
  const previewPath =
    previewCandidate && fs.existsSync(previewCandidate) ? previewCandidate : null;
  const schemeRaw = raw.general?.properties?.schemecolor?.value ?? null;
  const stats = getDirStats(wallpaperDir, options.deep ? 4 : 1);

  const entry = {
    id,
    source,
    title: typeof raw.title === "string" && raw.title ? raw.title : id,
    type,
    dir: path.resolve(wallpaperDir),
    projectPath: path.resolve(projectPath),
    file: typeof raw.file === "string" ? raw.file : "",
    preview: previewName,
    previewPath,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    description: typeof raw.description === "string" ? raw.description : "",
    schemeColorRaw: schemeRaw,
    schemeColorHex: schemeColorToHex(schemeRaw),
    supportsAudioProcessing: Boolean(raw.general?.supportsaudioprocessing),
    contentRating: typeof raw.contentrating === "string" ? raw.contentrating : null,
    sizeBytes: stats.sizeBytes,
    fileCount: stats.fileCount
  };

  if (options.deep) {
    let pkgInfo = null;
    const pkgPath = path.join(wallpaperDir, "scene.pkg");
    if (fs.existsSync(pkgPath)) {
      try {
        const index = readPkgIndex(pkgPath);
        const { scene, parseError } = readPkgSceneJson(pkgPath, index);
        pkgInfo = { index, scene, parseError };
        entry.pkgSummary = {
          magic: index.magic,
          fileSize: index.fileSize,
          entryCount: index.count,
          dataStart: index.dataStart,
          hasSceneJson: index.entries.some((e) => e.name.toLowerCase() === "scene.json"),
          sampleEntries: index.entries.slice(0, 25).map((e) => ({ name: e.name, length: e.length }))
        };
      } catch (err) {
        entry.pkgSummary = {
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }
    const motionProfile = extractMotionProfile(wallpaperDir, entry, pkgInfo);
    entry.motionProfile = motionProfile;
    entry.performance = assessPerformance(entry, motionProfile);
  }

  return entry;
}

export function listLocalWallpapers(env, filters = {}) {
  const sourceFilter = (filters.source || "all").toLowerCase();
  const typeFilter = (filters.type || "all").toLowerCase();
  const query = typeof filters.query === "string" ? filters.query.trim().toLowerCase() : "";
  const offset = Math.max(0, Number.isFinite(filters.offset) ? Math.floor(filters.offset) : 0);
  const rawLimit = Number.isFinite(filters.limit) ? Math.floor(filters.limit) : 50;
  const limit = Math.max(1, Math.min(200, rawLimit));

  const all = [];
  for (const root of env.roots || []) {
    if (sourceFilter !== "all" && root.source !== sourceFilter) continue;
    let dirents;
    try {
      dirents = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      if (!d.isDirectory()) continue;
      const wallpaperDir = path.join(root.dir, d.name);
      const meta = readWallpaperMetadata(wallpaperDir, root.source, { deep: false });
      if (!meta) continue;
      if (typeFilter !== "all" && meta.type !== typeFilter) continue;
      if (query) {
        const hay = `${meta.id} ${meta.title} ${meta.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      all.push(meta);
    }
  }

  all.sort((a, b) => {
    if (a.source !== b.source) return a.source.localeCompare(b.source);
    return a.title.localeCompare(b.title);
  });

  return {
    total: all.length,
    offset,
    limit,
    items: all.slice(offset, offset + limit)
  };
}

export function getCurrentWallpapers(env) {
  if (!env.configPath || !fs.existsSync(env.configPath)) {
    return {
      userKey: null,
      monitors: {},
      note: "Wallpaper Engine config.json not found (normal on macOS without Windows WE); select a local wallpaper from discovered roots.",
      error: "Wallpaper Engine config.json not found"
    };
  }
  const parsed = safeReadJson(env.configPath);
  if (!parsed.data) {
    return { userKey: null, monitors: {}, error: parsed.error || "Failed to parse config.json" };
  }

  const { userKey, wallpaperConfig } = resolveActiveUserConfig(parsed.data);
  const selected = wallpaperConfig?.selectedwallpapers || {};
  const monitors = {};

  for (const [monitorName, info] of Object.entries(selected)) {
    const filePath = typeof info?.file === "string" ? info.file : null;
    if (!filePath) {
      monitors[monitorName] = { file: null, exists: false, outsideLocalRoots: false, wallpaper: null };
      continue;
    }
    const inside = isPathInsideRoots(filePath, env.roots);
    const root = inside ? findRootForPath(filePath, env.roots) : null;
    const exists = fs.existsSync(filePath);
    let wallpaper = null;
    if (inside && exists) {
      const wallpaperDir = path.dirname(path.resolve(filePath));
      wallpaper = readWallpaperMetadata(wallpaperDir, root?.source || "unknown", { deep: true });
    }
    monitors[monitorName] = {
      file: path.normalize(filePath),
      exists,
      outsideLocalRoots: !inside,
      hasPlaylist: Boolean(info?.playlist?.items?.length),
      wallpaper
    };
  }

  return { userKey, layout: wallpaperConfig?.layout ?? null, monitors };
}

export function findLocalWallpaper(env, idOrPath) {
  if (typeof idOrPath !== "string" || !idOrPath.trim()) {
    throw new Error("Wallpaper target must be a non-empty local id or path");
  }
  const target = idOrPath.trim();
  if (isUriLike(target)) {
    throw new Error(
      `Local-only policy violation: remote/URI target "${target}" is blocked. Only already-installed local wallpapers are allowed.`
    );
  }

  const looksLikePath =
    path.isAbsolute(target) || target.includes("\\") || target.includes("/") || target.includes("..");
  if (looksLikePath) {
    const resolved = path.resolve(target);
    if (!isPathInsideRoots(resolved, env.roots)) {
      throw new Error(
        `Local-only policy violation: path "${target}" is outside discovered Wallpaper Engine local roots.`
      );
    }
    const root = findRootForPath(resolved, env.roots);
    const stat = fs.existsSync(resolved) ? fs.statSync(resolved) : null;
    if (!stat) {
      throw new Error(`Local wallpaper path does not exist: ${resolved}`);
    }
    const wallpaperDir = stat.isDirectory() ? resolved : path.dirname(resolved);
    const meta = readWallpaperMetadata(wallpaperDir, root?.source || "unknown", { deep: true });
    if (!meta) {
      throw new Error(`No valid project.json found in local directory: ${wallpaperDir}`);
    }
    return meta;
  }

  for (const root of env.roots || []) {
    const candidate = path.join(root.dir, target);
    if (!isPathInsideRoots(candidate, env.roots)) continue;
    if (fs.existsSync(path.join(candidate, "project.json"))) {
      return readWallpaperMetadata(candidate, root.source, { deep: true });
    }
  }
  throw new Error(`Local wallpaper id not found: ${target}`);
}

export async function switchLocalWallpaper(env, idOrPath, options = {}) {
  const wallpaper = findLocalWallpaper(env, idOrPath);
  const monitor = Number.isInteger(options.monitor) && options.monitor >= 0 ? options.monitor : 0;
  const platform = options.platform || env.platform || process.platform;
  const dryRun = Boolean(options.dryRun);

  if (!env.executablePath && platform === "darwin") {
    const hd = resolveHighResSourceImage(wallpaper, { cacheDir: options.cacheDir });
    const imagePath = hd?.imagePath || wallpaper.previewPath;
    if (!imagePath || !fs.existsSync(imagePath)) {
      throw new Error("No local image found to set as macOS desktop wallpaper");
    }
    if (path.extname(imagePath).toLowerCase() === ".gif") {
      throw new Error("macOS desktop picture does not support animated .gif; provide a static PNG/JPEG/WebP wallpaper or extract a scene texture");
    }
    const resolvedImg = path.resolve(imagePath);
    const appleScript = [
      "on run argv",
      "  set imgPath to POSIX file (item 1 of argv)",
      "  set monIdx to (item 2 of argv) as integer",
      '  tell application "System Events"',
      "    if monIdx > 0 and monIdx <= (count of desktops) then",
      "      set picture of desktop monIdx to imgPath",
      "    else",
      "      set picture of current desktop to imgPath",
      "    end if",
      "  end tell",
      "end run"
    ].join("\n");
    const cmdArgs = ["-e", appleScript, "--", resolvedImg, String(monitor + 1)];
    if (!dryRun) {
      const runner = options.execRunner || ((cmd, args) => execFileAsync(cmd, args));
      await runner("osascript", cmdArgs);
    }
    return {
      switched: !dryRun,
      dryRun,
      platform: "darwin",
      method: "macos_desktop_picture",
      executablePath: "osascript",
      args: cmdArgs,
      imagePath: resolvedImg,
      monitor,
      wallpaper
    };
  }

  if (!fs.existsSync(wallpaper.projectPath)) {
    throw new Error(`Missing project.json: ${wallpaper.projectPath}`);
  }
  const args = ["-control", "openWallpaper", "-file", wallpaper.projectPath, "-monitor", String(monitor)];

  if (!dryRun) {
    if (!env.executablePath) {
      throw new Error("Wallpaper Engine executable (wallpaper64.exe / wallpaper32.exe) not found");
    }
    const runner = options.execRunner || ((cmd, cmdArgs) => execFileAsync(cmd, cmdArgs, { windowsHide: true }));
    await runner(env.executablePath, args);
  }

  return {
    switched: !dryRun,
    dryRun,
    executablePath: env.executablePath,
    args,
    monitor,
    wallpaper
  };
}
