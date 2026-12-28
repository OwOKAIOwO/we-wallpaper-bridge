<div align="center">

# we-wallpaper-bridge

适用于 Antigravity 和 Codex（桌面端 & CLI）的本地 Wallpaper Engine MCP 桥与主题控制面板（支持 Windows 与 macOS）。

[![CI](https://github.com/OwOKAIOwO/we-wallpaper-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/OwOKAIOwO/we-wallpaper-bridge/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue)
![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)
![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-success)
[![License](https://img.shields.io/badge/license-MIT-lightgrey)](./LICENSE)

[English](./README.md) | **简体中文**

<br/>

<img src="./docs/images/panel-zh.png" alt="WE 壁纸面板（中文）" width="100%"/>

</div>

---

读取你本机已经安装的 Wallpaper Engine 壁纸，为 **Antigravity** 和 **OpenAI Codex（桌面端与 CLI）** 生成配套主题。项目不会拉取创意工坊，也不包含任何壁纸素材。

## 模式与效果对比

<img src="./docs/images/modes-comparison.png" alt="WE Companion 与 WE 1:1 Clone 对比" width="100%"/>

| 目标 / 预设 | 输出格式 | 分辨率与体积上限 | 动效 | 兜底策略 |
| :--- | :--- | :--- | :--- | :--- |
| Antigravity `WE Companion` | 无脚本动态 SVG（`home`、`1440×1080` `chat`、`chatColumn`） | 矢量（≤ 512 KiB） | CSS 流光、漂浮光斑、星尘（无音量条） | `customSvg` → `GEMINI_API_KEY` → 内置程序化 SVG |
| Antigravity `WE 1:1 Clone`（`hd_animated`） | 嵌有 JPEG 的动态 SVG + 模糊延展边 | 最高 1080p JPEG（≤ 365 KiB，总 SVG ≤ 512 KiB） | 可调缩放呼吸 + 叠加动效 | `direct_native` → `ai_approximate` → `static_fallback` |
| Antigravity `WE 1:1 Clone`（`ultra_hd`） | 原画位图直出 + 轻量动态 `chatColumn` | 最高 4K 位图（≤ 4 MiB） | 静态高清原画 + 可选对话柔雾动效 | `static_fallback` → `failed_safe` |
| Codex 桌面端（`codex-theme-v1`） | 导入字符串 + `we-companion-desktop.txt/json` | 配色方案（默认 `opaqueWindows: false`） | 依赖系统透明窗口透出桌面壁纸 | 自动匹配内置 `codeThemeId` |
| Codex CLI（`.tmTheme`） | `~/.codex/themes/` 下的 TextMate XML | 终端语法主题 | 无 | 在 `/theme` 中选择 `we-companion` |

在 Antigravity 面板里点一次 **应用更新**，会同时刷新 `WE Companion` 和 `WE 1:1 Clone` 两个预设，可在 `Settings > Appearance > Preset` 里随时切换。

`WE 1:1 Clone` 会直接读取本机 `scene.pkg` / `.tex`（`TEXV0005` / `TEXB0001–0004`）里的高分辨率贴图。除了直接取出内置 PNG/JPEG/WebP，还用纯 Node.js（`node:zlib`，零运行时依赖）实现了解码器，支持 LZ4 块解压、未压缩 RGBA8888 以及 DXT1/DXT3/DXT5 转 PNG；结果缓存在已忽略的 `state/hd-cache/`。内嵌 MP4 视频流的 `.tex` 和 `.gif` 预览图会安全回退，避免写入不支持的格式。

## 工作原理

```mermaid
flowchart LR
  A["本地壁纸目录 (Steam / Open WE / WallpaperMachine / WE_WALLPAPERS_DIR)"] --> B[".tex 解码器 (PNG/JPG/WebP, LZ4, RGBA, DXT1-5)"]
  A --> C["平台取色与编码 (Windows System.Drawing / macOS sips)"]
  B --> D["Antigravity 生成器 (WE Companion + WE 1:1 Clone)"]
  C --> D
  C --> E["Codex 生成器 (codex-theme-v1 + .tmTheme)"]
  D --> F["Antigravity 插件 (themes/*.json + 应用内面板)"]
  E --> G["Codex 本地插件市场 + Web 面板 (127.0.0.1)"]
```

## 快速开始

### 环境要求

- Node.js `>= 22.0.0`
- **Windows**：已本地安装 Wallpaper Engine（通过注册表和 `libraryfolders.vdf` 自动识别，也可设 `WE_INSTALL_DIR`）；取色和 JPEG 编码调用 `System.Drawing`。
- **macOS**：直接调用系统自带的 `sips` 完成取色和 JPEG 缩放编码（支持 Apple Silicon 和 Intel，无额外依赖）；自动扫描 `~/Library/Application Support/Steam`、`~/Documents/Open Wallpaper Engine`（含沙盒容器目录）和 `~/Library/Application Support/WallpaperMachine/Library`。如果是从 Windows 拷贝过来的 `431960` 壁纸目录，把 `WE_WALLPAPERS_DIR` 指向它即可。
  - **macOS 一键部署**：运行 `npm run setup:macos`（或 `bash scripts/setup-macos.sh`）即可自动安装 `WallpaperMachine`（优先 Homebrew，否则下载最新 Release DMG）、装好 Antigravity 与 Codex 插件、编译原生 Swift 毛玻璃悬浮条与鼠标穿透透明壁纸叠加层（`scripts/macos/WEWallpaperBridgeHelper.swift`）、注册 `LaunchAgent` 并执行 `probe`。可选 `--engine open-we`、`--steamcmd`、`--no-floater` 或 `--dry-run`。

### 接入 Antigravity

```bash
git clone https://github.com/OwOKAIOwO/we-wallpaper-bridge.git
cd we-wallpaper-bridge
npm install
npm run install:plugin
```

执行后会构建 `dist/panel-app.html` 并安装到 `~/.gemini/config/plugins/agy-we-wallpaper-theme/`。重启或刷新 MCP 服务后，可以从左侧边栏、侧栏 `+` 菜单或对话（`open_wallpaper_panel`）打开 **WE 壁纸面板**。面板支持 `16:9` / `4:3` / `窄栏` 实时预览、可搜索的暗色本地壁纸选择器，以及默认跟随系统/宿主语言的 `自动 / 中文 / EN` 切换。

<details>
<summary>手动配置 <code>mcp_config.json</code></summary>

把 [mcp_config.example.json](./mcp_config.example.json) 的内容合并进 Antigravity 的 `mcp_config.json`，把 `<ABSOLUTE_PATH_TO>` 替换为你的本地路径。建议保留短服务名（如 `"we"`），确保 `mcp_<plugin>_<server>_<tool>` 总长不超过 64 字符。

</details>

### 接入 Codex（桌面端与 CLI）

```bash
npm install
npm run install:codex
npm run sync:codex
```

`install:codex` 会在 `~/.codex/local-marketplaces/we-wallpaper-bridge/` 生成本地插件市场，并在检测到本机 `codex` 命令时自动注册（加 `-- --no-register` 可只生成文件）。

- **绑定 Codex 启动的悬浮窗（推荐）**：运行一次 `npm run install:floater`。Windows 上会以无黑框模式加入开机启动，生成一个常驻托盘与置顶悬浮胶囊（`WE 壁纸`）：Codex 桌面端打开时自动出现，关闭时自动隐藏；单击直接以无地址栏的独立应用窗口打开控制面板，右键可一键同步并复制主题（`npm run uninstall:floater` 可卸载）。想立刻看到悬浮窗可运行 `npm run codex:floater`，想一起拉起 Codex 和悬浮窗可运行 `npm run codex:launch`。
- **纯鼠标可视化面板**：在 Codex 里点一下 **WE Wallpaper Bridge** 的默认快捷提示（或调用 `open_wallpaper_panel({ openBrowser: true, client: "codex" })`），会直接打开本机 `127.0.0.1` 控制面板。点击 **+ 导入壁纸** 用鼠标选本地 PNG/JPEG/WebP（存入已忽略的 `state/imported/`），在实时透明预览里用鼠标调颜色、对比度、透明度和语法基线，再点 **一键应用并复制**。Codex CLI 主题和可选的桌面壁纸会自动生效，同时 `codex-theme-v1:...` 自动写入剪贴板，去 Codex 桌面端 `Settings > Appearance > Dark/Light Theme > Import` 右键点「粘贴」即可，全程无需键盘。
- **命令行方式**：运行 `npm run sync:codex`（或加 `-- --apply-cli` 自动把 `[tui] theme = "we-companion"` 写进 `~/.codex/config.toml`）。

### 环境变量

| 变量名 | 说明 |
| :--- | :--- |
| `WE_INSTALL_DIR` | 手动指定 Wallpaper Engine 安装目录 |
| `WE_WALLPAPERS_DIR` | 追加本地壁纸目录（Windows 用 `;` 分隔，macOS/Linux 用 `:` 分隔） |
| `WE_BRIDGE_THEME_DIR` | 覆盖 Antigravity 插件目录（默认 `~/.gemini/config/plugins/agy-we-wallpaper-theme`） |
| `WE_BRIDGE_STATE_PATH` | 覆盖状态文件路径（默认 `./state/bridge-state.json`） |
| `WE_BRIDGE_CACHE_DIR` | 覆盖 `.tex` 解码缓存目录（默认 `./state/hd-cache`） |
| `CODEX_HOME` | 覆盖 Codex 配置目录（默认 `~/.codex`） |
| `CODEX_CLI_PATH` | 手动指定 `codex` 可执行文件路径 |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | 可选，用于 `style_companion` 模式的 Gemini 接口生成（`x-goog-api-key` 请求头） |

## MCP 工具与命令行

| 工具名 | 说明 |
| :--- | :--- |
| `get_current_we_wallpaper` | 读取当前激活的本地壁纸信息、路径、`scene.pkg` 摘要与体积告警 |
| `list_we_wallpapers` | 列出本机已安装壁纸（支持 `source`、`type`、`query`、`limit`、`offset`） |
| `inspect_we_wallpaper` | 检查单张本地壁纸的 PKGV 目录、`scene.json` 动效特征与兼容性 |
| `switch_we_wallpaper` | 切换壁纸（Windows 调 WE CLI，macOS 调 `osascript` 设置高清静态桌面图） |
| `set_clone_mode` | 切换 Antigravity 默认模式（`style_companion` / `exact_clone`） |
| `set_background_settings` | 保存透明度、动效、对话布局、画质、构图缩放和 `language`（`auto` / `zh` / `en`） |
| `sync_companion_background` | 重新生成指定的 Antigravity 预设 |
| `sync_codex_theme` | 生成 Codex 桌面端 `codex-theme-v1` 和 CLI `.tmTheme` 主题 |
| `open_wallpaper_panel` | 打开 Antigravity 应用内可视化控制面板 |

```bash
npm run build           # 构建单文件 Antigravity 面板 dist/panel-app.html
npm run install:plugin  # 构建并安装 Antigravity 插件
npm run install:codex   # 安装并注册本地 Codex 插件市场
npm run install:floater # 绑定悬浮窗与托盘到 Codex 启动
npm run codex:floater   # 立即显示悬浮窗
npm run codex:launch    # 同时启动 Codex 与悬浮窗
npm run panel           # 启动 Antigravity + Codex 通用 Web 面板 http://127.0.0.1:43196
npm run probe           # 探测本地 WE 安装与贴图格式
npm run sync:companion  # 同步 Antigravity WE Companion 预设
npm run sync:clone      # 同步 Antigravity WE 1:1 Clone 预设
npm run sync:codex      # 生成 Codex 桌面端与 CLI 主题
npm test                # 运行全部测试
```

<details>
<summary>查看 <code>scripts/sync-companion.mjs</code> 和 <code>scripts/sync-codex.mjs</code> 全部参数</summary>

`sync-companion.mjs`：`--mode <auto|style_companion|exact_clone>`, `--target <idOrPath>`, `--motion on|off`, `--intensity <0..1|off|subtle|medium|vivid|max>`, `--chat-bg on|off`, `--chat-motion on|off`, `--chat-intensity <0..1|preset>`, `--chat-style <aurora_motes|particles|streams|minimal>`, `--chat-layout <fullscreen|aligned>`, `--quality <hd_animated|ultra_hd>`, `--fit <contain|cover>`, `--scale on|off`, `--zoom <0.5..3>`, `--focus-x <0..100>`, `--focus-y <0..100>`, `--home-opacity <n>`, `--chat-opacity <n>`, `--chat-column-opacity <n>`, `--card-opacity <n>`, `--sidebar-opacity <n>`, `--dry-run`, `--json`。

`sync-codex.mjs`：`--target <idOrPath>`, `--monitor <Monitor0>`, `--variant <auto|dark|light>`, `--code-theme <auto|id>`, `--contrast <0..100>`, `--opaque`, `--translucent`, `--no-cli-theme`, `--apply-cli`, `--dry-run`, `--json`。

</details>

## 常见问题与宿主限制

<details>
<summary>为什么 Codex 桌面端不直接嵌入动态 SVG 壁纸？</summary>

OpenAI Codex 桌面端目前没有开放原生的背景图/SVG 主题插件接口。为了不修改 Codex 安装包或注入外部脚本，本项目采用官方支持的 `codex-theme-v1` 导入协议，默认开启 `opaqueWindows: false`（透出桌面 Wallpaper Engine 壁纸），并同步生成 Codex CLI 使用的 `.tmTheme` 文件。

</details>

<details>
<summary>macOS 上没有 Windows 版 <code>config.json</code> 怎么用？</summary>

未找到 `config.json` 时，面板和同步命令会自动使用你上次保存的目标，或者扫描到的第一张本地壁纸（Steam / Open Wallpaper Engine / WallpaperMachine / `WE_WALLPAPERS_DIR`）。在 macOS 上切换桌面壁纸会提取高清静态图（拒绝 `.gif`），再通过参数化 `osascript` 调用 `System Events` 设置；不会替代动态桌面播放器。

</details>

<details>
<summary>为什么少数壁纸会回退到预览图？</summary>

部分 `TEXB0003` 文件里嵌的是 MP4 视频流（`ftypisom...avc1`），不是静态贴图，解码器会直接跳过并回退预览图。`.gif` 预览图则因为 Antigravity 主题不支持动图 GIF 而不会原样写入。

</details>

<details>
<summary>Antigravity 宿主本身有哪些限制？</summary>

主题 JSON 无法去掉首页问候语后面的浅框，也无法改变对话正文的 `max-width`。如果想让对话背景和下方输入框宽度对齐而不是铺满全屏，把 `chatLayout` 设为 `aligned` 即可。在 Linux 上取色与 JPEG 重编码会退回到 `schemecolor` 和静态复制。

</details>

## 安全与本地策略

- 仅读取本地已发现的壁纸目录，拦截 `steam://`、`http(s)://` 和目录穿越路径。
- SVG 写入前拦截 `<!DOCTYPE`、`<!ENTITY`、`<script`、`<foreignObject`、内联事件、`javascript:` 和外部 URL。
- 配置 `GEMINI_API_KEY` 时只通过 `x-goog-api-key` 请求头传递。
- 仓库不提交壁纸二进制文件、`state/` 或 `dist/`。

## 参与贡献

提交 PR 前请运行 `npm run build && npm test`。Bug 反馈与功能建议可直接使用 `.github/ISSUE_TEMPLATE/` 中的模板。

## License

MIT — 详见 [LICENSE](./LICENSE)。仓库不含任何 Wallpaper Engine 壁纸素材。
