import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseFloaterArgs, resolveFloaterScriptPath } from "../scripts/codex-floater.mjs";
import {
  resolveCodexOverlayScriptPath,
  resolveMacHelperSourcePath,
  writeCodexOverlayConfig
} from "../src/codex-overlay.mjs";
import {
  buildMacLaunchAgentPlist,
  buildStartupVbs,
  installCodexFloater,
  uninstallCodexFloater
} from "../scripts/install-codex-floater.mjs";

test("parseFloaterArgs handles watch, always, launch, and port flags", () => {
  const d = parseFloaterArgs([]);
  assert.equal(d.watchCodex, true);
  assert.equal(d.launchCodex, false);

  const a = parseFloaterArgs(["--always", "--launch-codex", "--port", "45555"]);
  assert.equal(a.watchCodex, false);
  assert.equal(a.launchCodex, true);
  assert.equal(a.port, 45555);
});

test("buildStartupVbs and buildMacLaunchAgentPlist generate valid startup scripts", () => {
  const vbs = buildStartupVbs("C:\\Node\\node.exe", "C:\\app\\scripts\\codex-floater.mjs", ["--watch-codex"]);
  assert.ok(vbs.includes('CreateObject("WScript.Shell")'));
  assert.ok(vbs.includes("--watch-codex"));
  assert.ok(vbs.includes(", 0, False"));

  const plist = buildMacLaunchAgentPlist("/usr/local/bin/node", "/Users/dev/a&b/codex-floater.mjs", ["--watch-codex"]);
  assert.ok(plist.includes("<plist version=\"1.0\">"));
  assert.ok(plist.includes("a&amp;b"));
  assert.ok(plist.includes("<key>RunAtLoad</key>"));
  assert.ok(plist.includes("<string>--watch-codex</string>"));
});

test("installCodexFloater and uninstallCodexFloater work cleanly on mocked win32 and darwin", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-floater-"));
  try {
    const appData = path.join(tmp, "AppData", "Roaming");
    const homeDir = path.join(tmp, "home");

    const winInst = installCodexFloater({
      platform: "win32",
      appData,
      nodeExe: "node",
      floaterScript: "C:\\demo\\codex-floater.mjs",
      noStart: true
    });
    assert.equal(winInst.installed, true);
    assert.ok(fs.existsSync(winInst.entryPath));
    const winRem = uninstallCodexFloater({ platform: "win32", appData });
    assert.equal(winRem.removed, true);
    assert.equal(fs.existsSync(winInst.entryPath), false);

    const macInst = installCodexFloater({
      platform: "darwin",
      homeDir,
      nodeExe: "/usr/local/bin/node",
      floaterScript: "/demo/codex-floater.mjs",
      noStart: true
    });
    assert.equal(macInst.installed, true);
    assert.ok(fs.existsSync(macInst.entryPath));
    const macRem = uninstallCodexFloater({ platform: "darwin", homeDir });
    assert.equal(macRem.removed, true);
    assert.equal(fs.existsSync(macInst.entryPath), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("windows-floater.ps1 parses cleanly under PowerShell (win32 only)", (t) => {
  const ps1 = resolveFloaterScriptPath();
  assert.ok(fs.existsSync(ps1));
  if (process.platform !== "win32") {
    t.skip("Windows PowerShell only");
    return;
  }
  const checkCmd = [
    "$tokens = $null; $errors = $null",
    `$p = '${ps1.replace(/'/g, "''")}'`,
    "[void][System.Management.Automation.Language.Parser]::ParseFile($p, [ref]$tokens, [ref]$errors)",
    "if ($errors -and $errors.Count -gt 0) { $errors | ForEach-Object { Write-Error $_.Message }; exit 1 }",
    "$raw = Get-Content -Raw $p",
    "$m = [regex]::Match($raw, \"(?s)\\`$win32Src = @'\\r?\\n(.*?)\\r?\\n'@\")",
    "if (-not $m.Success) { throw 'Missing win32Src block' }",
    "Add-Type -TypeDefinition $m.Groups[1].Value -ReferencedAssemblies @('System.Windows.Forms','System.Drawing')",
    "if ($null -eq [WeFloaterWin32].GetMethod('FocusWindowByTitleContains')) { throw 'Missing FocusWindowByTitleContains' }",
    "if ($null -eq [WeLiquidPillForm].GetMethod('Redraw')) { throw 'Missing WeLiquidPillForm.Redraw' }"
  ].join("; ");
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", checkCmd], {
    stdio: "pipe",
    windowsHide: true
  });
});

test("windows-codex-overlay.ps1 parses and compiles cleanly under PowerShell (win32 only)", (t) => {
  const ps1 = resolveCodexOverlayScriptPath();
  assert.ok(fs.existsSync(ps1));
  const src = fs.readFileSync(ps1, "utf8");
  assert.ok(src.includes("SWP_NOZORDER"), "overlay must use SWP_NOZORDER to avoid Z-order ping-pong");
  assert.ok(src.includes("GetPrevVisibleWindow"), "overlay must skip invisible helper windows in Z-order");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "we-ovl-"));
  try {
    const cfgPath = path.join(tmp, "codex-overlay.json");
    const written = writeCodexOverlayConfig(
      { enabled: true, wallpaperOpacity: 0.9, effectStyle: "streams", motionIntensity: 0.85 },
      cfgPath
    );
    assert.equal(written.config.wallpaperOpacity, 0.45);
    assert.equal(written.config.effectStyle, "streams");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (process.platform !== "win32") {
    t.skip("Windows PowerShell only");
    return;
  }
  const checkCmd = [
    "$tokens = $null; $errors = $null",
    `$p = '${ps1.replace(/'/g, "''")}'`,
    "[void][System.Management.Automation.Language.Parser]::ParseFile($p, [ref]$tokens, [ref]$errors)",
    "if ($errors -and $errors.Count -gt 0) { $errors | ForEach-Object { Write-Error $_.Message }; exit 1 }",
    "$raw = Get-Content -Raw $p",
    "$m = [regex]::Match($raw, \"(?s)\\`$source = @'\\r?\\n(.*?)\\r?\\n'@\")",
    "if (-not $m.Success) { throw 'Missing C# overlay block' }",
    "Add-Type -TypeDefinition $m.Groups[1].Value -ReferencedAssemblies @('System.Windows.Forms','System.Drawing','System.Web.Extensions')",
    "if ($null -eq [WeWallpaperBridge.OverlayConfig].GetField('targetApps')) { throw 'Missing targetApps field' }",
    "if ($null -eq [WeWallpaperBridge.TargetApp].GetField('profile')) { throw 'Missing TargetApp.profile field' }",
    "if ($null -eq [WeWallpaperBridge.AppProfile].GetField('wallpaperOpacity')) { throw 'Missing AppProfile.wallpaperOpacity field' }"
  ].join("; ");
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", checkCmd], {
    stdio: "pipe",
    windowsHide: true
  });
});

test("WEWallpaperBridgeHelper.swift exposes full macOS overlay/floater parity and typechecks on darwin", (t) => {
  const swiftPath = resolveMacHelperSourcePath();
  assert.ok(fs.existsSync(swiftPath));
  const src = fs.readFileSync(swiftPath, "utf8");
  const requiredSymbols = [
    "ignoresMouseEvents",
    "NSVisualEffectView",
    "NSStatusItem",
    "CGWindowListCopyWindowInfo",
    "targetApps",
    "profile",
    "aurora_motes",
    "particles",
    "streams",
    "minimal",
    "centerMask",
    "/api/codex/apply",
    "/api/codex/overlay",
    "Darwin"
  ];
  for (const sym of requiredSymbols) {
    assert.ok(src.includes(sym), `WEWallpaperBridgeHelper.swift missing symbol: ${sym}`);
  }
  assert.ok(src.includes("flock("), "WEWallpaperBridgeHelper.swift must use flock single-instance lock");
  assert.equal(src.includes(".cgPath"), false, "avoid macOS 14+ NSBezierPath.cgPath for macOS 13 compatibility");

  if (process.platform !== "darwin") {
    t.skip("macOS swiftc typecheck only");
    return;
  }
  execFileSync(
    "swiftc",
    ["-typecheck", "-framework", "Cocoa", "-framework", "QuartzCore", swiftPath],
    { stdio: "pipe", timeout: 120000 }
  );
});
