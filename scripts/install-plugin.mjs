import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_PLUGIN_DIR = path.join(
  os.homedir(),
  ".gemini",
  "config",
  "plugins",
  "agy-we-wallpaper-theme"
);
const targetDir = path.resolve(process.env.WE_BRIDGE_THEME_DIR || DEFAULT_PLUGIN_DIR);
const appHtmlPath = path.join(PROJECT_ROOT, "dist", "panel-app.html");

if (!fs.existsSync(appHtmlPath)) {
  console.error(`Missing built panel HTML: ${appHtmlPath}\nRun "npm run build" first.`);
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });

const pluginJsonPath = path.join(targetDir, "plugin.json");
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

const mergedManifest = {
  ...existing,
  name: existing.name || "agy-we-wallpaper-theme",
  displayName: "WE Wallpaper Bridge",
  version: "0.2.0",
  description:
    existing.description ||
    "Local-only Wallpaper Engine bridge for Antigravity with live preview control panel, style-synced companion mode, and 1:1 clone fallback.",
  suggestedPrompts: [
    "打开 WE 壁纸面板",
    "列出我本地安装的 Wallpaper Engine 壁纸",
    "把当前壁纸同步成风格联动背景"
  ]
};
fs.writeFileSync(pluginJsonPath, JSON.stringify(mergedManifest, null, 2) + "\n", "utf8");

const serverPath = path.resolve(PROJECT_ROOT, "src", "mcp-server.mjs");
const mcpConfig = {
  mcpServers: {
    we: {
      command: process.execPath,
      args: [serverPath]
    }
  }
};
const mcpConfigPath = path.join(targetDir, "mcp_config.json");
fs.writeFileSync(mcpConfigPath, JSON.stringify(mcpConfig, null, 2) + "\n", "utf8");

console.log(`Installed WE Wallpaper Bridge plugin to: ${targetDir}`);
console.log(`  - ${pluginJsonPath}`);
console.log(`  - ${mcpConfigPath}`);
console.log(`  - panel HTML: ${appHtmlPath} (${fs.statSync(appHtmlPath).size} bytes)`);
