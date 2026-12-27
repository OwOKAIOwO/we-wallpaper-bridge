import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractStyleProfile } from "./style-extractor.mjs";
import { detectImageSignature } from "./tex-extractor.mjs";
import { resolveImportedWallpapersDir } from "./we-locator.mjs";

export const MAX_IMPORT_IMAGE_BYTES = 16 * 1024 * 1024;

export function importLocalImageWallpaper(input = {}, options = {}) {
  const b64 = typeof input.dataBase64 === "string" ? input.dataBase64.trim() : "";
  if (!b64) {
    throw Object.assign(new Error("Missing image dataBase64"), { statusCode: 400 });
  }
  const cleanB64 = b64.includes(",") ? b64.split(",").pop().trim() : b64;
  const buf = Buffer.from(cleanB64, "base64");
  if (buf.length < 16 || buf.length > MAX_IMPORT_IMAGE_BYTES) {
    throw Object.assign(new Error("Image size must be between 16 bytes and 16 MiB"), { statusCode: 400 });
  }
  const ext = detectImageSignature(buf);
  if (!ext) {
    throw Object.assign(
      new Error("Unsupported file format; only PNG, JPEG, and WebP images are allowed"),
      { statusCode: 400 }
    );
  }

  const id = `imp-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
  const importedRoot = resolveImportedWallpapersDir(options);
  const wpDir = path.join(importedRoot, id);
  fs.mkdirSync(wpDir, { recursive: true });
  const imgName = `wallpaper${ext}`;
  const imgPath = path.join(wpDir, imgName);
  fs.writeFileSync(imgPath, buf);

  const fallbackName = path.basename(String(input.filename || id)).replace(/\.[^.]+$/, "");
  const rawTitle = typeof input.title === "string" && input.title.trim() ? input.title.trim() : fallbackName || id;
  const title = rawTitle.slice(0, 80);

  const profile = extractStyleProfile(
    {
      id,
      title,
      type: "scene",
      tags: ["imported"],
      previewPath: imgPath,
      motionProfile: { kind: "scene", objectCount: 0, particleCount: 0 }
    },
    { disableSampling: Boolean(options.disableSampling) }
  );

  const primaryHex = profile.palette?.[0] || "#163a64";
  const r = (parseInt(primaryHex.slice(1, 3), 16) / 255).toFixed(3);
  const g = (parseInt(primaryHex.slice(3, 5), 16) / 255).toFixed(3);
  const b = (parseInt(primaryHex.slice(5, 7), 16) / 255).toFixed(3);

  fs.writeFileSync(
    path.join(wpDir, "project.json"),
    JSON.stringify(
      {
        title,
        type: "scene",
        file: imgName,
        preview: imgName,
        tags: ["imported"],
        general: {
          properties: {
            schemecolor: { value: `${r} ${g} ${b}` }
          }
        }
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  return {
    imported: true,
    wallpaper: { id, title, type: "scene", source: "imported", tags: ["imported"] },
    styleSummary: {
      mode: profile.mode,
      palette: profile.palette,
      accents: profile.accents,
      atmosphere: profile.atmosphere,
      sampledPreview: profile.sampledPreview
    },
    recommendedMotion: profile.recommendedMotion
  };
}
