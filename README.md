<div align="center">

# we-wallpaper-bridge

Local Wallpaper Engine MCP bridge and theme panel for Antigravity & Codex (Windows & macOS).

[![CI](https://github.com/OwOKAIOwO/we-wallpaper-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/OwOKAIOwO/we-wallpaper-bridge/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue)
![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)
![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-success)
[![License](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

<br/>

<img src="./docs/images/panel-en.png" alt="WE Wallpaper Panel (English)" width="100%"/>

</div>

---

Reads Wallpaper Engine wallpapers already installed on your machine and generates matching themes for **Antigravity** and **OpenAI Codex (Desktop App & CLI)**. It never downloads Workshop items or bundles wallpaper assets.

## Modes & Preview

<img src="./docs/images/modes-comparison.png" alt="Mode comparison: WE Companion vs WE 1:1 Clone" width="100%"/>

| Target / Preset | Output format | Resolution & limit | Motion | Fallback |
| :--- | :--- | :--- | :--- | :--- |
| Antigravity `WE Companion` | Script-free animated SVG (`home`, `1440×1080` `chat`, `chatColumn`) | Vector (<= 512 KiB) | CSS drift, shimmer, motes (no volume bars) | `customSvg` → `GEMINI_API_KEY` → procedural SVG |
| Antigravity `WE 1:1 Clone` (`hd_animated`) | JPEG inside animated SVG + blurred ambient wings | Up to 1080p JPEG (<= 365 KiB inside <= 512 KiB SVG) | CSS camera drift (when zoom enabled) + overlay motion | `direct_native` → `ai_approximate` → `static_fallback` |
| Antigravity `WE 1:1 Clone` (`ultra_hd`) | Direct raster artwork + lightweight animated `chatColumn` | Up to 4K raster (<= 4 MiB) | Static artwork + optional chat veil motion | `static_fallback` → `failed_safe` |
| Codex Desktop (`codex-theme-v1`) | Import string + `we-companion-desktop.txt/json` | Palette (`opaqueWindows: false` default) | Relies on OS window translucency | Auto-matches built-in `codeThemeId` |
| Codex CLI (`.tmTheme`) | TextMate XML plist under `~/.codex/themes/` | Terminal syntax theme | N/A | Pick `we-companion` via `/theme` |

On Antigravity, clicking **Apply updates** regenerates both `WE Companion` and `WE 1:1 Clone` together so you can switch anytime under `Settings > Appearance > Preset`.

`WE 1:1 Clone` extracts high-resolution textures directly from local `scene.pkg` / `.tex` files (`TEXV0005` / `TEXB0001–0004`). It reads embedded PNG/JPEG/WebP payloads and decodes LZ4 blocks, raw RGBA8888, and DXT1/DXT3/DXT5 textures to PNG in pure Node.js (`node:zlib`, zero runtime dependencies). Decoded outputs are cached under gitignored `state/hd-cache/`. Embedded MP4 `.tex` streams and `.gif` previews fall back safely without writing unsupported files.

## How it works

```mermaid
flowchart LR
  A["Local WE folders (Steam / Open WE / WallpaperMachine / WE_WALLPAPERS_DIR)"] --> B[".tex Decoder (PNG/JPG/WebP, LZ4, RGBA, DXT1-5)"]
  A --> C["Platform Sampler (System.Drawing on Windows / sips on macOS)"]
  B --> D["Antigravity Generator (WE Companion + WE 1:1 Clone)"]
  C --> D
  C --> E["Codex Generator (codex-theme-v1 + .tmTheme)"]
  D --> F["Antigravity Plugin (themes/*.json + In-App Panel)"]
  E --> G["Codex Marketplace Plugin + Web Panel (127.0.0.1)"]
```

## Quick start

### Requirements

- Node.js `>= 22.0.0`
- **Windows**: Wallpaper Engine installed locally via Steam (auto-detected via registry and `libraryfolders.vdf`, or set `WE_INSTALL_DIR`). Uses `System.Drawing` for sampling and JPEG encoding.
- **macOS**: Uses built-in Apple `sips` for sampling and JPEG encoding (Apple Silicon and Intel, no extra dependencies). Auto-scans `~/Library/Application Support/Steam`, `~/Documents/Open Wallpaper Engine` (including its sandbox container), and `~/Library/Application Support/WallpaperMachine/Library`. To use a `431960` folder copied from Windows, point `WE_WALLPAPERS_DIR` at it.
  - **One-click macOS setup**: Run `npm run setup:macos` (or `bash scripts/setup-macos.sh`) to install `WallpaperMachine` (via Homebrew or GitHub Releases DMG), install the Antigravity & Codex plugins, compile the native Swift Liquid Glass floating pill + click-through per-app overlay (`scripts/macos/WEWallpaperBridgeHelper.swift`), register its `LaunchAgent`, and run `probe`. Pass `--engine open-we` to jump to `Open Wallpaper Engine`, `--steamcmd` to set up Workshop downloads, or `--dry-run` to preview.

### Install for Antigravity

```bash
git clone https://github.com/OwOKAIOwO/we-wallpaper-bridge.git
cd we-wallpaper-bridge
npm install
npm run install:plugin
```

This builds `dist/panel-app.html` and installs the plugin into `~/.gemini/config/plugins/agy-we-wallpaper-theme/`. Restart or refresh MCP servers, then open **WE Wallpaper Panel** from the left sidebar, the side-pane `+` menu, or chat (`open_wallpaper_panel`). The panel includes live Home/Chat previews (`16:9`, `4:3`, `Narrow`), a searchable dark-glass local wallpaper picker, and an `Auto / 中文 / EN` switch following your host or system locale.

<details>
<summary>Standalone <code>mcp_config.json</code> setup</summary>

Copy [mcp_config.example.json](./mcp_config.example.json) into your Antigravity `mcp_config.json` and replace `<ABSOLUTE_PATH_TO>` with your clone path. Keep the server key short (such as `"we"`) so combined `mcp_<plugin>_<server>_<tool>` names stay within Antigravity's 64-character limit.

</details>

### Install for Codex (Desktop App & CLI)

```bash
npm install
npm run install:codex
npm run sync:codex
```

`install:codex` creates a local marketplace plugin at `~/.codex/local-marketplaces/we-wallpaper-bridge/` and registers it with your local `codex` CLI when available (pass `-- --no-register` to write files only).

- **Floating pill bound to Codex (recommended)**: Run `npm run install:floater` once. On Windows, a small always-on-top pill (`WE Panel` / `WE 壁纸`) and tray icon register in Startup with no console flash, auto-show whenever Codex Desktop opens, and auto-hide when it closes. Single-click opens the control panel in a borderless app window; right-click offers quick sync & copy (`npm run uninstall:floater` removes it). Run `npm run codex:floater` to show the pill immediately, or `npm run codex:launch` to launch Codex Desktop together with the pill.
- **Mouse-only visual panel**: Click the **WE Wallpaper Bridge** plugin prompt in Codex (or call `open_wallpaper_panel` with `{ openBrowser: true, client: "codex" }`) to open the local `127.0.0.1` Web Control Panel directly in your browser. Use **+ Import Image** to upload a local PNG/JPEG/WebP by mouse (saved under gitignored `state/imported/`), tweak `surface`/`ink`/`accent`/`skill` colors, translucency, contrast, and syntax baseline with a live preview over your wallpaper, and click **Apply & Copy for Codex**. It updates Codex CLI automatically, optionally switches your desktop wallpaper, and copies `codex-theme-v1:...` to your clipboard so Codex Desktop only needs right-click → **Paste** under `Settings > Appearance > Dark/Light Theme > Import`.
- **CLI option**: run `npm run sync:codex` (or `npm run sync:codex -- --apply-cli` to write `[tui] theme = "we-companion"` into `~/.codex/config.toml`).

### Environment variables

| Variable | Purpose |
| :--- | :--- |
| `WE_INSTALL_DIR` | Override the Wallpaper Engine install directory |
| `WE_WALLPAPERS_DIR` | Extra local wallpaper folder(s) (`;` on Windows, `:` on macOS/Linux) |
| `WE_BRIDGE_THEME_DIR` | Override Antigravity plugin directory (default: `~/.gemini/config/plugins/agy-we-wallpaper-theme`) |
| `WE_BRIDGE_STATE_PATH` | Override state file path (default: `./state/bridge-state.json`) |
| `WE_BRIDGE_CACHE_DIR` | Override decoded `.tex` cache directory (default: `./state/hd-cache`) |
| `CODEX_HOME` | Override Codex config directory (default: `~/.codex`) |
| `CODEX_CLI_PATH` | Override `codex` executable path when auto-discovery cannot find it |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional Gemini REST generation for `style_companion` (`x-goog-api-key` header) |

## MCP tools & CLI

| Tool | Purpose |
| :--- | :--- |
| `get_current_we_wallpaper` | Read active local wallpaper metadata, paths, `scene.pkg` summary, and size warnings |
| `list_we_wallpapers` | List local wallpapers (`source`, `type`, `query`, `limit`, `offset`) |
| `inspect_we_wallpaper` | Inspect PKGV entries, `scene.json` motion profile, and compatibility |
| `switch_we_wallpaper` | Switch Wallpaper Engine (Windows) or desktop picture via `osascript` (macOS) |
| `set_clone_mode` | Switch default Antigravity mode between `style_companion` and `exact_clone` |
| `set_background_settings` | Save opacity, motion, chat layout, quality, framing, and `language` (`auto` / `zh` / `en`) |
| `sync_companion_background` | Regenerate the chosen Antigravity preset |
| `sync_codex_theme` | Generate `codex-theme-v1` Desktop theme and `.tmTheme` CLI theme |
| `open_wallpaper_panel` | Open the Antigravity in-app control panel with live preview and Apply |

```bash
npm run build           # Build single-file Antigravity panel (dist/panel-app.html)
npm run install:plugin  # Build and install Antigravity plugin
npm run install:codex   # Install and register local Codex marketplace plugin
npm run install:floater # Bind floating pill + tray icon to Codex startup
npm run codex:floater   # Show floating pill immediately
npm run codex:launch    # Launch Codex Desktop + floating pill
npm run panel           # Web control panel for Antigravity + Codex (http://127.0.0.1:43196)
npm run probe           # Probe local WE install and texture formats
npm run sync:companion  # Sync Antigravity WE Companion preset
npm run sync:clone      # Sync Antigravity WE 1:1 Clone preset
npm run sync:codex      # Generate Codex Desktop + CLI themes
npm test                # Run test suite
```

<details>
<summary>All <code>scripts/sync-companion.mjs</code> and <code>scripts/sync-codex.mjs</code> flags</summary>

`sync-companion.mjs`: `--mode <auto|style_companion|exact_clone>`, `--target <idOrPath>`, `--motion on|off`, `--intensity <0..1|off|subtle|medium|vivid|max>`, `--chat-bg on|off`, `--chat-motion on|off`, `--chat-intensity <0..1|preset>`, `--chat-style <aurora_motes|particles|streams|minimal>`, `--chat-layout <fullscreen|aligned>`, `--quality <hd_animated|ultra_hd>`, `--fit <contain|cover>`, `--scale on|off`, `--zoom <0.5..3>`, `--focus-x <0..100>`, `--focus-y <0..100>`, `--home-opacity <n>`, `--chat-opacity <n>`, `--chat-column-opacity <n>`, `--card-opacity <n>`, `--sidebar-opacity <n>`, `--dry-run`, `--json`.

`sync-codex.mjs`: `--target <idOrPath>`, `--monitor <Monitor0>`, `--variant <auto|dark|light>`, `--code-theme <auto|id>`, `--contrast <0..100>`, `--opaque`, `--translucent`, `--no-cli-theme`, `--apply-cli`, `--dry-run`, `--json`.

</details>

## FAQ & known limits

<details>
<summary>Why doesn't Codex Desktop get an embedded wallpaper SVG like Antigravity?</summary>

OpenAI Codex Desktop does not expose a native theme plugin API for embedding custom background images or SVGs. Rather than patching Codex binaries or injecting scripts, this bridge uses Codex's official `codex-theme-v1` import format with `opaqueWindows: false` (so your live Wallpaper Engine desktop shows through translucent windows) plus a matching `.tmTheme` file for Codex CLI.

</details>

<details>
<summary>How does macOS work without Wallpaper Engine's <code>config.json</code>?</summary>

When no `config.json` exists, the panel and sync tools pick your saved target or the first wallpaper discovered in Steam, Open Wallpaper Engine, WallpaperMachine, or `WE_WALLPAPERS_DIR`. Desktop switching on macOS extracts the highest-resolution still image (rejecting `.gif`) and sets it through `System Events` via parameterized `osascript` arguments. It sets a static picture rather than driving live desktop playback.

</details>

<details>
<summary>Why do some wallpapers fall back to the preview image?</summary>

Embedded MP4 streams inside `TEXB0003` (`ftypisom...avc1`) are video payloads rather than still textures, so the decoder skips them and keeps the preview image without failing. `.gif` previews are never written directly because Antigravity themes do not support `.gif`.

</details>

<details>
<summary>What are Antigravity's theme host limits?</summary>

Theme JSON cannot remove the frosted pill behind the Home greeting text or change the conversation prose `max-width`. Set `chatLayout` to `aligned` if you want the chat wallpaper to line up with the composer width instead of filling the window. On Linux, color sampling and JPEG re-encoding fall back to `schemecolor` and static file copies.

</details>

## Security & local-only policy

- Blocks `steam://`, `http(s)://`, path traversal, and paths outside discovered local wallpaper roots.
- Rejects `<!DOCTYPE`, `<!ENTITY`, `<script`, `<foreignObject`, inline event handlers, `javascript:`, and external URLs in SVGs before writing assets.
- Sends `GEMINI_API_KEY` only in the `x-goog-api-key` HTTP header when configured.
- Does not commit or bundle wallpaper binaries, `state/`, or `dist/`.

## Contributing

Run `npm run build && npm test` before opening a pull request. Bug reports and feature requests can use the templates under `.github/ISSUE_TEMPLATE/`.

## License

MIT — see [LICENSE](./LICENSE). No Wallpaper Engine artwork is included in this repository.
