#!/usr/bin/env python3
"""Video -> WhatsApp sesli sticker parçaları: hareketli WebP (EXIF'li) + Ogg/Opus ses.
Yapı, kanaldan alınan gerçek sticker'larla birebir aynı (bkz. tasarım dokümanı)."""
import argparse, base64, hashlib, json, os, struct, subprocess, uuid

MAX_BYTES = 800_000          # gözlenen en büyük gerçek sticker: 808 KB
LADDER = [(20, 70), (18, 60), (15, 55), (15, 45), (12, 45), (10, 40), (10, 30)]  # (fps, kalite)

def run(*a): subprocess.run(a, check=True, capture_output=True)

def encode_webp(src, start, dur, out):
    vf = "crop='min(iw,ih)':'min(iw,ih)',scale=512:512:flags=lanczos,fps={fps}"
    for fps, q in LADDER:
        run("ffmpeg", "-y", "-ss", str(start), "-t", str(dur), "-i", src, "-an",
            "-vf", vf.format(fps=fps), "-c:v", "libwebp_anim", "-loop", "0",
            "-quality", str(q), "-compression_level", "6", out)
        size = os.path.getsize(out)
        if size <= MAX_BYTES:
            return fps, q, size
    raise SystemExit(f"{MAX_BYTES} bayta sığmadı (son: {size}); süreyi kısalt")

def encode_audio(src, start, dur, out):
    run("ffmpeg", "-y", "-ss", str(start), "-t", str(dur), "-i", src, "-vn",
        "-af", "loudnorm=I=-16:TP=-1.5", "-ac", "1", "-ar", "48000",
        "-c:a", "libopus", "-b:a", "64k", out)
    return base64.b64encode(hashlib.sha256(open(out, "rb").read()).digest()).decode()

def exif_payload(meta):
    js = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode()
    # TIFF başlığı + tek girişli IFD: etiket 0x5741 ("WA"), tür 7 (UNDEFINED), veri 0x16'da
    return b"II*\x00" + struct.pack("<I", 8) + struct.pack("<H", 1) + \
           struct.pack("<HHII", 0x5741, 7, len(js), 0x16) + js

def add_exif(path, payload):
    d = bytearray(open(path, "rb").read())
    assert d[:4] == b"RIFF" and d[8:12] == b"WEBP" and d[12:16] == b"VP8X"
    d[20] |= 0x08                                   # VP8X: EXIF bayrağı
    chunk = b"EXIF" + struct.pack("<I", len(payload)) + payload + (b"\x00" if len(payload) & 1 else b"")
    d += chunk
    d[4:8] = struct.pack("<I", len(d) - 8)
    open(path, "wb").write(d)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("src"); p.add_argument("outdir")
    p.add_argument("--start", type=float, default=0); p.add_argument("--dur", type=float, default=10)
    p.add_argument("--pack-name", default="Sesli Sticker"); p.add_argument("--publisher", default="sesli-sticker")
    p.add_argument("--emoji", default="🔊")
    a = p.parse_args(); a.dur = min(a.dur, 10)
    os.makedirs(a.outdir, exist_ok=True)
    webp, ogg = os.path.join(a.outdir, "sticker.webp"), os.path.join(a.outdir, "sound.ogg")
    fps, q, size = encode_webp(a.src, a.start, a.dur, webp)
    sha = encode_audio(a.src, a.start, a.dur, ogg)
    meta = {"sticker-pack-id": str(uuid.uuid4()), "sticker-pack-name": a.pack_name,
            "sticker-pack-publisher": a.publisher, "emojis": [a.emoji], "sound-sha256": sha}
    add_exif(webp, exif_payload(meta))
    print(json.dumps({"webp_bytes": os.path.getsize(webp), "fps": fps, "quality": q,
                      "ogg_bytes": os.path.getsize(ogg), "sound-sha256": sha}, ensure_ascii=False))

if __name__ == "__main__":
    main()
