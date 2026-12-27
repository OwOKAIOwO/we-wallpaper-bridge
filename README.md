# agy-we-wallpaper-bridge

Local Wallpaper Engine MCP bridge and in-app theme control panel for Antigravity (Windows & macOS).

[English](#english) | [中文说明](#中文说明)

---

## English

This tool reads the Wallpaper Engine wallpapers already installed on your Windows PC and writes them into an Antigravity theme plugin. It never downloads Workshop items or bundles wallpaper assets. Every time you click Apply in the control panel, both presets (`WE Companion` and `WE 1:1 Clone`) are regenerated together so you can switch between them from `Settings > Appearance > Preset`.

### Two modes

Style Companion (`style_companion`, default) samples the active wallpaper's palette and motion metadata, then builds script-free animated SVGs for the home screen, chat background (`1440×1080` so aspect ratio holds across narrow and wide panes), and center chat veil. Hue-diverse accent selection keeps distinct highlights (such as blue and lavender) instead of collapsing into one shade. There are no volume/equalizer bars. It uses `customSvg`, an optional `GEMINI_API_KEY` (sent only in the `x-goog-api-key` header), or the built-in procedural SVG generator.

1:1 Clone (`exact_clone`) reads high-resolution textures straight out of local `scene.pkg` / `.tex` files (`TEXV0005` / `TEXB0001–0004`). It extracts embedded PNG, JPEG, and WebP images directly and decodes LZ4-compressed blocks, raw RGBA8888, and DXT1/DXT3/DXT5 textures to PNG in pure Node.js (`node:zlib`, zero runtime dependencies). Decoded outputs are cached under gitignored `state/hd-cache/`.

Two quality options are available for 1:1 Clone:
- `hd_animated` (default): encodes up to 1080p JPEG (`<= 365 KiB`) inside a CSS-animated SVG (`<= 512 KiB`) with blurred ambient wings.
- `ultra_hd`: writes up to 4K raster (`<= 4 MiB`) for the home and chat images plus a lightweight animated chat veil.

If a wallpaper cannot render directly, 1:1 Clone steps down through `direct_native` (safe `.svg` or animated `.webp`), then `ai_approximate` / `ultra_hd_raster`, then `static_fallback`. It never writes `.gif` files and stops with `failed_safe` when no usable image exists.

### Requirements

- Node.js `>= 22.0.0`
- Windows: Wallpaper Engine installed locally (discovered via Steam registry and `libraryfolders.vdf`, or override with `WE_INSTALL_DIR`). Uses `System.Drawing` for color sampling and JPEG encoding.
- macOS: Uses Apple's built-in `sips` for color sampling and JPEG resizing/encoding (works on Apple Silicon and Intel with no extra dependencies). Auto-scans Steam (`~/Library/Application Support/Steam`), Open Wallpaper Engine (`~/Documents/Open Wallpaper Engine`), and WallpaperMachine (`~/Library/Application Support/WallpaperMachine/Library`). If you copied a `431960` folder from Windows, point `WE_WALLPAPERS_DIR` at it. Desktop switching on macOS sets the extracted high-resolution still image through `System Events` (`osascript`).

On Linux, sampling and JPEG re-encoding fall back to `schemecolor` and static file copies.

### Quick start

Install dependencies and build/register the Antigravity plugin:

```bash
npm install
npm run install:plugin
```

This builds `dist/panel-app.html` and writes the plugin into `~/.gemini/config/plugins/agy-we-wallpaper-theme/`. Restart or refresh MCP servers in Antigravity, then open **WE Wallpaper Panel** from the left sidebar, the side-pane `+` menu, or chat (`open_wallpaper_panel`). The panel supports live preview, a searchable dark-glass picker for local wallpapers, and an `Auto / 中文 / EN` language switch that defaults to your host or system locale.

If you prefer a standalone MCP entry instead of `install:plugin`, copy [mcp_config.example.json](./mcp_config.example.json) into your Antigravity `mcp_config.json` and replace `<ABSOLUTE_PATH_TO>` with your clone path. Keep the server key short (such as `"we"`) so combined `mcp_<plugin>_<server>_<tool>` names stay within Antigravity's 64-character limit.

Optional environment variables:
- `WE_INSTALL_DIR`: override the Wallpaper Engine install directory
- `WE_WALLPAPERS_DIR`: extra local wallpaper folder(s) (separated by `;` on Windows or `:` on macOS/Linux), useful for copied `431960` folders
- `WE_BRIDGE_THEME_DIR`: override the generated plugin directory (default: `~/.gemini/config/plugins/agy-we-wallpaper-theme`)
- `WE_BRIDGE_STATE_PATH`: override state JSON path (default: `./state/bridge-state.json`)
- `WE_BRIDGE_CACHE_DIR`: override decoded `.tex` cache directory (default: `./state/hd-cache`)
- `GEMINI_API_KEY` / `GEMINI_MODEL`: optional Gemini REST generation for `style_companion`

### MCP tools

| Tool | Purpose |
| :--- | :--- |
| `get_current_we_wallpaper` | Read active local wallpaper metadata, paths, `scene.pkg` summary, and size warnings |
| `list_we_wallpapers` | List locally installed wallpapers (`source`, `type`, `query`, `limit`, `offset`) |
| `inspect_we_wallpaper` | Inspect a local wallpaper's PKGV table, `scene.json` motion profile, and compatibility |
| `switch_we_wallpaper` | Switch Wallpaper Engine to an installed local wallpaper (`dryRun` supported) |
| `set_clone_mode` | Switch default target mode between `style_companion` and `exact_clone` |
| `set_background_settings` | Save opacity, motion, chat layout, quality, framing, and `language` (`auto` / `zh` / `en`) |
| `sync_companion_background` | Regenerate the selected mode into the Antigravity theme plugin |
| `open_wallpaper_panel` | Open the in-app control panel with live preview and Apply |

### CLI commands

```bash
npm run build           # Build single-file panel (dist/panel-app.html)
npm run install:plugin  # Build and install plugin + MCP config
npm run panel           # Standalone browser panel on http://127.0.0.1:43196
npm run probe           # Probe local WE install and texture formats
npm run sync:companion  # Sync WE Companion preset
npm run sync:clone      # Sync WE 1:1 Clone preset
npm test                # Run test suite
```

Extra flags for `scripts/sync-companion.mjs`:
`--mode <auto|style_companion|exact_clone>`, `--target <idOrPath>`, `--motion on|off`, `--intensity <0..1|off|subtle|medium|vivid|max>`, `--chat-bg on|off`, `--chat-motion on|off`, `--chat-intensity <0..1|preset>`, `--chat-style <aurora_motes|particles|streams|minimal>`, `--chat-layout <fullscreen|aligned>`, `--quality <hd_animated|ultra_hd>`, `--fit <contain|cover>`, `--scale on|off`, `--zoom <0.5..3>`, `--focus-x <0..100>`, `--focus-y <0..100>`, `--home-opacity <n>`, `--chat-opacity <n>`, `--chat-column-opacity <n>`, `--card-opacity <n>`, `--sidebar-opacity <n>`, `--dry-run`, `--json`.

### Security and host limits

- Local-only: rejects `steam://`, `http(s)://`, path traversal, and paths outside discovered WE directories.
- SVG sanitization: blocks `<!DOCTYPE`, `<!ENTITY`, `<script`, `<foreignObject`, inline event handlers, `javascript:`, and external URLs before writing assets.
- Antigravity theme JSON cannot remove the frosted pill behind the home greeting text or alter the chat prose max width. Set `chatLayout` to `aligned` if you want the chat wallpaper column to match the composer width instead of filling the window.

---

## 中文说明

这个项目是一个只读本地 Wallpaper Engine 的 MCP 桥和 Antigravity 应用内控制面板（支持 Windows 和 macOS）。它不会拉取创意工坊，也不会在仓库里打包任何壁纸素材。在面板里点一次「应用更新」，会同时生成 `WE Companion`（风格联动）和 `WE 1:1 Clone`（一比一复刻）两个预设，方便在 `Settings > Appearance > Preset` 里随时切换。

### 两种模式

风格联动（`style_companion`，默认）会提取当前桌面壁纸的主色、高饱和强调色（避免蓝色和淡紫色被压成一个色系）以及动态节奏，生成无脚本的动态 SVG：首页背景避开 Antigravity 底部的渐隐遮罩，对话背景使用 `1440×1080` 比例避免窄栏/宽屏拉伸，中间柔雾列用嵌套 SVG 锁住光点比例。界面里不放音量条。生成方式按 `customSvg`、`GEMINI_API_KEY`（仅通过 `x-goog-api-key` 请求头发送）和内置程序化 SVG 的顺序回退。

一比一复刻（`exact_clone`）直接从本机 `scene.pkg` 或磁盘上的 `.tex` 文件（`TEXV0005` / `TEXB0001–0004`）提取高分辨率原图。除了直接取出内置 PNG/JPEG/WebP，还用纯 Node.js（`node:zlib`，零运行时依赖）实现了解码器，支持 LZ4 块解压、未压缩 RGBA8888 以及 DXT1/DXT3/DXT5 转 PNG，解码结果缓存在已忽略的 `state/hd-cache/`。

一比一复刻提供两档画质：
- `hd_animated`（默认）：把最高 1080p 的 JPEG（`<= 365 KiB`）嵌进带 CSS 动效和模糊延展边的 SVG（`<= 512 KiB`）。
- `ultra_hd`：直接使用最高 4K 的栅格图（`<= 4 MiB`）作为首页和对话背景，并保留轻量的动态柔雾层。

如果壁纸无法直载，复刻模式会按 `direct_native`（安全的 `.svg` 或动图 `.webp`）→ `ai_approximate` / `ultra_hd_raster` → `static_fallback` 三级降级；不会写入 `.gif`，找不到可用图片时返回 `failed_safe`。

### 环境要求

- Node.js `>= 22.0.0`
- Windows：已本地安装 Wallpaper Engine（自动读 Steam 注册表与 `libraryfolders.vdf`，也可通过 `WE_INSTALL_DIR` 指定），使用 `System.Drawing` 取色与编码 JPEG。
- macOS：直接调用系统自带的 `sips` 完成取色与 JPEG 缩放编码（支持 Apple Silicon 和 Intel，无额外依赖）。会自动扫描 Steam（`~/Library/Application Support/Steam`）、Open Wallpaper Engine（`~/Documents/Open Wallpaper Engine`）和 WallpaperMachine（`~/Library/Application Support/WallpaperMachine/Library`）；如果是从 Windows 拷贝过来的 `431960` 壁纸目录，把 `WE_WALLPAPERS_DIR` 指向它即可。macOS 上切换桌面壁纸会通过 `System Events`（`osascript`）设置提取出的高清静态图。

Linux 上取色与 JPEG 重编码会退回到 `schemecolor` 和静态复制。

### 安装与使用

```bash
npm install
npm run install:plugin
```

执行后会构建 `dist/panel-app.html`，并把插件安装到 `~/.gemini/config/plugins/agy-we-wallpaper-theme/`。重启或刷新 MCP 服务后，可以从左侧边栏、侧栏 `+` 菜单或对话（`open_wallpaper_panel`）打开 **WE 壁纸面板**。面板带实时预览、可搜索的暗色壁纸选择器，以及 `自动 / 中文 / EN` 语言切换（默认跟随宿主或系统语言）。

如果不想用一键安装脚本，也可以把 [mcp_config.example.json](./mcp_config.example.json) 的内容合进 Antigravity 的 `mcp_config.json`，替换 `<ABSOLUTE_PATH_TO>` 为本地路径。建议保留短服务名（例如 `"we"`），确保 `mcp_<plugin>_<server>_<tool>` 总长不超过 64 字符。

可选环境变量：
- `WE_INSTALL_DIR`：手动指定 Wallpaper Engine 安装目录
- `WE_WALLPAPERS_DIR`：追加本地壁纸目录（Windows 用 `;` 分隔，macOS/Linux 用 `:` 分隔），适合指向拷贝过来的 `431960` 目录
- `WE_BRIDGE_THEME_DIR`：覆盖生成的主题插件目录（默认 `~/.gemini/config/plugins/agy-we-wallpaper-theme`）
- `WE_BRIDGE_STATE_PATH`：覆盖状态文件路径（默认 `./state/bridge-state.json`）
- `WE_BRIDGE_CACHE_DIR`：覆盖 `.tex` 解码缓存目录（默认 `./state/hd-cache`）
- `GEMINI_API_KEY` / `GEMINI_MODEL`：可选，用于 `style_companion` 模式的 Gemini 接口生成

### MCP 工具

| 工具名 | 说明 |
| :--- | :--- |
| `get_current_we_wallpaper` | 读取当前激活的本地壁纸信息、路径、`scene.pkg` 摘要与体积告警 |
| `list_we_wallpapers` | 列出本机已安装壁纸（支持 `source`、`type`、`query`、`limit`、`offset`） |
| `inspect_we_wallpaper` | 检查单张本地壁纸的 PKGV 目录、`scene.json` 动效特征与兼容性 |
| `switch_we_wallpaper` | 切换 Wallpaper Engine 到本机已安装壁纸（支持 `dryRun`） |
| `set_clone_mode` | 切换默认模式（`style_companion` / `exact_clone`） |
| `set_background_settings` | 保存透明度、动效、对话布局、画质、构图缩放和 `language`（`auto` / `zh` / `en`） |
| `sync_companion_background` | 把指定模式重新写入 Antigravity 主题插件 |
| `open_wallpaper_panel` | 打开应用内可视化控制面板 |

### 常用命令

```bash
npm run build           # 构建单文件面板 dist/panel-app.html
npm run install:plugin  # 构建并安装插件与 MCP 配置
npm run panel           # 启动备用浏览器面板 http://127.0.0.1:43196
npm run probe           # 探测本地 WE 安装与贴图格式
npm run sync:companion  # 同步 WE Companion 预设
npm run sync:clone      # 同步 WE 1:1 Clone 预设
npm test                # 运行全部测试
```

`scripts/sync-companion.mjs` 常用参数与英文节相同。

### 安全与宿主限制

- 只读本地：拦截 `steam://`、`http(s)://`、目录穿越和 WE 根目录外的路径。
- SVG 过滤：写入前拦截 `<!DOCTYPE`、`<!ENTITY`、`<script`、`<foreignObject`、内联事件、`javascript:` 和外部 URL。
- 宿主限制：Antigravity 主题 JSON 无法去掉首页问候语后面的浅框，也无法改变对话正文的 `max-width`。如果想让对话背景和下方输入框对齐，把 `chatLayout` 设为 `aligned` 即可。

---

## License

MIT — see [LICENSE](./LICENSE). No Wallpaper Engine artwork is included in this repository.
