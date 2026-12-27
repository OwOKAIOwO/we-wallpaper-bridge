import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARKETPLACE_NAME = "local-we-wallpaper-bridge";
const PLUGIN_NAME = "we-wallpaper-bridge";

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3b82f6"/>
      <stop offset="100%" stop-color="#8b5cf6"/>
    </linearGradient>
  </defs>
  <rect x="4" y="8" width="56" height="44" rx="10" fill="#0f172a" stroke="url(#g)" stroke-width="3"/>
  <path d="M12 42 L26 26 L36 36 L44 28 L52 42 Z" fill="url(#g)" opacity="0.9"/>
  <circle cx="44" cy="20" r="5" fill="#e0e7ff"/>
  <rect x="22" y="54" width="20" height="4" rx="2" fill="url(#g)"/>
</svg>
`;

const SKILL_MD = `---
name: we-wallpaper-bridge
description: Read local Wallpaper Engine wallpapers, generate matching Codex Desktop (codex-theme-v1) and Codex CLI (.tmTheme) themes, switch local desktop wallpapers, or launch the local web control panel.
---

# WE Wallpaper Bridge

Use the \`we_wallpaper_bridge\` MCP server tools for all Wallpaper Engine tasks (local-only; never download Workshop items):

1. **Recommended (mouse-only, no typing)**: Call \`open_wallpaper_panel\` with \`{ openBrowser: true, client: "codex" }\` to launch the local \`127.0.0.1\` visual Control Panel in the browser. From there the user can import local PNG/JPEG/WebP images with the file picker, tune Codex translucency/contrast/colors with live preview, switch desktop wallpapers, apply Codex CLI \`.tmTheme\` + \`config.toml\`, and auto-copy \`codex-theme-v1:...\` to the clipboard for right-click Paste in Codex Desktop Settings.
2. Inspect the active wallpaper with \`get_current_we_wallpaper\`, or browse installed/imported local wallpapers with \`list_we_wallpapers\`.
3. Run \`sync_codex_theme\` (pass \`copyToClipboard: true\` for zero-keyboard paste) to generate:
   - A \`codex-theme-v1:...\` string for **Codex Desktop** (\`Settings > Appearance > Dark/Light Theme > Import\`), defaulting to \`opaqueWindows: false\` so the desktop wallpaper shows through.
   - A TextMate theme file at \`~/.codex/themes/we-companion.tmTheme\` for **Codex CLI** (\`/theme\` -> \`we-companion\`, or pass \`applyCliConfig: true\` to update \`[tui]\` in \`config.toml\`).
4. Use \`switch_we_wallpaper\` to change the local desktop wallpaper (Windows uses Wallpaper Engine CLI; macOS uses \`osascript\` with the extracted high-res still image).
`;

export function findCodexExecutable(options = {}) {
  const override = options.codexExe || process.env.CODEX_CLI_PATH;
  if (override && fs.existsSync(override)) return path.resolve(override);

  const platform = options.platform || process.platform;
  if (platform === "win32") {
    try {
      const installLoc = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(Get-AppxPackage OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)"
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000, windowsHide: true }
      ).trim();
      if (installLoc) {
        const exe = path.join(installLoc, "app", "resources", "codex.exe");
        if (fs.existsSync(exe)) return exe;
      }
    } catch {
      // fall through to WindowsApps scan / PATH lookup
    }
    const winApps = path.join(process.env.ProgramFiles || "C:\\Program Files", "WindowsApps");
    if (fs.existsSync(winApps)) {
      try {
        const dirs = fs
          .readdirSync(winApps, { withFileTypes: true })
          .filter((d) => d.isDirectory() && /^OpenAI\.Codex_/i.test(d.name))
          .map((d) => d.name)
          .sort()
          .reverse();
        for (const name of dirs) {
          const exe = path.join(winApps, name, "app", "resources", "codex.exe");
          if (fs.existsSync(exe)) return exe;
        }
      } catch {
        // WindowsApps directory listing may be restricted on some setups
      }
    }
  } else if (platform === "darwin") {
    const macExe = "/Applications/Codex.app/Contents/Resources/codex";
    if (fs.existsSync(macExe)) return macExe;
  }

  try {
    execFileSync("codex", ["--version"], { stdio: ["ignore", "ignore", "ignore"], timeout: 5000 });
    return "codex";
  } catch {
    return null;
  }
}

export function installCodexPlugin(options = {}) {
  const codexHome = path.resolve(
    options.codexHome || process.env.CODEX_HOME || path.join(os.homedir(), ".codex")
  );
  const marketplaceDir = path.join(codexHome, "local-marketplaces", PLUGIN_NAME);
  const marketplaceMetaPath = path.join(marketplaceDir, ".agents", "plugins", "marketplace.json");
  const pluginRoot = path.join(marketplaceDir, "codex-plugin");
  const pluginJsonPath = path.join(pluginRoot, ".codex-plugin", "plugin.json");
  const mcpJsonPath = path.join(pluginRoot, ".mcp.json");
  const iconPath = path.join(pluginRoot, "assets", "wallpaper-bridge.svg");
  const skillPath = path.join(pluginRoot, "skills", PLUGIN_NAME, "SKILL.md");

  for (const dir of [
    path.dirname(marketplaceMetaPath),
    path.dirname(pluginJsonPath),
    path.dirname(iconPath),
    path.dirname(skillPath)
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const marketplaceManifest = {
    name: MARKETPLACE_NAME,
    interface: { displayName: "WE Wallpaper Bridge" },
    plugins: [
      {
        name: PLUGIN_NAME,
        source: { source: "local", path: "./codex-plugin" },
        policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
        category: "Productivity"
      }
    ]
  };
  fs.writeFileSync(marketplaceMetaPath, JSON.stringify(marketplaceManifest, null, 2) + "\n", "utf8");

  const pluginManifest = {
    name: PLUGIN_NAME,
    version: "0.3.0",
    description:
      "Local-only Wallpaper Engine MCP bridge for Codex Desktop & CLI: read local wallpapers, generate matching codex-theme-v1 and .tmTheme palettes, and switch desktop wallpapers.",
    license: "MIT",
    skills: "./skills/",
    mcpServers: "./.mcp.json",
    interface: {
      displayName: "WE Wallpaper Bridge",
      shortDescription: "Sync Codex themes with local Wallpaper Engine wallpapers",
      longDescription:
        "Reads locally installed Wallpaper Engine wallpapers (Windows & macOS) with zero external downloads. Generates codex-theme-v1 strings for Codex Desktop (with translucent window support) and TextMate .tmTheme files for Codex CLI.",
      composerIcon: "./assets/wallpaper-bridge.svg",
      logo: "./assets/wallpaper-bridge.svg",
      category: "Productivity",
      capabilities: ["Interactive", "Read", "Write"],
      defaultPrompt: [
        "打开可视化壁纸控制面板（open_wallpaper_panel，openBrowser=true，client='codex'）",
        "Sync my current Wallpaper Engine wallpaper to a Codex Desktop and CLI theme (sync_codex_theme)",
        "List my locally installed Wallpaper Engine wallpapers"
      ]
    }
  };
  fs.writeFileSync(pluginJsonPath, JSON.stringify(pluginManifest, null, 2) + "\n", "utf8");

  const mcpConfig = {
    mcpServers: {
      we_wallpaper_bridge: {
        command: process.execPath,
        args: [path.resolve(PROJECT_ROOT, "src", "mcp-server.mjs")],
        default_tools_approval_mode: "approve",
        tools: {
          switch_we_wallpaper: { approval_mode: "prompt" }
        }
      }
    }
  };
  fs.writeFileSync(mcpJsonPath, JSON.stringify(mcpConfig, null, 2) + "\n", "utf8");
  fs.writeFileSync(iconPath, ICON_SVG, "utf8");
  fs.writeFileSync(skillPath, SKILL_MD, "utf8");

  const result = {
    codexHome,
    marketplaceDir,
    pluginRoot,
    filesWritten: [marketplaceMetaPath, pluginJsonPath, mcpJsonPath, iconPath, skillPath],
    registered: false,
    codexExe: null,
    note: null
  };

  if (options.noRegister) {
    result.note = "Skipped Codex CLI registration (--no-register).";
    return result;
  }

  const codexExe = findCodexExecutable(options);
  result.codexExe = codexExe;
  if (!codexExe) {
    result.note =
      `Codex CLI not found. Register manually with:\n` +
      `  codex plugin marketplace add "${marketplaceDir}"\n` +
      `  codex plugin add ${PLUGIN_NAME}@${MARKETPLACE_NAME}`;
    return result;
  }

  execFileSync(codexExe, ["plugin", "marketplace", "add", marketplaceDir], {
    stdio: "inherit",
    timeout: 60000
  });
  execFileSync(codexExe, ["plugin", "add", `${PLUGIN_NAME}@${MARKETPLACE_NAME}`], {
    stdio: "inherit",
    timeout: 60000
  });
  result.registered = true;
  return result;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const noRegister = process.argv.includes("--no-register");
  const res = installCodexPlugin({ noRegister });
  console.log(`Installed Codex marketplace files to: ${res.marketplaceDir}`);
  for (const f of res.filesWritten) console.log(`  - ${f}`);
  if (res.registered) {
    console.log(`Registered ${PLUGIN_NAME}@${MARKETPLACE_NAME} using: ${res.codexExe}`);
  } else if (res.note) {
    console.log(res.note);
  }
}
