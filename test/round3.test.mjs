import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  SVG_MAX_BYTES,
  computeImagePlacement,
  isAnimatedWebp,
  prepareCloneAssets
} from "../src/clone-renderer.mjs";
import { extractStyleProfile, selectDiverseAccents } from "../src/style-extractor.mjs";
import { writeCloneThemePlugin } from "../src/theme-writer.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTinyJpegBuffer() {
  // Minimal valid-ish buffer for stubbed encoder tests (non-empty binary payload)
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-r3-"));
  const installDir = path.join(tmp, "steamapps", "common", "wallpaper_engine");
  const wpDir = path.join(tmp, "steamapps", "workshop", "content", "431960", "3003");
  const themeDir = path.join(tmp, "theme-plugin");
  const statePath = path.join(tmp, "state.json");
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "wallpaper64.exe"), "stub", "utf8");
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Cyber Violet Night",
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      tags: ["Night", "Cyber"],
      general: {
        supportsaudioprocessing: true,
        properties: { schemecolor: { value: "0.086 0.227 0.392" } }
      }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({
      general: { bloom: true, orthogonalprojection: { width: 1920, height: 1080 } },
      objects: [{ name: "hero", effects: [{ file: "effects/iris/effect.json" }], script: "update()" }]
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

test("selectDiverseAccents preserves both vivid blue and soft lavender hues", () => {
  const candidates = [
    { hex: "#243c84", count: 41 },
    { hex: "#0c3c9c", count: 35 },
    { hex: "#2454b4", count: 30 },
    { hex: "#6c6cb4", count: 27 },
    { hex: "#7c64b8", count: 20 },
    { hex: "#5484cc", count: 18 }
  ];
  const picked = selectDiverseAccents(candidates, 4);
  assert.equal(picked.length, 4);
  assert.ok(picked.some((h) => ["#243c84", "#0c3c9c", "#2454b4", "#5484cc"].includes(h)), `missing blue in ${picked}`);
  assert.ok(picked.some((h) => ["#6c6cb4", "#7c64b8"].includes(h)), `missing lavender/violet in ${picked}`);
});

test("isAnimatedWebp distinguishes animated WebP from static WebP", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-webp-"));
  try {
    const animBuf = Buffer.alloc(40, 0);
    animBuf.write("RIFF", 0, "ascii");
    animBuf.write("WEBP", 8, "ascii");
    animBuf.write("VP8X", 12, "ascii");
    animBuf[20] = 0x02; // animation flag
    const animPath = path.join(tmp, "anim.webp");
    fs.writeFileSync(animPath, animBuf);

    const staticBuf = Buffer.alloc(40, 0);
    staticBuf.write("RIFF", 0, "ascii");
    staticBuf.write("WEBP", 8, "ascii");
    staticBuf.write("VP8 ", 12, "ascii");
    const staticPath = path.join(tmp, "static.webp");
    fs.writeFileSync(staticPath, staticBuf);

    assert.equal(isAnimatedWebp(animPath), true);
    assert.equal(isAnimatedWebp(staticPath), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("prepareCloneAssets Tier 1 direct_native loads safe SVG and animated WebP directly", () => {
  const fx = makeFixture();
  try {
    const svgPath = path.join(fx.wpDir, "clean.svg");
    fs.writeFileSync(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#5ea1ff"/></svg>',
      "utf8"
    );
    const wpSvg = {
      id: "svg1",
      title: "Clean SVG",
      type: "web",
      dir: fx.wpDir,
      file: "clean.svg",
      previewPath: null,
      motionProfile: { hasScripts: false, shaderCount: 0, effectCount: 0, particleCount: 0 }
    };
    const profile = extractStyleProfile(wpSvg, { disableSampling: true });
    const resSvg = prepareCloneAssets(wpSvg, profile, { visual: { motionEnabled: true, motionIntensity: 0.7 } });
    assert.equal(resSvg.tier, "direct_native");
    assert.equal(resSvg.homeAsset.kind, "svg");
    assert.equal(resSvg.fallbackNotice, null);

    const webpPath = path.join(fx.wpDir, "loop.webp");
    const buf = Buffer.alloc(40, 0);
    buf.write("RIFF", 0, "ascii");
    buf.write("WEBP", 8, "ascii");
    buf.write("VP8X", 12, "ascii");
    buf[20] = 0x02;
    fs.writeFileSync(webpPath, buf);
    const wpWebp = { ...wpSvg, file: "loop.webp" };
    const resWebp = prepareCloneAssets(wpWebp, profile, { visual: { motionEnabled: true, motionIntensity: 0.7 } });
    assert.equal(resWebp.tier, "direct_native");
    assert.equal(resWebp.homeAsset.kind, "animated_webp");
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("computeImagePlacement preserves original aspect ratio and honors zoom/focus controls", () => {
  const containHome = computeImagePlacement({
    canvasWidth: 1600,
    canvasHeight: 900,
    imageWidth: 1024,
    imageHeight: 1024,
    fitMode: "contain",
    scaleEnabled: false,
    zoom: 1.8, // ignored because scaleEnabled=false
    focusX: 50,
    focusY: 50
  });
  assert.equal(containHome.width, 900);
  assert.equal(containHome.height, 900);
  assert.equal(containHome.x, 350);
  assert.equal(containHome.y, 0);
  assert.equal(containHome.effectiveZoom, 1);

  const containChat = computeImagePlacement({
    canvasWidth: 1440,
    canvasHeight: 1080,
    imageWidth: 1024,
    imageHeight: 1024,
    fitMode: "contain",
    scaleEnabled: false
  });
  assert.equal(containChat.width, 1080);
  assert.equal(containChat.height, 1080);
  assert.equal(containChat.x, 180);
  assert.equal(containChat.y, 0);

  const zoomedCover = computeImagePlacement({
    canvasWidth: 1600,
    canvasHeight: 900,
    imageWidth: 1024,
    imageHeight: 1024,
    fitMode: "cover",
    scaleEnabled: true,
    zoom: 1.25,
    focusX: 50,
    focusY: 20
  });
  assert.equal(zoomedCover.width, 2000);
  assert.equal(zoomedCover.height, 2000);
  assert.equal(zoomedCover.x, -200);
  assert.equal(zoomedCover.y, -220);
});

test("prepareCloneAssets Tier 2 ai_approximate embeds JPEG for home+chat without volume bars or forced zoom", () => {
  const fx = makeFixture();
  try {
    const wp = {
      id: "3003",
      title: "Shader Scene",
      type: "scene",
      dir: fx.wpDir,
      file: "scene.json",
      previewPath: path.join(fx.wpDir, "preview.jpg"),
      motionProfile: { hasScripts: true, shaderCount: 6, effectCount: 3, supportsAudioProcessing: true },
      performance: { warnings: ["高分辨率场景"] }
    };
    const profile = extractStyleProfile(wp, { disableSampling: true });
    const stubEncoder = () => ({ buffer: makeTinyJpegBuffer(), srcWidth: 1024, srcHeight: 1024 });

    const tier2 = prepareCloneAssets(wp, profile, {
      visual: {
        motionEnabled: true,
        motionIntensity: 0.8,
        chatBackgroundEnabled: true,
        chatMotionEnabled: true,
        chatMotionIntensity: 0.9,
        fitMode: "contain",
        scaleEnabled: false
      },
      encoder: stubEncoder
    });
    assert.equal(tier2.tier, "ai_approximate");
    assert.equal(tier2.homeAsset.kind, "svg");
    assert.equal(tier2.chatAsset.kind, "svg");
    assert.ok(tier2.homeAsset.svg.includes("data:image/jpeg;base64,"));
    assert.equal((tier2.homeAsset.svg.match(/data:image\/jpeg;base64,/g) || []).length, 1);
    assert.ok(tier2.homeAsset.svg.includes('<symbol id="srcSym"'));
    assert.ok(tier2.homeAsset.svg.includes('<filter id="ambientBlur"'));
    assert.ok(tier2.homeAsset.svg.includes("<feGaussianBlur"));
    assert.ok(tier2.homeAsset.svg.includes('<mask id="softImgMask"'));
    assert.ok(tier2.homeAsset.svg.includes('x="350" y="0" width="900" height="900"'));
    assert.equal(/camDrift/.test(tier2.homeAsset.svg), false);
    assert.equal(/clone-bar|pulse-bar|barGrad/.test(tier2.homeAsset.svg), false);
    assert.ok(tier2.chatAsset.svg.includes('viewBox="0 0 1440 1080"'));
    assert.equal((tier2.chatAsset.svg.match(/data:image\/jpeg;base64,/g) || []).length, 1);
    assert.ok(tier2.chatAsset.svg.includes('<mask id="softImgMask"'));
    assert.ok(tier2.chatAsset.svg.includes('x="180" y="0" width="1080" height="1080"'));
    assert.equal(/clone-bar|pulse-bar|barGrad/.test(tier2.chatAsset.svg), false);
    assert.ok(Buffer.byteLength(tier2.homeAsset.svg, "utf8") < SVG_MAX_BYTES);
    assert.ok(Buffer.byteLength(tier2.chatAsset.svg, "utf8") < SVG_MAX_BYTES);
    assert.ok(tier2.chatColumnSvg);
    assert.ok(tier2.fallbackNotice);
    assert.ok(tier2.notices.length >= 2);

    const written = writeCloneThemePlugin(fx.themeDir, profile, tier2);
    assert.ok(written.surfaces.includes("home"));
    assert.ok(written.surfaces.includes("chat"));
    assert.ok(written.surfaces.includes("chatColumn"));

    const aligned = writeCloneThemePlugin(fx.themeDir, profile, tier2, {
      visual: { chatLayout: "aligned", chatOpacity: 0.82 }
    });
    assert.deepEqual(aligned.surfaces, ["home", "chatColumn"]);
    const alignedJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-clone.json"), "utf8")
    );
    assert.equal(alignedJson.label, "WE 1:1 Clone");
    assert.equal(alignedJson.wallpapers.chat, undefined);
    assert.equal(alignedJson.wallpapers.chatColumn.src, "assets/clone-chat-column.svg");
    assert.equal(alignedJson.wallpapers.chatColumn.opacity, 0.82);

    const tier3 = prepareCloneAssets(wp, profile, {
      visual: { motionEnabled: true, motionIntensity: 0.8, chatBackgroundEnabled: true },
      encoder: () => {
        throw new Error("encode unavailable");
      }
    });
    assert.equal(tier3.tier, "static_fallback");
    assert.equal(tier3.homeAsset.kind, "raster");
    assert.equal(tier3.chatColumnSvg, null);
    assert.ok(tier3.fallbackNotice.includes("舍弃动效"));

    const ultra = prepareCloneAssets(wp, profile, {
      visual: { motionEnabled: true, qualityMode: "ultra_hd", chatBackgroundEnabled: true },
      encoder: stubEncoder
    });
    assert.equal(ultra.tier, "ultra_hd_raster");
    assert.equal(ultra.homeAsset.kind, "raster");
    assert.ok(ultra.homeAsset.byteLength <= 4194304);
    assert.ok(ultra.chatColumnSvg);
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("gif preview guard converts or fails safely without writing .gif", () => {
  const fx = makeFixture();
  try {
    const gifPath = path.join(fx.wpDir, "preview.gif");
    fs.writeFileSync(gifPath, Buffer.from("GIF89a", "ascii"));
    const wp = {
      id: "gif1",
      title: "Gif Wallpaper",
      type: "scene",
      dir: fx.wpDir,
      file: "scene.json",
      previewPath: gifPath,
      motionProfile: { hasScripts: true }
    };
    const profile = extractStyleProfile(wp, { disableSampling: true });

    const converted = prepareCloneAssets(wp, profile, {
      visual: { motionEnabled: false },
      encoder: () => makeTinyJpegBuffer()
    });
    assert.equal(converted.tier, "static_fallback");
    assert.equal(converted.homeAsset.ext, ".jpg");

    const failed = prepareCloneAssets(wp, profile, {
      visual: { motionEnabled: false },
      encoder: () => {
        throw new Error("no encoder");
      }
    });
    assert.equal(failed.tier, "failed_safe");
    assert.throws(
      () =>
        writeCloneThemePlugin(fx.themeDir, profile, {
          tier: "static_fallback",
          homeAsset: { kind: "raster", sourcePath: gifPath, ext: ".gif" }
        }),
      /\.gif is forbidden/
    );
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("MCP stdio exact_clone sync and motion-off degradation end-to-end", async () => {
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
    const modeRes = await send(2, "tools/call", {
      name: "set_clone_mode",
      arguments: { enabled: true, applyNow: true }
    });
    const modePayload = JSON.parse(modeRes.result.content[0].text);
    assert.equal(modePayload.mode, "exact_clone");
    assert.equal(modePayload.applied.status, "synced");
    assert.ok(["ai_approximate", "static_fallback"].includes(modePayload.applied.cloneTier));

    const offRes = await send(3, "tools/call", {
      name: "set_background_settings",
      arguments: { motionEnabled: false }
    });
    const offPayload = JSON.parse(offRes.result.content[0].text);
    assert.equal(offPayload.applied.cloneTier, "static_fallback");
    assert.ok(offPayload.applied.fallbackNotice.includes("关闭动效"));
    const themeJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-clone.json"), "utf8")
    );
    assert.equal(themeJson.wallpapers.home.src, "assets/clone-home.jpg");
    assert.equal(themeJson.wallpapers.chatColumn, undefined);
  } finally {
    proc.stdin.end();
    rl.close();
    proc.kill();
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});
