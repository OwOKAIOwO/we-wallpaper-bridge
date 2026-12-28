import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PANEL_RESOURCE_URI } from "../src/mcp-server.mjs";
import { installAntigravityPlugin } from "../scripts/install-plugin.mjs";
import { writeCloneThemePlugin, writeCompanionThemePlugin } from "../src/theme-writer.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTinyJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-app-"));
  const installDir = path.join(tmp, "steamapps", "common", "wallpaper_engine");
  const wpDir = path.join(tmp, "steamapps", "workshop", "content", "431960", "5005");
  const themeDir = path.join(tmp, "theme-plugin");
  const statePath = path.join(tmp, "state.json");
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(wpDir, { recursive: true });
  fs.mkdirSync(themeDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "wallpaper64.exe"), "stub", "utf8");
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "MCP App Test Scene",
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      general: { properties: { schemecolor: { value: "0.086 0.227 0.392" } } }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({ general: { orthogonalprojection: { width: 1024, height: 1024 } }, objects: [] }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(themeDir, "plugin.json"),
    JSON.stringify({
      name: "agy-we-wallpaper-theme",
      displayName: "WE Wallpaper Bridge",
      version: "0.2.0",
      suggestedPrompts: ["打开 WE 壁纸面板"]
    }),
    "utf8"
  );
  const userKey = os.userInfo().username;
  fs.writeFileSync(
    path.join(installDir, "config.json"),
    JSON.stringify({
      "?installdirectory": installDir,
      [userKey]: {
        general: {
          wallpaperconfig: {
            layout: 0,
            selectedwallpapers: {
              Monitor0: { file: path.join(wpDir, "scene.json").replace(/\\/g, "/") }
            }
          }
        }
      }
    }),
    "utf8"
  );
  return { tmp, installDir, themeDir, statePath };
}

test("MCP App exposes ui:// resource, entrypoints, in-memory preview, and Apply preserving plugin.json", async () => {
  const fx = makeFixture();
  const proc = spawn(process.execPath, [path.join(PROJECT_ROOT, "src", "mcp-server.mjs")], {
    env: {
      ...process.env,
      WE_INSTALL_DIR: fx.installDir,
      WE_BRIDGE_STATE_PATH: fx.statePath,
      WE_BRIDGE_THEME_DIR: fx.themeDir
    },
    stdio: ["pipe", "pipe", "pipe"]
  });

  const rl = readline.createInterface({ input: proc.stdout });
  const pending = new Map();
  rl.on("line", (line) => {
    const msg = JSON.parse(line);
    const resolve = pending.get(msg.id);
    if (resolve) {
      pending.delete(msg.id);
      resolve(msg);
    }
  });
  const send = (id, method, params) =>
    new Promise((resolve) => {
      pending.set(id, resolve);
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  try {
    const init = await send(1, "initialize", { protocolVersion: "2025-03-26" });
    assert.ok(init.result.capabilities.resources);
    assert.ok(init.result.capabilities.tools);

    const resList = await send(2, "resources/list", {});
    assert.equal(resList.result.resources.length, 1);
    assert.equal(resList.result.resources[0].uri, PANEL_RESOURCE_URI);
    assert.equal(resList.result.resources[0].mimeType, "text/html;profile=mcp-app");

    const resRead = await send(3, "resources/read", { uri: PANEL_RESOURCE_URI });
    const html = resRead.result.contents[0].text;
    assert.equal(resRead.result.contents[0].mimeType, "text/html;profile=mcp-app");
    assert.ok(Buffer.byteLength(html, "utf8") < 10 * 1024 * 1024);
    assert.ok(html.includes("WE 壁纸面板"));
    assert.ok(html.includes("WE Wallpaper Panel"));
    assert.equal(/<script[^>]+src=["']https?:/i.test(html), false);
    assert.equal(/<select\b/i.test(html), false, "panel HTML must not use native white <select> elements");

    const toolsRes = await send(4, "tools/list", {});
    for (const tool of toolsRes.result.tools) {
      const fullName = `mcp_agy-we-wallpaper-theme_we_${tool.name}`;
      assert.ok(fullName.length <= 64, `tool name exceeds 64 chars (${fullName.length}): ${fullName}`);
      for (const [propName, propSchema] of Object.entries(tool.inputSchema?.properties || {})) {
        assert.ok(
          typeof propSchema?.type === "string" && propSchema.type.length > 0,
          `tool ${tool.name}.${propName} is missing JSON Schema type`
        );
      }
    }
    const openTool = toolsRes.result.tools.find((t) => t.name === "open_wallpaper_panel");
    assert.equal(openTool._meta.ui.resourceUri, PANEL_RESOURCE_URI);
    const eps = openTool._meta["com.google.antigravity/ui"].entrypoints;
    assert.ok(eps.some((e) => e.type === "aux_pane" && e.hideFloatingComposer === true));
    assert.ok(eps.some((e) => e.type === "global"));

    const appOnly = toolsRes.result.tools.find((t) => t.name === "app_preview_settings");
    assert.deepEqual(appOnly._meta.ui.visibility, ["app"]);

    const opened = await send(5, "tools/call", { name: "open_wallpaper_panel", arguments: {} });
    assert.ok(opened.result.structuredContent);
    assert.equal(opened.result.structuredContent.mode, "style_companion");
    assert.equal(opened.result.structuredContent.visual.language, "auto");
    assert.ok(typeof opened.result.structuredContent.systemLocale === "string");

    const preview = await send(6, "tools/call", {
      name: "app_preview_settings",
      arguments: {
        cloneModeEnabled: false,
        visual: { cardOpacity: 0.08, chatLayout: "aligned" }
      }
    });
    const prevData = preview.result.structuredContent;
    assert.ok(prevData.preview.homeDataUri.startsWith("data:image/svg+xml;base64,"));
    assert.ok(prevData.preview.chatDataUri.startsWith("data:image/svg+xml;base64,"));
    assert.ok(prevData.seeds.card.endsWith("14"), `expected ~0.08 alpha (0x14), got ${prevData.seeds.card}`);
    assert.equal(
      fs.existsSync(path.join(fx.themeDir, "themes", "we-companion.json")),
      false,
      "preview must not write theme JSON to disk"
    );

    const applied = await send(7, "tools/call", {
      name: "app_apply_settings",
      arguments: {
        cloneModeEnabled: false,
        target: "5005",
        visual: { cardOpacity: 0.08, chatLayout: "aligned", language: "en" }
      }
    });
    assert.equal(applied.result.structuredContent.status, "synced");
    assert.equal(applied.result.structuredContent.selectedTarget, "5005");
    assert.equal(applied.result.structuredContent.visual.language, "en");
    assert.ok(fs.existsSync(path.join(fx.themeDir, "themes", "we-companion.json")));
    assert.ok(fs.existsSync(path.join(fx.themeDir, "themes", "we-clone.json")));
    const compJson = JSON.parse(fs.readFileSync(path.join(fx.themeDir, "themes", "we-companion.json"), "utf8"));
    const cloneJson = JSON.parse(fs.readFileSync(path.join(fx.themeDir, "themes", "we-clone.json"), "utf8"));
    assert.equal(compJson.label, "WE Companion");
    assert.equal(cloneJson.label, "WE 1:1 Clone");

    const manifest = JSON.parse(fs.readFileSync(path.join(fx.themeDir, "plugin.json"), "utf8"));
    assert.equal(manifest.displayName, "WE Wallpaper Bridge");
    assert.deepEqual(manifest.suggestedPrompts, ["打开 WE 壁纸面板"]);
  } finally {
    proc.stdin.end();
    rl.close();
    proc.kill();
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("installAntigravityPlugin writes logo, skill, stable description, and theme writers preserve them", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-inst-"));
  const themeDir = path.join(tmp, "agy-we-wallpaper-theme");
  fs.mkdirSync(themeDir, { recursive: true });
  fs.writeFileSync(
    path.join(themeDir, "plugin.json"),
    JSON.stringify({
      name: "agy-we-wallpaper-theme",
      description: "1:1 clone (ultra_hd_raster) theme generated from local Wallpaper Engine background (Test)."
    }),
    "utf8"
  );
  try {
    const res = installAntigravityPlugin({ targetDir: themeDir, skipHtmlCheck: true });
    assert.ok(fs.existsSync(res.logoPath));
    assert.ok(fs.existsSync(res.skillPath));
    assert.equal(res.manifest.logo, "assets/logo.svg");
    assert.equal(res.manifest.version, "0.3.0");
    assert.equal(res.manifest.displayName, "WE Wallpaper Bridge");
    assert.ok(res.manifest.description.includes("WE 壁纸面板"));
    assert.equal(res.manifest.description.startsWith("1:1 clone ("), false);

    const skillText = fs.readFileSync(res.skillPath, "utf8");
    assert.ok(skillText.includes("name: we-wallpaper"));

    const styleProfile = {
      sourceWallpaper: { id: "99", title: "Preserve Test" },
      mode: "dark",
      themeSeeds: { background: "#0f172a", foreground: "#e2e8f0", primary: "#60a5fa" }
    };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0f172a"/></svg>`;
    writeCompanionThemePlugin(themeDir, styleProfile, { homeSvg: svg, chatSvg: svg, chatColumnSvg: svg });
    const afterCompanion = JSON.parse(fs.readFileSync(path.join(themeDir, "plugin.json"), "utf8"));
    assert.equal(afterCompanion.description, res.manifest.description);
    assert.equal(afterCompanion.logo, "assets/logo.svg");

    writeCloneThemePlugin(themeDir, styleProfile, {
      tier: "static_fallback",
      homeAsset: { kind: "svg", svg },
      chatAsset: { kind: "svg", svg },
      chatColumnSvg: svg
    });
    const afterClone = JSON.parse(fs.readFileSync(path.join(themeDir, "plugin.json"), "utf8"));
    assert.equal(afterClone.description, res.manifest.description);
    assert.equal(afterClone.logo, "assets/logo.svg");
    assert.equal(afterClone.version, "0.3.0");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
