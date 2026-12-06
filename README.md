# sesli-sticker

Kendi videolarından WhatsApp sesli sticker'ı üretmek için açık kaynak araç.

- `encoder/encode.py`: video → 512×512 hareketli WebP (EXIF'te `sound-sha256`) + Ogg/Opus ses.
  Çıktı yapısı, WhatsApp kanallarında dolaşan gerçek sesli sticker'larla aynıdır.

Gereksinim: ffmpeg (libwebp_anim, libopus), Python 3.

```
python3 encoder/encode.py girdi.mp4 cikti/ --start 0 --dur 10
```

Not: WhatsApp'ın üçüncü taraf uygulamalar için sesli sticker API'si yoktur. Gönderim katmanı ayrıdır ve
resmi olmayan istemci kullanır; kullanım şartlarına aykırıdır, ayrı bir numarayla kullanılması önerilir.
