// Ağ olmadan doğrulanabilen her şey: mesajın bayt yapısı, encode yaması, paket doğrulama, Ogg süresi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proto } from "baileys";
import protobuf from "protobufjs/minimal.js";
import { buildAudioStickerField, oggDurationSec, registerAudioSticker } from "../src/soundSticker.js";
import { readBundle } from "../src/bundle.js";

/** Bir protobuf mesajının üst düzey alanlarını {alan: [ham değerler]} olarak çıkarır. */
function fields(bytes: Uint8Array): Map<number, (Uint8Array | number)[]> {
  const r = protobuf.Reader.create(bytes);
  const out = new Map<number, (Uint8Array | number)[]>();
  while (r.pos < r.len) {
    const t = r.uint32(), f = t >>> 3, wire = t & 7;
    const v = wire === 2 ? r.bytes() : wire === 0 ? r.uint32() : (r.skipType(wire), -1);
    out.set(f, [...(out.get(f) ?? []), v]);
  }
  return out;
}

const sticker: proto.Message.IStickerMessage = {
  url: "https://mmg.whatsapp.net/x", fileSha256: Buffer.alloc(32, 1), mediaKey: Buffer.alloc(32, 2),
  mimetype: "image/webp", width: 512, height: 512, isAnimated: true,
};
const audio: proto.Message.IAudioMessage = {
  url: "https://mmg.whatsapp.net/y", fileSha256: Buffer.alloc(32, 3), mimetype: "audio/ogg; codecs=opus", seconds: 9,
};

test("134 alanı: FutureProof > Message.stickerMessage > (sticker + 24:0 + 26:ses)", () => {
  const fp = fields(buildAudioStickerField(sticker, audio));
  const message = fields(fp.get(1)![0] as Uint8Array);
  const st = message.get(26)![0] as Uint8Array;
  const sf = fields(st);
  assert.equal(sf.get(24)![0], 0);
  const decodedAudio = proto.Message.AudioMessage.decode(sf.get(26)![0] as Uint8Array);
  assert.equal(decodedAudio.seconds, 9);
  // Bilinmeyen alanlar atlanınca geri kalan, normal bir StickerMessage olarak çözülmeli
  const decodedSticker = proto.Message.StickerMessage.decode(st);
  assert.equal(decodedSticker.isAnimated, true);
  assert.equal(decodedSticker.width, 512);
});

test("encode yaması: kayıtlı sticker 134'e döner, diğer alanlar korunur, iç içe mesajlarda da çalışır", () => {
  registerAudioSticker(sticker, audio);
  const top = fields(proto.Message.encode({ stickerMessage: sticker, messageContextInfo: { messageSecret: Buffer.alloc(32, 9) } }).finish());
  assert.ok(top.has(134), "134 yok");
  assert.ok(!top.has(26), "düz stickerMessage kalmamalı");
  assert.ok(top.has(35), "messageContextInfo kaybolmuş");

  // Gönderenin kendi diğer cihazlarına giden kopya: deviceSentMessage (31) > message (2)
  const dsm = fields(proto.Message.encode({ deviceSentMessage: { destinationJid: "x@g.us", message: { stickerMessage: sticker } } }).finish());
  const inner = fields(fields(dsm.get(31)![0] as Uint8Array).get(2)![0] as Uint8Array);
  assert.ok(inner.has(134));

  // Kayıtsız sticker'a dokunulmamalı
  const other = fields(proto.Message.encode({ stickerMessage: { ...sticker, fileSha256: Buffer.alloc(32, 7) } }).finish());
  assert.ok(other.has(26) && !other.has(134));
});

test("kodlayıcının paketi doğrulanır, Ogg süresi doğru okunur", () => {
  const dir = mkdtempSync(join(tmpdir(), "sticker-"));
  const src = join(dir, "in.mp4");
  try {
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x480:rate=15", "-f", "lavfi",
      "-i", "sine=frequency=440", "-t", "4", "-shortest", "-pix_fmt", "yuv420p", src]);
    execFileSync("python3", ["-I", new URL("../../encoder/encode.py", import.meta.url).pathname, src, join(dir, "out")]);
  } catch {
    console.log("ffmpeg/python yok, test atlandı");
    return;
  }
  const b = readBundle(join(dir, "out"));
  assert.ok(Math.abs(oggDurationSec(b.ogg) - 4) < 0.1, `süre ${oggDurationSec(b.ogg)}`);

  // Ses değişirse doğrulama reddetmeli
  writeFileSync(join(dir, "out", "sound.ogg"), Buffer.concat([readFileSync(join(dir, "out", "sound.ogg")), Buffer.from([0])]));
  assert.throws(() => readBundle(join(dir, "out")), /sound-sha256/);
});
