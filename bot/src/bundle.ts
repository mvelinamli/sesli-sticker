// Hazırlama ekranının ürettiği paketi (.zip ya da klasör) okur ve doğrular.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";

export interface Bundle {
  webp: Uint8Array;
  ogg: Uint8Array;
  meta: Record<string, unknown>;
}

const MAX_WEBP = 1_000_000; // gözlenen en büyük gerçek sticker 808 KB; üstü riskli

export function readBundle(path: string): Bundle {
  let files: Record<string, Uint8Array>;
  if (statSync(path).isDirectory()) {
    files = {};
    for (const f of ["sticker.webp", "sound.ogg", "meta.json"]) {
      const p = join(path, f);
      if (existsSync(p)) files[f] = readFileSync(p);
    }
  } else {
    files = unzipSync(readFileSync(path));
  }
  const webp = files["sticker.webp"], ogg = files["sound.ogg"];
  if (!webp || !ogg) throw new Error("Pakette sticker.webp ve sound.ogg olmalı");
  const meta = files["meta.json"] ? JSON.parse(Buffer.from(files["meta.json"]).toString("utf8")) : {};
  validate(webp, ogg);
  return { webp, ogg, meta };
}

/** WebP'nin EXIF'indeki sound-sha256, ses dosyasının özetiyle eşleşmeli. */
export function validate(webp: Uint8Array, ogg: Uint8Array) {
  const b = Buffer.from(webp);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") throw new Error("Geçerli bir WebP değil");
  if (b.length > MAX_WEBP) throw new Error(`WebP çok büyük (${b.length} bayt)`);
  if (Buffer.from(ogg).toString("ascii", 0, 4) !== "OggS") throw new Error("Ses Ogg değil");
  const exif = sticker_exif_json(b);
  const want = createHash("sha256").update(ogg).digest("base64");
  if (exif?.["sound-sha256"] !== want) throw new Error("EXIF'teki sound-sha256 ses dosyasıyla eşleşmiyor");
}

function sticker_exif_json(b: Buffer): Record<string, unknown> | null {
  let i = 12;
  while (i + 8 <= b.length) {
    const type = b.toString("ascii", i, i + 4), size = b.readUInt32LE(i + 4);
    if (type === "EXIF") {
      const body = b.subarray(i + 8, i + 8 + size);
      const start = body.indexOf("{");
      return start >= 0 ? JSON.parse(body.subarray(start).toString("utf8")) : null;
    }
    i += 8 + size + (size & 1);
  }
  return null;
}
