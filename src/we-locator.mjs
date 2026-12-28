import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_IMPORTED_DIR = path.join(PROJECT_ROOT, "state", "imported");
const WE_APP_ID = "431960";
const URI_SCHEME_RE = /^(?:steam|https?|file|ftp):/i;

export function resolveImportedWallpapersDir(options = {}) {
  return path.resolve(options.importedDir || process.env.WE_BRIDGE_IMPORTED_DIR || DEFAULT_IMPORTED_DIR);
}

export function parseLibraryFoldersVdf(text) {
  const libraries = [];
  const lines = String(text || "").split(/\r?\n/);
  let depth = 0;
  let current = null;
  let inApps = false;
  let appsDepth = -1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;
    if (line === "{") {
      depth++;
      continue;
    }
    if (line === "}") {
      if (inApps && depth === appsDepth) {
        inApps = false;
        appsDepth = -1;
      } else if (current && depth === current.depth) {
        libraries.push({ path: current.path, hasWallpaperEngine: current.hasWallpaperEngine });
        current = null;
      }
      depth = Math.max(0, depth - 1);
      continue;
    }

    const pair = line.match(/^"([^"]+)"\s+"((?:\\.|[^"\\])*)"$/);
    if (pair) {
      const key = pair[1];
      const val = pair[2].replace(/\\\\/g, "\\").replace(/\\"/g, '"');
      if (current && !inApps && key.toLowerCase() === "path") {
        current.path = val;
      } else if (current && inApps && key === WE_APP_ID) {
        current.hasWallpaperEngine = true;
      }
      continue;
    }

    const section = line.match(/^"([^"]+)"$/);
    if (section) {
      const name = section[1];
      if (depth === 1 && /^\d+$/.test(name)) {
        current = { depth: 2, path: null, hasWallpaperEngine: false };
      } else if (current && name.toLowerCase() === "apps") {
        inApps = true;
        appsDepth = depth + 1;
      }
    }
  }

  return libraries.filter((lib) => Boolean(lib.path));
}

function queryRegValue(regKey, valueName) {
  if (process.platform !== "win32") return null;
  try {
    const out = execFileSync("reg", ["query", regKey, "/v", valueName], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
    const re = new RegExp(`^\\s*${valueName}\\s+REG_\\w+\\s+(.+)$`, "im");
    const m = out.match(re);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

export function findSteamPath(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  if (process.env.STEAM_PATH && fs.existsSync(process.env.STEAM_PATH)) {
    return path.resolve(process.env.STEAM_PATH);
  }
  const candidates =
    platform === "win32"
      ? [
          queryRegValue("HKCU\\Software\\Valve\\Steam", "SteamPath"),
          queryRegValue("HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"),
          "C:\\Program Files (x86)\\Steam",
          "D:\\Steam",
          "E:\\Steam"
        ]
      : platform === "darwin"
        ? [path.join(homeDir, "Library", "Application Support", "Steam")]
        : [
            path.join(homeDir, ".local", "share", "Steam"),
            path.join(homeDir, ".steam", "steam")
          ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      return path.resolve(c);
    }
  }
  return null;
}

function hasWallpaperChildren(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  let checked = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    checked++;
    if (fs.existsSync(path.join(dir, entry.name, "project.json"))) return true;
    if (checked >= 20) break;
  }
  return false;
}

function collectRoots(installDir, steamLibraries, options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const seen = new Set();
  const roots = [];
  const addRoot = (source, dir) => {
    if (!dir || !fs.existsSync(dir)) return;
    const resolved = path.resolve(dir);
    const key = platform === "win32" ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    seen.add(key);
    roots.push({ source, dir: resolved });
  };

  for (const lib of steamLibraries) {
    addRoot("workshop", path.join(lib.path, "steamapps", "workshop", "content", WE_APP_ID));
  }
  if (installDir) {
    const derivedSteamapps = path.resolve(installDir, "..", "..");
    if (path.basename(derivedSteamapps).toLowerCase() === "steamapps") {
      addRoot("workshop", path.join(derivedSteamapps, "workshop", "content", WE_APP_ID));
    }
    addRoot("myprojects", path.join(installDir, "projects", "myprojects"));
    addRoot("default", path.join(installDir, "projects", "defaultprojects"));
    if (hasWallpaperChildren(installDir)) {
      addRoot("local", installDir);
    }
  }
  const extraDirsRaw = options.wallpapersDir ?? process.env.WE_WALLPAPERS_DIR;
  if (extraDirsRaw) {
    const extraDirs = Array.isArray(extraDirsRaw)
      ? extraDirsRaw
      : String(extraDirsRaw).split(path.delimiter);
    for (const d of extraDirs) {
      if (d && d.trim()) addRoot("local", d.trim());
    }
  }
  if (platform === "darwin" && !options.skipDefaultMacPaths) {
    addRoot("open_we", path.join(homeDir, "Documents", "Open Wallpaper Engine"));
    addRoot(
      "open_we",
      path.join(
        homeDir,
        "Library",
        "Containers",
        "io.github.hguandl.open-wallpaper-engine",
        "Data",
        "Documents"
      )
    );
    addRoot(
      "wallpaper_machine",
      path.join(homeDir, "Library", "Application Support", "WallpaperMachine", "Library")
    );
  }
  if (!options.skipDefaultImportedDir) {
    addRoot("imported", resolveImportedWallpapersDir(options));
  }
  return roots;
}

export function detectMacLiveEngines(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const appsDirs = Array.isArray(options.appsDirs) && options.appsDirs.length
    ? options.appsDirs
    : ["/Applications", path.join(homeDir, "Applications")];
  const specs = [
    { id: "wallpaper_machine", name: "WallpaperMachine", bundle: "WallpaperMachine.app" },
    { id: "open_we", name: "Open Wallpaper Engine", bundle: "Open Wallpaper Engine.app" }
  ];
  return specs.map((spec) => {
    let appPath = null;
    for (const dir of appsDirs) {
      const candidate = path.join(dir, spec.bundle);
      if (fs.existsSync(candidate)) {
        appPath = path.resolve(candidate);
        break;
      }
    }
    return {
      id: spec.id,
      name: spec.name,
      appPath,
      installed: Boolean(appPath)
    };
  });
}

function detectExecutable(installDir, options = {}) {
  if (!installDir) return null;
  const exes = ["wallpaper64.exe", "wallpaper32.exe"].map((name) => path.join(installDir, name));
  const existing = exes.filter((p) => fs.existsSync(p));
  if (existing.length === 0) return null;

  if (options.checkRunningProcess && process.platform === "win32") {
    try {
      const out = execFileSync("tasklist", ["/NH", "/FO", "CSV"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true
      }).toLowerCase();
      for (const exe of existing) {
        if (out.includes(`"${path.basename(exe).toLowerCase()}"`)) return exe;
      }
    } catch {
      // ignore tasklist errors and fall back to existing exe order
    }
  }
  return existing[0];
}

export function locateWallpaperEngine(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const overrideDir = options.installDir || process.env.WE_INSTALL_DIR;
  let installDir = null;
  let steamLibraries = [];

  if (overrideDir) {
    const resolved = path.resolve(overrideDir);
    if (fs.existsSync(resolved)) {
      installDir = resolved;
    }
  } else {
    const steamPath = findSteamPath({ platform, homeDir });
    if (steamPath) {
      const vdfPath = path.join(steamPath, "steamapps", "libraryfolders.vdf");
      if (fs.existsSync(vdfPath)) {
        try {
          steamLibraries = parseLibraryFoldersVdf(fs.readFileSync(vdfPath, "utf8"));
        } catch {
          steamLibraries = [];
        }
      }
      if (!steamLibraries.some((l) => path.resolve(l.path).toLowerCase() === steamPath.toLowerCase())) {
        steamLibraries.unshift({ path: steamPath, hasWallpaperEngine: false });
      }
      const ordered = [
        ...steamLibraries.filter((l) => l.hasWallpaperEngine),
        ...steamLibraries.filter((l) => !l.hasWallpaperEngine)
      ];
      for (const lib of ordered) {
        const candidate = path.join(lib.path, "steamapps", "common", "wallpaper_engine");
        if (fs.existsSync(candidate)) {
          installDir = path.resolve(candidate);
          break;
        }
      }
    }
  }

  const configPath = installDir ? path.join(installDir, "config.json") : null;
  return {
    platform,
    installDir,
    configPath: configPath && fs.existsSync(configPath) ? configPath : null,
    executablePath: detectExecutable(installDir, {
      checkRunningProcess: Boolean(options.checkRunningProcess)
    }),
    macLiveEngines:
      platform === "darwin"
        ? detectMacLiveEngines({ homeDir, appsDirs: options.macAppsDirs })
        : [],
    roots: collectRoots(installDir, steamLibraries, {
      platform,
      homeDir,
      wallpapersDir: options.wallpapersDir,
      importedDir: options.importedDir,
      skipDefaultImportedDir: Boolean(options.installDir) && !options.importedDir,
      skipDefaultMacPaths: Boolean(options.installDir) && !options.homeDir
    })
  };
}

export function resolveActiveUserConfig(configJson, username) {
  if (!configJson || typeof configJson !== "object") {
    return { userKey: null, wallpaperConfig: null };
  }
  const targetUser = username ?? os.userInfo().username;
  const userEntries = Object.entries(configJson).filter(
    ([key, val]) => !key.startsWith("?") && val && typeof val === "object" && val.general?.wallpaperconfig
  );
  if (userEntries.length === 0) {
    return { userKey: null, wallpaperConfig: null };
  }

  const exact = userEntries.find(([key]) => key === targetUser);
  if (exact) return { userKey: exact[0], wallpaperConfig: exact[1].general.wallpaperconfig };

  const ci = userEntries.find(([key]) => key.toLowerCase() === targetUser.toLowerCase());
  if (ci) return { userKey: ci[0], wallpaperConfig: ci[1].general.wallpaperconfig };

  const withExisting = userEntries.find(([, val]) => {
    const selected = val.general.wallpaperconfig?.selectedwallpapers;
    if (!selected || typeof selected !== "object") return false;
    return Object.values(selected).some((entry) => entry?.file && fs.existsSync(entry.file));
  });
  if (withExisting) {
    return { userKey: withExisting[0], wallpaperConfig: withExisting[1].general.wallpaperconfig };
  }

  return { userKey: userEntries[0][0], wallpaperConfig: userEntries[0][1].general.wallpaperconfig };
}

export function isUriLike(value) {
  return typeof value === "string" && URI_SCHEME_RE.test(value.trim());
}

export function isPathInsideRoots(targetPath, roots) {
  if (typeof targetPath !== "string" || !targetPath.trim()) return false;
  if (isUriLike(targetPath)) return false;
  if (!Array.isArray(roots) || roots.length === 0) return false;

  const resolvedTarget = path.resolve(targetPath);
  const normTarget = process.platform === "win32" ? resolvedTarget.toLowerCase() : resolvedTarget;

  return roots.some((root) => {
    if (!root?.dir) return false;
    const resolvedRoot = path.resolve(root.dir);
    const normRoot = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
    const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
    return normTarget.startsWith(prefix);
  });
}

export function findRootForPath(targetPath, roots) {
  if (!isPathInsideRoots(targetPath, roots)) return null;
  const resolvedTarget = path.resolve(targetPath);
  const normTarget = process.platform === "win32" ? resolvedTarget.toLowerCase() : resolvedTarget;
  return (
    roots.find((root) => {
      const resolvedRoot = path.resolve(root.dir);
      const normRoot = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
      const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
      return normTarget.startsWith(prefix);
    }) || null
  );
}
