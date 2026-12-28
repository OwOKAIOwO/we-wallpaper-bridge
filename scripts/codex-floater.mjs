import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createControlPanelServer } from "../src/control-panel.mjs";
import {
  resolveCodexOverlayConfigPath,
  resolveCodexOverlayScriptPath,
  resolveMacHelperBinaryPath,
  resolveMacHelperSourcePath
} from "../src/codex-overlay.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function resolveFloaterScriptPath() {
  return path.join(PROJECT_ROOT, "scripts", "windows-floater.ps1");
}

export function ensureMacHelperBuilt(options = {}) {
  const srcPath = options.srcPath || resolveMacHelperSourcePath();
  const binPath = options.binPath || resolveMacHelperBinaryPath(options.binDir);
  if (!fs.existsSync(srcPath)) {
    return { ok: false, binPath, built: false, error: `Missing macOS helper source: ${srcPath}` };
  }
  try {
    if (
      fs.existsSync(binPath) &&
      fs.statSync(binPath).mtimeMs >= fs.statSync(srcPath).mtimeMs
    ) {
      return { ok: true, binPath, built: false, error: null };
    }
    fs.mkdirSync(path.dirname(binPath), { recursive: true });
    const runner =
      options.execRunner || ((cmd, args, opts) => execFileSync(cmd, args, opts));
    runner(
      "swiftc",
      ["-O", "-framework", "Cocoa", "-framework", "QuartzCore", srcPath, "-o", binPath],
      { stdio: ["ignore", "pipe", "pipe"], timeout: 120000 }
    );
    return { ok: true, binPath, built: true, error: null };
  } catch (err) {
    return {
      ok: false,
      binPath,
      built: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export function parseFloaterArgs(argv) {
  const opts = {
    watchCodex: true,
    launchCodex: false,
    port: Number(process.env.WE_BRIDGE_PANEL_PORT) || 43196
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--watch-codex") opts.watchCodex = true;
    else if (a === "--always") opts.watchCodex = false;
    else if (a === "--launch-codex") opts.launchCodex = true;
    else if (a === "--port" && argv[i + 1]) {
      const p = Number(argv[++i]);
      if (Number.isInteger(p) && p > 0 && p < 65536) opts.port = p;
    }
  }
  return opts;
}

function listenWithFallback(server, host, preferredPort) {
  return new Promise((resolve, reject) => {
    const onErr = (err) => {
      if (err?.code === "EADDRINUSE" && preferredPort !== 0) {
        server.removeListener("error", onErr);
        server.listen(0, host, () => resolve(server.address().port));
      } else {
        reject(err);
      }
    };
    server.once("error", onErr);
    server.listen(preferredPort, host, () => {
      server.removeListener("error", onErr);
      resolve(server.address().port);
    });
  });
}

function isMacCodexRunning() {
  try {
    execFileSync("pgrep", ["-x", "Codex"], { stdio: "ignore", timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function runFloater(argv) {
  const opts = parseFloaterArgs(argv);
  const { server, host } = createControlPanelServer({ host: "127.0.0.1" });
  const port = await listenWithFallback(server, host, opts.port);
  const apiBase = `http://${host}:${port}`;
  const panelUrl = `${apiBase}/?client=codex`;
  const stateDir = path.join(PROJECT_ROOT, "state");
  fs.mkdirSync(stateDir, { recursive: true });
  const posFile = path.join(stateDir, "floater-pos.json");

  if (process.platform === "win32") {
    const psArgs = [
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-WindowStyle",
      "Hidden",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      resolveFloaterScriptPath(),
      "-PanelUrl",
      panelUrl,
      "-ApiBase",
      apiBase,
      "-StateFile",
      posFile,
      "-ConfigFile",
      resolveCodexOverlayConfigPath()
    ];
    if (opts.watchCodex) psArgs.push("-WatchCodex");
    if (opts.launchCodex) psArgs.push("-LaunchCodex");

    const child = spawn("powershell.exe", psArgs, {
      stdio: "ignore",
      windowsHide: true
    });
    let overlayChild = null;
    try {
      overlayChild = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-STA",
          "-WindowStyle",
          "Hidden",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          resolveCodexOverlayScriptPath(),
          "-ConfigFile",
          resolveCodexOverlayConfigPath()
        ],
        { stdio: "ignore", windowsHide: true }
      );
      overlayChild.on("error", () => {});
    } catch {
      overlayChild = null;
    }
    const shutdown = () => {
      try { if (overlayChild) overlayChild.kill(); } catch { /* ignore */ }
      try { server.close(); } catch { /* ignore */ }
      process.exit(0);
    };
    child.on("exit", shutdown);
    child.on("error", shutdown);
    process.on("SIGINT", () => { try { child.kill(); } catch { /* ignore */ } shutdown(); });
    process.on("SIGTERM", () => { try { child.kill(); } catch { /* ignore */ } shutdown(); });
    return;
  }

  if (process.platform === "darwin") {
    const built = ensureMacHelperBuilt();
    if (built.ok) {
      const macArgs = [
        "--panel-url",
        panelUrl,
        "--api-base",
        apiBase,
        "--state-file",
        posFile,
        "--config-file",
        resolveCodexOverlayConfigPath()
      ];
      if (opts.watchCodex) macArgs.push("--watch-codex");
      if (opts.launchCodex) macArgs.push("--launch-codex");

      const helper = spawn(built.binPath, macArgs, { stdio: "ignore" });
      const shutdown = () => {
        try { server.close(); } catch { /* ignore */ }
        process.exit(0);
      };
      helper.on("exit", shutdown);
      helper.on("error", shutdown);
      process.on("SIGINT", () => { try { helper.kill(); } catch { /* ignore */ } shutdown(); });
      process.on("SIGTERM", () => { try { helper.kill(); } catch { /* ignore */ } shutdown(); });
      return;
    }

    console.warn(
      `[we-wallpaper-bridge] Native macOS helper unavailable (${built.error}). ` +
        `Run "xcode-select --install" to enable the Liquid Glass floater & live app overlay. Falling back to browser panel.`
    );
    if (opts.launchCodex) {
      spawn("open", ["-a", "Codex"], { detached: true, stdio: "ignore" }).unref();
    }
    const openPanel = () => spawn("open", [panelUrl], { detached: true, stdio: "ignore" }).unref();
    if (!opts.watchCodex) {
      openPanel();
      return;
    }
    let opened = false;
    setInterval(() => {
      const running = isMacCodexRunning();
      if (running && !opened) {
        opened = true;
        openPanel();
      } else if (!running) {
        opened = false;
      }
    }, 2000);
    return;
  }

  console.log(`WE Wallpaper Bridge panel listening on ${panelUrl}`);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  runFloater(process.argv.slice(2)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
