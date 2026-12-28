import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createControlPanelServer } from "../src/control-panel.mjs";

function makeTinyJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-we-panel-"));
  const installDir = path.join(tmp, "steamapps", "common", "wallpaper_engine");
  const wpDir = path.join(tmp, "steamapps", "workshop", "content", "431960", "4004");
  const themeDir = path.join(tmp, "theme-plugin");
  const statePath = path.join(tmp, "state.json");
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(wpDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "wallpaper64.exe"), "stub", "utf8");
  fs.writeFileSync(path.join(wpDir, "preview.jpg"), makeTinyJpegBuffer());
  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify({
      title: "Panel Test Wallpaper",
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

test("control panel serves local UI, updates settings, refreshes theme, and blocks cross-origin POST", async () => {
  const fx = makeFixture();
  const { server, host } = createControlPanelServer({
    installDir: fx.installDir,
    statePath: fx.statePath,
    themeDir: fx.themeDir,
    disableSampling: true,
    encoder: () => ({ buffer: makeTinyJpegBuffer(), srcWidth: 1024, srcHeight: 1024 })
  });

  await new Promise((resolve) => server.listen(0, host, resolve));
  const addr = server.address();
  const baseUrl = `http://${host}:${addr.port}`;

  try {
    const htmlRes = await fetch(baseUrl + "/");
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('id="cardOpacity"'));
    assert.ok(html.includes('id="chatLayout"'));
    assert.ok(html.includes('id="langSeg"'));
    assert.ok(html.includes("WE Wallpaper Bridge"));
    assert.equal(/https?:\/\//i.test(html.replace(/http:\/\/127\.0\.0\.1/gi, "")), false);

    const stateRes = await fetch(baseUrl + "/api/state");
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json();
    assert.equal(state.mode, "style_companion");
    assert.equal(state.visual.cardOpacity, 0.08);
    assert.equal(state.visual.language, "auto");
    assert.ok(typeof state.systemLocale === "string");
    assert.equal(state.wallpapers.length, 1);

    const evilRes = await fetch(baseUrl + "/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ visual: { cardOpacity: 0.9 } })
    });
    assert.equal(evilRes.status, 403);

    const updateRes = await fetch(baseUrl + "/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        cloneModeEnabled: true,
        visual: { cardOpacity: 0.1, chatLayout: "aligned", scaleEnabled: true, zoom: 1.3 }
      })
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.mode, "exact_clone");
    assert.equal(updated.visual.cardOpacity, 0.1);
    assert.equal(updated.visual.chatLayout, "aligned");
    assert.equal(updated.visual.zoom, 1.3);

    const themeJson = JSON.parse(
      fs.readFileSync(path.join(fx.themeDir, "themes", "we-clone.json"), "utf8")
    );
    assert.equal(themeJson.label, "WE 1:1 Clone");
    assert.equal(themeJson.wallpapers.chat, undefined);
    assert.equal(themeJson.wallpapers.chatColumn.src, "assets/clone-chat-column.svg");
    assert.ok(themeJson.seeds.card.endsWith("1a"), `expected ~0.10 alpha (0x1a), got ${themeJson.seeds.card}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  }
});
