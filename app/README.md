# Hazırlama ekranı (PWA)

Telefonda çalışan, videodan sesli sticker paketi hazırlayan web uygulaması. Bütün işleme tarayıcıda
ffmpeg.wasm ile yapılır, video hiçbir sunucuya gönderilmez.

Akış: video seç → ses enerjisine göre en iyi ≤10 sn kesit önerilir → kare kırpma → etiketler →
`sticker.webp` (512×512 hareketli WebP, EXIF'te `sound-sha256`) + `sound.ogg` (Opus) + `meta.json` paketi.

```
npm install      # ffmpeg çekirdeğini public/ffmpeg/ altına da kopyalar
npm run dev      # geliştirme
npm run build    # dist/ statik dosyalar: herhangi bir statik barındırmaya konabilir
```

Önemli dosyalar:
- `src/analysis.ts`: 100 ms dilimlerde RMS enerji, önek toplamıyla O(n) en iyi pencere araması
- `src/encode.ts`: 2 sn'lik örnekle boyut tahmini + kalite merdiveninde ikili arama, ≤800 KB hedef
- `src/exif.ts`: WhatsApp sticker meta verisini WebP'ye EXIF parçası olarak yazar
