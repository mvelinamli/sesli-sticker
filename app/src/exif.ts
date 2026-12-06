// WhatsApp sticker meta verisini hareketli WebP'nin içine EXIF parçası olarak yazar.
// Yapı, kanaldan alınan gerçek sesli sticker'larla birebir aynıdır:
//   RIFF/WEBP > VP8X (EXIF bayrağı açık) > ANIM > ANMF... > EXIF
//   EXIF = TIFF başlığı + tek girişli IFD (etiket 0x5741 "WA", tür 7, veri 0x16'da) + JSON

export interface StickerMeta {
  "sticker-pack-id": string;
  "sticker-pack-name": string;
  "sticker-pack-publisher": string;
  emojis: string[];
  "sound-sha256": string;
}

export async function sha256Base64(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  let s = "";
  for (const b of digest) s += String.fromCharCode(b);
  return btoa(s);
}

function exifPayload(meta: StickerMeta): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(22 + json.length);
  const v = new DataView(out.buffer);
  out.set([0x49, 0x49, 0x2a, 0x00]); // "II*\0": little-endian TIFF
  v.setUint32(4, 8, true); // IFD 8. baytta
  v.setUint16(8, 1, true); // tek giriş
  v.setUint16(10, 0x5741, true); // etiket
  v.setUint16(12, 7, true); // tür: UNDEFINED
  v.setUint32(14, json.length, true);
  v.setUint32(18, 0x16, true); // veri 22. baytta
  out.set(json, 22);
  return out;
}

export function addExif(webp: Uint8Array, meta: StickerMeta): Uint8Array<ArrayBuffer> {
  const tag = (o: number) => String.fromCharCode(...webp.subarray(o, o + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WEBP" || tag(12) !== "VP8X") {
    throw new Error("Beklenen hareketli WebP (VP8X) değil");
  }
  const payload = exifPayload(meta);
  const pad = payload.length & 1;
  const out = new Uint8Array(webp.length + 8 + payload.length + pad);
  out.set(webp);
  out[20] |= 0x08; // VP8X: EXIF var
  const v = new DataView(out.buffer);
  let o = webp.length;
  out.set([0x45, 0x58, 0x49, 0x46], o); // "EXIF"
  v.setUint32(o + 4, payload.length, true);
  out.set(payload, o + 8);
  v.setUint32(4, out.length - 8, true); // RIFF boyutu
  return out;
}
