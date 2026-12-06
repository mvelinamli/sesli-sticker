# sesli-sticker

Kendi videolarından WhatsApp **sesli sticker** paketi hazırlamak için açık kaynak araç.
Video telefonundan çıkmaz: bütün işleme tarayıcıda yapılır.

**Uygulama:** https://mvelinamli.github.io/sesli-sticker/ (telefonda açıp "Ana ekrana ekle")

## Parçalar

| Klasör | Ne yapar |
| --- | --- |
| `app/` | Hazırlama ekranı (PWA): kesit önerisi, kare kırpma, etiketler, ffmpeg.wasm ile kodlama |
| `encoder/` | Aynı kodlayıcının komut satırı sürümü (Python + ffmpeg) |
| `bot/` | Gönderici: paketleri WhatsApp'a sesli sticker olarak yollar (resmi değil, bkz. `bot/README.md`) |

Çıktı paketi: `sticker.webp` (512×512 hareketli WebP, ≤10 sn, ≤800 KB, EXIF'te `sound-sha256`) +
`sound.ogg` (Opus, mono, 48 kHz) + `meta.json`. Yapı, WhatsApp'ta dolaşan sesli sticker'larla aynıdır.

```
python3 encoder/encode.py girdi.mp4 cikti/ --start 0 --dur 10
```

## WhatsApp'a gönderme hakkında

WhatsApp'ın üçüncü taraf uygulamalar için sesli sticker API'si henüz yok
([WhatsApp/stickers#1163](https://github.com/WhatsApp/stickers/issues/1163)). Paketi WhatsApp'a sesli sticker
olarak göndermek resmi olmayan bir istemci gerektirir. Bu, WhatsApp kullanım şartlarına aykırıdır ve
hesabın kapatılmasına yol açabilir. Gönderim için ayrı bir numara kullanılması önerilir. Kişisel hesabınızı
riske atmayın.

Bu depo içerik barındırmaz. Kullandığınız videoların haklarından siz sorumlusunuz.

## Lisans

MIT
