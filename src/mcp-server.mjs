import { spawn } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  defaultVisualSettings,
  getBridgeState,
  normalizeVisualSettings,
  setCloneMode,
  setSelectedTarget,
  updateLastSync,
  updateVisualSettings
} from "./bridge-state.mjs";
import {
  VALID_CODEX_CODE_THEMES,
  buildCodexDesktopTheme,
  copyTextToOsClipboard,
  writeCodexThemes
} from "./codex-theme.mjs";
import { SUPPORTED_NATIVE_AGENTS, syncNativeAgentThemes } from "./agent-themes.mjs";
import {
  listRunningOverlayApps,
  readCodexOverlayConfig,
  updateAppOverlayProfile,
  writeCodexOverlayConfig
} from "./codex-overlay.mjs";
import { prepareCloneAssets } from "./clone-renderer.mjs";
import { generateCompanionAssets } from "./companion-generator.mjs";
import { buildThemeSeeds, extractStyleProfile } from "./style-extractor.mjs";
import { resolveHighResSourceImage } from "./tex-extractor.mjs";
import { writeCloneThemePlugin, writeCompanionThemePlugin } from "./theme-writer.mjs";
import { importLocalImageWallpaper } from "./wallpaper-importer.mjs";
import {
  findLocalWallpaper,
  getCurrentWallpapers,
  listLocalWallpapers,
  switchLocalWallpaper
} from "./we-catalog.mjs";
import { locateWallpaperEngine } from "./we-locator.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PANEL_RESOURCE_URI = "ui://we-wallpaper-bridge/panel.html";
const PANEL_MIME_TYPE = "text/html;profile=mcp-app";

const SERVER_INFO = {
  name: "we-wallpaper-bridge",
  version: "0.3.0"
};

const TOOLS = [
  {
    name: "get_current_we_wallpaper",
    description:
      "读取 Wallpaper Engine 当前激活壁纸的信息、本地路径、元数据、scene.pkg 摘要与性能评估。 / Read active local Wallpaper Engine wallpaper metadata, path, pkg summary, and performance assessment.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        monitor: {
          type: "string",
          description: "Optional monitor key (e.g. Monitor0). Omit to return all monitors."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "list_we_wallpapers",
    description:
      "列出本机已安装的 Wallpaper Engine 壁纸（严格本地只读，不拉取创意工坊）。 / List already-installed local Wallpaper Engine wallpapers.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          enum: ["all", "workshop", "myprojects", "default", "local", "open_we", "wallpaper_machine", "imported"],
          description: "Filter by local source root."
        },
        type: {
          type: "string",
          enum: ["all", "scene", "video", "web", "unknown"],
          description: "Filter by wallpaper type."
        },
        query: {
          type: "string",
          description: "Optional case-insensitive substring match against id, title, or tags."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 200,
          description: "Maximum items to return (default 50)."
        },
        offset: {
          type: "integer",
          minimum: 0,
          description: "Pagination offset (default 0)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "inspect_we_wallpaper",
    description:
      "深度探测指定本地壁纸（默认当前 Monitor0）的 PKGV 目录、scene.json 动效特征与 Antigravity 兼容性。 / Deeply inspect a local wallpaper's PKGV TOC, motion profile, and performance/compatibility.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Local wallpaper id or absolute path inside WE local roots. Defaults to active Monitor0 wallpaper."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "switch_we_wallpaper",
    description:
      "切换 Wallpaper Engine 到指定的本机已安装壁纸（禁止远程/创意工坊 URI）。 / Switch Wallpaper Engine to an installed local wallpaper.",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Local wallpaper id or path inside discovered WE local roots."
        },
        monitor: {
          type: "integer",
          minimum: 0,
          description: "Monitor index (default 0)."
        },
        dryRun: {
          type: "boolean",
          description: "If true, validate and return the exact command without switching the live desktop."
        }
      },
      required: ["target"],
      additionalProperties: false
    }
  },
  {
    name: "set_clone_mode",
    description:
      "开启/关闭一比一复刻开关。false（默认）为风格联动配套模式，true 为一比一复刻模式。 / Toggle exact 1:1 clone mode (off/false = default style_companion mode).",
    inputSchema: {
      type: "object",
      properties: {
        enabled: {
          type: "boolean",
          description: "true to enable exact_clone mode, false for default style_companion mode."
        },
        applyNow: {
          type: "boolean",
          description: "If true, immediately re-sync the Antigravity theme plugin using the new mode."
        },
        monitor: { type: "string", description: "Optional monitor key when applyNow is true (default Monitor0)." }
      },
      required: ["enabled"],
      additionalProperties: false
    }
  },
  {
    name: "set_background_settings",
    description:
      "调节配套背景与动效：总动效开关/强度、对话背景开关/独立动效开关/强度/风格、各层透明度、以及原图显示模式（contain 原比例/cover 裁切）、是否允许缩放、缩放比例与显示区域焦点，默认立即重新写入主题插件。 / Configure motion, chat effects, opacity, fitMode, zoom, and focus area.",
    inputSchema: {
      type: "object",
      properties: {
        motionEnabled: { type: "boolean", description: "Master motion toggle (false renders static background)." },
        motionIntensity: { type: "number", minimum: 0, maximum: 1, description: "Home/master motion strength: 0..1 (preset strings off/subtle/medium/vivid/max also accepted by runtime)." },
        chatBackgroundEnabled: { type: "boolean", description: "Keep wallpaper & motion visible inside conversations (default true)." },
        chatMotionEnabled: { type: "boolean", description: "Independent motion toggle for chat surfaces (default true)." },
        chatMotionIntensity: { type: "number", minimum: 0, maximum: 1, description: "Chat motion strength: 0..1 (preset strings off/subtle/medium/vivid/max also accepted by runtime)." },
        chatEffectStyle: {
          type: "string",
          enum: ["aurora_motes", "particles", "streams", "minimal"],
          description: "Animation effect style for chat backgrounds."
        },
        homeOpacity: { type: "number", minimum: 0.05, maximum: 1 },
        chatOpacity: { type: "number", minimum: 0.05, maximum: 1 },
        chatColumnOpacity: { type: "number", minimum: 0, maximum: 1 },
        cardOpacity: { type: "number", minimum: 0, maximum: 1, description: "Composer/card frosted glass opacity (0=fully transparent, default 0.28)." },
        sidebarOpacity: { type: "number", minimum: 0, maximum: 1, description: "Sidebar translucent opacity (default 0.72)." },
        chatLayout: { type: "string", enum: ["fullscreen", "aligned"], description: "fullscreen fills conversation pane; aligned anchors wallpaper to composer/reading column width." },
        qualityMode: { type: "string", enum: ["hd_animated", "ultra_hd"], description: "hd_animated embeds up to 1080p JPEG inside <=512 KiB animated SVG; ultra_hd writes up to 4K raster <=4 MiB." },
        language: { type: "string", enum: ["auto", "zh", "en"], description: "Panel language preference: auto follows system/host locale." },
        fitMode: {
          type: "string",
          enum: ["contain", "cover"],
          description: "contain preserves original aspect ratio without forced crop (default); cover fills canvas."
        },
        scaleEnabled: { type: "boolean", description: "Allow zooming/scaling the wallpaper image (default false)." },
        zoom: { type: "number", minimum: 0.5, maximum: 3.0, description: "Zoom multiplier when scaleEnabled is true." },
        focusX: { type: "number", minimum: 0, maximum: 100, description: "Horizontal focus percent (0=left, 50=center, 100=right)." },
        focusY: { type: "number", minimum: 0, maximum: 100, description: "Vertical focus percent (0=top, 50=center, 100=bottom)." },
        applyNow: { type: "boolean", description: "Immediately regenerate and write the theme plugin (default true)." },
        monitor: { type: "string", description: "Monitor key when applyNow is true (default Monitor0)." }
      },
      additionalProperties: false
    }
  },
  {
    name: "sync_companion_background",
    description:
      "同步 Antigravity 背景：style_companion 模式生成风格联动动态 SVG（Home + Chat + ChatColumn）；exact_clone 模式按三级降级（原生直载 → 原比例可调动态合成 → 静态原图兜底）复刻壁纸。 / Sync Antigravity background from active WE wallpaper.",
    inputSchema: {
      type: "object",
      properties: {
        monitor: { type: "string", description: "Monitor key (default Monitor0)." },
        target: { type: "string", description: "Optional local wallpaper id or path (defaults to active monitor wallpaper)." },
        mode: {
          type: "string",
          enum: ["auto", "style_companion", "exact_clone"],
          description: "Override active mode for this sync (auto follows saved bridge state)."
        },
        dryRun: { type: "boolean", description: "If true, return styleProfile and geminiPrompt without writing plugin files." },
        surfaces: {
          type: "array",
          items: { type: "string", enum: ["home", "chat", "chatColumn"] },
          description: "Optional surfaces to generate (default ['home', 'chat', 'chatColumn'])."
        },
        provider: {
          type: "string",
          enum: ["auto", "procedural", "gemini"],
          description: "SVG generator preference (auto uses customSvg -> GEMINI_API_KEY -> procedural SVG)."
        },
        motionEnabled: { type: "boolean" },
        motionIntensity: { type: "number", minimum: 0, maximum: 1, description: "Number 0..1 (preset strings also accepted by runtime)." },
        chatBackgroundEnabled: { type: "boolean" },
        chatMotionEnabled: { type: "boolean" },
        chatMotionIntensity: { type: "number", minimum: 0, maximum: 1, description: "Number 0..1 (preset strings also accepted by runtime)." },
        chatEffectStyle: { type: "string", enum: ["aurora_motes", "particles", "streams", "minimal"] },
        homeOpacity: { type: "number", minimum: 0.05, maximum: 1 },
        chatOpacity: { type: "number", minimum: 0.05, maximum: 1 },
        chatColumnOpacity: { type: "number", minimum: 0, maximum: 1 },
        cardOpacity: { type: "number", minimum: 0, maximum: 1, description: "Composer/card frosted glass opacity (0=fully transparent, default 0.28)." },
        sidebarOpacity: { type: "number", minimum: 0, maximum: 1, description: "Sidebar translucent opacity (default 0.72)." },
        chatLayout: { type: "string", enum: ["fullscreen", "aligned"], description: "fullscreen fills conversation pane; aligned anchors wallpaper to composer/reading column width." },
        qualityMode: { type: "string", enum: ["hd_animated", "ultra_hd"], description: "hd_animated embeds up to 1080p JPEG inside <=512 KiB animated SVG; ultra_hd writes up to 4K raster <=4 MiB." },
        language: { type: "string", enum: ["auto", "zh", "en"], description: "Panel language preference: auto follows system/host locale." },
        fitMode: { type: "string", enum: ["contain", "cover"] },
        scaleEnabled: { type: "boolean" },
        zoom: { type: "number", minimum: 0.5, maximum: 3.0 },
        focusX: { type: "number", minimum: 0, maximum: 100 },
        focusY: { type: "number", minimum: 0, maximum: 100 },
        customSvg: { type: "string", description: "Optional Gemini/agent-authored animated SVG for Home surface (strictly validated)." },
        customChatSvg: { type: "string", description: "Optional Gemini/agent-authored animated SVG for Chat surface (strictly validated)." }
      },
      additionalProperties: false
    }
  },
  {
    name: "sync_codex_theme",
    description:
      "生成适配 OpenAI Codex 桌面端（codex-theme-v1，默认透明窗口）和 Codex CLI（.tmTheme）的配套主题。 / Generate matching Codex Desktop (codex-theme-v1) and Codex CLI (.tmTheme) themes from a local WE wallpaper.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Optional local wallpaper id or path." },
        monitor: { type: "string", description: "Monitor key (default Monitor0)." },
        variant: { type: "string", enum: ["auto", "dark", "light"], description: "Theme variant (default auto)." },
        codeThemeId: {
          type: "string",
          description: `Built-in Codex codeThemeId or 'auto'. Valid: ${VALID_CODEX_CODE_THEMES.join(", ")}.`
        },
        contrast: { type: "integer", minimum: 0, maximum: 100, description: "Codex contrast slider 0..100 (default 50)." },
        opaqueWindows: {
          type: "boolean",
          description: "false (default) enables translucent glass window so Wallpaper Engine desktop shines through."
        },
        surface: { type: "string", description: "Optional #rrggbb surface color override." },
        ink: { type: "string", description: "Optional #rrggbb text ink color override." },
        accent: { type: "string", description: "Optional #rrggbb accent color override." },
        skill: { type: "string", description: "Optional #rrggbb skill badge color override." },
        copyToClipboard: { type: "boolean", description: "If true, copy codex-theme-v1 string to OS clipboard." },
        writeCliTheme: { type: "boolean", description: "Write ~/.codex/themes/we-companion.tmTheme for Codex CLI (default true)." },
        applyCliConfig: { type: "boolean", description: "Also set [tui] theme in ~/.codex/config.toml (default false)." },
        dryRun: { type: "boolean", description: "If true, return the generated theme without writing files." }
      },
      additionalProperties: false
    }
  },
  {
    name: "open_wallpaper_panel",
    title: "WE 壁纸面板",
    description:
      "在 Antigravity 内打开可视化壁纸控制面板（侧边栏 / 辅助面板 / 对话内嵌），支持实时预览所有参数并在满意后点击应用更新。 / Open the in-app Wallpaper Bridge control panel with live preview and Apply.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        openBrowser: {
          type: "boolean",
          description: "Start local 127.0.0.1 Web Control Panel and open it in the browser (recommended in Codex)."
        },
        client: {
          type: "string",
          enum: ["auto", "antigravity", "codex"],
          description: "Initial panel tab (default auto)."
        }
      },
      additionalProperties: false
    },
    _meta: {
      ui: { resourceUri: PANEL_RESOURCE_URI },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "WE 壁纸面板", hideFloatingComposer: true },
          { type: "global", title: "WE 壁纸面板" }
        ]
      }
    }
  },
  {
    name: "app_get_panel_state",
    description: "App-only: read current bridge state and local wallpaper list for the in-app panel.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    _meta: { ui: { visibility: ["app"] } }
  },
  {
    name: "app_preview_settings",
    description: "App-only: generate in-memory SVG/seed preview without modifying theme files on disk.",
    inputSchema: {
      type: "object",
      properties: {
        cloneModeEnabled: { type: "boolean" },
        target: { type: "string" },
        visual: { type: "object", additionalProperties: true }
      },
      additionalProperties: false
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  {
    name: "app_apply_settings",
    description: "App-only: persist mode/target/visual settings and write both Companion and 1:1 Clone theme presets.",
    inputSchema: {
      type: "object",
      properties: {
        cloneModeEnabled: { type: "boolean" },
        target: { type: "string" },
        switchDesktop: { type: "boolean" },
        visual: { type: "object", additionalProperties: true }
      },
      additionalProperties: false
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  {
    name: "app_reset_settings",
    description: "App-only: return default visual settings with a fresh in-memory preview.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string" }
      },
      additionalProperties: false
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  {
    name: "app_import_wallpaper",
    description: "App-only: import a local PNG/JPEG/WebP image and return sampled palette plus color-matched motion preset.",
    inputSchema: {
      type: "object",
      properties: {
        filename: { type: "string" },
        title: { type: "string" },
        dataBase64: { type: "string" }
      },
      required: ["dataBase64"],
      additionalProperties: false
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  {
    name: "sync_agent_themes",
    description:
      "为本机其他 AI Agent/编辑器（Gemini CLI、Claude Code、Cursor、VS Code、Windsurf、Codex）生成并写入官方原生配色主题。 / Sync native color themes for Gemini CLI, Claude Code, Cursor, VS Code, Windsurf, and Codex.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Optional local wallpaper id or path." },
        monitor: { type: "string", description: "Monitor key (default Monitor0)." },
        targets: {
          type: "array",
          items: { type: "string", enum: SUPPORTED_NATIVE_AGENTS },
          description: "Optional list of native agents to sync; defaults to auto-detected installed agents."
        },
        applyConfig: { type: "boolean", description: "Set active theme in config when supported (default true)." },
        dryRun: { type: "boolean", description: "Return generated themes without writing files." },
        updateOverlay: { type: "boolean", description: "Also update Windows live overlay image & colors." },
        targetApps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              processName: { type: "string" },
              titleContains: { type: "string" },
              label: { type: "string" }
            },
            required: ["processName"],
            additionalProperties: false
          },
          description: "Optional list of target Windows applications for the live overlay."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "configure_app_overlay",
    description:
      "开放的通用应用叠加层接口：枚举运行中应用，或将实时壁纸与动效叠加到任意指定 Windows 应用（含 Codex、Gemini 桌面版、Claude、Cursor 等）上层。 / List running apps or attach the live wallpaper & motion overlay to any target Windows application.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["get", "list_apps", "set", "add_app", "remove_app", "set_app_config"],
          description: "Operation to perform (default get)."
        },
        resetProfile: { type: "boolean", description: "Clear per-app profile overrides on set_app_config." },
        target: { type: "string", description: "Optional local wallpaper id or path when updating overlay art/colors." },
        targetApps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              processName: { type: "string" },
              titleContains: { type: "string" },
              label: { type: "string" }
            },
            required: ["processName"],
            additionalProperties: false
          }
        },
        processName: { type: "string", description: "Process name for add_app/remove_app (without .exe)." },
        titleContains: { type: "string", description: "Optional window title filter substring." },
        label: { type: "string", description: "Optional display label for add_app." },
        enabled: { type: "boolean" },
        wallpaperOpacity: { type: "number", minimum: 0, maximum: 0.45 },
        centerMask: { type: "number", minimum: 0, maximum: 0.9 },
        motionEnabled: { type: "boolean" },
        motionIntensity: { type: "number", minimum: 0, maximum: 1 },
        effectStyle: { type: "string", enum: ["aurora_motes", "particles", "streams", "minimal"] }
      },
      additionalProperties: false
    }
  }
];

function formatToolResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : { structuredContent: payload })
  };
}

function assetDescriptorToDataUri(descriptor) {
  if (!descriptor) return null;
  if (descriptor.kind === "svg" && descriptor.svg) {
    return "data:image/svg+xml;base64," + Buffer.from(descriptor.svg, "utf8").toString("base64");
  }
  if (descriptor.kind === "raster" || descriptor.kind === "animated_webp") {
    const ext = String(descriptor.ext || (descriptor.sourcePath ? path.extname(descriptor.sourcePath) : ".jpg")).toLowerCase();
    const mime =
      ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const buf = descriptor.buffer
      ? descriptor.buffer
      : descriptor.sourcePath && fs.existsSync(descriptor.sourcePath)
        ? fs.readFileSync(descriptor.sourcePath)
        : null;
    if (!buf) return null;
    return `data:${mime};base64,${buf.toString("base64")}`;
  }
  return null;
}

export function createToolHandler(options = {}) {
  const getEnv = (envOpts = {}) =>
    locateWallpaperEngine({
      installDir: options.installDir,
      wallpapersDir: options.wallpapersDir,
      importedDir: options.importedDir,
      ...envOpts
    });
  const statePath = options.statePath;
  const themeDirOverride = options.themeDir;
  const execRunner = options.execRunner;
  const fetchImpl = options.fetchImpl;
  const styleCache = new Map();
  let localPanelHandle = null;

  function launchUrlInBrowser(url) {
    if (options.disableBrowserLaunch) return false;
    try {
      let proc;
      if (process.platform === "win32") {
        proc = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
          detached: true,
          stdio: "ignore",
          windowsHide: true
        });
      } else if (process.platform === "darwin") {
        proc = spawn("open", [url], { detached: true, stdio: "ignore" });
      } else {
        proc = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
      }
      proc.unref();
      return true;
    } catch {
      return false;
    }
  }

  async function ensureLocalPanelServer(client = "codex") {
    if (!localPanelHandle) {
      const { createControlPanelServer } = await import("./control-panel.mjs");
      const { server, host } = createControlPanelServer({
        ...options,
        host: "127.0.0.1",
        toolHandler: callTool
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, host, resolve);
      });
      server.unref();
      const addr = server.address();
      localPanelHandle = { server, port: addr.port, baseUrl: `http://${host}:${addr.port}/` };
    }
    return client === "codex"
      ? `${localPanelHandle.baseUrl}?client=codex`
      : localPanelHandle.baseUrl;
  }

  function resolveWallpaperTarget(env, target, monitorKey = "Monitor0") {
    if (target && String(target).trim()) {
      return findLocalWallpaper(env, String(target).trim());
    }
    const current = getCurrentWallpapers(env);
    const mon = current.monitors?.[monitorKey] || Object.values(current.monitors || {}).find((m) => m?.wallpaper);
    if (mon?.wallpaper) return mon.wallpaper;

    const state = getBridgeState(statePath);
    if (state.selectedTarget) {
      try {
        return findLocalWallpaper(env, state.selectedTarget);
      } catch {
        // fall through to first available local wallpaper
      }
    }
    const firstItem = listLocalWallpapers(env, { limit: 1, offset: 0 }).items[0];
    if (firstItem) return findLocalWallpaper(env, firstItem.id);
    throw new Error(
      `No local wallpaper found on ${monitorKey}. On macOS, set WE_WALLPAPERS_DIR to your local Wallpaper Engine folder (e.g. copied 431960 directory).`
    );
  }

  function getStyleProfileCached(wp, visual) {
    const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
    const sampleWp = hd?.imagePath ? { ...wp, previewPath: hd.imagePath } : wp;
    const key = `${wp.id}|${sampleWp.previewPath || ""}|${Boolean(options.disableSampling)}`;
    let base = styleCache.get(key);
    if (!base) {
      base = extractStyleProfile(sampleWp, {
        disableSampling: Boolean(options.disableSampling),
        visual
      });
      base.sourceWallpaper = { ...base.sourceWallpaper, hdSource: hd.source, hdWidth: hd.width, hdHeight: hd.height };
      styleCache.set(key, base);
      return base;
    }
    const themeSeeds = buildThemeSeeds(
      base.accents?.length ? [...base.accents, ...base.palette] : base.palette,
      base.mode,
      visual
    );
    return { ...base, themeSeeds };
  }

  function listAllWallpapers(env, maxTotal = 500) {
    const items = [];
    let offset = 0;
    while (offset < maxTotal) {
      const page = listLocalWallpapers(env, { limit: 200, offset });
      items.push(...page.items);
      offset += page.items.length;
      if (offset >= page.total || page.items.length === 0) break;
    }
    return items;
  }

  function buildPanelSnapshot(env) {
    const state = getBridgeState(statePath);
    const current = getCurrentWallpapers(env);
    const allItems = listAllWallpapers(env);
    let activeWp = current.monitors?.Monitor0?.wallpaper || null;
    if (!activeWp) {
      try {
        activeWp = resolveWallpaperTarget(env, null, "Monitor0");
      } catch {
        activeWp = allItems[0] || null;
      }
    }
    return {
      mode: state.mode,
      cloneModeEnabled: state.cloneModeEnabled,
      selectedTarget: state.selectedTarget,
      visual: state.visual,
      systemLocale: Intl.DateTimeFormat().resolvedOptions().locale || "en",
      currentWallpaper: activeWp ? { id: activeWp.id, title: activeWp.title, type: activeWp.type } : null,
      wallpapers: allItems.map((w) => ({
        id: w.id,
        title: w.title,
        type: w.type,
        source: w.source,
        tags: w.tags || []
      })),
      lastSync: state.lastSync
    };
  }

  async function buildInMemoryPreview(env, args = {}) {
    const state = getBridgeState(statePath);
    const cloneModeEnabled =
      typeof args.cloneModeEnabled === "boolean" ? args.cloneModeEnabled : state.cloneModeEnabled;
    const effectiveMode = cloneModeEnabled ? "exact_clone" : "style_companion";
    const visual = normalizeVisualSettings(args.visual || {}, state.visual);
    const wp = resolveWallpaperTarget(env, args.target, args.monitor || "Monitor0");
    const styleProfile = getStyleProfileCached(wp, visual);

    if (effectiveMode === "exact_clone") {
      const cloneResult = prepareCloneAssets(wp, styleProfile, {
        visual,
        encoder: options.encoder
      });
      return {
        mode: effectiveMode,
        cloneModeEnabled,
        visual,
        cloneTier: cloneResult.tier,
        sourceInfo: cloneResult.sourceInfo,
        fallbackNotice: cloneResult.fallbackNotice,
        notices: cloneResult.notices,
        seeds: styleProfile.themeSeeds,
        wallpaper: { id: wp.id, title: wp.title, type: wp.type },
        preview: {
          homeDataUri: assetDescriptorToDataUri(cloneResult.homeAsset),
          chatDataUri: assetDescriptorToDataUri(cloneResult.chatAsset),
          chatColumnDataUri: cloneResult.chatColumnSvg
            ? assetDescriptorToDataUri({ kind: "svg", svg: cloneResult.chatColumnSvg })
            : null
        }
      };
    }

    const assets = await generateCompanionAssets(styleProfile, {
      provider: "procedural",
      visual
    });
    return {
      mode: effectiveMode,
      cloneModeEnabled,
      visual,
      cloneTier: null,
      fallbackNotice: null,
      notices: assets.warnings || [],
      seeds: styleProfile.themeSeeds,
      wallpaper: { id: wp.id, title: wp.title, type: wp.type },
      preview: {
        homeDataUri: assetDescriptorToDataUri({ kind: "svg", svg: assets.homeSvg }),
        chatDataUri: assetDescriptorToDataUri({ kind: "svg", svg: assets.chatSvg }),
        chatColumnDataUri: assets.chatColumnSvg
          ? assetDescriptorToDataUri({ kind: "svg", svg: assets.chatColumnSvg })
          : null
      }
    };
  }

  async function callTool(name, args = {}) {
    const env = getEnv();
    switch (name) {
      case "get_current_we_wallpaper": {
        const current = getCurrentWallpapers(env);
        const state = getBridgeState(statePath);
        if (args.monitor) {
          const mon = current.monitors?.[args.monitor] ?? null;
          return {
            installDir: env.installDir,
            userKey: current.userKey,
            mode: state.mode,
            cloneModeEnabled: state.cloneModeEnabled,
            visual: state.visual,
            monitor: args.monitor,
            selected: mon
          };
        }
        return {
          installDir: env.installDir,
          executablePath: env.executablePath,
          mode: state.mode,
          cloneModeEnabled: state.cloneModeEnabled,
          visual: state.visual,
          ...current
        };
      }

      case "list_we_wallpapers": {
        const res = listLocalWallpapers(env, args);
        return {
          roots: env.roots,
          ...res
        };
      }

      case "inspect_we_wallpaper": {
        return resolveWallpaperTarget(env, args.target, "Monitor0");
      }

      case "switch_we_wallpaper": {
        const switchEnv = args.dryRun ? env : getEnv({ checkRunningProcess: true });
        return await switchLocalWallpaper(switchEnv, args.target, {
          monitor: args.monitor,
          dryRun: args.dryRun,
          execRunner
        });
      }

      case "set_clone_mode": {
        const next = setCloneMode(Boolean(args.enabled), statePath);
        let applied = null;
        if (args.applyNow) {
          applied = await callTool("sync_companion_background", {
            monitor: args.monitor || "Monitor0",
            mode: next.mode
          });
        }
        return {
          mode: next.mode,
          cloneModeEnabled: next.cloneModeEnabled,
          updatedAt: next.updatedAt,
          applied,
          note: next.cloneModeEnabled
            ? "已切换为一比一复刻模式 (exact_clone)"
            : "已切换回默认风格联动配套模式 (style_companion)"
        };
      }

      case "set_background_settings": {
        const nextState = updateVisualSettings(
          {
            motionEnabled: args.motionEnabled,
            motionIntensity: args.motionIntensity,
            chatBackgroundEnabled: args.chatBackgroundEnabled,
            chatMotionEnabled: args.chatMotionEnabled,
            chatMotionIntensity: args.chatMotionIntensity,
            chatEffectStyle: args.chatEffectStyle,
            homeOpacity: args.homeOpacity,
            chatOpacity: args.chatOpacity,
            chatColumnOpacity: args.chatColumnOpacity,
            cardOpacity: args.cardOpacity,
            sidebarOpacity: args.sidebarOpacity,
            chatLayout: args.chatLayout,
            qualityMode: args.qualityMode,
            language: args.language,
            fitMode: args.fitMode,
            scaleEnabled: args.scaleEnabled,
            zoom: args.zoom,
            focusX: args.focusX,
            focusY: args.focusY
          },
          statePath
        );
        const shouldApply = args.applyNow !== false;
        let applied = null;
        if (shouldApply) {
          applied = await callTool("sync_companion_background", {
            monitor: args.monitor || "Monitor0",
            mode: nextState.mode,
            provider: "procedural"
          });
        }
        return {
          mode: nextState.mode,
          visual: nextState.visual,
          applied,
          message: applied
            ? `背景与动效设置已更新并重新写入主题插件（motionEnabled=${nextState.visual.motionEnabled}, intensity=${nextState.visual.motionIntensity}, chatBg=${nextState.visual.chatBackgroundEnabled}）。`
            : `背景与动效设置已保存（motionEnabled=${nextState.visual.motionEnabled}, intensity=${nextState.visual.motionIntensity}, chatBg=${nextState.visual.chatBackgroundEnabled}）。`
        };
      }

      case "sync_companion_background": {
        const state = getBridgeState(statePath);
        const effectiveMode =
          args.mode && args.mode !== "auto" ? args.mode : state.mode;
        const monitorKey = args.monitor || "Monitor0";
        const wp = resolveWallpaperTarget(env, args.target, monitorKey);
        const effectiveVisual = normalizeVisualSettings(
          {
            motionEnabled: args.motionEnabled,
            motionIntensity: args.motionIntensity,
            chatBackgroundEnabled: args.chatBackgroundEnabled,
            chatMotionEnabled: args.chatMotionEnabled,
            chatMotionIntensity: args.chatMotionIntensity,
            chatEffectStyle: args.chatEffectStyle,
            homeOpacity: args.homeOpacity,
            chatOpacity: args.chatOpacity,
            chatColumnOpacity: args.chatColumnOpacity,
            cardOpacity: args.cardOpacity,
            sidebarOpacity: args.sidebarOpacity,
            chatLayout: args.chatLayout,
            qualityMode: args.qualityMode,
            language: args.language,
            fitMode: args.fitMode,
            scaleEnabled: args.scaleEnabled,
            zoom: args.zoom,
            focusX: args.focusX,
            focusY: args.focusY
          },
          state.visual
        );
        const targetThemeDir =
          themeDirOverride || process.env.WE_BRIDGE_THEME_DIR || state.antigravityThemeDir;
        const styleProfile = getStyleProfileCached(wp, effectiveVisual);

        if (effectiveMode === "exact_clone") {
          if (args.dryRun) {
            return {
              status: "dry_run",
              round: 3,
              monitor: monitorKey,
              effectiveMode,
              visual: effectiveVisual,
              targetPluginDir: targetThemeDir,
              cloneFeasibility: wp.performance?.cloneFeasibility || "static_fallback",
              motionProfile: wp.motionProfile,
              styleProfile,
              performance: wp.performance,
              message: "Dry run 完成：未写入主题插件文件。去掉 dryRun 将执行三级降级复刻渲染。"
            };
          }

          const cloneResult = prepareCloneAssets(wp, styleProfile, {
            visual: effectiveVisual,
            customSvg: args.customSvg,
            encoder: options.encoder,
            forceStaticFallback: Boolean(args.forceStaticFallback)
          });
          if (cloneResult.tier === "failed_safe") {
            return {
              status: "failed_safe",
              round: 3,
              monitor: monitorKey,
              effectiveMode,
              cloneTier: cloneResult.tier,
              error: cloneResult.error,
              notices: cloneResult.notices,
              fallbackNotice: cloneResult.fallbackNotice,
              performance: wp.performance,
              message: cloneResult.fallbackNotice
            };
          }

          const written = writeCloneThemePlugin(targetThemeDir, styleProfile, cloneResult, {
            visual: effectiveVisual
          });
          updateLastSync(
            {
              at: new Date().toISOString(),
              mode: effectiveMode,
              cloneTier: cloneResult.tier,
              wallpaperId: wp.id,
              wallpaperTitle: wp.title,
              visual: effectiveVisual,
              pluginDir: written.pluginDir
            },
            statePath
          );

          return {
            status: "synced",
            round: 3,
            monitor: monitorKey,
            effectiveMode,
            cloneTier: cloneResult.tier,
            sourceInfo: cloneResult.sourceInfo,
            notices: cloneResult.notices,
            fallbackNotice: cloneResult.fallbackNotice,
            visual: effectiveVisual,
            surfaces: written.surfaces,
            wallpapers: written.wallpapers,
            assetSizes: written.assetSizes,
            targetPluginDir: written.pluginDir,
            applyLink: written.applyLink,
            filesWritten: written.filesWritten,
            styleSummary: {
              sourceWallpaper: styleProfile.sourceWallpaper,
              mode: styleProfile.mode,
              palette: styleProfile.palette,
              accents: styleProfile.accents,
              atmosphere: styleProfile.atmosphere,
              rhythm: styleProfile.rhythm,
              sampledPreview: styleProfile.sampledPreview
            },
            performance: wp.performance,
            message: `一比一复刻已写入主题插件（tier=${cloneResult.tier}）。${cloneResult.fallbackNotice || ""} 请点击 ${written.applyLink} 并点击 Apply 启用。`
          };
        }

        if (args.dryRun) {
          return {
            status: "dry_run",
            round: 2,
            monitor: monitorKey,
            effectiveMode,
            visual: effectiveVisual,
            targetPluginDir: targetThemeDir,
            styleProfile,
            performance: wp.performance,
            message:
              "Dry run 完成：未写入主题插件文件。可将 geminiPrompt 交给 Gemini 生成 customSvg 后再次调用，或去掉 dryRun 自动生成。"
          };
        }

        const assets = await generateCompanionAssets(styleProfile, {
          provider: args.provider || "auto",
          visual: effectiveVisual,
          customSvg: args.customSvg,
          customChatSvg: args.customChatSvg,
          fetchImpl
        });
        const written = writeCompanionThemePlugin(targetThemeDir, styleProfile, assets, {
          surfaces: args.surfaces,
          visual: effectiveVisual
        });
        updateLastSync(
          {
            at: new Date().toISOString(),
            mode: effectiveMode,
            wallpaperId: wp.id,
            wallpaperTitle: wp.title,
            provider: assets.provider,
            visual: effectiveVisual,
            pluginDir: written.pluginDir
          },
          statePath
        );

        return {
          status: "synced",
          round: 2,
          monitor: monitorKey,
          effectiveMode,
          provider: assets.provider,
          visual: effectiveVisual,
          surfaces: written.surfaces,
          wallpapers: written.wallpapers,
          warnings: assets.warnings,
          assetSizes: {
            homeBytes: assets.homeBytes,
            chatBytes: assets.chatBytes,
            chatColumnBytes: assets.chatColumnBytes,
            themeBytes: written.themeBytes
          },
          targetPluginDir: written.pluginDir,
          applyLink: written.applyLink,
          filesWritten: written.filesWritten,
          styleSummary: {
            sourceWallpaper: styleProfile.sourceWallpaper,
            mode: styleProfile.mode,
            palette: styleProfile.palette,
            accents: styleProfile.accents,
            atmosphere: styleProfile.atmosphere,
            rhythm: styleProfile.rhythm,
            sampledPreview: styleProfile.sampledPreview
          },
          performance: wp.performance,
          message: `已生成并写入风格联动配套主题插件 (${assets.provider})。请在 Antigravity 中点击 ${written.applyLink} 并点击 Apply 启用。`
        };
      }

      case "sync_codex_theme": {
        const monitorKey = args.monitor || "Monitor0";
        const wp = resolveWallpaperTarget(env, args.target, monitorKey);
        const styleProfile = getStyleProfileCached(wp, getBridgeState(statePath).visual);
        const recMotion = styleProfile.recommendedMotion || null;
        if (args.dryRun) {
          const desktopTheme = buildCodexDesktopTheme(styleProfile, args);
          return {
            status: "dry_run",
            wallpaper: styleProfile.sourceWallpaper,
            variant: desktopTheme.variant,
            codeThemeId: desktopTheme.codeThemeId,
            contrast: desktopTheme.contrast,
            opaqueWindows: desktopTheme.opaqueWindows,
            palette: styleProfile.palette,
            accents: styleProfile.accents,
            recommendedMotion: recMotion,
            codexThemeString: desktopTheme.themeString,
            codexThemePayload: desktopTheme.payload,
            cliConfigSnippet: '[tui]\ntheme = "we-companion"'
          };
        }
        const written = writeCodexThemes(options.codexHome, styleProfile, args);
        const copiedToClipboard = args.copyToClipboard
          ? copyTextToOsClipboard(written.desktopTheme.themeString)
          : false;
        const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
        const overlayInput = args.overlay && typeof args.overlay === "object" ? args.overlay : {};
        const overlayImagePath =
          hd?.imagePath && fs.existsSync(hd.imagePath) ? hd.imagePath : wp.previewPath || "";
        const curOvl = readCodexOverlayConfig(options.codexOverlayPath);
        const codexProfilePatch = {
          enabled: typeof overlayInput.enabled === "boolean" ? overlayInput.enabled : undefined,
          wallpaperId: wp.id,
          imagePath: overlayImagePath,
          wallpaperOpacity: overlayInput.wallpaperOpacity,
          centerMask: overlayInput.centerMask,
          motionEnabled:
            typeof overlayInput.motionEnabled === "boolean" ? overlayInput.motionEnabled : undefined,
          motionIntensity: overlayInput.motionIntensity ?? recMotion?.chatMotionIntensity,
          effectStyle: overlayInput.effectStyle ?? recMotion?.chatEffectStyle,
          palette: styleProfile.palette,
          accents: styleProfile.accents,
          title: wp.title
        };
        if (Array.isArray(overlayInput.targetApps)) {
          writeCodexOverlayConfig({ targetApps: overlayInput.targetApps }, options.codexOverlayPath);
        }
        const needGlobalSeed = !curOvl.imagePath;
        if (needGlobalSeed) {
          writeCodexOverlayConfig(
            {
              enabled: codexProfilePatch.enabled,
              imagePath: codexProfilePatch.imagePath,
              wallpaperOpacity: codexProfilePatch.wallpaperOpacity,
              centerMask: codexProfilePatch.centerMask,
              motionEnabled: codexProfilePatch.motionEnabled,
              motionIntensity: codexProfilePatch.motionIntensity,
              effectStyle: codexProfilePatch.effectStyle,
              palette: codexProfilePatch.palette,
              accents: codexProfilePatch.accents,
              title: codexProfilePatch.title
            },
            options.codexOverlayPath
          );
        }
        updateAppOverlayProfile({ processName: "Codex", label: "Codex" }, codexProfilePatch, options.codexOverlayPath);
        const overlayWrite = updateAppOverlayProfile(
          { processName: "ChatGPT", label: "Codex / ChatGPT" },
          codexProfilePatch,
          options.codexOverlayPath
        );
        return {
          status: "synced",
          wallpaper: styleProfile.sourceWallpaper,
          variant: written.desktopTheme.variant,
          codeThemeId: written.desktopTheme.codeThemeId,
          contrast: written.desktopTheme.contrast,
          opaqueWindows: written.desktopTheme.opaqueWindows,
          contrastMetrics: written.desktopTheme.contrastMetrics,
          palette: styleProfile.palette,
          accents: styleProfile.accents,
          recommendedMotion: recMotion,
          codexThemeString: written.desktopTheme.themeString,
          codexThemePayload: written.desktopTheme.payload,
          copiedToClipboard,
          overlayConfigPath: overlayWrite.configPath,
          overlay: overlayWrite.config,
          filesWritten: [...written.filesWritten, overlayWrite.configPath],
          cliConfigUpdated: written.cliConfigUpdated,
          cliConfigSnippet: written.cliConfigSnippet,
          importSteps: {
            desktop: "Settings > Appearance > Dark/Light Theme > Import -> right-click Paste codexThemeString",
            cli: 'Run /theme in Codex CLI and pick we-companion (or add [tui] theme = "we-companion" to ~/.codex/config.toml)'
          }
        };
      }

      case "open_wallpaper_panel": {
        const snapshot = buildPanelSnapshot(env);
        if (args.openBrowser || args.client === "codex") {
          const panelUrl = await ensureLocalPanelServer(args.client || "codex");
          const shouldOpen = args.openBrowser !== false;
          const browserOpened = shouldOpen ? launchUrlInBrowser(panelUrl) : false;
          return { ...snapshot, panelUrl, browserOpened };
        }
        return snapshot;
      }

      case "app_get_panel_state": {
        return buildPanelSnapshot(env);
      }

      case "app_preview_settings": {
        return await buildInMemoryPreview(env, args);
      }

      case "app_import_wallpaper": {
        return importLocalImageWallpaper(args, {
          importedDir: options.importedDir,
          disableSampling: options.disableSampling
        });
      }

      case "sync_agent_themes": {
        const monitorKey = args.monitor || "Monitor0";
        const wp = resolveWallpaperTarget(env, args.target, monitorKey);
        const styleProfile = getStyleProfileCached(wp, getBridgeState(statePath).visual);
        const synced = syncNativeAgentThemes(styleProfile, {
          targets: args.targets,
          applyConfig: args.applyConfig !== false,
          dryRun: Boolean(args.dryRun),
          homeDir: options.homeDir,
          appData: options.appData,
          platform: options.platform,
          geminiSettingsPath: options.geminiSettingsPath,
          claudeHome: options.claudeHome,
          editorSettingsPaths: options.editorSettingsPaths,
          codexHome: options.codexHome
        });
        let overlay = null;
        if (args.updateOverlay && !args.dryRun) {
          const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
          const rec = styleProfile.recommendedMotion || null;
          overlay = writeCodexOverlayConfig(
            {
              enabled: true,
              imagePath: hd?.imagePath && fs.existsSync(hd.imagePath) ? hd.imagePath : wp.previewPath || "",
              motionIntensity: rec?.chatMotionIntensity,
              effectStyle: rec?.chatEffectStyle,
              palette: styleProfile.palette,
              accents: styleProfile.accents,
              title: wp.title,
              ...(Array.isArray(args.targetApps) ? { targetApps: args.targetApps } : {})
            },
            options.codexOverlayPath
          ).config;
        }
        return {
          status: args.dryRun ? "dry_run" : "synced",
          wallpaper: styleProfile.sourceWallpaper,
          ...synced,
          ...(overlay ? { overlay } : {})
        };
      }

      case "configure_app_overlay": {
        const action = String(args.action || "get").trim().toLowerCase();
        if (action === "list_apps") {
          return {
            running: listRunningOverlayApps({ platform: options.platform }),
            overlay: readCodexOverlayConfig(options.codexOverlayPath)
          };
        }
        const current = readCodexOverlayConfig(options.codexOverlayPath);
        if (action === "get") {
          return {
            overlayConfigPath: options.codexOverlayPath || undefined,
            overlay: current
          };
        }
        if (action === "set_app_config") {
          const match = {
            processName: args.processName,
            titleContains: args.titleContains || "",
            label: args.label,
            resetProfile: Boolean(args.resetProfile)
          };
          if (args.resetProfile) {
            const written = updateAppOverlayProfile(match, null, options.codexOverlayPath);
            return {
              status: "updated",
              overlayConfigPath: written.configPath,
              overlay: written.config
            };
          }
          const profilePatch = {};
          for (const k of ["enabled", "wallpaperOpacity", "centerMask", "motionEnabled", "motionIntensity", "effectStyle"]) {
            if (args[k] !== undefined) profilePatch[k] = args[k];
          }
          if (args.target) {
            const wp = resolveWallpaperTarget(env, args.target, "Monitor0");
            const styleProfile = getStyleProfileCached(wp, getBridgeState(statePath).visual);
            const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
            profilePatch.wallpaperId = wp.id;
            profilePatch.imagePath = hd?.imagePath && fs.existsSync(hd.imagePath) ? hd.imagePath : wp.previewPath || "";
            profilePatch.palette = styleProfile.palette;
            profilePatch.accents = styleProfile.accents;
            profilePatch.title = wp.title;
          }
          const written = updateAppOverlayProfile(match, profilePatch, options.codexOverlayPath);
          return {
            status: "updated",
            overlayConfigPath: written.configPath,
            overlay: written.config
          };
        }
        const patch = {};
        if (Array.isArray(args.targetApps)) patch.targetApps = args.targetApps;
        if (action === "add_app" && args.processName) {
          const next = [...(current.targetApps || [])];
          next.push({
            processName: String(args.processName),
            titleContains: String(args.titleContains || ""),
            label: String(args.label || args.processName)
          });
          patch.targetApps = next;
        } else if (action === "remove_app" && args.processName) {
          const wantProc = String(args.processName).trim().replace(/\.exe$/i, "").toLowerCase();
          const wantTitle = String(args.titleContains || "").trim().toLowerCase();
          patch.targetApps = (current.targetApps || []).filter((item) => {
            const p = String(item.processName || "").toLowerCase();
            const t = String(item.titleContains || "").toLowerCase();
            if (p !== wantProc) return true;
            return wantTitle ? t !== wantTitle : false;
          });
        }
        for (const k of ["enabled", "wallpaperOpacity", "centerMask", "motionEnabled", "motionIntensity", "effectStyle"]) {
          if (args[k] !== undefined) patch[k] = args[k];
        }
        if (args.target) {
          const wp = resolveWallpaperTarget(env, args.target, "Monitor0");
          const styleProfile = getStyleProfileCached(wp, getBridgeState(statePath).visual);
          const hd = resolveHighResSourceImage(wp, { disableTexExtract: Boolean(options.disableSampling) });
          patch.imagePath = hd?.imagePath && fs.existsSync(hd.imagePath) ? hd.imagePath : wp.previewPath || "";
          patch.palette = styleProfile.palette;
          patch.accents = styleProfile.accents;
          patch.title = wp.title;
        }
        const written = writeCodexOverlayConfig(patch, options.codexOverlayPath);
        return {
          status: "updated",
          overlayConfigPath: written.configPath,
          overlay: written.config
        };
      }

      case "app_reset_settings": {
        const state = getBridgeState(statePath);
        return await buildInMemoryPreview(env, {
          cloneModeEnabled: state.cloneModeEnabled,
          target: args.target,
          visual: defaultVisualSettings()
        });
      }

      case "app_apply_settings": {
        if (typeof args.cloneModeEnabled === "boolean") {
          setCloneMode(args.cloneModeEnabled, statePath);
        }
        if ("target" in args) {
          setSelectedTarget(args.target, statePath);
        }
        const nextState = updateVisualSettings(args.visual || {}, statePath);
        const target =
          "target" in args ? (args.target && String(args.target).trim()) || undefined : nextState.selectedTarget || undefined;
        let desktopSwitch = null;
        if (args.switchDesktop && target) {
          const switchEnv = getEnv({ checkRunningProcess: true });
          desktopSwitch = await switchLocalWallpaper(switchEnv, target, {
            monitor: 0,
            dryRun: false,
            execRunner
          });
        }
        const companionRes = await callTool("sync_companion_background", {
          mode: "style_companion",
          target,
          provider: "procedural"
        });
        const cloneRes = await callTool("sync_companion_background", {
          mode: "exact_clone",
          target
        });
        const activeRes = nextState.cloneModeEnabled ? cloneRes : companionRes;
        return {
          status: activeRes.status === "failed_safe" ? "partial" : "synced",
          effectiveMode: nextState.mode,
          selectedTarget: nextState.selectedTarget,
          cloneTier: cloneRes.cloneTier,
          fallbackNotice: cloneRes.fallbackNotice,
          applyLink: nextState.cloneModeEnabled ? cloneRes.applyLink : companionRes.applyLink,
          presets: {
            companion: { status: companionRes.status, label: "WE Companion", themeId: "we-companion", applyLink: companionRes.applyLink },
            clone: { status: cloneRes.status, cloneTier: cloneRes.cloneTier, label: "WE 1:1 Clone", themeId: "we-clone", applyLink: cloneRes.applyLink, fallbackNotice: cloneRes.fallbackNotice }
          },
          desktopSwitched: Boolean(desktopSwitch?.switched),
          visual: nextState.visual
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }
  return callTool;
}

export async function handleRpcRequest(msg, toolHandler) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid Request" }
    };
  }

  const { id, method, params } = msg;
  if (method === "notifications/initialized" || (id === undefined && method?.startsWith("notifications/"))) {
    return null;
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2025-03-26",
        capabilities: { tools: {}, resources: {} },
        serverInfo: SERVER_INFO
      }
    };
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        resources: [
          {
            uri: PANEL_RESOURCE_URI,
            name: "WE Wallpaper Panel",
            description: "Interactive in-app wallpaper & theme control panel with live preview and Apply",
            mimeType: PANEL_MIME_TYPE,
            _meta: { ui: { prefersBorder: false } }
          }
        ]
      }
    };
  }

  if (method === "resources/read") {
    const uri = params?.uri;
    if (uri !== PANEL_RESOURCE_URI) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32002, message: `Resource not found: ${uri}` }
      };
    }
    const htmlPath = process.env.WE_BRIDGE_APP_HTML || path.join(PROJECT_ROOT, "dist", "panel-app.html");
    if (!fs.existsSync(htmlPath)) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: `Panel HTML not built (${htmlPath}). Run "npm run build".` }
      };
    }
    const text = fs.readFileSync(htmlPath, "utf8");
    return {
      jsonrpc: "2.0",
      id,
      result: {
        contents: [
          {
            uri: PANEL_RESOURCE_URI,
            mimeType: PANEL_MIME_TYPE,
            text,
            _meta: { ui: { prefersBorder: false } }
          }
        ]
      }
    };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    try {
      const result = await toolHandler(toolName, toolArgs);
      return { jsonrpc: "2.0", id, result: formatToolResult(result, false) };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: formatToolResult(
          { error: err instanceof Error ? err.message : String(err) },
          true
        )
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code: -32601, message: `Method not found: ${method}` }
  };
}

function startStdioServer() {
  const toolHandler = createToolHandler();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" }
        }) + "\n"
      );
      return;
    }
    const reply = await handleRpcRequest(msg, toolHandler);
    if (reply) {
      process.stdout.write(JSON.stringify(reply) + "\n");
    }
  });

  rl.on("error", (err) => {
    process.stderr.write(`[agy-we-wallpaper-bridge] stdin error: ${err.message}\n`);
  });
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  startStdioServer();
}
