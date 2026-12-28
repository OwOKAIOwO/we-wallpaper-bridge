import fs from "node:fs";
import path from "node:path";
import { validateAndSanitizeSvg } from "./companion-generator.mjs";

export const THEME_JSON_MAX_BYTES = 65536;
const RASTER_MAX_BYTES = 4194304;
const ALLOWED_RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export const RESERVED_LABELS = new Set([
  "Default",
  "Catppuccin",
  "Everforest",
  "Gruvbox Material",
  "Default Light",
  "Legacy Light",
  "One Light",
  "Solarized Light",
  "Default Dark",
  "Legacy Dark",
  "Dracula",
  "Monokai",
  "Nord",
  "One Dark Pro",
  "Solarized Dark",
  "Tokyo Night",
  "Vesper"
]);

function assertInsideDir(targetPath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const normBase = process.platform === "win32" ? resolvedBase.toLowerCase() : resolvedBase;
  const normTarget = process.platform === "win32" ? resolvedTarget.toLowerCase() : resolvedTarget;
  const prefix = normBase.endsWith(path.sep) ? normBase : normBase + path.sep;
  if (!normTarget.startsWith(prefix)) {
    throw new Error(`Refusing to write outside plugin directory: ${resolvedTarget}`);
  }
}

function writeMergedPluginManifest(resolvedDir, pluginName, description) {
  const pluginJsonPath = path.join(resolvedDir, "plugin.json");
  assertInsideDir(pluginJsonPath, resolvedDir);
  let existing = {};
  if (fs.existsSync(pluginJsonPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pluginJsonPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch {
      existing = {};
    }
  }
  const existingDesc = typeof existing.description === "string" ? existing.description.trim() : "";
  const merged = {
    ...existing,
    name: existing.name || pluginName,
    description: existingDesc || description
  };
  fs.writeFileSync(pluginJsonPath, JSON.stringify(merged, null, 2) + "\n", "utf8");
  return pluginJsonPath;
}

export function writeCompanionThemePlugin(pluginDir, styleProfile, assets, options = {}) {
  if (!pluginDir || typeof pluginDir !== "string") {
    throw new Error("pluginDir is required");
  }
  const resolvedDir = path.resolve(pluginDir);
  const pluginName = options.pluginName || path.basename(resolvedDir);
  const label = options.label || "WE Companion";
  const themeId = options.themeId || "we-companion";

  if (RESERVED_LABELS.has(label)) {
    throw new Error(`Theme label "${label}" is reserved by Antigravity`);
  }

  const visual = options.visual || {};
  const chatEnabled =
    typeof options.chatBackgroundEnabled === "boolean"
      ? options.chatBackgroundEnabled
      : visual.chatBackgroundEnabled !== false;
  const homeOpacity =
    typeof options.homeOpacity === "number"
      ? options.homeOpacity
      : typeof visual.homeOpacity === "number"
        ? visual.homeOpacity
        : 0.96;
  const chatOpacity =
    typeof options.chatOpacity === "number"
      ? options.chatOpacity
      : typeof visual.chatOpacity === "number"
        ? visual.chatOpacity
        : 0.8;
  const chatColumnOpacity =
    typeof options.chatColumnOpacity === "number"
      ? options.chatColumnOpacity
      : typeof visual.chatColumnOpacity === "number"
        ? visual.chatColumnOpacity
        : 0.65;

  const surfaces =
    Array.isArray(options.surfaces) && options.surfaces.length
      ? options.surfaces.filter((s) => s === "home" || s === "chat" || s === "chatColumn")
      : chatEnabled
        ? ["home", "chat", "chatColumn"]
        : ["home"];

  const filesWritten = [];
  const wallpapers = {};

  fs.mkdirSync(path.join(resolvedDir, "themes"), { recursive: true });
  fs.mkdirSync(path.join(resolvedDir, "assets"), { recursive: true });

  if (surfaces.includes("home")) {
    const validated = validateAndSanitizeSvg(assets.homeSvg);
    if (!validated.valid) throw new Error(`Invalid home SVG: ${validated.error}`);
    const rel = "assets/companion-home.svg";
    const dest = path.join(resolvedDir, rel);
    assertInsideDir(dest, resolvedDir);
    fs.writeFileSync(dest, validated.svg, "utf8");
    filesWritten.push(dest);
    wallpapers.home = {
      src: rel,
      rendering: "auto",
      opacity: homeOpacity
    };
  }

  const chatLayout =
    (options.chatLayout || visual.chatLayout) === "aligned" ? "aligned" : "fullscreen";

  if (chatEnabled && chatLayout === "aligned") {
    const validated = validateAndSanitizeSvg(assets.chatSvg);
    if (!validated.valid) throw new Error(`Invalid chatColumn SVG: ${validated.error}`);
    const rel = "assets/companion-chat-column.svg";
    const dest = path.join(resolvedDir, rel);
    assertInsideDir(dest, resolvedDir);
    fs.writeFileSync(dest, validated.svg, "utf8");
    filesWritten.push(dest);
    wallpapers.chatColumn = {
      src: rel,
      rendering: "auto",
      opacity: chatOpacity
    };
  } else {
    if (chatEnabled && surfaces.includes("chat")) {
      const validated = validateAndSanitizeSvg(assets.chatSvg);
      if (!validated.valid) throw new Error(`Invalid chat SVG: ${validated.error}`);
      const rel = "assets/companion-chat.svg";
      const dest = path.join(resolvedDir, rel);
      assertInsideDir(dest, resolvedDir);
      fs.writeFileSync(dest, validated.svg, "utf8");
      filesWritten.push(dest);
      wallpapers.chat = {
        src: rel,
        rendering: "auto",
        opacity: chatOpacity
      };
    }

    if (chatEnabled && surfaces.includes("chatColumn") && assets.chatColumnSvg && chatColumnOpacity > 0) {
      const validated = validateAndSanitizeSvg(assets.chatColumnSvg);
      if (!validated.valid) throw new Error(`Invalid chatColumn SVG: ${validated.error}`);
      const rel = "assets/companion-chat-column.svg";
      const dest = path.join(resolvedDir, rel);
      assertInsideDir(dest, resolvedDir);
      fs.writeFileSync(dest, validated.svg, "utf8");
      filesWritten.push(dest);
      wallpapers.chatColumn = {
        src: rel,
        rendering: "auto",
        opacity: chatColumnOpacity
      };
    }
  }

  const pluginJsonPath = writeMergedPluginManifest(
    resolvedDir,
    pluginName,
    `Style-synced companion theme generated from local Wallpaper Engine background (${styleProfile.sourceWallpaper?.title || "unknown"}).`
  );
  filesWritten.push(pluginJsonPath);

  const themeJson = {
    id: themeId,
    label,
    mode: styleProfile.mode === "light" ? "light" : "dark",
    seeds: styleProfile.themeSeeds,
    syntax: {},
    wallpapers
  };
  const themeText = JSON.stringify(themeJson, null, 2) + "\n";
  const themeBytes = Buffer.byteLength(themeText, "utf8");
  if (themeBytes > THEME_JSON_MAX_BYTES) {
    throw new Error(`Theme JSON exceeds Antigravity limit (${themeBytes} B > ${THEME_JSON_MAX_BYTES} B)`);
  }
  const themeJsonPath = path.join(resolvedDir, "themes", `${themeId}.json`);
  assertInsideDir(themeJsonPath, resolvedDir);
  fs.writeFileSync(themeJsonPath, themeText, "utf8");
  filesWritten.push(themeJsonPath);

  return {
    pluginDir: resolvedDir,
    pluginName,
    themeId,
    label,
    themeBytes,
    surfaces: Object.keys(wallpapers),
    wallpapers,
    applyLink: `[${label}](customization://${path.basename(resolvedDir)})`,
    filesWritten
  };
}

function writeAssetDescriptor(resolvedDir, stem, descriptor) {
  if (!descriptor) return null;
  if (descriptor.kind === "svg") {
    const validated = validateAndSanitizeSvg(descriptor.svg);
    if (!validated.valid) throw new Error(`Invalid ${stem} SVG: ${validated.error}`);
    const rel = `assets/${stem}.svg`;
    const dest = path.join(resolvedDir, rel);
    assertInsideDir(dest, resolvedDir);
    fs.writeFileSync(dest, validated.svg, "utf8");
    return { rel, dest, bytes: validated.byteLength };
  }
  if (descriptor.kind === "raster" || descriptor.kind === "animated_webp") {
    const ext = String(descriptor.ext || (descriptor.sourcePath ? path.extname(descriptor.sourcePath) : ""))
      .toLowerCase();
    if (!ALLOWED_RASTER_EXTS.has(ext)) {
      throw new Error(`Unsupported raster format "${ext}" for Antigravity wallpaper (.gif is forbidden)`);
    }
    const buf = descriptor.buffer
      ? descriptor.buffer
      : descriptor.sourcePath
        ? fs.readFileSync(descriptor.sourcePath)
        : null;
    if (!buf || !Buffer.isBuffer(buf)) {
      throw new Error(`Missing raster payload for ${stem}`);
    }
    if (buf.length > RASTER_MAX_BYTES) {
      throw new Error(`Raster ${stem} exceeds Antigravity limit (${buf.length} B > ${RASTER_MAX_BYTES} B)`);
    }
    const rel = `assets/${stem}${ext}`;
    const dest = path.join(resolvedDir, rel);
    assertInsideDir(dest, resolvedDir);
    fs.writeFileSync(dest, buf);
    return { rel, dest, bytes: buf.length };
  }
  throw new Error(`Unknown asset kind: ${descriptor.kind}`);
}

export function writeCloneThemePlugin(pluginDir, styleProfile, cloneResult, options = {}) {
  if (!pluginDir || typeof pluginDir !== "string") {
    throw new Error("pluginDir is required");
  }
  const resolvedDir = path.resolve(pluginDir);
  const pluginName = options.pluginName || path.basename(resolvedDir);
  const label = options.label || "WE 1:1 Clone";
  const themeId = options.themeId || "we-clone";
  if (RESERVED_LABELS.has(label)) {
    throw new Error(`Theme label "${label}" is reserved by Antigravity`);
  }

  const visual = options.visual || {};
  const chatEnabled =
    typeof options.chatBackgroundEnabled === "boolean"
      ? options.chatBackgroundEnabled
      : visual.chatBackgroundEnabled !== false;
  const homeOpacity =
    typeof options.homeOpacity === "number"
      ? options.homeOpacity
      : typeof visual.homeOpacity === "number"
        ? visual.homeOpacity
        : 0.96;
  const chatOpacity =
    typeof options.chatOpacity === "number"
      ? options.chatOpacity
      : typeof visual.chatOpacity === "number"
        ? visual.chatOpacity
        : 0.8;
  const chatColumnOpacity =
    typeof options.chatColumnOpacity === "number"
      ? options.chatColumnOpacity
      : typeof visual.chatColumnOpacity === "number"
        ? visual.chatColumnOpacity
        : 0.65;

  fs.mkdirSync(path.join(resolvedDir, "themes"), { recursive: true });
  fs.mkdirSync(path.join(resolvedDir, "assets"), { recursive: true });

  const filesWritten = [];
  const wallpapers = {};
  const assetSizes = { homeBytes: 0, chatBytes: 0, chatColumnBytes: 0, themeBytes: 0 };

  const homeWritten = writeAssetDescriptor(resolvedDir, "clone-home", cloneResult.homeAsset);
  if (homeWritten) {
    filesWritten.push(homeWritten.dest);
    assetSizes.homeBytes = homeWritten.bytes;
    wallpapers.home = { src: homeWritten.rel, rendering: "auto", opacity: homeOpacity };
  }

  const chatLayout =
    (options.chatLayout || visual.chatLayout) === "aligned" ? "aligned" : "fullscreen";

  if (chatEnabled && chatLayout === "aligned" && cloneResult.chatAsset) {
    const colWritten = writeAssetDescriptor(resolvedDir, "clone-chat-column", cloneResult.chatAsset);
    if (colWritten) {
      filesWritten.push(colWritten.dest);
      assetSizes.chatColumnBytes = colWritten.bytes;
      wallpapers.chatColumn = { src: colWritten.rel, rendering: "auto", opacity: chatOpacity };
    }
  } else {
    if (chatEnabled && cloneResult.chatAsset) {
      const chatWritten = writeAssetDescriptor(resolvedDir, "clone-chat", cloneResult.chatAsset);
      if (chatWritten) {
        filesWritten.push(chatWritten.dest);
        assetSizes.chatBytes = chatWritten.bytes;
        wallpapers.chat = { src: chatWritten.rel, rendering: "auto", opacity: chatOpacity };
      }
    }

    if (chatEnabled && cloneResult.chatColumnSvg && chatColumnOpacity > 0) {
      const colWritten = writeAssetDescriptor(resolvedDir, "clone-chat-column", {
        kind: "svg",
        svg: cloneResult.chatColumnSvg
      });
      if (colWritten) {
        filesWritten.push(colWritten.dest);
        assetSizes.chatColumnBytes = colWritten.bytes;
        wallpapers.chatColumn = { src: colWritten.rel, rendering: "auto", opacity: chatColumnOpacity };
      }
    }
  }

  const pluginJsonPath = writeMergedPluginManifest(
    resolvedDir,
    pluginName,
    `1:1 clone (${cloneResult.tier}) theme generated from local Wallpaper Engine background (${styleProfile.sourceWallpaper?.title || "unknown"}).`
  );
  filesWritten.push(pluginJsonPath);

  const themeJson = {
    id: themeId,
    label,
    mode: styleProfile.mode === "light" ? "light" : "dark",
    seeds: styleProfile.themeSeeds,
    syntax: {},
    wallpapers
  };
  const themeText = JSON.stringify(themeJson, null, 2) + "\n";
  const themeBytes = Buffer.byteLength(themeText, "utf8");
  if (themeBytes > THEME_JSON_MAX_BYTES) {
    throw new Error(`Theme JSON exceeds Antigravity limit (${themeBytes} B > ${THEME_JSON_MAX_BYTES} B)`);
  }
  assetSizes.themeBytes = themeBytes;
  const themeJsonPath = path.join(resolvedDir, "themes", `${themeId}.json`);
  assertInsideDir(themeJsonPath, resolvedDir);
  fs.writeFileSync(themeJsonPath, themeText, "utf8");
  filesWritten.push(themeJsonPath);

  return {
    pluginDir: resolvedDir,
    pluginName,
    themeId,
    label,
    themeBytes,
    assetSizes,
    surfaces: Object.keys(wallpapers),
    wallpapers,
    applyLink: `[${label}](customization://${path.basename(resolvedDir)})`,
    filesWritten
  };
}
