// Sesli sticker mesajını kurup gönderir.
//
// Baileys'in protobuf şemasında (WAProto) sesli sticker yok: StickerMessage 1-23 arası alanları
// tanıyor. WhatsApp'ın kullandığı yapı tersine mühendislikle çıkarılmış durumda:
//
//   Message
//   └─ 134: FutureProofMessage
//      └─ 1: Message
//         └─ 26: StickerMessage  (normal alanlar)
//               + 24: 0
//               + 26: AudioMessage (ayrı yüklenmiş Opus ses)
//
// protobufjs bilinmeyen alanları yazamadığı için bu baytları kendimiz kuruyoruz ve
// proto.Message.encode'u sarıyoruz: kayıtlı (fileSha256'sı bilinen) bir sticker görünce
// stickerMessage yerine 134 numaralı alanı yazıyor, geri kalan her mesaj aynen kodlanıyor.
// Kaynak: https://github.com/Jalalkhan96/sound-sticker-whatsapp (README'deki açıklama).
// RESMİ DEĞİLDİR: WhatsApp formatı değiştirirse bozulabilir.

import { generateMessageIDV2, prepareWAMessageMedia, proto, type WASocket } from "baileys";
import protobuf from "protobufjs/minimal.js";

const { Writer } = protobuf;
const LEN = 2, VARINT = 0;
const tag = (field: number, wire: number) => (field << 3) | wire;

// fileSha256 (base64) -> sticker için önceden kurulmuş 134 alanının içeriği
const pending = new Map<string, Uint8Array>();
let patched = false;

const b64 = (b?: Uint8Array | null) => (b ? Buffer.from(b).toString("base64") : "");

/** StickerMessage + AudioMessage -> 134 alanının içeriği (FutureProofMessage baytları). */
export function buildAudioStickerField(sticker: proto.Message.IStickerMessage, audio: proto.Message.IAudioMessage): Uint8Array {
  const stickerBytes = proto.Message.StickerMessage.encode(sticker).finish();
  const extra = Writer.create()
    .uint32(tag(24, VARINT)).uint32(0)
    .uint32(tag(26, LEN)).bytes(proto.Message.AudioMessage.encode(audio).finish())
    .finish();
  const fullSticker = Buffer.concat([stickerBytes, extra]); // protobuf: alanlar art arda eklenebilir
  const inner = Writer.create().uint32(tag(26, LEN)).bytes(fullSticker).finish(); // Message.stickerMessage
  return Writer.create().uint32(tag(1, LEN)).bytes(inner).finish(); // FutureProofMessage.message
}

function installPatch() {
  if (patched) return;
  const original = proto.Message.encode.bind(proto.Message);
  proto.Message.encode = ((message: proto.IMessage, writer?: protobuf.Writer) => {
    const raw = message?.stickerMessage ? pending.get(b64(message.stickerMessage.fileSha256)) : undefined;
    if (!raw) return original(message, writer);
    const { stickerMessage: _omit, ...rest } = message as Record<string, unknown>;
    const w = original(rest as proto.IMessage, writer); // messageContextInfo gibi diğer alanlar
    return w.uint32(tag(134, LEN)).bytes(raw);
  }) as typeof proto.Message.encode;
  patched = true;
}

/** Bu sticker kodlanırken 134 alanının yazılmasını sağlar. Anahtarı (fileSha256) döner. */
export function registerAudioSticker(sticker: proto.Message.IStickerMessage, audio: proto.Message.IAudioMessage): string {
  installPatch();
  const key = b64(sticker.fileSha256);
  if (!key) throw new Error("fileSha256 olmadan kayıt yapılamaz");
  pending.set(key, buildAudioStickerField(sticker, audio));
  return key;
}

/** Ogg/Opus süresi: son sayfanın granül konumu − pre-skip, 48 kHz örnek cinsinden. */
export function oggDurationSec(ogg: Uint8Array): number {
  const buf = Buffer.from(ogg);
  const head = buf.indexOf("OpusHead");
  const preSkip = head >= 0 ? buf.readUInt16LE(head + 10) : 0;
  const last = buf.lastIndexOf("OggS");
  if (last < 0) return 0;
  const granule = Number(buf.readBigUInt64LE(last + 6));
  return Math.max(0, (granule - preSkip) / 48000);
}

export async function sendSoundSticker(sock: WASocket, jid: string, webp: Uint8Array, ogg: Uint8Array) {
  const upload = sock.waUploadToServer;
  const { stickerMessage } = await prepareWAMessageMedia({ sticker: Buffer.from(webp) }, { upload });
  const { audioMessage } = await prepareWAMessageMedia(
    { audio: Buffer.from(ogg), mimetype: "audio/ogg; codecs=opus", seconds: Math.ceil(oggDurationSec(ogg)) },
    { upload },
  );
  if (!stickerMessage || !audioMessage) throw new Error("Medya yüklenemedi");
  stickerMessage.isAnimated = true;
  stickerMessage.width = 512;
  stickerMessage.height = 512;
  audioMessage.ptt = false;

  const key = registerAudioSticker(stickerMessage, audioMessage);
  try {
    const messageId = generateMessageIDV2(sock.user?.id);
    await sock.relayMessage(jid, { stickerMessage }, { messageId });
    return messageId;
  } finally {
    // Yeniden deneme (retry) istekleri için kısa bir süre daha tut, sonra temizle
    setTimeout(() => pending.delete(key), 5 * 60_000).unref();
  }
}
