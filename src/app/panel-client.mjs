import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";

const I18N = {
  zh: {
    htmlLang: "zh-CN",
    title: "WE 壁纸面板",
    subtitle: "应用时会同时更新 WE Companion 与 WE 1:1 Clone 两个预设",
    dirtyBadge: "有未应用更改",
    savedBadge: "已与双预设同步",
    langAuto: "自动",
    langZh: "中文",
    langEn: "EN",
    followCurrent: "跟随 WE 当前壁纸",
    currentPrefix: "当前: ",
    followCurrentPrefix: "跟随当前: ",
    wallpaperFallback: "壁纸 ",
    searchPlaceholder: "搜索标题 / ID / 标签（本机壁纸）",
    filterAll: "全部",
    filterImported: "已导入",
    importBtn: "+ 导入图片",
    statusImporting: "正在分析图片配色并匹配动效…",
    statusImported: (title, style) => `已导入「${title}」，已根据色彩自动匹配动效：${style}`,
    statusImportFail: "导入失败：",
    emptyWallpapers: "未找到匹配的本地壁纸",
    resetBtn: "重置默认",
    applyBtn: "应用更新",
    tabHome: "首页新对话",
    tabChat: "对话页面",
    ratioNarrow: "窄栏",
    mockGreeting: "今天想构建什么？",
    mockHomePlaceholder: "输入任务或拖入文件…",
    mockUserMsg: "看看当前壁纸融合与文字可读性",
    mockAssistantMsg: "拖动滑块即可实时预览透明度、动效与窗口比例变化；点击「应用更新」会同时刷新 WE Companion 和 WE 1:1 Clone 两个主题预设。",
    mockChatPlaceholder: "继续对话…",
    cardModeTitle: "模式与透明度",
    previewSchemeLabel: "当前预览方案（应用时双方案都会更新）",
    modeClone: "一比一复刻",
    modeCompanion: "风格联动",
    cardOpacity: "输入框 / 打字框透明度",
    sidebarOpacity: "侧边栏透明度",
    sidebarLimitHint: "注：Antigravity 原生主题不在侧边栏后方绘制壁纸，此滑块调节侧边栏与底色融合度；若想在侧边栏也显示壁纸，可在网页面板「通用应用」按需勾选 Antigravity。",
    homeOpacity: "首页壁纸透明度",
    chatOpacity: "对话背景透明度",
    chatColumnOpacity: "对话柔雾强度",
    cardMotionTitle: "动效与对话布局",
    motionEnabled: "启用总动效",
    motionIntensity: "首页/总动效强度",
    chatBackgroundEnabled: "保留对话背景",
    chatMotionEnabled: "启用对话独立动效",
    chatMotionIntensity: "对话动效强度",
    chatEffectStyleLabel: "对话动效风格",
    styleAurora: "极光流光",
    styleParticles: "星尘光斑",
    styleStreams: "光带掠影",
    styleMinimal: "极简微光",
    chatLayoutLabel: "对话背景布局",
    layoutFullscreen: "全屏铺满",
    layoutAligned: "对齐输入框",
    cardFrameTitle: "构图与缩放（一比一复刻）",
    qualityLabel: "清晰度方案",
    qualityHd: "高清动效 (1080p)",
    qualityUltra: "超清原画 (4K)",
    fitLabel: "适配模式",
    fitContain: "原比例",
    fitCover: "铺满裁切",
    scaleEnabled: "允许缩放原图",
    zoom: "缩放比例",
    focusX: "水平显示区域",
    focusY: "垂直显示区域",
    switchDesktop: "应用时同步切换桌面 WE 壁纸",
    statusLoading: "正在加载当前壁纸与实时预览…",
    statusResetting: "正在恢复默认参数预览…",
    statusResetDone: "已加载默认参数预览，点击「应用更新」同时刷新两个预设。",
    statusApplying: "正在同时更新 WE Companion 与 WE 1:1 Clone 两个主题预设…",
    statusApplyFail: "应用失败：",
    statusApplyErr: "应用异常：",
    statusDesktopSwitched: " | 已同步切换桌面 WE 壁纸",
    statusApplied: (extra, desk, note) =>
      `已同时更新 WE Companion（风格联动）和 WE 1:1 Clone（一比一复刻）${extra}${desk}。\n可在 Settings > Appearance > Preset 随时在两个预设间一键切换。${note}`,
    statusPreviewFail: "预览生成失败：",
    statusPreviewErr: "预览请求异常：",
    statusPreviewClone: "WE 1:1 Clone 预览",
    statusPreviewCompanion: "WE Companion 预览",
    statusSourcePrefix: " | 原画 ",
    statusInitFail: "面板初始化失败：",
    unknownError: "未知错误"
  },
  en: {
    htmlLang: "en",
    title: "WE Wallpaper Panel",
    subtitle: "Apply updates both WE Companion and WE 1:1 Clone presets together",
    dirtyBadge: "Unsaved changes",
    savedBadge: "Synced to both presets",
    langAuto: "Auto",
    langZh: "中文",
    langEn: "EN",
    followCurrent: "Follow active WE wallpaper",
    currentPrefix: "Active: ",
    followCurrentPrefix: "Follow active: ",
    wallpaperFallback: "Wallpaper ",
    searchPlaceholder: "Search title / ID / tags (local only)",
    filterAll: "All",
    filterImported: "Imported",
    importBtn: "+ Import Image",
    statusImporting: "Sampling colors and matching motion…",
    statusImported: (title, style) => `Imported "${title}" with color-matched motion: ${style}`,
    statusImportFail: "Import failed: ",
    emptyWallpapers: "No matching local wallpapers found",
    resetBtn: "Reset defaults",
    applyBtn: "Apply updates",
    tabHome: "Home",
    tabChat: "Chat",
    ratioNarrow: "Narrow",
    mockGreeting: "What shall we build today?",
    mockHomePlaceholder: "Type a task or drop files…",
    mockUserMsg: "Check wallpaper blend and text contrast",
    mockAssistantMsg: "Drag any slider to preview opacity, motion, and window ratios live. Clicking Apply updates both WE Companion and WE 1:1 Clone.",
    mockChatPlaceholder: "Continue conversation…",
    cardModeTitle: "Mode & Opacity",
    previewSchemeLabel: "Preview preset (Apply updates both)",
    modeClone: "1:1 Clone",
    modeCompanion: "Style Companion",
    cardOpacity: "Composer / card opacity",
    sidebarOpacity: "Sidebar opacity",
    sidebarLimitHint: "Note: Antigravity's native theme doesn't render wallpapers behind the sidebar; this adjusts sidebar tint blend. For wallpaper over the sidebar, opt in to Antigravity under Any App in the web panel.",
    homeOpacity: "Home wallpaper opacity",
    chatOpacity: "Chat background opacity",
    chatColumnOpacity: "Chat soft-veil opacity",
    cardMotionTitle: "Motion & Chat Layout",
    motionEnabled: "Enable master motion",
    motionIntensity: "Home / master intensity",
    chatBackgroundEnabled: "Keep chat background",
    chatMotionEnabled: "Enable independent chat motion",
    chatMotionIntensity: "Chat motion intensity",
    chatEffectStyleLabel: "Chat effect style",
    styleAurora: "Aurora motes",
    styleParticles: "Particles",
    styleStreams: "Light streams",
    styleMinimal: "Minimal",
    chatLayoutLabel: "Chat background layout",
    layoutFullscreen: "Fullscreen",
    layoutAligned: "Aligned to input",
    cardFrameTitle: "Framing & Zoom (1:1 Clone)",
    qualityLabel: "Quality mode",
    qualityHd: "HD Animated (1080p)",
    qualityUltra: "Ultra HD (4K)",
    fitLabel: "Fit mode",
    fitContain: "Original ratio",
    fitCover: "Fill & crop",
    scaleEnabled: "Allow image zoom",
    zoom: "Zoom",
    focusX: "Horizontal focus",
    focusY: "Vertical focus",
    switchDesktop: "Also switch desktop WE wallpaper on Apply",
    statusLoading: "Loading active wallpaper and live preview…",
    statusResetting: "Loading default settings preview…",
    statusResetDone: "Loaded default preview. Click Apply updates to refresh both presets.",
    statusApplying: "Updating both WE Companion and WE 1:1 Clone presets…",
    statusApplyFail: "Apply failed: ",
    statusApplyErr: "Apply error: ",
    statusDesktopSwitched: " | desktop WE wallpaper switched",
    statusApplied: (extra, desk, note) =>
      `Updated both WE Companion and WE 1:1 Clone${extra}${desk}.\nSwitch between them anytime under Settings > Appearance > Preset.${note}`,
    statusPreviewFail: "Preview failed: ",
    statusPreviewErr: "Preview error: ",
    statusPreviewClone: "WE 1:1 Clone preview",
    statusPreviewCompanion: "WE Companion preview",
    statusSourcePrefix: " | source ",
    statusInitFail: "Panel initialization failed: ",
    unknownError: "unknown error"
  }
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "className") node.className = v;
    else if (k === "textContent") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const ch of Array.isArray(children) ? children : [children]) {
    if (ch === null || ch === undefined) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

function alphaHex(opacity) {
  const v = Math.max(0, Math.min(1, Number.isFinite(Number(opacity)) ? Number(opacity) : 1));
  return Math.round(v * 255).toString(16).padStart(2, "0");
}

function withAlpha(hex, opacity) {
  const base = String(hex || "#121b36").replace(/^#/, "").slice(0, 6);
  return `#${base}${alphaHex(opacity)}`;
}

function parseResult(result) {
  if (result?.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  const text = result?.content?.[0]?.text;
  if (typeof text === "string") {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  return null;
}

const state = {
  cloneModeEnabled: true,
  target: "",
  switchDesktop: false,
  wpQuery: "",
  wpTypeFilter: "all",
  wpOpen: false,
  hostLocale: "",
  systemLocale: "",
  visual: {
    language: "auto",
    motionEnabled: true,
    motionIntensity: 0.75,
    chatBackgroundEnabled: true,
    chatMotionEnabled: true,
    chatMotionIntensity: 0.85,
    chatEffectStyle: "aurora_motes",
    chatLayout: "fullscreen",
    qualityMode: "hd_animated",
    homeOpacity: 0.96,
    chatOpacity: 0.82,
    chatColumnOpacity: 0.12,
    cardOpacity: 0.12,
    sidebarOpacity: 0.68,
    fitMode: "contain",
    scaleEnabled: false,
    zoom: 1,
    focusX: 50,
    focusY: 50
  },
  wallpapers: [],
  currentWallpaper: null,
  seeds: null,
  preview: { homeDataUri: null, chatDataUri: null, chatColumnDataUri: null },
  lastPreviewMeta: null,
  cloneTier: null,
  fallbackNotice: null,
  tab: "home",
  ratio: "16-9",
  dirty: false,
  busy: false,
  previewSeq: 0,
  previewTimer: null
};

const refs = {};
const textRefs = [];
const app = new App({ name: "WE Wallpaper Panel", version: "0.2.0" }, {});

function resolveLang() {
  const pref = state.visual.language || "auto";
  if (pref === "zh" || pref === "en") return pref;
  const loc =
    state.hostLocale ||
    state.systemLocale ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en";
  return /^zh/i.test(loc) ? "zh" : "en";
}

function t() {
  return I18N[resolveLang()];
}

function bindText(node, key, attr = "textContent") {
  textRefs.push({ node, key, attr });
  node[attr] = t()[key];
  return node;
}

function setStatus(text, kind = "") {
  if (!refs.status) return;
  refs.status.textContent = text;
  refs.status.className = "status" + (kind ? " " + kind : "");
}

function formatPreviewStatus(data) {
  const s = t();
  const label = data.cloneModeEnabled ? s.statusPreviewClone : s.statusPreviewCompanion;
  const srcText =
    data.sourceInfo?.width && data.sourceInfo?.height
      ? `${s.statusSourcePrefix}${data.sourceInfo.width}×${data.sourceInfo.height}`
      : "";
  const tierInfo = data.cloneTier ? ` | tier=${data.cloneTier}` : "";
  const note = data.fallbackNotice ? `\n${data.fallbackNotice}` : "";
  return `${label} (${data.wallpaper?.title || ""}${srcText}${tierInfo})${note}`;
}

function updateDirtyBadge() {
  if (!refs.dirtyBadge || !refs.applyBtn) return;
  const s = t();
  if (state.dirty) {
    refs.dirtyBadge.textContent = s.dirtyBadge;
    refs.dirtyBadge.className = "badge dirty";
    refs.applyBtn.className = "primary dirty";
  } else {
    refs.dirtyBadge.textContent = s.savedBadge;
    refs.dirtyBadge.className = "badge saved";
    refs.applyBtn.className = "primary";
  }
}

function setGroupActive(groupRefs, activeValue) {
  if (!groupRefs) return;
  for (const [val, btn] of Object.entries(groupRefs)) {
    btn.className = val === String(activeValue) ? "active" : "";
  }
}

function makeSegmentedGroup(options, getValue, onPick) {
  const buttons = {};
  const wrap = el("div", { className: "pill-seg" });
  for (const opt of options) {
    const btn = el("button", {
      type: "button",
      textContent: opt.labelKey ? t()[opt.labelKey] : opt.label,
      onClick: () => {
        onPick(opt.value);
        setGroupActive(buttons, getValue());
      }
    });
    if (opt.labelKey) bindText(btn, opt.labelKey);
    buttons[String(opt.value)] = btn;
    wrap.appendChild(btn);
  }
  setGroupActive(buttons, getValue());
  return { wrap, buttons };
}

function getSelectedLabel() {
  const s = t();
  if (!state.target) {
    const cur = state.currentWallpaper;
    return cur ? `${s.currentPrefix}${cur.title}` : s.followCurrent;
  }
  const found = state.wallpapers.find((w) => w.id === state.target);
  return found ? `${found.title} (${found.type})` : `${s.wallpaperFallback}${state.target}`;
}

function renderWallpaperPickerList() {
  if (!refs.wpTriggerText || !refs.wpList) return;
  const s = t();
  refs.wpTriggerText.textContent = getSelectedLabel();
  setGroupActive(refs.wpFilterBtns, state.wpTypeFilter);
  refs.wpList.replaceChildren();

  const addItem = (value, title, tag) => {
    const btn = el("button", {
      type: "button",
      className: "wp-item" + (state.target === value ? " active" : ""),
      onClick: () => {
        state.target = value;
        state.wpOpen = false;
        refs.wpPop.className = "wp-pop";
        state.dirty = true;
        updateDirtyBadge();
        renderWallpaperPickerList();
        schedulePreview();
      }
    }, [
      el("span", { className: "wp-item-title", textContent: title }),
      el("span", { className: "wp-tag", textContent: tag })
    ]);
    refs.wpList.appendChild(btn);
  };

  const curTitle = state.currentWallpaper
    ? `${s.followCurrentPrefix}${state.currentWallpaper.title}`
    : s.followCurrent;
  addItem("", curTitle, "auto");

  const q = state.wpQuery.trim().toLowerCase();
  const filtered = (state.wallpapers || []).filter((w) => {
    if (state.wpTypeFilter !== "all") {
      if (state.wpTypeFilter === "imported") {
        if (w.source !== "imported" && !(w.tags || []).includes("imported")) return false;
      } else if (w.type !== state.wpTypeFilter) {
        return false;
      }
    }
    if (!q) return true;
    const hay = `${w.id} ${w.title} ${(w.tags || []).join(" ")}`.toLowerCase();
    return hay.includes(q);
  });

  if (filtered.length === 0) {
    refs.wpList.appendChild(el("div", { className: "status", textContent: s.emptyWallpapers }));
    return;
  }
  for (const w of filtered) {
    addItem(w.id, w.title, w.type || "unknown");
  }
}

function renderPreview() {
  if (!refs.stage) return;
  const v = state.visual;
  const s = t();
  const seeds = state.seeds || {
    background: "#0c132a",
    foreground: "#e7e9ee",
    primary: "#5a7eed",
    sidebar: "#0f172fad",
    card: "#121b361f",
    cardBorder: "#9aa9d612"
  };

  refs.stage.className =
    "stage" + (state.ratio === "4-3" ? " ratio-4-3" : state.ratio === "narrow" ? " ratio-narrow" : "");
  refs.stage.style.background = seeds.background || "#0c132a";
  refs.stage.replaceChildren();

  if (state.tab === "home" && state.preview.homeDataUri) {
    refs.stage.appendChild(
      el("img", {
        className: "stage-layer stage-home-mask",
        src: state.preview.homeDataUri,
        style: `opacity:${v.homeOpacity}`
      })
    );
  } else if (state.tab === "chat" && v.chatBackgroundEnabled) {
    if (v.chatLayout === "aligned") {
      if (state.preview.chatDataUri) {
        refs.stage.appendChild(
          el("div", { className: "stage-col", style: `opacity:${v.chatOpacity}` }, [
            el("img", {
              src: state.preview.chatDataUri,
              style: "object-fit:cover;width:100%;height:100%;border-radius:8px;"
            })
          ])
        );
      }
    } else {
      if (state.preview.chatDataUri) {
        refs.stage.appendChild(
          el("img", {
            className: "stage-layer",
            src: state.preview.chatDataUri,
            style: `opacity:${v.chatOpacity}`
          })
        );
      }
      if (state.preview.chatColumnDataUri && v.chatColumnOpacity > 0) {
        refs.stage.appendChild(
          el("div", { className: "stage-col", style: `opacity:${v.chatColumnOpacity}` }, [
            el("img", { src: state.preview.chatColumnDataUri })
          ])
        );
      }
    }
  }

  const sb = el("div", {
    className: "stage-sidebar",
    style: `background:${withAlpha(seeds.sidebar, v.sidebarOpacity)}`
  }, [
    el("div", { className: "sb-dot" }),
    el("div", { className: "sb-dot short" }),
    el("div", { className: "sb-dot" }),
    el("div", { className: "sb-dot short" })
  ]);
  refs.stage.appendChild(sb);

  const cardBg = withAlpha(seeds.card, v.cardOpacity);
  const borderCol =
    v.cardOpacity <= 0.01
      ? "transparent"
      : withAlpha(seeds.cardBorder || "#9aa9d6", Math.min(0.26, 0.04 + v.cardOpacity * 0.24));

  if (state.tab === "home") {
    refs.stage.appendChild(
      el("div", { className: "stage-ui" }, [
        el("div", {
          className: "home-pill",
          style: `color:${seeds.foreground}`,
          textContent: s.mockGreeting
        }),
        el("div", {
          className: "composer",
          style: `background:${cardBg};border-color:${borderCol};color:${seeds.foreground}`
        }, [
          el("span", { textContent: s.mockHomePlaceholder, style: "opacity:0.7" }),
          el("div", { className: "send-dot", style: `background:${seeds.primary}` })
        ])
      ])
    );
  } else {
    refs.stage.appendChild(
      el("div", { className: "stage-ui" }, [
        el("div", { className: "chat-stream" }, [
          el("div", {
            className: "user-bubble",
            style: `background:${cardBg};border-color:${borderCol};color:${seeds.foreground}`,
            textContent: s.mockUserMsg
          }),
          el("div", {
            className: "assistant-prose",
            style: `color:${seeds.foreground}`,
            textContent: s.mockAssistantMsg
          })
        ]),
        el("div", {
          className: "composer",
          style: `background:${cardBg};border-color:${borderCol};color:${seeds.foreground}`
        }, [
          el("span", { textContent: s.mockChatPlaceholder, style: "opacity:0.7" }),
          el("div", { className: "send-dot", style: `background:${seeds.primary}` })
        ])
      ])
    );
  }

  setGroupActive(refs.tabBtns, state.tab);
  setGroupActive(refs.ratioBtns, state.ratio);
}

function applyLanguage() {
  const s = t();
  document.documentElement.lang = s.htmlLang;
  document.title = s.title;
  for (const item of textRefs) {
    item.node[item.attr] = s[item.key];
  }
  setGroupActive(refs.langBtns, state.visual.language || "auto");
  updateDirtyBadge();
  renderWallpaperPickerList();
  renderPreview();
  if (state.lastPreviewMeta) {
    setStatus(formatPreviewStatus(state.lastPreviewMeta), state.dirty ? "warn" : "ok");
  }
}

function updateReadouts() {
  for (const k of [
    "cardOpacity",
    "sidebarOpacity",
    "homeOpacity",
    "chatOpacity",
    "chatColumnOpacity",
    "motionIntensity",
    "chatMotionIntensity"
  ]) {
    if (refs["v_" + k]) refs["v_" + k].textContent = Math.round(Number(state.visual[k]) * 100) + "%";
  }
  for (const k of ["focusX", "focusY"]) {
    if (refs["v_" + k]) refs["v_" + k].textContent = Math.round(Number(state.visual[k])) + "%";
  }
  if (refs.v_zoom) refs.v_zoom.textContent = Number(state.visual.zoom).toFixed(2) + "×";
}

function syncFormValues() {
  if (!refs.controlsBuilt) return;
  const v = state.visual;
  setGroupActive(refs.langBtns, v.language || "auto");
  setGroupActive(refs.modeBtns, state.cloneModeEnabled ? "exact_clone" : "style_companion");
  setGroupActive(refs.styleBtns, v.chatEffectStyle || "aurora_motes");
  setGroupActive(refs.layoutBtns, v.chatLayout || "fullscreen");
  setGroupActive(refs.qualityBtns, v.qualityMode || "hd_animated");
  setGroupActive(refs.fitBtns, v.fitMode || "contain");
  for (const key of [
    "cardOpacity",
    "sidebarOpacity",
    "homeOpacity",
    "chatOpacity",
    "chatColumnOpacity",
    "motionIntensity",
    "chatMotionIntensity",
    "zoom",
    "focusX",
    "focusY"
  ]) {
    if (refs[key] && v[key] !== undefined) refs[key].value = String(v[key]);
  }
  for (const key of ["motionEnabled", "chatBackgroundEnabled", "chatMotionEnabled", "scaleEnabled"]) {
    if (refs[key]) refs[key].checked = Boolean(v[key]);
  }
  if (refs.switchDesktop) refs.switchDesktop.checked = state.switchDesktop;
  updateReadouts();
  renderWallpaperPickerList();
  updateDirtyBadge();
}

async function requestPreview() {
  const seq = ++state.previewSeq;
  try {
    const res = await app.callServerTool({
      name: "app_preview_settings",
      arguments: {
        cloneModeEnabled: state.cloneModeEnabled,
        target: state.target || undefined,
        visual: state.visual
      }
    });
    if (seq !== state.previewSeq) return;
    const data = parseResult(res);
    if (!data || res?.isError) {
      setStatus(t().statusPreviewFail + (data?.error || t().unknownError), "err");
      return;
    }
    state.seeds = data.seeds || state.seeds;
    state.preview = data.preview || state.preview;
    state.cloneTier = data.cloneTier || null;
    state.fallbackNotice = data.fallbackNotice || null;
    state.lastPreviewMeta = data;
    renderPreview();
    setStatus(formatPreviewStatus(data), state.dirty ? "warn" : "ok");
  } catch (err) {
    if (seq === state.previewSeq) {
      setStatus(t().statusPreviewErr + (err?.message || String(err)), "err");
    }
  }
}

function schedulePreview() {
  clearTimeout(state.previewTimer);
  state.previewTimer = setTimeout(requestPreview, 240);
}

function makeRange(key, labelKey, min, max, step, instantOnly = false) {
  const valSpan = el("span", { className: "val" });
  const labelSpan = bindText(el("span"), labelKey);
  const input = el("input", {
    type: "range",
    min,
    max,
    step,
    onInput: () => {
      state.visual[key] = Number(input.value);
      state.dirty = true;
      updateReadouts();
      updateDirtyBadge();
      renderPreview();
      if (!instantOnly) schedulePreview();
    }
  });
  refs[key] = input;
  refs["v_" + key] = valSpan;
  return el("div", { className: "row" }, [
    el("div", { className: "label" }, [labelSpan, valSpan]),
    input
  ]);
}

function makeToggle(key, labelKey, instantOnly = false) {
  const input = el("input", {
    type: "checkbox",
    onChange: () => {
      state.visual[key] = Boolean(input.checked);
      state.dirty = true;
      updateDirtyBadge();
      renderPreview();
      if (!instantOnly) schedulePreview();
    }
  });
  refs[key] = input;
  return el("label", { className: "toggle" }, [bindText(el("span"), labelKey), input]);
}

function buildShell() {
  const root = document.getElementById("root");
  root.replaceChildren();
  textRefs.length = 0;

  refs.dirtyBadge = el("span", { className: "badge saved" });

  const langSeg = makeSegmentedGroup(
    [
      { value: "auto", labelKey: "langAuto" },
      { value: "zh", labelKey: "langZh" },
      { value: "en", labelKey: "langEn" }
    ],
    () => state.visual.language || "auto",
    (val) => {
      state.visual.language = val;
      state.dirty = true;
      applyLanguage();
    }
  );
  refs.langBtns = langSeg.buttons;

  // Custom dark-glass searchable wallpaper picker (zero native <select>)
  refs.wpTriggerText = el("span", { className: "wp-trigger-text" });
  const wpTrigger = el("button", {
    type: "button",
    className: "wp-trigger",
    onClick: (e) => {
      e.stopPropagation();
      state.wpOpen = !state.wpOpen;
      refs.wpPop.className = "wp-pop" + (state.wpOpen ? " open" : "");
      if (state.wpOpen) refs.wpSearch.focus();
    }
  }, [refs.wpTriggerText, el("span", { textContent: "▾" })]);

  refs.wpSearch = bindText(
    el("input", {
      type: "text",
      className: "wp-search",
      onInput: () => {
        state.wpQuery = refs.wpSearch.value;
        renderWallpaperPickerList();
      }
    }),
    "searchPlaceholder",
    "placeholder"
  );
  const wpFilterSeg = makeSegmentedGroup(
    [
      { value: "all", labelKey: "filterAll" },
      { value: "scene", label: "scene" },
      { value: "video", label: "video" },
      { value: "web", label: "web" },
      { value: "imported", labelKey: "filterImported" }
    ],
    () => state.wpTypeFilter,
    (val) => {
      state.wpTypeFilter = val;
      renderWallpaperPickerList();
    }
  );
  refs.wpFilterBtns = wpFilterSeg.buttons;
  refs.wpList = el("div", { className: "wp-list" });
  refs.wpPop = el("div", {
    className: "wp-pop",
    onClick: (e) => e.stopPropagation()
  }, [refs.wpSearch, wpFilterSeg.wrap, refs.wpList]);

  document.addEventListener("click", () => {
    if (state.wpOpen) {
      state.wpOpen = false;
      refs.wpPop.className = "wp-pop";
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.wpOpen) {
      state.wpOpen = false;
      refs.wpPop.className = "wp-pop";
    }
  });

  const wpPicker = el("div", { className: "wp-picker" }, [wpTrigger, refs.wpPop]);

  async function encodeFileForMcp(file) {
    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const rawB64 = rawDataUrl.split(",")[1] || "";
    const approxBytes = Math.floor((rawB64.length * 3) / 4);
    if (approxBytes <= 550 * 1024) {
      return { filename: file.name, dataBase64: rawB64 };
    }
    const img = await new Promise((resolve, reject) => {
      const node = new Image();
      node.onload = () => resolve(node);
      node.onerror = reject;
      node.src = rawDataUrl;
    });
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1280) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 720) * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.84, 0.72, 0.58]) {
      const b64 = canvas.toDataURL("image/jpeg", q).split(",")[1] || "";
      if (Math.floor((b64.length * 3) / 4) <= 640 * 1024) {
        return { filename: file.name.replace(/\.[^.]+$/, "") + ".jpg", dataBase64: b64 };
      }
    }
    return { filename: file.name.replace(/\.[^.]+$/, "") + ".jpg", dataBase64: canvas.toDataURL("image/jpeg", 0.5).split(",")[1] || "" };
  }

  refs.importFileInput = el("input", {
    type: "file",
    accept: ".png,.jpg,.jpeg,.webp",
    style: "display:none",
    onChange: async () => {
      const file = refs.importFileInput.files?.[0];
      if (!file) return;
      refs.importBtn.disabled = true;
      setStatus(t().statusImporting);
      try {
        const encoded = await encodeFileForMcp(file);
        const res = await app.callServerTool({
          name: "app_import_wallpaper",
          arguments: {
            filename: encoded.filename,
            title: file.name.replace(/\.[^.]+$/, ""),
            dataBase64: encoded.dataBase64
          }
        });
        const data = parseResult(res);
        if (!data || res?.isError || !data.wallpaper) {
          setStatus(t().statusImportFail + (data?.error || t().unknownError), "err");
          return;
        }
        state.wallpapers = [data.wallpaper, ...(state.wallpapers || []).filter((w) => w.id !== data.wallpaper.id)];
        state.target = data.wallpaper.id;
        if (data.recommendedMotion) {
          state.visual.chatEffectStyle = data.recommendedMotion.chatEffectStyle || state.visual.chatEffectStyle;
          state.visual.motionIntensity = data.recommendedMotion.motionIntensity ?? state.visual.motionIntensity;
          state.visual.chatMotionIntensity = data.recommendedMotion.chatMotionIntensity ?? state.visual.chatMotionIntensity;
          state.visual.motionEnabled = true;
          state.visual.chatMotionEnabled = true;
        }
        state.dirty = true;
        syncFormValues();
        await requestPreview();
        const styleName = data.recommendedMotion?.chatEffectStyle || state.visual.chatEffectStyle;
        setStatus(t().statusImported(data.wallpaper.title, styleName), "ok");
      } catch (err) {
        setStatus(t().statusImportFail + (err?.message || String(err)), "err");
      } finally {
        refs.importBtn.disabled = false;
        refs.importFileInput.value = "";
      }
    }
  });
  refs.importBtn = bindText(
    el("button", { type: "button", onClick: () => refs.importFileInput.click() }),
    "importBtn"
  );

  refs.resetBtn = bindText(
    el("button", {
      type: "button",
      onClick: async () => {
        clearTimeout(state.previewTimer);
        setStatus(t().statusResetting);
        const res = await app.callServerTool({
          name: "app_reset_settings",
          arguments: { target: state.target || undefined }
        });
        const data = parseResult(res);
        if (data && !res?.isError) {
          state.visual = { ...state.visual, ...(data.visual || {}) };
          state.seeds = data.seeds || state.seeds;
          state.preview = data.preview || state.preview;
          state.lastPreviewMeta = null;
          state.dirty = true;
          syncFormValues();
          applyLanguage();
          setStatus(t().statusResetDone, "warn");
        }
      }
    }),
    "resetBtn"
  );

  refs.applyBtn = bindText(
    el("button", {
      type: "button",
      className: "primary",
      onClick: async () => {
        if (state.busy) return;
        clearTimeout(state.previewTimer);
        state.busy = true;
        refs.applyBtn.disabled = true;
        setStatus(t().statusApplying);
        try {
          const res = await app.callServerTool({
            name: "app_apply_settings",
            arguments: {
              cloneModeEnabled: state.cloneModeEnabled,
              target: state.target,
              switchDesktop: Boolean(state.switchDesktop && state.target),
              visual: state.visual
            }
          });
          const data = parseResult(res);
          if (!data || res?.isError) {
            setStatus(t().statusApplyFail + (data?.fallbackNotice || data?.error || t().unknownError), "err");
            return;
          }
          state.dirty = false;
          updateDirtyBadge();
          const extra = data.cloneTier ? ` | cloneTier=${data.cloneTier}` : "";
          const desk = data.desktopSwitched ? t().statusDesktopSwitched : "";
          const note = data.fallbackNotice ? `\n${data.fallbackNotice}` : "";
          setStatus(t().statusApplied(extra, desk, note), "ok");
        } catch (err) {
          setStatus(t().statusApplyErr + (err?.message || String(err)), "err");
        } finally {
          state.busy = false;
          refs.applyBtn.disabled = false;
        }
      }
    }),
    "applyBtn"
  );

  const topbar = el("div", { className: "topbar" }, [
    el("div", { className: "brand" }, [
      el("div", { style: "display:flex;align-items:center;gap:8px;" }, [
        bindText(el("h1"), "title"),
        refs.dirtyBadge
      ]),
      bindText(el("div", { className: "sub" }), "subtitle")
    ]),
    el("div", { className: "actions" }, [langSeg.wrap, wpPicker, refs.importFileInput, refs.importBtn, refs.resetBtn, refs.applyBtn])
  ]);

  refs.tabBtns = {
    home: bindText(el("button", { type: "button", onClick: () => { state.tab = "home"; renderPreview(); } }), "tabHome"),
    chat: bindText(el("button", { type: "button", onClick: () => { state.tab = "chat"; renderPreview(); } }), "tabChat")
  };
  refs.ratioBtns = {
    "16-9": el("button", { type: "button", textContent: "16:9", onClick: () => { state.ratio = "16-9"; renderPreview(); } }),
    "4-3": el("button", { type: "button", textContent: "4:3", onClick: () => { state.ratio = "4-3"; renderPreview(); } }),
    narrow: bindText(el("button", { type: "button", onClick: () => { state.ratio = "narrow"; renderPreview(); } }), "ratioNarrow")
  };
  refs.stage = el("div", { className: "stage" });

  const previewCard = el("div", { className: "preview-card" }, [
    el("div", { className: "preview-bar" }, [
      el("div", { className: "seg" }, [refs.tabBtns.home, refs.tabBtns.chat]),
      el("div", { className: "seg" }, [refs.ratioBtns["16-9"], refs.ratioBtns["4-3"], refs.ratioBtns.narrow])
    ]),
    el("div", { className: "stage-wrap" }, [refs.stage])
  ]);

  const modeSeg = makeSegmentedGroup(
    [
      { value: "exact_clone", labelKey: "modeClone" },
      { value: "style_companion", labelKey: "modeCompanion" }
    ],
    () => (state.cloneModeEnabled ? "exact_clone" : "style_companion"),
    (val) => {
      state.cloneModeEnabled = val === "exact_clone";
      state.dirty = true;
      updateDirtyBadge();
      schedulePreview();
    }
  );
  refs.modeBtns = modeSeg.buttons;

  const styleSeg = makeSegmentedGroup(
    [
      { value: "aurora_motes", labelKey: "styleAurora" },
      { value: "particles", labelKey: "styleParticles" },
      { value: "streams", labelKey: "styleStreams" },
      { value: "minimal", labelKey: "styleMinimal" }
    ],
    () => state.visual.chatEffectStyle,
    (val) => {
      state.visual.chatEffectStyle = val;
      state.dirty = true;
      updateDirtyBadge();
      schedulePreview();
    }
  );
  refs.styleBtns = styleSeg.buttons;

  const layoutSeg = makeSegmentedGroup(
    [
      { value: "fullscreen", labelKey: "layoutFullscreen" },
      { value: "aligned", labelKey: "layoutAligned" }
    ],
    () => state.visual.chatLayout,
    (val) => {
      state.visual.chatLayout = val;
      state.dirty = true;
      updateDirtyBadge();
      renderPreview();
    }
  );
  refs.layoutBtns = layoutSeg.buttons;

  const qualitySeg = makeSegmentedGroup(
    [
      { value: "hd_animated", labelKey: "qualityHd" },
      { value: "ultra_hd", labelKey: "qualityUltra" }
    ],
    () => state.visual.qualityMode || "hd_animated",
    (val) => {
      state.visual.qualityMode = val;
      state.dirty = true;
      updateDirtyBadge();
      schedulePreview();
    }
  );
  refs.qualityBtns = qualitySeg.buttons;

  const fitSeg = makeSegmentedGroup(
    [
      { value: "contain", labelKey: "fitContain" },
      { value: "cover", labelKey: "fitCover" }
    ],
    () => state.visual.fitMode,
    (val) => {
      state.visual.fitMode = val;
      state.dirty = true;
      updateDirtyBadge();
      schedulePreview();
    }
  );
  refs.fitBtns = fitSeg.buttons;

  refs.switchDesktop = el("input", {
    type: "checkbox",
    onChange: () => {
      state.switchDesktop = Boolean(refs.switchDesktop.checked);
    }
  });

  const grid = el("div", { className: "grid" }, [
    el("section", { className: "card" }, [
      bindText(el("h2"), "cardModeTitle"),
      el("div", { className: "row" }, [el("div", { className: "label" }, [bindText(el("span"), "previewSchemeLabel")]), modeSeg.wrap]),
      makeRange("cardOpacity", "cardOpacity", 0, 1, 0.01, true),
      makeRange("sidebarOpacity", "sidebarOpacity", 0, 1, 0.01, true),
      bindText(el("div", { style: "font-size:10.5px;color:var(--fg-muted);margin-top:-3px;line-height:1.35;" }), "sidebarLimitHint"),
      makeRange("homeOpacity", "homeOpacity", 0.05, 1, 0.01, true),
      makeRange("chatOpacity", "chatOpacity", 0.05, 1, 0.01, true),
      makeRange("chatColumnOpacity", "chatColumnOpacity", 0, 1, 0.01, true)
    ]),
    el("section", { className: "card" }, [
      bindText(el("h2"), "cardMotionTitle"),
      makeToggle("motionEnabled", "motionEnabled"),
      makeRange("motionIntensity", "motionIntensity", 0, 1, 0.05),
      makeToggle("chatBackgroundEnabled", "chatBackgroundEnabled", true),
      makeToggle("chatMotionEnabled", "chatMotionEnabled"),
      makeRange("chatMotionIntensity", "chatMotionIntensity", 0, 1, 0.05),
      el("div", { className: "row" }, [el("div", { className: "label" }, [bindText(el("span"), "chatEffectStyleLabel")]), styleSeg.wrap]),
      el("div", { className: "row" }, [el("div", { className: "label" }, [bindText(el("span"), "chatLayoutLabel")]), layoutSeg.wrap])
    ]),
    el("section", { className: "card" }, [
      bindText(el("h2"), "cardFrameTitle"),
      el("div", { className: "row" }, [el("div", { className: "label" }, [bindText(el("span"), "qualityLabel")]), qualitySeg.wrap]),
      el("div", { className: "row" }, [el("div", { className: "label" }, [bindText(el("span"), "fitLabel")]), fitSeg.wrap]),
      makeToggle("scaleEnabled", "scaleEnabled"),
      makeRange("zoom", "zoom", 0.5, 3, 0.05),
      makeRange("focusX", "focusX", 0, 100, 1),
      makeRange("focusY", "focusY", 0, 100, 1),
      el("label", { className: "toggle" }, [bindText(el("span"), "switchDesktop"), refs.switchDesktop])
    ])
  ]);

  refs.status = el("div", { className: "status", textContent: t().statusLoading });
  refs.controlsBuilt = true;
  root.appendChild(topbar);
  root.appendChild(previewCard);
  root.appendChild(grid);
  root.appendChild(refs.status);
  syncFormValues();
  applyLanguage();
}

function hydrateState(payload) {
  if (!payload || typeof payload !== "object") return;
  if (typeof payload.cloneModeEnabled === "boolean") state.cloneModeEnabled = payload.cloneModeEnabled;
  if ("selectedTarget" in payload) state.target = payload.selectedTarget || "";
  if (typeof payload.systemLocale === "string") state.systemLocale = payload.systemLocale;
  if (payload.visual && typeof payload.visual === "object") {
    state.visual = { ...state.visual, ...payload.visual };
  }
  if (Array.isArray(payload.wallpapers)) state.wallpapers = payload.wallpapers;
  if (payload.currentWallpaper) state.currentWallpaper = payload.currentWallpaper;
  syncFormValues();
  applyLanguage();
}

app.ontoolinput = () => {};
app.ontoolresult = (result) => {
  const payload = parseResult(result);
  if (payload) {
    hydrateState(payload);
    schedulePreview();
  }
};
app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute("data-theme", ctx.theme === "light" ? "light" : "dark");
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (typeof ctx?.locale === "string") {
    state.hostLocale = ctx.locale;
    applyLanguage();
  }
};

async function boot() {
  buildShell();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute("data-theme", ctx.theme === "light" ? "light" : "dark");
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (typeof ctx?.locale === "string") {
    state.hostLocale = ctx.locale;
    applyLanguage();
  }

  try {
    const res = await app.callServerTool({ name: "app_get_panel_state", arguments: {} });
    const data = parseResult(res);
    if (data && !res?.isError) hydrateState(data);
  } catch {
    // continue to preview
  }
  await requestPreview();
}

boot().catch((err) => {
  setStatus(t().statusInitFail + (err?.message || String(err)), "err");
});
