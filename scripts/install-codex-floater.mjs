import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ensureMacHelperBuilt } from "./codex-floater.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIN_VBS_NAME = "WE-Wallpaper-Codex-Floater.vbs";
const MAC_PLIST_NAME = "com.we-wallpaper-bridge.codex-floater.plist";

function escapeVbs(str) {
  return String(str).replace(/"/g, '""');
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildStartupVbs(nodeExe, floaterScript, args = ["--watch-codex"]) {
  const cmdParts = [`"${nodeExe}"`, `"${floaterScript}"`, ...args].join(" ");
  return [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run "${escapeVbs(cmdParts)}", 0, False`,
    ""
  ].join("\r\n");
}

export function buildMacLaunchAgentPlist(nodeExe, floaterScript, args = ["--watch-codex"]) {
  const argLines = [nodeExe, floaterScript, ...args]
    .map((a) => `    <string>${escapeXml(a)}</string>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.we-wallpaper-bridge.codex-floater</string>
  <key>ProgramArguments</key>
  <array>
${argLines}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
</dict>
</plist>
`;
}

function resolveWinStartupDir(options = {}) {
  const appData =
    options.appData ||
    process.env.APPDATA ||
    path.join(options.homeDir || os.homedir(), "AppData", "Roaming");
  return path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
}

function resolveMacLaunchAgentsDir(options = {}) {
  return path.join(options.homeDir || os.homedir(), "Library", "LaunchAgents");
}

export function installCodexFloater(options = {}) {
  const platform = options.platform || process.platform;
  const nodeExe = options.nodeExe || process.execPath;
  const floaterScript = options.floaterScript || path.join(PROJECT_ROOT, "scripts", "codex-floater.mjs");
  const args = options.args || ["--watch-codex"];

  if (platform === "win32") {
    const startupDir = resolveWinStartupDir(options);
    fs.mkdirSync(startupDir, { recursive: true });
    const vbsPath = path.join(startupDir, WIN_VBS_NAME);
    fs.writeFileSync(vbsPath, buildStartupVbs(nodeExe, floaterScript, args), "utf8");

    let started = false;
    if (!options.noStart) {
      try {
        const proc = spawn("wscript.exe", [vbsPath], {
          detached: true,
          stdio: "ignore",
          windowsHide: true
        });
        proc.unref();
        started = true;
      } catch {
        started = false;
      }
    }
    return { platform, installed: true, entryPath: vbsPath, started };
  }

  if (platform === "darwin") {
    const agentsDir = resolveMacLaunchAgentsDir(options);
    fs.mkdirSync(agentsDir, { recursive: true });
    const plistPath = path.join(agentsDir, MAC_PLIST_NAME);
    fs.writeFileSync(plistPath, buildMacLaunchAgentPlist(nodeExe, floaterScript, args), "utf8");

    let started = false;
    let helperBuild = null;
    if (!options.noStart && (options.execRunner || process.platform === "darwin")) {
      helperBuild = ensureMacHelperBuilt({ execRunner: options.execRunner });
      const runner =
        options.execRunner || ((cmd, cmdArgs, opts) => execFileSync(cmd, cmdArgs, opts));
      const uid = typeof process.getuid === "function" ? process.getuid() : 501;
      try {
        runner("launchctl", ["bootstrap", `gui/${uid}`, plistPath], {
          stdio: "ignore",
          timeout: 10000
        });
        started = true;
      } catch {
        try {
          runner("launchctl", ["load", "-w", plistPath], {
            stdio: "ignore",
            timeout: 10000
          });
          started = true;
        } catch {
          started = false;
        }
      }
    }
    return { platform, installed: true, entryPath: plistPath, started, helperBuild };
  }

  return { platform, installed: false, entryPath: null, started: false };
}

export function uninstallCodexFloater(options = {}) {
  const platform = options.platform || process.platform;
  if (platform === "win32") {
    const vbsPath = path.join(resolveWinStartupDir(options), WIN_VBS_NAME);
    const existed = fs.existsSync(vbsPath);
    if (existed) fs.rmSync(vbsPath, { force: true });
    return { platform, removed: existed, entryPath: vbsPath };
  }
  if (platform === "darwin") {
    const plistPath = path.join(resolveMacLaunchAgentsDir(options), MAC_PLIST_NAME);
    if (!options.noUnload && (options.execRunner || process.platform === "darwin")) {
      const runner =
        options.execRunner || ((cmd, cmdArgs, opts) => execFileSync(cmd, cmdArgs, opts));
      const uid = typeof process.getuid === "function" ? process.getuid() : 501;
      try {
        runner("launchctl", ["bootout", `gui/${uid}`, plistPath], {
          stdio: "ignore",
          timeout: 10000
        });
      } catch {
        try {
          runner("launchctl", ["unload", plistPath], {
            stdio: "ignore",
            timeout: 10000
          });
        } catch {
          // ignore if agent was not loaded
        }
      }
    }
    const existed = fs.existsSync(plistPath);
    if (existed) fs.rmSync(plistPath, { force: true });
    return { platform, removed: existed, entryPath: plistPath };
  }
  return { platform, removed: false, entryPath: null };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const uninstall = process.argv.includes("--uninstall");
  const noStart = process.argv.includes("--no-start");
  if (uninstall) {
    const res = uninstallCodexFloater();
    console.log(res.removed ? `Removed startup entry: ${res.entryPath}` : `No startup entry found at: ${res.entryPath}`);
  } else {
    const res = installCodexFloater({ noStart });
    if (res.installed) {
      console.log(`Installed Codex-bound floater startup entry: ${res.entryPath}`);
      if (res.started) console.log("Started floating pill watcher in background.");
    } else {
      console.log(`Startup auto-start is not configured for platform: ${res.platform}`);
    }
  }
}
