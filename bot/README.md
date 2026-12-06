# Gönderici bot

Hazırlama ekranının ürettiği paketleri (`sticker.webp` + `sound.ogg`) WhatsApp'a **sesli sticker** olarak
gönderir. [Baileys](https://github.com/WhiskeySockets/Baileys) ile, ayrı bir numaraya "bağlı cihaz" olarak bağlanır.

> **Risk:** Bu, WhatsApp'ın resmi olmayan bir istemcisidir ve kullanım şartlarına aykırıdır. Gönderici numara
> kapatılabilir. Kişisel numaranı kullanma. Ayrı bir numara kullanırsan risk o numarada kalır, gruptaki
> herkes sticker'ı kendi hesabından iletip favorileyebilir (iletmek normal bir WhatsApp davranışıdır).
>
> **Gerçek deneyim (Aralık 2026):** Aynı gün kaydedilen bir gönderici numara, bot eşleştirildikten ve ilk
> sesli sticker gönderildikten birkaç dakika sonra WhatsApp tarafından yasaklandı. Bu aracı kullanırsan
> numaranın kapatılmasını beklenen bir sonuç olarak kabul et.

## Kurulum (bir kez)

1. **Gönderici numara:** Ayrı bir hattı (SMS alabilmeli) telefonuna **WhatsApp Business** ile kaydet.
   Business, normal WhatsApp ile aynı telefonda farklı numarayla çalışır.
2. **Grup:** Business hesabından "Sticker Deposu" gibi bir grup kur, arkadaşlarını ekle.
3. **Bilgisayar:** Node.js 20+ gerekli.
   ```
   git clone https://github.com/mvelinamli/sesli-sticker && cd sesli-sticker/bot
   npm install
   npm run pair -- 90XXXXXXXXXX        # gönderici numara, ülke koduyla
   ```
   Ekrana 8 haneli bir kod gelir. WhatsApp Business'ta: **Ayarlar > Bağlı cihazlar > Cihaz bağla >
   Bunun yerine telefon numarasıyla bağla**, kodu gir.
4. **Hedef grup:**
   ```
   npm run groups                      # grupları ve JID'lerini listeler
   cp config.example.json config.json  # JID'i allowedGroups ve defaultGroup'a yaz
   ```

`auth/` klasörü oturum anahtarlarını tutar, yani hesaba tam erişim sağlar. Kimseyle paylaşma.
Bağlı cihazın açık kalması için Business'ın kurulu olduğu telefon ~14 günde bir internete bağlanmalı.

## Kullanım

```
npm run send  -- paket.zip          # tek paket
npm run watch -- ~/iCloud/Stickers  # klasöre düşen her .zip'i sırayla gönderir
```

`watch` ile telefondan paketi iCloud Drive / Google Drive'daki bir klasöre kaydetmen yeterli. Gönderilenler
`gonderildi/`, doğrulamadan geçemeyenler `hatali/` alt klasörüne taşınır.

## Kurallar (riski azaltmak için)

- Bot sohbet okumaz, cevap vermez, geçmiş çekmez, çevrimiçi görünmez.
- Sadece `config.json`'daki `allowedGroups` listesine gönderir.
- İki gönderim arasında en az `minIntervalSec` saniye bekler.
- Her paket gönderilmeden önce doğrulanır: WebP'nin EXIF'indeki `sound-sha256`, ses dosyasının özetiyle eşleşmeli.

## Nasıl çalışıyor

Sesli sticker, iki ayrı yüklenmiş medyayı taşıyan bir mesajdır. Baileys'in şemasında bu yapı olmadığı için
`src/soundSticker.ts` mesajın baytlarını kendisi kurar (ayrıntılar dosyanın başında). `npm test` bu yapıyı
ağ olmadan doğrular.
