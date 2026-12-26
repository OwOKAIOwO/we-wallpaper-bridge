import { hexToRgb, hslToHex, rgbToHsl } from "./style-extractor.mjs";

export const SVG_MAX_BYTES = 524288;
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

const FORBIDDEN_PATTERNS = [
  { re: /<!DOCTYPE\b/i, reason: "DTD declarations (<!DOCTYPE) are forbidden" },
  { re: /<!ENTITY\b/i, reason: "XML entities (<!ENTITY) are forbidden" },
  { re: /<\s*script\b/i, reason: "<script> tags are forbidden" },
  { re: /<\s*foreignObject\b/i, reason: "<foreignObject> tags are forbidden" },
  { re: /\bon[a-z]+\s*=/i, reason: "Inline event handlers are forbidden" },
  { re: /javascript\s*:/i, reason: "javascript: URIs are forbidden" },
  { re: /url\s*\(\s*['"]?\s*https?:/i, reason: "External url(http/https) references are forbidden" },
  { re: /\b(?:xlink:)?href\s*=\s*['"]\s*https?:/i, reason: "External href(http/https) references are forbidden" }
];

function stripCodeFences(raw) {
  const trimmed = String(raw || "").trim();
  const fenced = trimmed.match(/^```(?:xml|svg)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export function validateAndSanitizeSvg(svgInput, options = {}) {
  if (typeof svgInput !== "string" || !svgInput.trim()) {
    return { valid: false, error: "SVG content is empty" };
  }
  let svg = stripCodeFences(svgInput);
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(svg)) {
      return { valid: false, error: rule.reason };
    }
  }

  const startIdx = svg.search(/<svg\b/i);
  const endIdx = svg.lastIndexOf("</svg>");
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return { valid: false, error: "Missing <svg>...</svg> root element" };
  }
  svg = svg.slice(startIdx, endIdx + 6);

  const openTagMatch = svg.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch || !/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(openTagMatch[0])) {
    return { valid: false, error: 'Root <svg> must declare xmlns="http://www.w3.org/2000/svg"' };
  }

  if (!options.skipReducedMotion && /@keyframes\b/i.test(svg) && !/prefers-reduced-motion/i.test(svg)) {
    const reducedCss = "@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }";
    if (/<style\b[^>]*>/i.test(svg)) {
      svg = svg.replace(/<\/style>/i, `\n${reducedCss}\n</style>`);
    } else {
      svg = svg.replace(openTagMatch[0], `${openTagMatch[0]}\n<style>${reducedCss}</style>`);
    }
  }

  const byteLength = Buffer.byteLength(svg, "utf8");
  if (byteLength > SVG_MAX_BYTES) {
    return { valid: false, error: `SVG exceeds Antigravity limit (${byteLength} B > ${SVG_MAX_BYTES} B)` };
  }

  return { valid: true, svg, byteLength };
}

export async function generateViaGeminiApi(styleProfile, options = {}) {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { ok: false, reason: "GEMINI_API_KEY not configured" };
  }
  const model = options.model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { ok: false, reason: "fetch API unavailable" };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: styleProfile.geminiPrompt }] }],
        generationConfig: { temperature: 0.7 }
      }),
      signal: AbortSignal.timeout(options.timeoutMs || 20000)
    });
    if (!res.ok) {
      return { ok: false, reason: `Gemini API HTTP ${res.status}` };
    }
    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("\n") || "";
    const validated = validateAndSanitizeSvg(text);
    if (!validated.valid) {
      return { ok: false, reason: `Gemini SVG invalid: ${validated.error}` };
    }
    return { ok: true, svg: validated.svg, byteLength: validated.byteLength, model };
  } catch (err) {
    return {
      ok: false,
      reason: `Gemini API request failed: ${err instanceof Error ? err.name : "error"}`
    };
  }
}

function hashSeed(input) {
  let h = 2166136261;
  const s = String(input || "we");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveColors(styleProfile) {
  const mode = styleProfile.mode === "light" ? "light" : "dark";
  const seeds = styleProfile.themeSeeds || {};
  const bg = seeds.background || (mode === "light" ? "#f4f7fb" : "#0b1322");
  const primary = seeds.primary || "#5ea1ff";
  const accents = Array.isArray(styleProfile.accents) && styleProfile.accents.length ? styleProfile.accents : [];
  const palette = Array.isArray(styleProfile.palette) && styleProfile.palette.length ? styleProfile.palette : [bg, primary];
  const baseRgb = hexToRgb(accents[0] || primary) || { r: 94, g: 161, b: 255 };
  const baseHsl = rgbToHsl(baseRgb.r, baseRgb.g, baseRgb.b);

  const vivid1 = accents[0] || hslToHex(baseHsl.h, Math.max(0.75, baseHsl.s), mode === "light" ? 0.52 : 0.62);
  const vivid2 = accents[1] || hslToHex((baseHsl.h + 34) % 360, 0.85, mode === "light" ? 0.56 : 0.68);
  const vivid3 = accents[2] || hslToHex((baseHsl.h - 30 + 360) % 360, 0.82, mode === "light" ? 0.5 : 0.6);
  const deepMid = palette[1] || hslToHex(baseHsl.h, 0.48, mode === "light" ? 0.88 : 0.19);
  const deepTail = palette[2] || hslToHex((baseHsl.h + 18) % 360, 0.44, mode === "light" ? 0.84 : 0.15);

  return { mode, bg, primary, vivid1, vivid2, vivid3, deepMid, deepTail };
}

export function resolveSurfaceMotion(visualOptions = {}, surface = "home") {
  const isChatSurface = surface === "chat" || surface === "chatColumn";
  const mainIntensity =
    typeof visualOptions.motionIntensity === "number" && Number.isFinite(visualOptions.motionIntensity)
      ? Math.max(0, Math.min(1, visualOptions.motionIntensity))
      : 0.75;
  const chatIntensity =
    typeof visualOptions.chatMotionIntensity === "number" && Number.isFinite(visualOptions.chatMotionIntensity)
      ? Math.max(0, Math.min(1, visualOptions.chatMotionIntensity))
      : 0.85;
  const rawIntensity = isChatSurface ? chatIntensity : mainIntensity;
  const enabled =
    visualOptions.motionEnabled !== false &&
    (!isChatSurface || visualOptions.chatMotionEnabled !== false) &&
    rawIntensity > 0;
  const effectStyle =
    typeof visualOptions.chatEffectStyle === "string" &&
    ["aurora_motes", "particles", "streams", "minimal"].includes(visualOptions.chatEffectStyle)
      ? visualOptions.chatEffectStyle
      : "aurora_motes";

  return {
    enabled,
    intensity: enabled ? rawIntensity : 0,
    effectStyle
  };
}

function buildChatColumnSvg(styleProfile, motion) {
  const c = resolveColors(styleProfile);
  const t = motion.intensity || 0.85;
  const baseDur = Math.max(3.6, 8.8 - t * 4.4);
  const rand = mulberry32(hashSeed(`${styleProfile.sourceWallpaper?.id || "we"}:chatCol`));

  const buildInnerSparkles = () => {
    if (motion.effectStyle === "streams") return "";
    const count = motion.effectStyle === "minimal" ? 4 : 8;
    const out = [];
    for (let i = 0; i < count; i++) {
      const cx = 12 + Math.round(rand() * 72);
      const cy = 70 + Math.round(rand() * 780);
      const r = (1.5 + rand() * 2.4).toFixed(1);
      const col = i % 3 === 0 ? c.vivid3 : i % 2 === 0 ? c.vivid2 : c.vivid1;
      const dur = (baseDur * (0.8 + rand() * 0.55)).toFixed(2);
      const delay = (rand() * baseDur).toFixed(2);
      const animStyle = motion.enabled
        ? ` style="animation-duration:${dur}s;animation-delay:-${delay}s"`
        : "";
      out.push(
        `<circle class="col-spark" cx="${cx}" cy="${cy}" r="${r}" fill="${col}" fill-opacity="${(0.32 + t * 0.24).toFixed(2)}"${animStyle}/>`
      );
    }
    return out.join("");
  };

  const styleBlock = motion.enabled
    ? `<style>
  @keyframes veilBreath {
    0%, 100% { opacity: 0.72; }
    50% { opacity: 1; }
  }
  @keyframes colSparkRise {
    0% { transform: translateY(18px) scale(0.75); opacity: 0.08; }
    40% { opacity: 0.85; }
    100% { transform: translateY(-${Math.round(80 + 80 * t)}px) scale(1.22); opacity: 0; }
  }
  .soft-veil { animation: veilBreath ${(baseDur * 1.35).toFixed(2)}s ease-in-out infinite; }
  .col-spark { transform-box: fill-box; transform-origin: center; animation: colSparkRise ${baseDur.toFixed(2)}s ease-out infinite; }
  @media (prefers-reduced-motion: reduce) {
    * { animation: none !important; transition: none !important; }
  }
</style>`
    : "";

  // Bell-curve horizontal veil fades strictly from 0% -> gentle tint -> 0% so no vertical edge seam ever appears.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" preserveAspectRatio="none">
<defs>
  <linearGradient id="softVeil" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${c.bg}" stop-opacity="0"/>
    <stop offset="14%" stop-color="${c.bg}" stop-opacity="0.18"/>
    <stop offset="50%" stop-color="${c.deepMid}" stop-opacity="0.24"/>
    <stop offset="86%" stop-color="${c.bg}" stop-opacity="0.18"/>
    <stop offset="100%" stop-color="${c.bg}" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="softTint" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${c.vivid1}" stop-opacity="0"/>
    <stop offset="22%" stop-color="${c.vivid1}" stop-opacity="0.06"/>
    <stop offset="50%" stop-color="${c.vivid3}" stop-opacity="0.08"/>
    <stop offset="78%" stop-color="${c.vivid2}" stop-opacity="0.06"/>
    <stop offset="100%" stop-color="${c.vivid2}" stop-opacity="0"/>
  </linearGradient>
</defs>
${styleBlock}
<rect width="1200" height="900" fill="url(#softVeil)"/>
<rect class="soft-veil" width="1200" height="900" fill="url(#softTint)"/>
<svg x="120" y="0" width="96" height="900" viewBox="0 0 96 900" preserveAspectRatio="xMinYMid slice">${buildInnerSparkles()}</svg>
<svg x="984" y="0" width="96" height="900" viewBox="0 0 96 900" preserveAspectRatio="xMaxYMid slice">${buildInnerSparkles()}</svg>
</svg>`;
}

export function generateProceduralCompanionSvg(styleProfile, surface = "home", visualOptions = {}) {
  const motion = resolveSurfaceMotion(visualOptions, surface);
  if (surface === "chatColumn") {
    const colSvg = buildChatColumnSvg(styleProfile, motion);
    const validated = validateAndSanitizeSvg(colSvg, { skipReducedMotion: !motion.enabled });
    if (!validated.valid) {
      throw new Error(`Generated chatColumn SVG failed validation: ${validated.error}`);
    }
    return validated;
  }

  const isChat = surface === "chat";
  const viewW = isChat ? 1440 : 1600;
  const viewH = isChat ? 1080 : 900; // Chat uses 4:3 balanced canvas to reduce resize crop across 16:9..3:4 panes.
  const c = resolveColors(styleProfile);
  const rand = mulberry32(hashSeed(`${styleProfile.sourceWallpaper?.id || "we"}:${surface}:${motion.effectStyle}`));
  const t = motion.intensity || 0.75;
  const style = isChat ? motion.effectStyle : "aurora_motes";

  const driftX = Math.round((isChat ? 120 : 110) + 145 * t);
  const driftY = Math.round((isChat ? 36 : 28) + 46 * t);
  const moteRise = Math.round((isChat ? 130 : 100) + 160 * t);
  const baseCycle = Math.max(3.6, Math.min(18, (Number(styleProfile.rhythm?.cycleSec) || 12) * (1.24 - 0.62 * t)));
  const flowDur = Math.max(2.3, 7.0 - 4.2 * t);
  const streakDur = Math.max(2.0, 5.8 - 3.4 * t);

  const orbOp = isChat ? 0.52 + 0.16 * t : 0.56 + 0.2 * t;
  const waveOp = isChat ? 0.42 + 0.18 * t : 0.44 + 0.22 * t;
  const strokeOp = isChat ? 0.52 + 0.22 * t : 0.55 + 0.25 * t;

  const moteBase = style === "particles" ? 58 : style === "streams" ? 18 : style === "minimal" ? 14 : isChat ? 44 : 32;
  const moteCount = Math.round(moteBase + (motion.enabled ? (style === "minimal" ? 4 : 18) * t : 0));
  const motes = [];
  for (let i = 0; i < moteCount; i++) {
    const cx = Math.round(rand() * viewW);
    const cy = Math.round(isChat ? 70 + rand() * 980 : 40 + rand() * 500);
    const r = (style === "particles" ? 2.2 : isChat ? 2.0 : 2.0) + rand() * (style === "particles" ? 4.4 : 3.6);
    const color = i % 3 === 0 ? c.vivid3 : i % 3 === 1 ? c.vivid1 : i % 5 === 0 ? c.vivid2 : "#f8fafc";
    const fillOp = (isChat ? 0.42 : 0.45) + rand() * 0.42;
    const dur = (baseCycle * (0.5 + rand() * 0.55)).toFixed(2);
    const delay = (rand() * baseCycle).toFixed(2);
    const animStyle = motion.enabled
      ? ` style="animation-duration:${dur}s;animation-delay:-${delay}s"`
      : "";
    motes.push(
      `<circle class="mote" cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${fillOp.toFixed(2)}"${animStyle}/>`
    );
  }

  const streakBase = style === "streams" ? 10 : style === "particles" ? 2 : style === "minimal" ? 0 : isChat ? 6 : 4;
  const streakCount = streakBase ? Math.round(streakBase + (motion.enabled ? 2 * t : 0)) : 0;
  const streaks = [];
  for (let i = 0; i < streakCount; i++) {
    const y = Math.round(isChat ? 110 + i * (900 / Math.max(1, streakCount)) + rand() * 40 : 48 + i * 76 + rand() * 24);
    const x1 = -180 - Math.round(rand() * 240);
    const len = 210 + Math.round(rand() * 190);
    const dur = (streakDur * (0.8 + rand() * 0.6)).toFixed(2);
    const delay = (rand() * streakDur).toFixed(2);
    const strokeCol = i % 3 === 0 ? c.vivid3 : i % 2 === 0 ? c.vivid2 : c.vivid1;
    const animStyle = motion.enabled
      ? ` style="animation-duration:${dur}s;animation-delay:-${delay}s"`
      : "";
    streaks.push(
      `<line class="streak" x1="${x1}" y1="${y}" x2="${x1 + len}" y2="${y - 46}" stroke="${strokeCol}" stroke-opacity="${(isChat ? 0.58 : 0.72).toFixed(2)}" stroke-width="${(2.4 + rand() * 1.8).toFixed(1)}" stroke-linecap="round"${animStyle}/>`
    );
  }

  const styleBlock = motion.enabled
    ? `<style>
  @keyframes driftLeft {
    0%, 100% { transform: translate(0px, 0px) scale(1); }
    50% { transform: translate(${driftX}px, -${driftY}px) scale(${(1.1 + 0.08 * t).toFixed(2)}); }
  }
  @keyframes driftRight {
    0%, 100% { transform: translate(0px, 0px) scale(1); }
    50% { transform: translate(-${driftX}px, ${driftY}px) scale(${(1.08 + 0.07 * t).toFixed(2)}); }
  }
  @keyframes ribbonGlide {
    0%, 100% { transform: translate(-${Math.round(driftX * 0.65)}px, 0px); }
    50% { transform: translate(${Math.round(driftX * 0.65)}px, -${Math.round(driftY * 0.65)}px); }
  }
  @keyframes flowDash {
    0% { stroke-dashoffset: 0; }
    100% { stroke-dashoffset: -760; }
  }
  @keyframes moteRise {
    0% { transform: translate(0px, 28px) scale(0.72); opacity: 0.14; }
    35% { opacity: 0.98; }
    100% { transform: translate(${Math.round(38 + 52 * t)}px, -${moteRise}px) scale(${(1.26 + 0.3 * t).toFixed(2)}); opacity: 0; }
  }
  @keyframes streakFly {
    0% { transform: translate(0px, 0px); opacity: 0; }
    12% { opacity: 0.96; }
    82% { opacity: 0.78; }
    100% { transform: translate(${viewW + 520}px, -310px); opacity: 0; }
  }
  .orb-a { transform-box: fill-box; transform-origin: center; animation: driftLeft ${baseCycle.toFixed(1)}s ease-in-out infinite; }
  .orb-b { transform-box: fill-box; transform-origin: center; animation: driftRight ${(baseCycle * 1.15).toFixed(1)}s ease-in-out infinite; }
  .ribbon-a { transform-box: fill-box; transform-origin: center; animation: ribbonGlide ${(baseCycle * 0.9).toFixed(1)}s ease-in-out infinite; }
  .ribbon-b { transform-box: fill-box; transform-origin: center; animation: ribbonGlide ${(baseCycle * 1.2).toFixed(1)}s ease-in-out infinite reverse; }
  .flow-a { stroke-dasharray: 240 520; animation: flowDash ${flowDur.toFixed(2)}s linear infinite; }
  .flow-b { stroke-dasharray: 200 560; animation: flowDash ${(flowDur * 1.18).toFixed(2)}s linear infinite reverse; }
  .mote { transform-box: fill-box; transform-origin: center; animation: moteRise ${(baseCycle * 0.7).toFixed(1)}s ease-out infinite; }
  .streak { animation: streakFly ${streakDur.toFixed(2)}s linear infinite; }
  @media (prefers-reduced-motion: reduce) {
    * { animation: none !important; transition: none !important; }
  }
</style>`
    : "";

  const showRibbons = style === "aurora_motes" || style === "streams" || !isChat;
  const showFlows = style !== "minimal";

  const auroraBands = isChat
    ? `${showRibbons ? `<g>
  <path class="ribbon-a" d="M-240 180 Q260 20 740 160 T1680 110 L1680 360 Q1140 240 680 320 T-240 300 Z" fill="url(#ribbonGradA)"/>
  <path class="ribbon-b" d="M-240 520 Q340 380 820 530 T1680 460 L1680 690 Q1120 590 660 660 T-240 620 Z" fill="url(#ribbonGradB)" opacity="0.82"/>
  <path class="ribbon-a" d="M-240 840 Q380 710 860 850 T1680 780 L1680 1120 L-240 1120 Z" fill="url(#ribbonGradA)" opacity="0.88"/>
</g>` : ""}
${showFlows ? `<g fill="none" stroke-linecap="round">
  <path class="flow-a" d="M-120 170 Q360 50 780 190 T1560 120" stroke="${c.vivid2}" stroke-opacity="${strokeOp.toFixed(2)}" stroke-width="3.6"/>
  <path class="flow-b" d="M-120 380 Q320 260 760 410 T1560 320" stroke="${c.vivid3}" stroke-opacity="${(strokeOp * 0.92).toFixed(2)}" stroke-width="3.0"/>
  <path class="flow-a" d="M-120 600 Q380 480 800 620 T1560 540" stroke="${c.vivid1}" stroke-opacity="${(strokeOp * 0.88).toFixed(2)}" stroke-width="3.2"/>
  <path class="flow-b" d="M-120 820 Q360 700 780 840 T1560 750" stroke="${c.vivid3}" stroke-opacity="${(strokeOp * 0.9).toFixed(2)}" stroke-width="3.0"/>
  <path class="flow-a" d="M-120 970 Q340 870 760 990 T1560 910" stroke="${c.vivid2}" stroke-opacity="${(strokeOp * 0.72).toFixed(2)}" stroke-width="2.6"/>
</g>` : ""}`
    : `<g>
  <path class="ribbon-a" d="M-240 220 Q280 50 820 190 T1840 120 L1840 340 Q1260 220 760 320 T-240 310 Z" fill="url(#ribbonGradA)"/>
  <path class="ribbon-b" d="M-240 340 Q420 170 940 320 T1840 240 L1840 470 Q1200 370 720 450 T-240 420 Z" fill="url(#ribbonGradB)" opacity="0.9"/>
  <path class="ribbon-a" d="M-240 430 Q360 300 880 410 T1840 360 L1840 540 Q1240 470 700 520 T-240 500 Z" fill="url(#ribbonGradA)" opacity="0.65"/>
</g>
<g fill="none" stroke-linecap="round">
  <path class="flow-a" d="M-120 170 Q380 40 880 190 T1720 120" stroke="${c.vivid2}" stroke-opacity="${strokeOp.toFixed(2)}" stroke-width="3.6"/>
  <path class="flow-b" d="M-120 290 Q420 150 920 310 T1720 220" stroke="${c.vivid1}" stroke-opacity="${strokeOp.toFixed(2)}" stroke-width="3.2"/>
  <path class="flow-a" d="M-120 400 Q460 270 980 410 T1720 340" stroke="${c.vivid3}" stroke-opacity="${(strokeOp * 0.9).toFixed(2)}" stroke-width="2.8"/>
  <path class="flow-b" d="M-120 490 Q400 360 880 480 T1720 420" stroke="${c.vivid2}" stroke-opacity="${(strokeOp * 0.72).toFixed(2)}" stroke-width="2.2"/>
</g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid slice">
<defs>
  <linearGradient id="sky" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="${c.bg}"/>
    <stop offset="48%" stop-color="${c.deepMid}" stop-opacity="${isChat ? "0.8" : "0.92"}"/>
    <stop offset="100%" stop-color="${c.deepTail}"/>
  </linearGradient>
  <radialGradient id="glow1" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="${c.vivid1}" stop-opacity="${orbOp.toFixed(2)}"/>
    <stop offset="100%" stop-color="${c.vivid1}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glow2" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="${c.vivid2}" stop-opacity="${(orbOp * 0.9).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c.vivid2}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glow3" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="${c.vivid3}" stop-opacity="${(orbOp * 0.85).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c.vivid3}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="ribbonGradA" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${c.vivid3}" stop-opacity="0"/>
    <stop offset="28%" stop-color="${c.vivid1}" stop-opacity="${waveOp.toFixed(2)}"/>
    <stop offset="68%" stop-color="${c.vivid3}" stop-opacity="${waveOp.toFixed(2)}"/>
    <stop offset="100%" stop-color="${c.vivid2}" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="ribbonGradB" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${c.vivid2}" stop-opacity="0"/>
    <stop offset="35%" stop-color="${c.vivid3}" stop-opacity="${(waveOp * 0.92).toFixed(2)}"/>
    <stop offset="72%" stop-color="${c.vivid1}" stop-opacity="${(waveOp * 0.88).toFixed(2)}"/>
    <stop offset="100%" stop-color="${c.vivid2}" stop-opacity="0"/>
  </linearGradient>
</defs>
${styleBlock}
<rect width="${viewW}" height="${viewH}" fill="url(#sky)"/>
<g>
  <ellipse class="orb-a" cx="${isChat ? 1080 : 340}" cy="${isChat ? 260 : 190}" rx="${isChat ? 560 : 540}" ry="${isChat ? 360 : 300}" fill="url(#glow1)"/>
  <ellipse class="orb-b" cx="${isChat ? 340 : 1260}" cy="${isChat ? 820 : 210}" rx="${isChat ? 540 : 520}" ry="${isChat ? 340 : 290}" fill="url(#glow2)"/>
  <ellipse class="orb-a" cx="${isChat ? 720 : 800}" cy="${isChat ? 540 : 340}" rx="${isChat ? 600 : 580}" ry="${isChat ? 320 : 250}" fill="url(#glow3)"/>
</g>
${auroraBands}
${streaks.length ? `<g>${streaks.join("")}</g>` : ""}
<g>${motes.join("")}</g>
</svg>`;

  const validated = validateAndSanitizeSvg(svg, { skipReducedMotion: !motion.enabled });
  if (!validated.valid) {
    throw new Error(`Generated procedural SVG failed validation: ${validated.error}`);
  }
  return validated;
}

export async function generateCompanionAssets(styleProfile, options = {}) {
  const warnings = [];
  const providerPref = options.provider || "auto";
  const visual = options.visual || {};
  const homeMotion = resolveSurfaceMotion(visual, "home");
  const chatEnabled = visual.chatBackgroundEnabled !== false;

  const buildChatColumn = () =>
    chatEnabled ? generateProceduralCompanionSvg(styleProfile, "chatColumn", visual) : null;

  if (options.customSvg) {
    const homeVal = validateAndSanitizeSvg(options.customSvg);
    if (homeVal.valid) {
      let chatVal = null;
      if (options.customChatSvg) {
        const c = validateAndSanitizeSvg(options.customChatSvg);
        if (c.valid) chatVal = c;
        else warnings.push(`customChatSvg rejected (${c.error}); falling back to procedural chat SVG`);
      }
      if (!chatVal) chatVal = generateProceduralCompanionSvg(styleProfile, "chat", visual);
      const colVal = buildChatColumn();
      return {
        provider: "custom_gemini_svg",
        motion: homeMotion,
        homeSvg: homeVal.svg,
        homeBytes: homeVal.byteLength,
        chatSvg: chatVal.svg,
        chatBytes: chatVal.byteLength,
        chatColumnSvg: colVal?.svg ?? null,
        chatColumnBytes: colVal?.byteLength ?? 0,
        warnings
      };
    }
    warnings.push(`customSvg rejected (${homeVal.error}); falling back`);
  }

  if (homeMotion.enabled && (providerPref === "auto" || providerPref === "gemini")) {
    const apiRes = await generateViaGeminiApi(styleProfile, options);
    if (apiRes.ok) {
      const chatVal = generateProceduralCompanionSvg(styleProfile, "chat", visual);
      const colVal = buildChatColumn();
      return {
        provider: `gemini_api:${apiRes.model}`,
        motion: homeMotion,
        homeSvg: apiRes.svg,
        homeBytes: apiRes.byteLength,
        chatSvg: chatVal.svg,
        chatBytes: chatVal.byteLength,
        chatColumnSvg: colVal?.svg ?? null,
        chatColumnBytes: colVal?.byteLength ?? 0,
        warnings
      };
    }
    if (providerPref === "gemini" || process.env.GEMINI_API_KEY) {
      warnings.push(`Gemini API unavailable (${apiRes.reason}); using procedural companion SVG`);
    }
  }

  const homeVal = generateProceduralCompanionSvg(styleProfile, "home", visual);
  const chatVal = generateProceduralCompanionSvg(styleProfile, "chat", visual);
  const colVal = buildChatColumn();
  return {
    provider: "procedural_svg",
    motion: homeMotion,
    homeSvg: homeVal.svg,
    homeBytes: homeVal.byteLength,
    chatSvg: chatVal.svg,
    chatBytes: chatVal.byteLength,
    chatColumnSvg: colVal?.svg ?? null,
    chatColumnBytes: colVal?.byteLength ?? 0,
    warnings
  };
}
