import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  getBridgeState,
  updateVisualSettings
} from "../src/bridge-state.mjs";
import {
  SVG_MAX_BYTES,
  generateCompanionAssets,
  generateProceduralCompanionSvg,
  validateAndSanitizeSvg
} from "../src/companion-generator.mjs";
import {
  buildThemeSeeds,
  contrastRatio,
  extractStyleProfile
} from "../src/style-extractor.mjs";
import {
  THEME_JSON_MAX_BYTES,
  writeCompanionThemePlugin
} from "../src/theme-writer.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-r2-"));
  const installDir = path.join(tmp, "steamapps", "common", "wallpaper_engine");
  const wpDir = path.join(tmp, "steamapps", "workshop", "content", "431960", "2002");
  const themeDir = path.join(tmp, "theme-plugin");
  const statePath = path.join(tmp, "state.json");
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "wallpaper64.exe"), "stub", "utf8");
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Cyber Starfield Night",
      type: "scene",
      file: "scene.json",
      tags: ["Cyber", "Night"],
      general: {
        supportsaudioprocessing: true,
        properties: { schemecolor: { value: "0.08627 0.22745 0.39216" } }
      }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({
      general: { bloom: true, orthogonalprojection: { width: 1920, height: 1080 } },
      objects: [{ name: "stars", effects: [{ file: "effects/pulse/effect.json" }] }]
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
  return { tmp, installDir, wpDir, themeDir, statePath };
}

test("buildThemeSeeds enforces WCAG AA contrast ratios and translucent frosted extra seeds", () => {
  for (const mode of ["dark", "light"]) {
    const seeds = buildThemeSeeds(["#163a64", "#2b5c9e", "#0c182c"], mode, {
      cardOpacity: 0.58,
      sidebarOpacity: 0.78
    });
    assert.match(seeds.background, /^#[0-9a-f]{6}$/);
    assert.match(seeds.foreground, /^#[0-9a-f]{6}$/);
    assert.match(seeds.primary, /^#[0-9a-f]{6}$/);
    assert.match(seeds.card, /^#[0-9a-f]{8}$/);
    assert.match(seeds.sidebar, /^#[0-9a-f]{8}$/);
    assert.match(seeds.cardStrong, /^#[0-9a-f]{8}$/);
    assert.match(seeds.sidebarStrong, /^#[0-9a-f]{8}$/);
    assert.ok(seeds.card.endsWith("94"), `expected ~0.58 alpha (0x94), got ${seeds.card}`);
    assert.ok(contrastRatio(seeds.foreground, seeds.background) >= 4.5, `${mode} fg/bg`);
    assert.ok(contrastRatio(seeds.foreground, seeds.card) >= 4.5, `${mode} fg/card`);
    assert.ok(contrastRatio(seeds.primaryForeground, seeds.primary) >= 4.5, `${mode} primary`);
    assert.ok(contrastRatio(seeds.codeForeground, seeds.card) >= 4.5, `${mode} code`);
    assert.ok(contrastRatio(seeds.link, seeds.card) >= 4.5, `${mode} link`);
    assert.ok(contrastRatio(seeds.success, seeds.card) >= 4.5, `${mode} success`);
    assert.ok(contrastRatio(seeds.warning, seeds.card) >= 4.5, `${mode} warning`);
    assert.ok(contrastRatio(seeds.error, seeds.card) >= 4.5, `${mode} error`);
  }
  const transparent = buildThemeSeeds(["#163a64"], "dark", { cardOpacity: 0 });
  assert.ok(transparent.card.endsWith("00"), `expected fully transparent card, got ${transparent.card}`);
  assert.ok(transparent.cardStrong.endsWith("00"), `expected fully transparent cardStrong, got ${transparent.cardStrong}`);
  assert.ok(transparent.cardBorder.endsWith("00"), `expected fully transparent cardBorder, got ${transparent.cardBorder}`);

  const glass = buildThemeSeeds(["#163a64"], "dark", { cardOpacity: 0.08, sidebarOpacity: 0.22 });
  const cardStrongAlpha = parseInt(glass.cardStrong.slice(-2), 16);
  const sidebarStrongAlpha = parseInt(glass.sidebarStrong.slice(-2), 16);
  const cardBorderAlpha = parseInt(glass.cardBorder.slice(-2), 16);
  assert.ok(cardStrongAlpha <= 0x30, `expected glass-first cardStrong <= 0x30, got ${glass.cardStrong}`);
  assert.ok(sidebarStrongAlpha <= 0x55, `expected glass-first sidebarStrong <= 0x55, got ${glass.sidebarStrong}`);
  assert.ok(cardBorderAlpha >= 0x2e, `expected luminous glass cardBorder rim, got ${glass.cardBorder}`);
  assert.ok(contrastRatio(glass.foreground, glass.card) >= 4.5);
});

test("extractStyleProfile infers dark nocturnal mood, audio rhythm, and prompt", () => {
  const profile = extractStyleProfile(
    {
      id: "2002",
      title: "赛博星夜-音频",
      type: "scene",
      tags: ["Night", "Girls"],
      schemeColorHex: "#163a64",
      motionProfile: {
        kind: "scene",
        supportsAudioProcessing: true,
        effectCount: 3,
        shaderCount: 6,
        bloom: true
      }
    },
    { disableSampling: true }
  );
  assert.equal(profile.mode, "dark");
  assert.equal(profile.atmosphere, "nocturnal_cyber");
  assert.equal(profile.rhythm.pace, "rhythmic");
  assert.ok(profile.rhythm.cues.includes("audio_pulse"));
  assert.ok(profile.geminiPrompt.includes("xmlns=\"http://www.w3.org/2000/svg\""));
});

test("validateAndSanitizeSvg blocks XSS, DTD, external URLs, and >512 KiB payloads", () => {
  const good = validateAndSanitizeSvg(
    '```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>@keyframes p{from{opacity:.5}to{opacity:1}}</style><rect width="100" height="100" fill="#000"/></svg>\n```'
  );
  assert.equal(good.valid, true);
  assert.ok(good.svg.includes("prefers-reduced-motion"));

  const badCases = [
    ['<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"></svg>', "DTD"],
    ['<!ENTITY x "y"><svg xmlns="http://www.w3.org/2000/svg"></svg>', "entities"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "<script>"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect onload="x()"/></svg>', "event"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>', "foreignObject"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/a.png"/></svg>', "External"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(http://evil.example/x)"/></svg>', "External"],
    [
      `<svg xmlns="http://www.w3.org/2000/svg"><desc>${"a".repeat(SVG_MAX_BYTES)}</desc></svg>`,
      "exceeds"
    ]
  ];
  for (const [payload, label] of badCases) {
    const res = validateAndSanitizeSvg(payload);
    assert.equal(res.valid, false, `expected rejection for ${label}`);
  }
});

test("generateCompanionAssets validates customSvg and falls back cleanly when Gemini fails", async () => {
  const profile = extractStyleProfile(
    { id: "9", title: "Test", type: "scene", schemeColorHex: "#205080", motionProfile: {} },
    { disableSampling: true }
  );

  const customOk = await generateCompanionAssets(profile, {
    customSvg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="30" fill="#205080"/></svg>'
  });
  assert.equal(customOk.provider, "custom_gemini_svg");

  const customBad = await generateCompanionAssets(profile, {
    provider: "gemini",
    apiKey: "fake-key-for-test",
    customSvg: '<svg xmlns="http://www.w3.org/2000/svg"><script>boom()</script></svg>',
    fetchImpl: async () => ({ ok: false, status: 500 })
  });
  assert.equal(customBad.provider, "procedural_svg");
  assert.ok(customBad.warnings.length >= 2);
  assert.ok(!customBad.warnings.join(" ").includes("fake-key-for-test"));
});

test("writeCompanionThemePlugin writes valid Antigravity bundle and rejects reserved labels", () => {
  const fx = makeFixture();
  try {
    const profile = extractStyleProfile(
      { id: "2002", title: "Night", type: "scene", schemeColorHex: "#163a64", motionProfile: {} },
      { disableSampling: true }
    );
    const home = generateProceduralCompanionSvg(profile, "home");
    const chat = generateProceduralCompanionSvg(profile, "chat");

    assert.throws(
      () =>
        writeCompanionThemePlugin(
          fx.themeDir,
          profile,
          { homeSvg: home.svg, chatSvg: chat.svg },
          { label: "Tokyo Night" }
        ),
      /reserved/
    );

    const written = writeCompanionThemePlugin(fx.themeDir, profile, {
      homeSvg: home.svg,
      chatSvg: chat.svg,
      chatColumnSvg: generateProceduralCompanionSvg(profile, "chatColumn").svg
    });
    assert.ok(written.themeBytes <= THEME_JSON_MAX_BYTES);
    const themeJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-companion.json"), "utf8")
    );
    assert.equal(themeJson.label, "WE Companion");
    assert.equal(themeJson.wallpapers.home.src, "assets/companion-home.svg");
    assert.equal(themeJson.wallpapers.home.opacity, 0.96);
    assert.equal(themeJson.wallpapers.chat.src, "assets/companion-chat.svg");
    assert.equal(themeJson.wallpapers.chat.opacity, 0.8);
    assert.equal(themeJson.wallpapers.chatColumn.src, "assets/companion-chat-column.svg");
    assert.equal(themeJson.wallpapers.chatColumn.opacity, 0.65);
    assert.ok(fs.existsSync(path.join(fx.themeDir, "plugin.json")));
    assert.ok(fs.existsSync(path.join(fx.themeDir, "assets", "companion-home.svg")));
    assert.ok(fs.existsSync(path.join(fx.themeDir, "assets", "companion-chat.svg")));
    assert.ok(fs.existsSync(path.join(fx.themeDir, "assets", "companion-chat-column.svg")));

    const noChat = writeCompanionThemePlugin(
      fx.themeDir,
      profile,
      { homeSvg: home.svg, chatSvg: chat.svg },
      { chatBackgroundEnabled: false }
    );
    assert.deepEqual(noChat.surfaces, ["home"]);
    const noChatJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-companion.json"), "utf8")
    );
    assert.equal(noChatJson.wallpapers.chat, undefined);
    assert.equal(noChatJson.wallpapers.chatColumn, undefined);

    const aligned = writeCompanionThemePlugin(
      fx.themeDir,
      profile,
      { homeSvg: home.svg, chatSvg: chat.svg },
      { visual: { chatLayout: "aligned", chatOpacity: 0.85 } }
    );
    assert.deepEqual(aligned.surfaces, ["home", "chatColumn"]);
    const alignedJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-companion.json"), "utf8")
    );
    assert.equal(alignedJson.wallpapers.chat, undefined);
    assert.equal(alignedJson.wallpapers.chatColumn.src, "assets/companion-chat-column.svg");
    assert.equal(alignedJson.wallpapers.chatColumn.opacity, 0.85);
    const alignedSvg = fs.readFileSync(
      path.join(fx.themeDir, "assets", "companion-chat-column.svg"),
      "utf8"
    );
    assert.ok(alignedSvg.includes('preserveAspectRatio="xMidYMid slice"'));
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("MCP stdio sync_companion_background generates theme plugin end-to-end", async () => {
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
    await send(1, "initialize", { protocolVersion: "2025-03-26" });
    const dry = await send(2, "tools/call", {
      name: "sync_companion_background",
      arguments: { dryRun: true }
    });
    const dryPayload = JSON.parse(dry.result.content[0].text);
    assert.equal(dryPayload.status, "dry_run");
    assert.ok(dryPayload.styleProfile.geminiPrompt);
    assert.equal(fs.existsSync(path.join(fx.themeDir, "plugin.json")), false);

    const synced = await send(3, "tools/call", {
      name: "sync_companion_background",
      arguments: { provider: "procedural" }
    });
    const syncedPayload = JSON.parse(synced.result.content[0].text);
    assert.equal(syncedPayload.status, "synced");
    assert.equal(syncedPayload.provider, "procedural_svg");
    assert.ok(fs.existsSync(path.join(fx.themeDir, "themes", "we-companion.json")));
    assert.ok(syncedPayload.assetSizes.homeBytes < SVG_MAX_BYTES);
    assert.ok(syncedPayload.assetSizes.chatBytes < SVG_MAX_BYTES);
    assert.ok(syncedPayload.assetSizes.chatColumnBytes < SVG_MAX_BYTES);
    assert.deepEqual(syncedPayload.surfaces, ["home", "chat", "chatColumn"]);

    const turnedOff = await send(4, "tools/call", {
      name: "set_background_settings",
      arguments: { motionEnabled: false }
    });
    const offPayload = JSON.parse(turnedOff.result.content[0].text);
    assert.equal(offPayload.visual.motionEnabled, false);
    const staticHome = fs.readFileSync(path.join(fx.themeDir, "assets", "companion-home.svg"), "utf8");
    assert.equal(/@keyframes/.test(staticHome), false);

    const vivid = await send(5, "tools/call", {
      name: "set_background_settings",
      arguments: { motionEnabled: true, motionIntensity: "vivid" }
    });
    const vividPayload = JSON.parse(vivid.result.content[0].text);
    assert.equal(vividPayload.visual.motionEnabled, true);
    assert.equal(vividPayload.visual.motionIntensity, 0.9);
    const animHome = fs.readFileSync(path.join(fx.themeDir, "assets", "companion-home.svg"), "utf8");
    assert.ok(/@keyframes/.test(animHome));
    assert.ok(animHome.includes("stroke-dashoffset"));
  } finally {
    proc.stdin.end();
    rl.close();
    proc.kill();
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("updateVisualSettings resolves presets, clamps values, and persists", () => {
  const fx = makeFixture();
  try {
    const initial = getBridgeState(fx.statePath).visual;
    assert.equal(initial.motionEnabled, true);
    assert.equal(initial.motionIntensity, 0.75);
    assert.equal(initial.chatBackgroundEnabled, true);

    const preset = updateVisualSettings({ motionIntensity: "vivid", homeOpacity: 2, chatOpacity: 0.01 }, fx.statePath);
    assert.equal(preset.visual.motionIntensity, 0.9);
    assert.equal(preset.visual.homeOpacity, 1);
    assert.equal(preset.visual.chatOpacity, 0.05);

    const off = updateVisualSettings({ motionIntensity: "off" }, fx.statePath);
    assert.equal(off.visual.motionEnabled, false);
    assert.equal(off.visual.motionIntensity, 0);
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("procedural SVG removes volume bars, uses balanced 4:3 chat canvas, supports chat styles, and locks chatColumn aspect", () => {
  const profile = extractStyleProfile(
    {
      id: "3014669712",
      title: "赛博星夜",
      type: "scene",
      schemeColorHex: "#163a64",
      motionProfile: { kind: "scene", supportsAudioProcessing: true }
    },
    { disableSampling: true }
  );

  const staticHome = generateProceduralCompanionSvg(profile, "home", { motionEnabled: false });
  assert.equal(/@keyframes/.test(staticHome.svg), false);
  assert.equal(/animation:/.test(staticHome.svg), false);
  assert.equal(/pulse-bar|clone-bar|barGrad/.test(staticHome.svg), false);

  const animatedHome = generateProceduralCompanionSvg(profile, "home", {
    motionEnabled: true,
    motionIntensity: 0.9
  });
  assert.ok(animatedHome.svg.includes("transform-box: fill-box"));
  assert.ok(animatedHome.svg.includes("stroke-dashoffset"));
  assert.ok(animatedHome.svg.includes("prefers-reduced-motion"));
  assert.equal(/pulse-bar|clone-bar|barGrad/.test(animatedHome.svg), false);

  const chatAurora = generateProceduralCompanionSvg(profile, "chat", {
    motionEnabled: true,
    chatMotionEnabled: true,
    chatMotionIntensity: 0.9,
    chatEffectStyle: "aurora_motes"
  });
  assert.ok(chatAurora.svg.includes('viewBox="0 0 1440 1080"'));
  assert.equal(/pulse-bar|clone-bar|barGrad/.test(chatAurora.svg), false);

  const chatStatic = generateProceduralCompanionSvg(profile, "chat", {
    motionEnabled: true,
    chatMotionEnabled: false
  });
  assert.equal(/@keyframes/.test(chatStatic.svg), false);

  const chatStreams = generateProceduralCompanionSvg(profile, "chat", {
    motionEnabled: true,
    chatMotionEnabled: true,
    chatEffectStyle: "streams"
  });
  assert.ok(chatStreams.svg.includes("streak"));

  const col = generateProceduralCompanionSvg(profile, "chatColumn", {
    motionEnabled: true,
    chatMotionEnabled: true,
    chatMotionIntensity: 0.85
  });
  assert.ok(col.svg.includes('preserveAspectRatio="none"'));
  assert.ok(col.svg.includes('preserveAspectRatio="xMinYMid slice"'));
  assert.ok(col.svg.includes('preserveAspectRatio="xMaxYMid slice"'));
  assert.equal(/<line\b|edge-left|edge-right|rail-down|rail-up/.test(col.svg), false);
  assert.ok(col.svg.includes('offset="0%"') && col.svg.includes('stop-opacity="0"'));
  assert.ok(col.svg.includes('offset="100%"') && col.svg.includes("softVeil"));
  assert.ok(col.byteLength < SVG_MAX_BYTES);
});
