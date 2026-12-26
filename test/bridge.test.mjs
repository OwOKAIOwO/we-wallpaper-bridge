import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getBridgeState, setCloneMode } from "../src/bridge-state.mjs";
import { readPkgIndex, readPkgSceneJson } from "../src/pkg-reader.mjs";
import {
  assessPerformance,
  findLocalWallpaper,
  getCurrentWallpapers,
  switchLocalWallpaper
} from "../src/we-catalog.mjs";
import {
  isPathInsideRoots,
  locateWallpaperEngine,
  parseLibraryFoldersVdf
} from "../src/we-locator.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function buildSyntheticPkg(files) {
  const magic = Buffer.from("PKGV0018", "utf8");
  const headerParts = [];
  const dataParts = [];
  const magicLen = Buffer.alloc(4);
  magicLen.writeUInt32LE(magic.length, 0);
  headerParts.push(magicLen, magic);

  const countBuf = Buffer.alloc(4);
  countBuf.writeUInt32LE(files.length, 0);
  headerParts.push(countBuf);

  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const contentBuf = Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, "utf8");
    const nameLen = Buffer.alloc(4);
    nameLen.writeUInt32LE(nameBuf.length, 0);
    const meta = Buffer.alloc(8);
    meta.writeUInt32LE(offset, 0);
    meta.writeUInt32LE(contentBuf.length, 4);
    headerParts.push(nameLen, nameBuf, meta);
    dataParts.push(contentBuf);
    offset += contentBuf.length;
  }
  return Buffer.concat([...headerParts, ...dataParts]);
}

function makeTempWeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-test-"));
  const installDir = path.join(tmp, "steamapps", "common", "wallpaper_engine");
  const wpDir = path.join(tmp, "steamapps", "workshop", "content", "431960", "1001");
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "wallpaper64.exe"), "stub", "utf8");
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), Buffer.alloc(1024, 1));
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Night Sky Test",
      type: "scene",
      file: "scene.json",
      preview: "preview.jpg",
      tags: ["Space", "Night"],
      general: {
        supportsaudioprocessing: true,
        properties: { schemecolor: { value: "0.1 0.2 0.5" } }
      }
    }),
    "utf8"
  );
  const pkgBuf = buildSyntheticPkg([
    {
      name: "scene.json",
      content: JSON.stringify({
        general: { orthogonalprojection: { width: 1920, height: 1080 }, bloom: true },
        objects: [
          {
            name: "bg",
            effects: [{ file: "effects/pulse/effect.json" }],
            properties: { script: "export function update() {}" }
          }
        ]
      })
    },
    { name: "shaders/pulse.frag", content: "void main() {}" }
  ]);
  fs.writeFileSync(path.join(wpDir, "scene.pkg"), pkgBuf);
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
              Monitor0: { file: path.join(wpDir, "scene.pkg").replace(/\\/g, "/") }
            }
          }
        }
      }
    }),
    "utf8"
  );
  return { tmp, installDir, wpDir, statePath: path.join(tmp, "state.json") };
}

test("parseLibraryFoldersVdf extracts paths and flags app 431960", () => {
  const vdf = `"libraryfolders"
{
  "0"
  {
    "path" "E:\\\\steam"
    "apps"
    {
      "228980" "100"
      "431960" "200"
    }
  }
  "1"
  {
    "path" "C:\\\\SteamLibrary"
    "apps"
    {
      "730" "300"
    }
  }
}`;
  const libs = parseLibraryFoldersVdf(vdf);
  assert.equal(libs.length, 2);
  assert.equal(libs[0].path, "E:\\steam");
  assert.equal(libs[0].hasWallpaperEngine, true);
  assert.equal(libs[1].path, "C:\\SteamLibrary");
  assert.equal(libs[1].hasWallpaperEngine, false);
});

test("readPkgIndex and readPkgSceneJson parse synthetic PKGV0018 archive", () => {
  const fx = makeTempWeFixture();
  try {
    const pkgPath = path.join(fx.wpDir, "scene.pkg");
    const index = readPkgIndex(pkgPath);
    assert.equal(index.magic, "PKGV0018");
    assert.equal(index.count, 2);
    const { scene, parseError } = readPkgSceneJson(pkgPath, index);
    assert.equal(parseError, null);
    assert.equal(scene.general.orthogonalprojection.width, 1920);
    assert.equal(scene.objects[0].name, "bg");
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("isPathInsideRoots and findLocalWallpaper enforce local-only policy", () => {
  const fx = makeTempWeFixture();
  try {
    const env = locateWallpaperEngine({ installDir: fx.installDir });
    assert.equal(isPathInsideRoots(path.join(fx.wpDir, "scene.pkg"), env.roots), true);
    assert.equal(isPathInsideRoots("steam://url/CommunityFilePage/123", env.roots), false);
    assert.equal(isPathInsideRoots("https://steamcommunity.com/sharedfiles/filedetails/?id=123", env.roots), false);
    assert.equal(isPathInsideRoots(path.join(fx.wpDir, "..", "..", "evil.json"), env.roots), false);

    assert.throws(() => findLocalWallpaper(env, "steam://url/CommunityFilePage/1001"), /Local-only policy/);
    assert.throws(() => findLocalWallpaper(env, "https://example.com/wp.pkg"), /Local-only policy/);
    assert.throws(() => findLocalWallpaper(env, path.join(fx.tmp, "outside.json")), /Local-only policy/);
    const found = findLocalWallpaper(env, "1001");
    assert.equal(found.id, "1001");
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("assessPerformance flags heavy size, 4K, audio, scripts, and gif previews", () => {
  const fx = makeTempWeFixture();
  try {
    const gifPath = path.join(fx.wpDir, "preview.gif");
    fs.writeFileSync(gifPath, Buffer.alloc(64, 0));
    const perf = assessPerformance(
      { sizeBytes: 60 * 1024 * 1024, previewPath: gifPath },
      {
        kind: "scene",
        projection: { width: 3840, height: 2160 },
        shaderCount: 8,
        effectCount: 6,
        particleCount: 4,
        supportsAudioProcessing: true,
        hasScripts: true
      }
    );
    assert.equal(perf.level, "high");
    assert.equal(perf.cloneFeasibility, "ai_approximate");
    assert.ok(perf.warnings.some((w) => w.includes(".gif")));
    assert.ok(perf.warnings.some((w) => w.includes("音频")));
    assert.ok(perf.warnings.some((w) => w.includes("3840x2160")));
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("setCloneMode defaults to style_companion and persists toggle", () => {
  const fx = makeTempWeFixture();
  try {
    const initial = getBridgeState(fx.statePath);
    assert.equal(initial.mode, "style_companion");
    assert.equal(initial.cloneModeEnabled, false);

    const on = setCloneMode(true, fx.statePath);
    assert.equal(on.mode, "exact_clone");
    assert.equal(on.cloneModeEnabled, true);
    assert.equal(getBridgeState(fx.statePath).mode, "exact_clone");

    const off = setCloneMode(false, fx.statePath);
    assert.equal(off.mode, "style_companion");
    assert.equal(off.cloneModeEnabled, false);
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("switchLocalWallpaper passes exact openWallpaper CLI args via injected runner", async () => {
  const fx = makeTempWeFixture();
  try {
    const env = locateWallpaperEngine({ installDir: fx.installDir });
    const calls = [];
    const res = await switchLocalWallpaper(env, "1001", {
      monitor: 0,
      execRunner: async (cmd, args) => {
        calls.push({ cmd, args });
      }
    });
    assert.equal(res.switched, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, env.executablePath);
    assert.deepEqual(calls[0].args, [
      "-control",
      "openWallpaper",
      "-file",
      path.join(fx.wpDir, "project.json"),
      "-monitor",
      "0"
    ]);
  } finally {
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("MCP stdio server handles initialize, tools/list, and all bridge tools", async () => {
  const fx = makeTempWeFixture();
  const proc = spawn(process.execPath, [path.join(PROJECT_ROOT, "src", "mcp-server.mjs")], {
    env: {
      ...process.env,
      WE_INSTALL_DIR: fx.installDir,
      WE_BRIDGE_STATE_PATH: fx.statePath,
      WE_BRIDGE_THEME_DIR: path.join(fx.tmp, "theme-plugin")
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
    assert.equal(init.result.serverInfo.name, "agy-we-wallpaper-bridge");

    const list = await send(2, "tools/list", {});
    assert.equal(list.result.tools.length, 12);

    const cur = await send(3, "tools/call", { name: "get_current_we_wallpaper", arguments: {} });
    const curPayload = JSON.parse(cur.result.content[0].text);
    assert.equal(curPayload.mode, "style_companion");
    assert.equal(curPayload.monitors.Monitor0.wallpaper.id, "1001");
    assert.equal(curPayload.monitors.Monitor0.wallpaper.schemeColorHex, "#1a3380");

    const catalog = await send(4, "tools/call", { name: "list_we_wallpapers", arguments: {} });
    assert.equal(JSON.parse(catalog.result.content[0].text).total, 1);

    const toggle = await send(5, "tools/call", { name: "set_clone_mode", arguments: { enabled: true } });
    assert.equal(JSON.parse(toggle.result.content[0].text).cloneModeEnabled, true);

    const sync = await send(6, "tools/call", { name: "sync_companion_background", arguments: {} });
    const syncPayload = JSON.parse(sync.result.content[0].text);
    assert.equal(syncPayload.effectiveMode, "exact_clone");
    assert.equal(syncPayload.status, "synced");
    assert.ok(["direct_native", "ai_approximate", "static_fallback"].includes(syncPayload.cloneTier));
    assert.ok(syncPayload.filesWritten.length >= 2);
  } finally {
    proc.stdin.end();
    rl.close();
    proc.kill();
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});

test("real local Wallpaper Engine smoke test (read-only)", (t) => {
  const env = locateWallpaperEngine();
  if (!env.installDir || !env.configPath) {
    t.skip("Wallpaper Engine not installed on this host");
    return;
  }
  const current = getCurrentWallpapers(env);
  assert.ok(current.userKey, "Expected active user key in config.json");
  assert.ok(env.roots.length >= 1, "Expected at least one local wallpaper root");
  const mon0 = current.monitors?.Monitor0;
  if (mon0?.wallpaper) {
    assert.ok(mon0.wallpaper.title);
    assert.ok(mon0.wallpaper.motionProfile);
    assert.ok(mon0.wallpaper.performance);
  }
});
