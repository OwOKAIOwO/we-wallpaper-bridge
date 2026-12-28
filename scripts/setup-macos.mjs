import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { detectMacLiveEngines } from "../src/we-locator.mjs";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VALID_ENGINES = new Set(["wallpapermachine", "open-we", "skip"]);
const WM_RELEASE_API = "https://api.github.com/repos/MMFoundation/WallpaperMachine/releases/latest";
const OPEN_WE_REPO_URL = "https://github.com/Unayung/wallpaper-engine-mac";
const STEAMCMD_SAMPLE =
  "steamcmd +@sSteamCmdForcePlatformType windows +login <USER> +workshop_download_item 431960 <ITEM_ID> +quit";

export function parseSetupMacArgs(argv = []) {
  const opts = {
    engine: "wallpapermachine",
    steamcmd: false,
    noFloater: false,
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--engine" && argv[i + 1]) {
      const val = String(argv[++i]).trim().toLowerCase();
      if (!VALID_ENGINES.has(val)) {
        throw new Error(`Invalid --engine "${val}". Expected: wallpapermachine, open-we, or skip.`);
      }
      opts.engine = val;
    } else if (a.startsWith("--engine=")) {
      const val = a.slice("--engine=".length).trim().toLowerCase();
      if (!VALID_ENGINES.has(val)) {
        throw new Error(`Invalid --engine "${val}". Expected: wallpapermachine, open-we, or skip.`);
      }
      opts.engine = val;
    } else if (a === "--steamcmd") {
      opts.steamcmd = true;
    } else if (a === "--no-floater") {
      opts.noFloater = true;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
    } else if (a === "--help" || a === "-h") {
      opts.help = true;
    }
  }
  return opts;
}

export function buildMacSetupPlan(options = {}) {
  const engine = VALID_ENGINES.has(options.engine) ? options.engine : "wallpapermachine";
  const hasBrew = Boolean(options.hasBrew);
  const hasSwiftc = Boolean(options.hasSwiftc);
  const engines = Array.isArray(options.engines) ? options.engines : [];
  const hasWm = engines.some((e) => e.id === "wallpaper_machine" && e.installed);
  const hasOpenWe = engines.some((e) => e.id === "open_we" && e.installed);

  const steps = [
    {
      id: "check_env",
      title: "Check macOS, Node.js (>=22), and Xcode Command Line Tools (swiftc)",
      command: hasSwiftc ? "node -v && swiftc --version" : "xcode-select --install (recommended for native floater & overlay)"
    }
  ];

  if (engine === "wallpapermachine") {
    steps.push(
      hasWm
        ? {
            id: "install_engine",
            title: "WallpaperMachine already installed — skipping download",
            skipped: true
          }
        : {
            id: "install_engine",
            title: "Install WallpaperMachine (MMFoundation/WallpaperMachine)",
            command: hasBrew
              ? "brew install --cask wallpapermachine"
              : `Download arm64 DMG from ${WM_RELEASE_API}, mount via hdiutil, copy WallpaperMachine.app to /Applications`
          }
    );
  } else if (engine === "open-we") {
    steps.push(
      hasOpenWe
        ? {
            id: "install_engine",
            title: "Open Wallpaper Engine already installed — skipping guidance",
            skipped: true
          }
        : {
            id: "install_engine",
            title: "Open Wallpaper Engine (community macOS fork, no signed DMG release)",
            command: `Open ${OPEN_WE_REPO_URL} and install/build Open Wallpaper Engine.app into /Applications`
          }
    );
  } else {
    steps.push({
      id: "install_engine",
      title: "Skip live wallpaper engine installation (--engine skip)",
      skipped: true
    });
  }

  if (options.steamcmd) {
    steps.push({
      id: "steamcmd",
      title: "Install/check SteamCMD for pulling owned Steam Workshop wallpapers (App ID 431960)",
      command: hasBrew ? "brew install --cask steamcmd" : "Install Homebrew first, then: brew install --cask steamcmd",
      note: STEAMCMD_SAMPLE
    });
  }

  steps.push({
    id: "install_antigravity",
    title: "Build & install Antigravity plugin (panel, logo, skill, themes)",
    command: "npm run install:plugin"
  });
  steps.push({
    id: "install_codex",
    title: "Install & register Codex marketplace plugin",
    command: "npm run install:codex"
  });

  if (!options.noFloater) {
    steps.push({
      id: "install_floater",
      title: "Compile native macOS Liquid Glass floater + click-through overlay and register LaunchAgent",
      command: "npm run install:floater"
    });
  }

  steps.push({
    id: "probe",
    title: "Probe discovered local wallpaper folders and installed macOS engines",
    command: "npm run probe"
  });

  return {
    engine,
    steamcmd: Boolean(options.steamcmd),
    noFloater: Boolean(options.noFloater),
    steamcmdSample: STEAMCMD_SAMPLE,
    openWeRepoUrl: OPEN_WE_REPO_URL,
    steps
  };
}

function commandExists(cmd) {
  try {
    execFileSync("which", [cmd], { stdio: "ignore", timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function installWallpaperMachineViaDmg() {
  const res = await fetch(WM_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "we-wallpaper-bridge" }
  });
  if (!res.ok) {
    throw new Error(`Failed to query WallpaperMachine latest release (HTTP ${res.status})`);
  }
  const release = await res.json();
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const dmgAsset =
    assets.find((a) => /arm64.*\.dmg$/i.test(a.name)) ||
    assets.find((a) => /\.dmg$/i.test(a.name));
  if (!dmgAsset?.browser_download_url) {
    throw new Error("No .dmg asset found in latest WallpaperMachine release.");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "we-wm-"));
  const dmgPath = path.join(tmpDir, path.basename(dmgAsset.name));
  const mountDir = path.join(tmpDir, "mnt");
  fs.mkdirSync(mountDir, { recursive: true });

  let mounted = false;
  try {
    console.log(`Downloading ${dmgAsset.name} ...`);
    const dmgRes = await fetch(dmgAsset.browser_download_url, {
      headers: { "User-Agent": "we-wallpaper-bridge" }
    });
    if (!dmgRes.ok) {
      throw new Error(`Failed to download DMG (HTTP ${dmgRes.status})`);
    }
    const buf = Buffer.from(await dmgRes.arrayBuffer());
    fs.writeFileSync(dmgPath, buf);

    execFileSync("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", mountDir, dmgPath], {
      stdio: "inherit"
    });
    mounted = true;

    const appEntry = fs
      .readdirSync(mountDir)
      .find((name) => name.toLowerCase().endsWith(".app"));
    if (!appEntry) {
      throw new Error("No .app bundle found inside mounted DMG.");
    }
    const srcApp = path.join(mountDir, appEntry);
    const destApp = path.join("/Applications", appEntry);
    if (fs.existsSync(destApp)) {
      fs.rmSync(destApp, { recursive: true, force: true });
    }
    execFileSync("cp", ["-R", srcApp, destApp], { stdio: "inherit" });
    console.log(`Installed ${destApp}`);
  } finally {
    if (mounted) {
      try {
        execFileSync("hdiutil", ["detach", mountDir], { stdio: "ignore" });
      } catch {
        // ignore detach error during cleanup
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runNpmScript(scriptName) {
  execFileSync("npm", ["run", scriptName], {
    cwd: PROJECT_ROOT,
    stdio: "inherit"
  });
}

function printPlan(plan) {
  console.log("=== WE Wallpaper Bridge macOS Setup Plan ===");
  plan.steps.forEach((s, idx) => {
    const tag = s.skipped ? "[skip]" : `[${idx + 1}]`;
    console.log(`${tag} ${s.title}`);
    if (s.command) console.log(`    cmd: ${s.command}`);
    if (s.note) console.log(`    tip: ${s.note}`);
  });
}

function printPostTips() {
  console.log("\n=== macOS Tips ===");
  console.log("- Antigravity: restart Antigravity once to show the new logo, /we-wallpaper skill, and sidebar entry.");
  console.log("- Codex: restart Codex Desktop to pick up WE Wallpaper Bridge.");
  console.log("- App overlay title filtering: grant Screen Recording permission if you use per-window titleContains rules.");
  console.log("- Copied Windows Workshop wallpapers: export WE_WALLPAPERS_DIR=/path/to/steamapps/workshop/content/431960");
  console.log(`- Pull Workshop items with SteamCMD: ${STEAMCMD_SAMPLE}`);
}

async function main(argv) {
  const opts = parseSetupMacArgs(argv);
  if (opts.help) {
    console.log("Usage: node scripts/setup-macos.mjs [--engine wallpapermachine|open-we|skip] [--steamcmd] [--no-floater] [--dry-run]");
    return;
  }

  const isMac = process.platform === "darwin";
  const hasBrew = isMac && commandExists("brew");
  const hasSwiftc = isMac && commandExists("swiftc");
  const engines = isMac ? detectMacLiveEngines() : [];
  const plan = buildMacSetupPlan({ ...opts, hasBrew, hasSwiftc, engines });

  if (opts.dryRun) {
    printPlan(plan);
    printPostTips();
    return;
  }

  if (!isMac) {
    console.log("This setup script is intended to run on macOS.");
    console.log("On your Mac, clone/pull this repository and run:");
    console.log("  npm run setup:macos");
    console.log("  # or: bash scripts/setup-macos.sh");
    console.log("Run with --dry-run on any OS to preview the full step list.");
    return;
  }

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor < 22) {
    throw new Error(`Node.js >= 22 is required (detected ${process.versions.node}).`);
  }
  if (!hasSwiftc) {
    console.warn(
      "Warning: swiftc not found. Run `xcode-select --install` so the native Liquid Glass floater & click-through overlay can compile."
    );
  }

  printPlan(plan);

  if (opts.engine === "wallpapermachine" && !engines.some((e) => e.id === "wallpaper_machine" && e.installed)) {
    if (hasBrew) {
      execFileSync("brew", ["install", "--cask", "wallpapermachine"], { stdio: "inherit" });
    } else {
      await installWallpaperMachineViaDmg();
    }
  } else if (opts.engine === "open-we" && !engines.some((e) => e.id === "open_we" && e.installed)) {
    console.log(`\nOpen Wallpaper Engine has no signed DMG release. Visit: ${OPEN_WE_REPO_URL}`);
    try {
      execFileSync("open", [OPEN_WE_REPO_URL], { stdio: "ignore" });
    } catch {
      // ignore if open fails in headless shell
    }
  }

  if (opts.steamcmd && !commandExists("steamcmd")) {
    if (hasBrew) {
      execFileSync("brew", ["install", "--cask", "steamcmd"], { stdio: "inherit" });
    } else {
      console.warn("Homebrew not found; skipping automatic steamcmd install.");
    }
  }

  runNpmScript("install:plugin");
  runNpmScript("install:codex");
  if (!opts.noFloater) {
    runNpmScript("install:floater");
  }
  runNpmScript("probe");
  printPostTips();
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
