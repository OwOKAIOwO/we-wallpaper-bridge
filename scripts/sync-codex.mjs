import { createToolHandler } from "../src/mcp-server.mjs";

function parseArgs(argv) {
  const opts = {
    json: false,
    dryRun: false,
    writeCliTheme: true,
    applyCliConfig: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--target" && argv[i + 1]) opts.target = argv[++i];
    else if (a === "--monitor" && argv[i + 1]) opts.monitor = argv[++i];
    else if (a === "--variant" && argv[i + 1]) opts.variant = argv[++i];
    else if (a === "--code-theme" && argv[i + 1]) opts.codeThemeId = argv[++i];
    else if (a === "--contrast" && argv[i + 1]) opts.contrast = Number(argv[++i]);
    else if (a === "--opaque") opts.opaqueWindows = true;
    else if (a === "--translucent") opts.opaqueWindows = false;
    else if (a === "--no-cli-theme") opts.writeCliTheme = false;
    else if (a === "--apply-cli") opts.applyCliConfig = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const { json, ...toolArgs } = opts;
const callTool = createToolHandler();
const res = await callTool("sync_codex_theme", toolArgs);

if (json) {
  console.log(JSON.stringify(res, null, 2));
  process.exit(0);
}

console.log("=== Codex Theme Sync ===");
console.log(`status        : ${res.status}`);
console.log(`wallpaper     : ${res.wallpaper?.title || "(none)"} (${res.wallpaper?.id || ""})`);
console.log(`variant       : ${res.variant}`);
console.log(`codeThemeId   : ${res.codeThemeId}`);
console.log(`contrast      : ${res.contrast}`);
console.log(`opaqueWindows : ${res.opaqueWindows}`);
console.log("\nCodex Desktop import string (Settings > Appearance > Dark/Light Theme > Import):");
console.log(res.codexThemeString);
if (res.filesWritten?.length) {
  console.log("\nFiles written:");
  for (const f of res.filesWritten) console.log(`  - ${f}`);
}
if (res.cliConfigSnippet) {
  console.log(`\nCodex CLI snippet (${res.cliConfigUpdated ? "already written to config.toml" : "paste into ~/.codex/config.toml"}):`);
  console.log(res.cliConfigSnippet);
}
