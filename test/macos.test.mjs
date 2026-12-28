import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createMacJpegEncoder,
  parseSipsDimensions,
  reencodeImageToJpeg
} from "../src/clone-renderer.mjs";
import { createToolHandler } from "../src/mcp-server.mjs";
import {
  analyzeRgbPixels,
  parseBmpToRgbPixels,
  samplePreviewColors
} from "../src/style-extractor.mjs";
import { switchLocalWallpaper } from "../src/we-catalog.mjs";
import { findSteamPath, locateWallpaperEngine, detectMacLiveEngines } from "../src/we-locator.mjs";
import { listRunningOverlayApps, parseMacRunningAppsOutput } from "../src/codex-overlay.mjs";
import { buildMacSetupPlan, parseSetupMacArgs } from "../scripts/setup-macos.mjs";
import { encodeRgbaToPng } from "../src/tex-extractor.mjs";

function makeTinyJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function buildBmp({ width = 4, height = 2, bpp = 24, compression = 0, topDown = false, pixels }) {
  const bytesPerPx = bpp / 8;
  const stride = (width * bytesPerPx + 3) & ~3;
  const dibSize = bpp === 32 && compression === 3 ? 56 : 40;
  const pixelOffset = 14 + dibSize;
  const fileSize = pixelOffset + stride * height;
  const buf = Buffer.alloc(fileSize, 0);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(pixelOffset, 10);
  buf.writeUInt32LE(dibSize, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(topDown ? -height : height, 22);
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(bpp, 28);
  buf.writeUInt32LE(compression, 30);
  if (bpp === 32 && compression === 3) {
    buf.writeUInt32LE(0x00ff0000, 54); // R
    buf.writeUInt32LE(0x0000ff00, 58); // G
    buf.writeUInt32LE(0x000000ff, 62); // B
  }
  for (let y = 0; y < height; y++) {
    const dstRow = topDown ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixels[y * width + x];
      const off = pixelOffset + dstRow * stride + x * bytesPerPx;
      if (bpp === 24) {
        buf[off] = b;
        buf[off + 1] = g;
        buf[off + 2] = r;
      } else {
        buf.writeUInt32LE(((r << 16) | (g << 8) | b) >>> 0, off);
      }
    }
  }
  return buf;
}

test("parseBmpToRgbPixels and samplePreviewColors (darwin) sample 24-bit BI_RGB and 32-bit BI_BITFIELDS BMPs", () => {
  const blue = [45, 110, 235];
  const lavender = [155, 120, 225];
  const pixels = [
    blue, blue, lavender, lavender,
    blue, blue, lavender, lavender
  ];

  const bmp24 = buildBmp({ width: 4, height: 2, bpp: 24, compression: 0, topDown: false, pixels });
  const parsed24 = parseBmpToRgbPixels(bmp24);
  assert.equal(parsed24.width, 4);
  assert.equal(parsed24.height, 2);
  assert.deepEqual([...parsed24.rgb.slice(0, 3)], blue);
  assert.deepEqual([...parsed24.rgb.slice(6, 9)], lavender);

  const bmp32 = buildBmp({ width: 4, height: 2, bpp: 32, compression: 3, topDown: true, pixels });
  const parsed32 = parseBmpToRgbPixels(bmp32);
  assert.deepEqual([...parsed32.rgb.slice(0, 3)], blue);
  const stats = analyzeRgbPixels(parsed32.rgb, 8);
  assert.equal(stats.sampled, true);
  assert.ok(stats.avgLuminance > 0.2 && stats.avgLuminance < 0.8);
  assert.ok(stats.accents.length >= 2, `expected blue + lavender accents, got ${stats.accents}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-sample-"));
  const previewPath = path.join(tmp, "preview.webp");
  fs.writeFileSync(previewPath, "RIFF0000WEBP");
  let capturedArgs = null;
  try {
    const res = samplePreviewColors(previewPath, {
      platform: "darwin",
      sipsRunner: (args) => {
        capturedArgs = args;
        const outIdx = args.indexOf("--out");
        fs.writeFileSync(args[outIdx + 1], bmp32);
      }
    });
    assert.equal(res.sampled, true);
    assert.ok(capturedArgs.includes("bmp"));
    assert.ok(capturedArgs.includes("36"));
    const outIdx = capturedArgs.indexOf("--out");
    assert.equal(fs.existsSync(capturedArgs[outIdx + 1]), false, "temp BMP must be deleted");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("parseSipsDimensions and createMacJpegEncoder resize conditionally and clean up temp JPEG", () => {
  assert.deepEqual(
    parseSipsDimensions("/tmp/a.png\n  pixelWidth: 3840\n  pixelHeight: 2160\n"),
    { srcWidth: 3840, srcHeight: 2160 }
  );
  assert.equal(parseSipsDimensions("no dims"), null);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-jpg-"));
  const imgPath = path.join(tmp, "wall.png");
  fs.writeFileSync(imgPath, "stub");
  const calls = [];
  let lastOut = null;
  try {
    const encoder = createMacJpegEncoder((args) => {
      calls.push(args);
      if (args[0] === "-g") return "pixelWidth: 3840\npixelHeight: 2160\n";
      lastOut = args[args.indexOf("--out") + 1];
      fs.writeFileSync(lastOut, makeTinyJpegBuffer());
      return "";
    });
    const res1 = reencodeImageToJpeg(imgPath, {
      platform: "darwin",
      encoder,
      profiles: [{ maxWidth: 1920, quality: 82 }]
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.srcWidth, 3840);
    assert.equal(res1.outWidth, 1920);
    assert.equal(res1.outHeight, 1080);
    assert.ok(calls[1].includes("--resampleWidth"));
    assert.equal(fs.existsSync(lastOut), false, "temp JPEG must be deleted");

    calls.length = 0;
    const res2 = reencodeImageToJpeg(imgPath, {
      platform: "darwin",
      encoder: createMacJpegEncoder((args) => {
        calls.push(args);
        if (args[0] === "-g") return "pixelWidth: 1280\npixelHeight: 720\n";
        fs.writeFileSync(args[args.indexOf("--out") + 1], makeTinyJpegBuffer());
        return "";
      }),
      profiles: [{ maxWidth: 1920, quality: 82 }]
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.outWidth, 1280);
    assert.equal(calls[1].includes("--resampleWidth"), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("locateWallpaperEngine discovers macOS Steam, Open WE, WallpaperMachine, and WE_WALLPAPERS_DIR", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-loc-"));
  const homeDir = path.join(tmp, "home");
  const steamRoot = path.join(homeDir, "Library", "Application Support", "Steam");
  const workshopDir = path.join(steamRoot, "steamapps", "workshop", "content", "431960");
  const openWeDir = path.join(homeDir, "Documents", "Open Wallpaper Engine");
  const wmDir = path.join(homeDir, "Library", "Application Support", "WallpaperMachine", "Library");
  const customDir = path.join(tmp, "custom431960");
  for (const d of [workshopDir, openWeDir, wmDir, customDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.mkdirSync(path.join(customDir, "777"), { recursive: true });
  fs.writeFileSync(
    path.join(customDir, "777", "project.json"),
    JSON.stringify({ title: "Copied Scene", type: "scene", preview: "preview.jpg" }),
    "utf8"
  );

  try {
    assert.equal(findSteamPath({ platform: "darwin", homeDir }), path.resolve(steamRoot));
    const env = locateWallpaperEngine({ platform: "darwin", homeDir, wallpapersDir: customDir });
    const sources = new Set(env.roots.map((r) => r.source));
    assert.ok(sources.has("workshop"));
    assert.ok(sources.has("open_we"));
    assert.ok(sources.has("wallpaper_machine"));
    assert.ok(sources.has("local"));

    const directEnv = locateWallpaperEngine({ platform: "darwin", installDir: customDir });
    assert.ok(directEnv.roots.some((r) => r.source === "local" && r.dir === path.resolve(customDir)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("config-less macOS MCP server falls back to first local wallpaper and switches via argv-safe osascript", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-mcp-"));
  const customDir = path.join(tmp, "we 431960");
  const wpDir = path.join(customDir, "8888");
  const themeDir = path.join(tmp, "theme-plugin");
  const statePath = path.join(tmp, "state.json");
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: 'Mac "Quoted" Scene',
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      general: { properties: { schemecolor: { value: "0.2 0.45 0.9" } } }
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(wpDir, "scene.json"),
    JSON.stringify({ general: { orthogonalprojection: { width: 1920, height: 1080 } }, objects: [] }),
    "utf8"
  );

  try {
    const callTool = createToolHandler({
      installDir: customDir,
      statePath,
      themeDir,
      disableSampling: true,
      encoder: () => ({ buffer: makeTinyJpegBuffer(), srcWidth: 1920, srcHeight: 1080 })
    });

    const snap = await callTool("open_wallpaper_panel", {});
    assert.equal(snap.currentWallpaper.id, "8888");

    const preview = await callTool("app_preview_settings", { cloneModeEnabled: false });
    assert.ok(preview.preview.homeDataUri.startsWith("data:image/svg+xml;base64,"));

    const synced = await callTool("sync_companion_background", {
      mode: "style_companion",
      provider: "procedural"
    });
    assert.equal(synced.status, "synced");
    assert.ok(fs.existsSync(path.join(themeDir, "themes", "we-companion.json")));

    const macEnv = locateWallpaperEngine({ platform: "darwin", installDir: customDir });
    const dry = await switchLocalWallpaper(macEnv, "8888", { dryRun: true, monitor: 1 });
    assert.equal(dry.platform, "darwin");
    assert.equal(dry.method, "macos_desktop_picture");
    assert.equal(dry.executablePath, "osascript");
    assert.equal(dry.args[dry.args.length - 1], "2");

    let invoked = null;
    const live = await switchLocalWallpaper(macEnv, "8888", {
      monitor: 0,
      execRunner: async (cmd, args) => {
        invoked = { cmd, args };
      }
    });
    assert.equal(live.switched, true);
    assert.equal(invoked.cmd, "osascript");
    assert.ok(invoked.args.includes("--"));
    assert.equal(invoked.args[invoked.args.length - 2], path.resolve(path.join(wpDir, "preview.jpg")));
    assert.equal(invoked.args[invoked.args.length - 1], "1");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("real macOS sips color sampling and JPEG encoding (darwin only)", (t) => {
  if (process.platform !== "darwin") {
    t.skip("macOS only");
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-live-"));
  try {
    const w = 64;
    const h = 32;
    const rgba = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        if (x < w / 2) {
          rgba[off] = 45;
          rgba[off + 1] = 110;
          rgba[off + 2] = 235;
        } else {
          rgba[off] = 155;
          rgba[off + 1] = 120;
          rgba[off + 2] = 225;
        }
        rgba[off + 3] = 255;
      }
    }
    const pngPath = path.join(tmp, "sample.png");
    fs.writeFileSync(pngPath, encodeRgbaToPng(rgba, w, h));

    const sampled = samplePreviewColors(pngPath);
    assert.equal(sampled.sampled, true);
    assert.ok(sampled.palette.length > 0);
    assert.ok(sampled.accents.length >= 2, `expected >=2 accents, got ${sampled.accents}`);
    assert.ok(sampled.avgLuminance > 0.1);

    const enc = reencodeImageToJpeg(pngPath, { profiles: [{ maxWidth: 48, quality: 82 }] });
    assert.equal(enc.ok, true);
    assert.equal(enc.srcWidth, w);
    assert.equal(enc.srcHeight, h);
    assert.equal(enc.outWidth, 48);
    assert.equal(enc.buffer[0], 0xff);
    assert.equal(enc.buffer[1], 0xd8);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("detectMacLiveEngines discovers WallpaperMachine and Open Wallpaper Engine bundles", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-mac-eng-"));
  const sysApps = path.join(tmp, "Applications");
  const userApps = path.join(tmp, "UserApps");
  fs.mkdirSync(path.join(sysApps, "WallpaperMachine.app"), { recursive: true });
  fs.mkdirSync(path.join(userApps, "Open Wallpaper Engine.app"), { recursive: true });
  try {
    const engines = detectMacLiveEngines({ appsDirs: [sysApps, userApps] });
    const wm = engines.find((e) => e.id === "wallpaper_machine");
    const owe = engines.find((e) => e.id === "open_we");
    assert.equal(wm.installed, true);
    assert.equal(owe.installed, true);
    assert.ok(wm.appPath.endsWith("WallpaperMachine.app"));
    assert.ok(owe.appPath.endsWith("Open Wallpaper Engine.app"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("parseMacRunningAppsOutput and listRunningOverlayApps (darwin) parse, filter, and deduplicate", () => {
  const sample = [
    "101\tFinder\tDesktop",
    "202\tCodex\tCodex Desktop",
    "203\tcodex\tDuplicate",
    "303\tGemini\tGemini Chat",
    "404\tWEWallpaperBridgeHelper\tWE Wallpaper Bridge",
    "505\tCursor\tapp.ts — Cursor",
    "606\tDock\tDock"
  ].join("\n");
  const parsed = parseMacRunningAppsOutput(sample);
  assert.deepEqual(
    parsed.map((x) => x.processName),
    ["Codex", "Cursor", "Gemini"]
  );
  assert.equal(parsed[0].title, "Codex Desktop");

  let calledCmd = null;
  const listed = listRunningOverlayApps({
    platform: "darwin",
    execRunner: (cmd, args) => {
      calledCmd = { cmd, args };
      return sample;
    }
  });
  assert.equal(calledCmd.cmd, "osascript");
  assert.equal(listed.length, 3);
  assert.equal(listed[2].processName, "Gemini");
});

test("parseSetupMacArgs and buildMacSetupPlan support engine flags, steamcmd, and dry-run plans", () => {
  const defaults = parseSetupMacArgs([]);
  assert.equal(defaults.engine, "wallpapermachine");
  assert.equal(defaults.steamcmd, false);
  assert.equal(defaults.noFloater, false);

  const custom = parseSetupMacArgs(["--engine", "open-we", "--steamcmd", "--no-floater", "--dry-run"]);
  assert.equal(custom.engine, "open-we");
  assert.equal(custom.steamcmd, true);
  assert.equal(custom.noFloater, true);
  assert.equal(custom.dryRun, true);
  assert.throws(() => parseSetupMacArgs(["--engine", "invalid"]));

  const wmPlan = buildMacSetupPlan({
    engine: "wallpapermachine",
    hasBrew: true,
    hasSwiftc: true,
    steamcmd: true,
    engines: []
  });
  assert.ok(wmPlan.steps.some((s) => s.id === "install_engine" && s.command.includes("wallpapermachine")));
  assert.ok(wmPlan.steps.some((s) => s.id === "steamcmd" && s.note.includes("431960")));
  assert.ok(wmPlan.steps.some((s) => s.id === "install_floater"));

  const skipPlan = buildMacSetupPlan({
    engine: "open-we",
    noFloater: true,
    engines: [{ id: "open_we", installed: true }]
  });
  assert.equal(skipPlan.steps.find((s) => s.id === "install_engine").skipped, true);
  assert.equal(skipPlan.steps.some((s) => s.id === "install_floater"), false);
});
