import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildClaudeCodeTheme,
  buildGeminiCliTheme,
  buildVsCodeColorCustomizations,
  writeClaudeCodeTheme,
  writeEditorColorTheme,
  writeGeminiCliTheme
} from "../src/agent-themes.mjs";
import {
  DEFAULT_OVERLAY_APPS,
  normalizeTargetApps,
  updateAppOverlayProfile,
  writeCodexOverlayConfig
} from "../src/codex-overlay.mjs";
import { createControlPanelServer } from "../src/control-panel.mjs";
import { createToolHandler } from "../src/mcp-server.mjs";

function makeTinyJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeStyleProfile() {
  return {
    sourceWallpaper: { id: "7001", title: "Nebula Test", type: "scene" },
    mode: "dark",
    palette: ["#101830", "#223b7a", "#3f63c8"],
    accents: ["#4f86f7", "#a78bfa", "#38bdf8"]
  };
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-agents-test-"));
  const wpRoot = path.join(tmp, "we-431960");
  const wpDir = path.join(wpRoot, "5150");
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Agent Test Scene",
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      general: { properties: { schemecolor: { value: "0.18 0.42 0.90" } } }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({ general: { orthogonalprojection: { width: 1920, height: 1080 } }, objects: [] }),
    "utf8"
  );
  return {
    tmp,
    wpRoot,
    statePath: path.join(tmp, "state.json"),
    themeDir: path.join(tmp, "agy-theme"),
    codexHome: path.join(tmp, "codex-home"),
    overlayPath: path.join(tmp, "codex-overlay.json"),
    geminiSettingsPath: path.join(tmp, "gemini-settings.json"),
    claudeHome: path.join(tmp, "claude-home"),
    cursorSettingsPath: path.join(tmp, "cursor", "settings.json"),
    vscodeSettingsPath: path.join(tmp, "vscode", "settings.json")
  };
}

test("native builders and writers emit valid Gemini CLI, Claude Code, and VS Code/Cursor configs", () => {
  const fx = makeFixture();
  try {
    const profile = makeStyleProfile();

    const gTheme = buildGeminiCliTheme(profile);
    assert.equal(gTheme.type, "custom");
    assert.match(gTheme.Background, /^#[0-9a-f]{6}$/);
    assert.match(gTheme.LightBlue, /^#[0-9a-f]{6}$/);

    fs.writeFileSync(fx.geminiSettingsPath, JSON.stringify({ security: { auth: "oauth" } }, null, 2), "utf8");
    writeGeminiCliTheme(profile, { geminiSettingsPath: fx.geminiSettingsPath });
    const gSaved = JSON.parse(fs.readFileSync(fx.geminiSettingsPath, "utf8"));
    assert.equal(gSaved.security.auth, "oauth");
    assert.equal(gSaved.ui.theme, "WE Companion");
    assert.equal(gSaved.ui.customThemes["WE Companion"].type, "custom");

    const cTheme = buildClaudeCodeTheme(profile);
    assert.equal(cTheme.base, "dark");
    assert.match(cTheme.overrides.claude, /^#[0-9a-f]{6}$/);
    const cRes = writeClaudeCodeTheme(profile, { claudeHome: fx.claudeHome });
    assert.ok(fs.existsSync(cRes.filesWritten[0]));

    const colors = buildVsCodeColorCustomizations(profile);
    assert.match(colors["editor.background"], /^#[0-9a-f]{6}$/);
    fs.mkdirSync(path.dirname(fx.cursorSettingsPath), { recursive: true });
    fs.writeFileSync(fx.cursorSettingsPath, JSON.stringify({ "editor.fontSize": 14 }, null, 2), "utf8");
    const curRes = writeEditorColorTheme("cursor", profile, {
      editorSettingsPaths: { cursor: fx.cursorSettingsPath }
    });
    assert.equal(curRes.jsoncFallback, false);
    const curSaved = JSON.parse(fs.readFileSync(fx.cursorSettingsPath, "utf8"));
    assert.equal(curSaved["editor.fontSize"], 14);
    assert.equal(curSaved["workbench.colorCustomizations"]["editor.background"], colors["editor.background"]);

    // JSONC comment-safe fallback must preserve original file untouched
    fs.mkdirSync(path.dirname(fx.vscodeSettingsPath), { recursive: true });
    const jsoncOriginal = '{\n  // user comment\n  "editor.tabSize": 2,\n}\n';
    fs.writeFileSync(fx.vscodeSettingsPath, jsoncOriginal, "utf8");
    const vsRes = writeEditorColorTheme("vscode", profile, {
      editorSettingsPaths: { vscode: fx.vscodeSettingsPath }
    });
    assert.equal(vsRes.jsoncFallback, true);
    assert.equal(fs.readFileSync(fx.vscodeSettingsPath, "utf8"), jsoncOriginal);
    assert.ok(fs.existsSync(vsRes.filesWritten[0]));
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("normalizeTargetApps includes Gemini by default, strips .exe, deduplicates, and rejects control chars", () => {
  const fx = makeFixture();
  try {
    assert.ok(DEFAULT_OVERLAY_APPS.some((a) => a.processName === "Gemini"));
    const normalized = normalizeTargetApps([
      { processName: "Gemini.exe", titleContains: "  \u0007Chat  ", label: "Gemini" },
      { processName: "gemini", titleContains: "chat", label: "Duplicate" },
      { processName: "   " },
      { processName: "Cursor.exe" }
    ]);
    assert.equal(normalized.length, 2);
    assert.equal(normalized[0].processName, "Gemini");
    assert.equal(normalized[0].titleContains, "Chat");
    assert.equal(normalized[1].processName, "Cursor");

    const w = writeCodexOverlayConfig({ enabled: true }, fx.overlayPath);
    assert.ok(w.config.targetApps.some((a) => a.processName === "Gemini"));
    assert.ok(w.config.targetApps.some((a) => a.processName === "Codex"));
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("MCP sync_agent_themes, configure_app_overlay, and panel /api/apps + /api/overlay/apps + /api/agents/sync", async () => {
  const fx = makeFixture();
  const opts = {
    installDir: fx.wpRoot,
    statePath: fx.statePath,
    themeDir: fx.themeDir,
    codexHome: fx.codexHome,
    codexOverlayPath: fx.overlayPath,
    geminiSettingsPath: fx.geminiSettingsPath,
    claudeHome: fx.claudeHome,
    editorSettingsPaths: { cursor: fx.cursorSettingsPath },
    disableSampling: true
  };
  const callTool = createToolHandler(opts);
  const { server, host } = createControlPanelServer(opts);
  await new Promise((resolve) => server.listen(0, host, resolve));
  const baseUrl = `http://${host}:${server.address().port}`;
  try {
    const listed = await callTool("configure_app_overlay", { action: "list_apps" });
    assert.ok(Array.isArray(listed.running));
    assert.ok(listed.overlay.targetApps.some((a) => a.processName === "Gemini"));

    const added = await callTool("configure_app_overlay", {
      action: "add_app",
      processName: "Notepad.exe",
      label: "Notepad"
    });
    assert.ok(added.overlay.targetApps.some((a) => a.processName === "Notepad"));

    const removed = await callTool("configure_app_overlay", {
      action: "remove_app",
      processName: "Notepad"
    });
    assert.equal(removed.overlay.targetApps.some((a) => a.processName === "Notepad"), false);

    const synced = await callTool("sync_agent_themes", {
      targets: ["gemini-cli", "claude-code", "cursor"],
      updateOverlay: true
    });
    assert.equal(synced.status, "synced");
    assert.ok(fs.existsSync(fx.geminiSettingsPath));
    assert.ok(fs.existsSync(path.join(fx.claudeHome, "themes", "we-companion.json")));
    assert.ok(fs.existsSync(fx.cursorSettingsPath));
    assert.ok(synced.overlay.targetApps.some((a) => a.processName === "Gemini"));

    const html = await (await fetch(baseUrl + "/?client=apps")).text();
    assert.ok(html.includes("appsView"));
    assert.equal(/<select\b/i.test(html), false);

    const appsRes = await fetch(baseUrl + "/api/apps");
    assert.equal(appsRes.status, 200);
    const appsData = await appsRes.json();
    assert.ok(appsData.presets.some((p) => p.processName === "Gemini"));

    const evilRes = await fetch(baseUrl + "/api/overlay/apps", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ targetApps: [{ processName: "Calc" }] })
    });
    assert.equal(evilRes.status, 403);

    const setRes = await fetch(baseUrl + "/api/overlay/apps", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        targetApps: [
          { processName: "Codex", label: "Codex" },
          { processName: "Gemini", label: "Gemini Desktop" },
          { processName: "WindowsTerminal", label: "Windows Terminal" }
        ]
      })
    });
    assert.equal(setRes.status, 200);
    const setData = await setRes.json();
    assert.ok(setData.overlay.targetApps.some((a) => a.processName === "WindowsTerminal"));

    const syncRes = await fetch(baseUrl + "/api/agents/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ targets: ["gemini-cli", "claude-code"], updateOverlay: false })
    });
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.status, "synced");

    // Per-app profile isolation via helper, MCP, and REST API
    updateAppOverlayProfile(
      { processName: "Gemini", label: "Gemini Desktop" },
      { wallpaperOpacity: 0.14, effectStyle: "streams", motionIntensity: 0.9 },
      fx.overlayPath
    );
    const evilAppCfg = await fetch(baseUrl + "/api/overlay/app-config", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ processName: "Gemini", wallpaperOpacity: 0.3 })
    });
    assert.equal(evilAppCfg.status, 403);

    const gemCfgRes = await fetch(baseUrl + "/api/overlay/app-config", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        processName: "Gemini",
        label: "Gemini Desktop",
        target: "5150",
        wallpaperOpacity: 0.16,
        centerMask: 0.55,
        effectStyle: "particles",
        motionIntensity: 0.72
      })
    });
    assert.equal(gemCfgRes.status, 200);
    const gemCfgData = await gemCfgRes.json();
    const gemEntry = gemCfgData.overlay.targetApps.find((a) => a.processName === "Gemini");
    assert.equal(gemEntry.profile.wallpaperId, "5150");
    assert.equal(gemEntry.profile.wallpaperOpacity, 0.16);
    assert.equal(gemEntry.profile.effectStyle, "particles");

    const codexEntry = gemCfgData.overlay.targetApps.find((a) => a.processName === "Codex");
    assert.equal(codexEntry.profile, undefined, "Gemini profile must not mutate Codex");

    const resetGem = await callTool("configure_app_overlay", {
      action: "set_app_config",
      processName: "Gemini",
      resetProfile: true
    });
    assert.equal(
      resetGem.overlay.targetApps.find((a) => a.processName === "Gemini").profile,
      undefined
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});
