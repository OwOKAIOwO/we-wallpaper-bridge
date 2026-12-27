import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { installCodexPlugin } from "../scripts/install-codex-plugin.mjs";
import {
  VALID_CODEX_CODE_THEMES,
  buildCodexCliTmTheme,
  buildCodexDesktopTheme,
  pickCodexCodeThemeId,
  updateCodexConfigTuiTheme,
  writeCodexThemes
} from "../src/codex-theme.mjs";
import { createControlPanelServer } from "../src/control-panel.mjs";
import { createToolHandler } from "../src/mcp-server.mjs";
import { contrastRatio, inferColorMotionPreset } from "../src/style-extractor.mjs";
import { encodeRgbaToPng } from "../src/tex-extractor.mjs";

function makeTinyJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeStyleProfile(overrides = {}) {
  return {
    sourceWallpaper: { id: "9001", title: 'Aurora & <Peak>', type: "scene" },
    mode: "dark",
    palette: ["#101830", "#223b7a", "#3f63c8"],
    accents: ["#4f86f7", "#a78bfa"],
    ...overrides
  };
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-codex-test-"));
  const wpRoot = path.join(tmp, "we-431960");
  const wpDir = path.join(wpRoot, "4242");
  const codexHome = path.join(tmp, "codex-home");
  const statePath = path.join(tmp, "state.json");
  const codexOverlayPath = path.join(tmp, "codex-overlay.json");
  const themeDir = path.join(tmp, "agy-theme");
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Codex Test Scene",
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      general: { properties: { schemecolor: { value: "0.22 0.48 0.92" } } }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({ general: { orthogonalprojection: { width: 1920, height: 1080 } }, objects: [] }),
    "utf8"
  );
  return { tmp, wpRoot, codexHome, statePath, codexOverlayPath, themeDir };
}

test("buildCodexDesktopTheme emits valid codex-theme-v1 JSON with AA contrast and safe fallback", () => {
  const profile = makeStyleProfile();
  const theme = buildCodexDesktopTheme(profile, { contrast: 140, codeThemeId: "not-real-id" });
  assert.ok(theme.themeString.startsWith("codex-theme-v1:"));
  const parsed = JSON.parse(theme.themeString.slice("codex-theme-v1:".length));
  assert.equal(parsed.variant, "dark");
  assert.ok(VALID_CODEX_CODE_THEMES.includes(parsed.codeThemeId));
  assert.equal(parsed.codeThemeId, "tokyo-night");
  assert.equal(parsed.theme.contrast, 100);
  assert.equal(parsed.theme.opaqueWindows, false);
  for (const hex of [
    parsed.theme.accent,
    parsed.theme.surface,
    parsed.theme.ink,
    parsed.theme.semanticColors.diffAdded,
    parsed.theme.semanticColors.diffRemoved,
    parsed.theme.semanticColors.skill
  ]) {
    assert.match(hex, /^#[0-9a-f]{6}$/);
  }
  assert.ok(contrastRatio(parsed.theme.ink, parsed.theme.surface) >= 4.5);
  assert.ok(contrastRatio(parsed.theme.accent, parsed.theme.surface) >= 4.5);
  assert.ok(contrastRatio(parsed.theme.semanticColors.skill, parsed.theme.surface) >= 4.5);

  assert.equal(pickCodexCodeThemeId(profile, "light", "auto"), "github");
  assert.equal(pickCodexCodeThemeId(profile, "dark", "dracula"), "dracula");
});

test("buildCodexCliTmTheme escapes XML and updateCodexConfigTuiTheme preserves unrelated TOML", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-codex-toml-"));
  try {
    const profile = makeStyleProfile();
    const xml = buildCodexCliTmTheme(profile);
    assert.ok(xml.includes("Aurora &amp; &lt;Peak&gt;"));
    assert.ok(xml.includes("<plist version=\"1.0\">"));
    assert.ok(xml.includes("<key>background</key>"));

    const cfgPath = path.join(tmp, "config.toml");
    const original = [
      'model = "gpt-test"',
      "",
      "[mcp_servers.sample]",
      'command = "node"',
      "",
      "[plugins.\"demo@local\"]",
      "enabled = true",
      ""
    ].join("\n");
    fs.writeFileSync(cfgPath, original, "utf8");

    const r1 = updateCodexConfigTuiTheme(cfgPath, "we-companion");
    assert.equal(r1.createdSection, true);
    let updated = fs.readFileSync(cfgPath, "utf8");
    assert.ok(updated.includes('[mcp_servers.sample]'));
    assert.ok(updated.includes('[plugins."demo@local"]'));
    assert.ok(updated.includes('[tui]\ntheme = "we-companion"'));

    const r2 = updateCodexConfigTuiTheme(cfgPath, "custom-theme");
    assert.equal(r2.createdSection, false);
    updated = fs.readFileSync(cfgPath, "utf8");
    assert.ok(updated.includes('theme = "custom-theme"'));
    assert.equal((updated.match(/\[tui\]/g) || []).length, 1);

    const written = writeCodexThemes(tmp, profile, { applyCliConfig: true });
    assert.equal(written.cliConfigUpdated, true);
    assert.ok(fs.existsSync(path.join(tmp, "themes", "we-companion-desktop.txt")));
    assert.ok(fs.existsSync(path.join(tmp, "themes", "we-companion-desktop.json")));
    assert.ok(fs.existsSync(path.join(tmp, "themes", "we-companion.tmTheme")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("MCP sync_codex_theme and control panel POST /api/codex/sync enforce origin check", async () => {
  const fx = makeFixture();
  const callTool = createToolHandler({
    installDir: fx.wpRoot,
    statePath: fx.statePath,
    codexOverlayPath: fx.codexOverlayPath,
    themeDir: fx.themeDir,
    codexHome: fx.codexHome,
    disableSampling: true
  });
  const { server, host } = createControlPanelServer({
    installDir: fx.wpRoot,
    statePath: fx.statePath,
    codexOverlayPath: fx.codexOverlayPath,
    themeDir: fx.themeDir,
    codexHome: fx.codexHome,
    disableSampling: true
  });
  await new Promise((resolve) => server.listen(0, host, resolve));
  const baseUrl = `http://${host}:${server.address().port}`;
  try {
    const dry = await callTool("sync_codex_theme", { dryRun: true, codeThemeId: "nord" });
    assert.equal(dry.status, "dry_run");
    assert.equal(dry.codeThemeId, "nord");
    assert.ok(dry.codexThemeString.startsWith("codex-theme-v1:"));
    assert.equal(fs.existsSync(path.join(fx.codexHome, "themes")), false);

    const evilRes = await fetch(baseUrl + "/api/codex/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({})
    });
    assert.equal(evilRes.status, 403);

    const okRes = await fetch(baseUrl + "/api/codex/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ codeThemeId: "catppuccin", contrast: 62, opaqueWindows: false })
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.status, "synced");
    assert.equal(data.codeThemeId, "catppuccin");
    assert.equal(data.contrast, 62);
    assert.ok(fs.existsSync(path.join(fx.codexHome, "themes", "we-companion.tmTheme")));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("installCodexPlugin scaffolds valid Codex local marketplace and plugin files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-codex-plugin-"));
  try {
    const res = installCodexPlugin({ codexHome: tmp, noRegister: true });
    assert.equal(res.registered, false);
    const mpPath = path.join(res.marketplaceDir, ".agents", "plugins", "marketplace.json");
    const pjPath = path.join(res.pluginRoot, ".codex-plugin", "plugin.json");
    const mcpPath = path.join(res.pluginRoot, ".mcp.json");
    const iconPath = path.join(res.pluginRoot, "assets", "wallpaper-bridge.svg");
    const skillPath = path.join(res.pluginRoot, "skills", "we-wallpaper-bridge", "SKILL.md");

    const mp = JSON.parse(fs.readFileSync(mpPath, "utf8"));
    const pj = JSON.parse(fs.readFileSync(pjPath, "utf8"));
    const mcp = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
    assert.equal(mp.plugins[0].name, "we-wallpaper-bridge");
    assert.equal(pj.name, "we-wallpaper-bridge");
    assert.ok(mcp.mcpServers.we_wallpaper_bridge.args[0].endsWith("mcp-server.mjs"));
    assert.ok(fs.existsSync(iconPath));
    assert.ok(fs.readFileSync(skillPath, "utf8").includes("sync_codex_theme"));
    assert.ok(fs.readFileSync(skillPath, "utf8").includes("open_wallpaper_panel"));
    const hostUser = os.userInfo().username;
    for (const p of [mpPath, pjPath, iconPath, skillPath]) {
      assert.equal(fs.readFileSync(p, "utf8").includes(hostUser), false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildCodexDesktopTheme supports explicit hex overrides and web panel supports import + apply + open_wallpaper_panel", async () => {
  const overridden = buildCodexDesktopTheme(makeStyleProfile(), {
    surface: "#121824",
    ink: "#f2f5ff",
    accent: "#38bdf8",
    skill: "#c084fc"
  });
  assert.equal(overridden.payload.theme.surface, "#121824");
  assert.equal(overridden.payload.theme.ink, "#f2f5ff");
  assert.equal(overridden.payload.theme.accent, "#38bdf8");
  assert.equal(overridden.payload.theme.semanticColors.skill, "#c084fc");

  const fx = makeFixture();
  const importedDir = path.join(fx.tmp, "imported");
  const { server, host } = createControlPanelServer({
    installDir: fx.wpRoot,
    importedDir,
    statePath: fx.statePath,
    codexOverlayPath: fx.codexOverlayPath,
    themeDir: fx.themeDir,
    codexHome: fx.codexHome,
    disableSampling: true,
    disableBrowserLaunch: true
  });
  await new Promise((resolve) => server.listen(0, host, resolve));
  const baseUrl = `http://${host}:${server.address().port}`;
  try {
    const html = await (await fetch(baseUrl + "/?client=codex")).text();
    const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(inlineMatch, "web panel must contain inline script");
    assert.doesNotThrow(() => new vm.Script(inlineMatch[1], { filename: "panel-inline.js" }), "inline script must parse cleanly");
    assert.equal(/<select\b/i.test(html), false, "web panel must use zero native <select> tags");
    assert.match(html, /\.topbar\s*\{[^}]*z-index:\s*100/s, ".topbar must stack above .preview-card");
    assert.match(html, /\.wp-pop\s*\{[^}]*z-index:\s*200/s, ".wp-pop must stack above .topbar siblings");
    assert.ok(html.includes("codexOverlayOpacityHint"), "Codex opacity hint element missing");
    assert.ok(html.includes("range-rec-band"), "Codex opacity recommended band missing");
    assert.ok(html.includes("12%–22%"), "Codex opacity 12%–22% recommendation text missing");
    assert.ok(html.includes("一键更新"), "One-click update button label missing");
    assert.equal(html.includes("codexThemeOut"), false, "codexThemeOut textarea should be removed");
    assert.equal(html.includes("codexCopyBtn"), false, "codexCopyBtn button should be removed");
    assert.ok(html.includes('id="codexOvlImg"'), "Codex overlay preview image must sit above mock window");
    assert.ok(html.includes('id="appOvlImg"'), "Per-app overlay preview image must sit above mock window");
    assert.match(html, /\.ovl-img\s*\{[^}]*z-index:\s*6/s, ".ovl-img must render above mock window UI");
    assert.match(html, /\.codex-fx\s*\{[^}]*z-index:\s*7/s, ".codex-fx must render above overlay image");

    const vividWarm = inferColorMotionPreset({ accents: ["#ff4d6d", "#ff6b35"], avgLuminance: 0.35 });
    assert.equal(vividWarm.chatEffectStyle, "streams");
    const diverseAurora = inferColorMotionPreset({ accents: ["#38bdf8", "#a855f7", "#f472b6"], avgLuminance: 0.25 });
    assert.equal(diverseAurora.chatEffectStyle, "aurora_motes");
    const calmMono = inferColorMotionPreset({ accents: ["#6b7280", "#9ca3af"], avgLuminance: 0.4 });
    assert.equal(calmMono.chatEffectStyle, "minimal");

    const badRes = await fetch(baseUrl + "/api/wallpapers/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        filename: "evil.svg",
        dataBase64: Buffer.from("<svg><script>alert(1)</script></svg>").toString("base64")
      })
    });
    assert.equal(badRes.status, 400);

    const evilRes = await fetch(baseUrl + "/api/wallpapers/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ filename: "x.png", dataBase64: "AAAA" })
    });
    assert.equal(evilRes.status, 403);

    const rgba = Buffer.alloc(16 * 16 * 4, 0xff);
    const pngBuf = encodeRgbaToPng(rgba, 16, 16);
    const impRes = await fetch(baseUrl + "/api/wallpapers/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ filename: "my-wall.png", title: "My Imported Art", dataBase64: pngBuf.toString("base64") })
    });
    assert.equal(impRes.status, 200);
    const impData = await impRes.json();
    assert.equal(impData.imported, true);
    assert.equal(impData.wallpaper.source, "imported");
    assert.ok(impData.recommendedMotion && impData.recommendedMotion.chatEffectStyle);
    assert.ok(Array.isArray(impData.styleSummary?.palette));

    const ovlRes = await fetch(baseUrl + "/api/codex/overlay", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ toggle: true })
    });
    assert.equal(ovlRes.status, 200);
    const ovlData = await ovlRes.json();
    assert.equal(typeof ovlData.overlay.enabled, "boolean");

    const stateData = await (await fetch(baseUrl + "/api/state")).json();
    assert.ok(stateData.wallpapers.some((w) => w.id === impData.wallpaper.id));

    const prevRes = await fetch(baseUrl + "/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        target: impData.wallpaper.id,
        codex: { accent: "#38bdf8", opaqueWindows: false }
      })
    });
    assert.equal(prevRes.status, 200);
    const prevData = await prevRes.json();
    assert.ok(prevData.codex.codexThemeString.startsWith("codex-theme-v1:"));
    assert.ok(prevData.wallpaperThumbDataUri.startsWith("data:image/png;base64,"));

    const applyRes = await fetch(baseUrl + "/api/codex/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ target: impData.wallpaper.id, accent: "#38bdf8", copyToClipboard: false })
    });
    assert.equal(applyRes.status, 200);
    const applyData = await applyRes.json();
    assert.equal(applyData.status, "synced");
    assert.ok(fs.existsSync(path.join(fx.codexHome, "themes", "we-companion.tmTheme")));

    const launcherTool = createToolHandler({
      installDir: fx.wpRoot,
      importedDir,
      statePath: fx.statePath,
      codexOverlayPath: fx.codexOverlayPath,
      themeDir: fx.themeDir,
      codexHome: fx.codexHome,
      disableSampling: true,
      disableBrowserLaunch: true
    });
    const launched = await launcherTool("open_wallpaper_panel", { openBrowser: true, client: "codex" });
    assert.match(launched.panelUrl, /^http:\/\/127\.0\.0\.1:\d+\/\?client=codex$/);
    assert.equal(launched.browserOpened, false);
    const launchedHtml = await (await fetch(launched.panelUrl)).text();
    assert.ok(launchedHtml.includes("codexApplyBtn"));

    const appImp = await launcherTool("app_import_wallpaper", {
      filename: "in-app.png",
      title: "In App Import",
      dataBase64: pngBuf.toString("base64")
    });
    assert.equal(appImp.imported, true);
    assert.ok(appImp.recommendedMotion?.chatEffectStyle);
    assert.ok(fs.existsSync(path.join(importedDir, appImp.wallpaper.id, "project.json")));

    const appHtml = fs.readFileSync(path.resolve("dist", "panel-app.html"), "utf8");
    assert.match(appHtml, /\.topbar\s*\{[^}]*z-index:\s*100/s);
    assert.ok(appHtml.includes("app_import_wallpaper"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});
