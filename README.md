<div align="center">

# agy-we-wallpaper-bridge

Local Wallpaper Engine MCP bridge and in-app theme control panel for Antigravity (Windows & macOS).

[![CI](https://github.com/OwOKAIOwO/agy-we-wallpaper-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/OwOKAIOwO/agy-we-wallpaper-bridge/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue)
![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)
![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-success)
[![License](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

<br/>

<img src="./docs/images/panel-en.png" alt="WE Wallpaper Panel (English)" width="100%"/>

</div>

---

Reads Wallpaper Engine wallpapers already installed on your machine and writes them into an Antigravity theme plugin. It never downloads Workshop items or bundles wallpaper assets. Every time you click **Apply updates** in the panel, both presets (`WE Companion` and `WE 1:1 Clone`) are regenerated together, so you can switch between them anytime under `Settings > Appearance > Preset`.

## Modes & Preview

<img src="./docs/images/modes-comparison.png" alt="Mode comparison: WE Companion vs WE 1:1 Clone" width="100%"/>

| Preset / Quality | Output format | Resolution & limit | Motion | Fallback |
| :--- | :--- | :--- | :--- | :--- |
| `WE Companion` (`style_companion`) | Script-free animated SVG (`home`, `1440×1080` `chat`, `chatColumn`) | Vector (<= 512 KiB) | CSS drift, shimmer, motes (no volume bars) | `customSvg` → `GEMINI_API_KEY` → procedural SVG |
| `WE 1:1 Clone` (`hd_animated`) | JPEG inside animated SVG + blurred ambient wings | Up to 1080p JPEG (<= 365 KiB inside <= 512 KiB SVG) | CSS camera drift (when zoom enabled) + overlay motion | `direct_native` → `ai_approximate` → `static_fallback` |
| `WE 1:1 Clone` (`ultra_hd`) | Direct raster artwork + lightweight animated `chatColumn` | Up to 4K raster (<= 4 MiB) | Static artwork + optional chat veil motion | `static_fallback` → `failed_safe` |

`WE 1:1 Clone` extracts high-resolution textures directly from local `scene.pkg` / `.tex` files (`TEXV0005` / `TEXB0001–0004`). It reads embedded PNG/JPEG/WebP payloads directly and decodes LZ4 blocks, raw RGBA8888, and DXT1/DXT3/DXT5 textures to PNG in pure Node.js (`node:zlib`, zero runtime dependencies). Decoded outputs are cached under gitignored `state/hd-cache/`. Embedded MP4 `.tex` streams and `.gif` previews fall back safely without writing unsupported files.

## How it works

```mermaid
flowchart LR
  A["Local WE folders (Steam / Open WE / WallpaperMachine / WE_WALLPAPERS_DIR)"] --> B[".tex Decoder (PNG/JPG/WebP, LZ4, RGBA, DXT1-5)"]
  A --> C["Platform Sampler (System.Drawing on Windows / sips on macOS)"]
  B --> D["Preset Generators (WE Companion + WE 1:1 Clone)"]
  C --> D
  D --> E["Antigravity Plugin (themes/*.json + In-App MCP Panel)"]
```

## Quick start

### Requirements

- Node.js `>= 22.0.0`
- **Windows**: Wallpaper Engine installed locally via Steam (auto-detected through the registry and `libraryfolders.vdf`, or set `WE_INSTALL_DIR`). Uses `System.Drawing` for color sampling and JPEG encoding.
- **macOS**: Uses built-in Apple `sips` for color sampling and JPEG resizing/encoding (Apple Silicon and Intel, no extra dependencies). Auto-scans `~/Library/Application Support/Steam`, `~/Documents/Open Wallpaper Engine`, and `~/Library/Application Support/WallpaperMachine/Library`. To use a `431960` folder copied from Windows, point `WE_WALLPAPERS_DIR` at it.

### Install

```bash
git clone https://github.com/OwOKAIOwO/agy-we-wallpaper-bridge.git
cd agy-we-wallpaper-bridge
npm install
npm run install:plugin
```

This builds `dist/panel-app.html` and installs the plugin into `~/.gemini/config/plugins/agy-we-wallpaper-theme/`. Restart or refresh MCP servers in Antigravity, then open **WE Wallpaper Panel** from the left sidebar, the side-pane `+` menu, or chat (`open_wallpaper_panel`). The panel includes live Home/Chat previews across `16:9`, `4:3`, and `Narrow` aspect ratios, a searchable dark-glass local wallpaper picker, and an `Auto / 中文 / EN` toggle that follows your host or system locale by default.

<details>
<summary>Option B: Standalone <code>mcp_config.json</code></summary>

Copy [mcp_config.example.json](./mcp_config.example.json) into your Antigravity `mcp_config.json` and replace `<ABSOLUTE_PATH_TO>` with your clone path. Keep the server key short (such as `"we"`) so combined `mcp_<plugin>_<server>_<tool>` names stay within Antigravity's 64-character limit.

```json
{
  "mcpServers": {
    "we": {
      "command": "node",
      "args": ["<ABSOLUTE_PATH_TO>/agy-we-wallpaper-bridge/src/mcp-server.mjs"]
    }
  }
}
```

</details>

### Environment variables

| Variable | Purpose |
| :--- | :--- |
| `WE_INSTALL_DIR` | Override the Wallpaper Engine install directory |
| `WE_WALLPAPERS_DIR` | Extra local wallpaper folder(s) (`;` on Windows, `:` on macOS/Linux) |
| `WE_BRIDGE_THEME_DIR` | Override the generated plugin directory (default: `~/.gemini/config/plugins/agy-we-wallpaper-theme`) |
| `WE_BRIDGE_STATE_PATH` | Override state file path (default: `./state/bridge-state.json`) |
| `WE_BRIDGE_CACHE_DIR` | Override decoded `.tex` cache directory (default: `./state/hd-cache`) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional Gemini REST generation for `style_companion` (sent via `x-goog-api-key` header) |

## MCP tools & CLI

| Tool | Purpose |
| :--- | :--- |
| `get_current_we_wallpaper` | Read active local wallpaper metadata, paths, `scene.pkg` summary, and size warnings |
| `list_we_wallpapers` | List local wallpapers (`source`, `type`, `query`, `limit`, `offset`) |
| `inspect_we_wallpaper` | Inspect PKGV entries, `scene.json` motion profile, and compatibility |
| `switch_we_wallpaper` | Switch Wallpaper Engine (Windows) or desktop picture via `osascript` (macOS) |
| `set_clone_mode` | Switch default target mode between `style_companion` and `exact_clone` |
| `set_background_settings` | Save opacity, motion, chat layout, quality, framing, and `language` (`auto` / `zh` / `en`) |
| `sync_companion_background` | Regenerate the chosen mode into the Antigravity theme plugin |
| `open_wallpaper_panel` | Open the in-app control panel with live preview and Apply |

```bash
npm run build           # Build single-file panel (dist/panel-app.html)
npm run install:plugin  # Build and install plugin + MCP config
npm run panel           # Standalone browser panel on http://127.0.0.1:43196
npm run probe           # Probe local WE install and texture formats
npm run sync:companion  # Sync WE Companion preset
npm run sync:clone      # Sync WE 1:1 Clone preset
npm test                # Run test suite
```

<details>
<summary>All <code>scripts/sync-companion.mjs</code> flags</summary>

`--mode <auto|style_companion|exact_clone>`, `--target <idOrPath>`, `--motion on|off`, `--intensity <0..1|off|subtle|medium|vivid|max>`, `--chat-bg on|off`, `--chat-motion on|off`, `--chat-intensity <0..1|preset>`, `--chat-style <aurora_motes|particles|streams|minimal>`, `--chat-layout <fullscreen|aligned>`, `--quality <hd_animated|ultra_hd>`, `--fit <contain|cover>`, `--scale on|off`, `--zoom <0.5..3>`, `--focus-x <0..100>`, `--focus-y <0..100>`, `--home-opacity <n>`, `--chat-opacity <n>`, `--chat-column-opacity <n>`, `--card-opacity <n>`, `--sidebar-opacity <n>`, `--dry-run`, `--json`.

</details>

## FAQ & known limits

<details>
<summary>How does macOS work without Wallpaper Engine's <code>config.json</code>?</summary>

When no `config.json` exists, the panel and sync tools pick your saved target or the first wallpaper discovered in Steam, Open Wallpaper Engine, WallpaperMachine, or `WE_WALLPAPERS_DIR`. Desktop switching on macOS extracts the highest-resolution still image (rejecting `.gif`) and sets it through `System Events` via parameterized `osascript` arguments (never string-interpolating paths). Note that macOS switching sets a static picture rather than driving live desktop playback.

</details>

<details>
<summary>How do I switch between WE Companion and WE 1:1 Clone?</summary>

Open `Settings > Appearance > Preset` in Antigravity. Both `WE Companion` and `WE 1:1 Clone` are written every time you click **Apply updates**, so switching does not require re-syncing.

</details>

<details>
<summary>Why do some wallpapers fall back to the preview image?</summary>

Embedded MP4 streams inside `TEXB0003` (`ftypisom...avc1`) are video payloads rather than still textures, so the decoder skips them and keeps the preview image without failing. `.gif` previews are never written directly because Antigravity themes do not support `.gif`.

</details>

<details>
<summary>What are Antigravity's theme host limits?</summary>

Theme JSON cannot remove the frosted pill behind the Home greeting text or change the conversation prose `max-width`. If you want the chat wallpaper to line up with the composer width instead of filling the window, set `chatLayout` to `aligned`. On Linux, color sampling and JPEG re-encoding fall back to `schemecolor` and static file copies.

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
